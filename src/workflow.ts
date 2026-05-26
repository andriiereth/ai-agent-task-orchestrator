import { v4 as uuidv4 } from 'uuid';
import { EventEmitter } from 'eventemitter3';
import { Task, TaskInput, TaskOutput, TaskStatus, TaskPriority, createTask } from './types';
import { Agent } from './agent';

/**
 * Events emitted by the Workflow class.
 */
export interface WorkflowEvents {
  'workflow:started': (workflow: Workflow) => void;
  'workflow:step:started': (step: WorkflowStep, task: Task) => void;
  'workflow:step:completed': (step: WorkflowStep, output: TaskOutput) => void;
  'workflow:step:failed': (step: WorkflowStep, error: Error) => void;
  'workflow:completed': (workflow: Workflow, results: Map<string, TaskOutput>) => void;
  'workflow:failed': (workflow: Workflow, error: Error) => void;
  'workflow:error': (error: Error) => void;
}

/**
 * Defines a single step in a workflow.
 */
export interface WorkflowStep {
  id: string;
  name: string;
  description?: string;
  input: TaskInput;
  requiredCapabilities: string[];
  priority: TaskPriority;
  timeout: number;
  dependsOn?: string[];
  onSuccess?: WorkflowTransition;
  onFailure?: WorkflowTransition;
  metadata?: Record<string, unknown>;
}

/**
 * Workflow transition rules for branching.
 */
export interface WorkflowTransition {
  nextStep?: string;
  action: 'continue' | 'skip' | 'retry' | 'fail' | 'parallel';
  maxRetries?: number;
}

/**
 * Status of the workflow execution.
 */
export enum WorkflowStatus {
  PENDING = 'pending',
  RUNNING = 'running',
  COMPLETED = 'completed',
  FAILED = 'failed',
  CANCELLED = 'cancelled',
}

/**
 * Configuration for creating a Workflow.
 */
export interface WorkflowConfig {
  name: string;
  description?: string;
  steps: WorkflowStep[];
  timeout?: number;
  maxParallelSteps?: number;
  tags?: string[];
}

/**
 * Builds workflow steps using a fluent builder pattern.
 */
export class WorkflowBuilder {
  private steps: WorkflowStep[] = [];

  addStep(config: {
    name: string;
    description?: string;
    input: TaskInput;
    requiredCapabilities?: string[];
    priority?: TaskPriority;
    timeout?: number;
    dependsOn?: string[];
    onSuccess?: WorkflowTransition;
    onFailure?: WorkflowTransition;
  }): WorkflowBuilder {
    this.steps.push({
      id: uuidv4(),
      name: config.name,
      description: config.description,
      input: config.input,
      requiredCapabilities: config.requiredCapabilities ?? [],
      priority: config.priority ?? TaskPriority.MEDIUM,
      timeout: config.timeout ?? 30_000,
      dependsOn: config.dependsOn,
      onSuccess: config.onSuccess,
      onFailure: config.onFailure,
    });
    return this;
  }

  build(name: string, description?: string): WorkflowConfig {
    return {
      name,
      description,
      steps: this.steps,
    };
  }
}

/**
 * Workflow class: orchestrates multi-step execution pipelines
 * with dependency resolution, parallel branching, and agent assignment.
 */
export class Workflow extends EventEmitter<WorkflowEvents> {
  public readonly id: string;
  public readonly name: string;
  public readonly description: string;
  public readonly config: WorkflowConfig;

  private status: WorkflowStatus = WorkflowStatus.PENDING;
  private stepResults: Map<string, TaskOutput> = new Map();
  private stepTasks: Map<string, Task> = new Map();
  private readonly agents: Map<string, Agent> = new Map();
  private startTime?: Date;
  private endTime?: Date;
  private errors: Error[] = [];

  constructor(config: WorkflowConfig) {
    super();
    this.id = uuidv4();
    this.name = config.name;
    this.description = config.description ?? config.name;
    this.config = config;
  }

  /**
   * Register an agent for this workflow.
   */
  registerAgent(agent: Agent): void {
    this.agents.set(agent.name, agent);

    agent.on('error', (error: Error) => {
      this.emit('workflow:error', error);
    });
  }

  /**
   * Register multiple agents at once.
   */
  registerAgents(agents: Agent[]): void {
    for (const agent of agents) {
      this.registerAgent(agent);
    }
  }

  /**
   * Find the best agent for a given set of required capabilities.
   * Uses capability matching and current load balancing.
   */
  private findBestAgent(requiredCapabilities: string[]): Agent | undefined {
    const candidates: Agent[] = [];

    for (const agent of this.agents.values()) {
      if (agent.hasCapabilities(requiredCapabilities) && agent.getStatus() !== 'shutdown') {
        candidates.push(agent);
      }
    }

    if (candidates.length === 0) return undefined;

    // Load balance: pick agent with fewest active tasks
    candidates.sort((a, b) => a.getActiveCount() - b.getActiveCount());
    return candidates[0];
  }

  /**
   * Returns the current workflow status.
   */
  getStatus(): WorkflowStatus {
    return this.status;
  }

  /**
   * Returns workflow execution stats.
   */
  getStats(): Record<string, unknown> {
    return {
      id: this.id,
      name: this.name,
      status: this.status,
      totalSteps: this.config.steps.length,
      completedSteps: this.stepResults.size,
      agents: this.agents.size,
      errors: this.errors.length,
      duration: this.startTime && this.endTime
        ? this.endTime.getTime() - this.startTime.getTime()
        : null,
      startTime: this.startTime?.toISOString(),
      endTime: this.endTime?.toISOString(),
    };
  }

  /**
   * Get all completed step results.
   */
  getResults(): Map<string, TaskOutput> {
    return new Map(this.stepResults);
  }

  /**
   * Get result for a specific step.
   */
  getStepResult(stepId: string): TaskOutput | undefined {
    return this.stepResults.get(stepId);
  }

  /**
   * Resolve dependency order for steps using topological sort.
   */
  private resolveExecutionOrder(): WorkflowStep[] {
    const steps = this.config.steps;
    const visited = new Set<string>();
    const order: WorkflowStep[] = [];
    const stepMap = new Map<string, WorkflowStep>();
    steps.forEach((s) => stepMap.set(s.id, s));

    function visit(step: WorkflowStep): void {
      if (visited.has(step.id)) return;
      visited.add(step.id);

      if (step.dependsOn) {
        for (const depId of step.dependsOn) {
          const dep = stepMap.get(depId);
          if (dep) {
            visit(dep);
          }
        }
      }

      order.push(step);
    }

    for (const step of steps) {
      visit(step);
    }

    return order;
  }

  /**
   * Execute the full workflow pipeline.
   */
  async execute(): Promise<Map<string, TaskOutput>> {
    if (this.status === WorkflowStatus.RUNNING) {
      throw new Error(`Workflow "${this.name}" is already running.`);
    }

    this.status = WorkflowStatus.RUNNING;
    this.startTime = new Date();
    this.errors = [];
    this.emit('workflow:started', this);

    try {
      const executionOrder = this.resolveExecutionOrder();

      for (const step of executionOrder) {
        if ((this.status as WorkflowStatus) === WorkflowStatus.CANCELLED) break;

        await this.executeStep(step);
      }

      // Check if all steps completed
      const allCompleted = this.config.steps.every((s) =>
        this.stepResults.has(s.id) ||
        this.stepTasks.get(s.id)?.status === TaskStatus.COMPLETED
      );

      if (allCompleted) {
        this.status = WorkflowStatus.COMPLETED;
      } else {
        this.status = WorkflowStatus.FAILED;
      }

      this.endTime = new Date();

      if (this.status === WorkflowStatus.COMPLETED) {
        this.emit('workflow:completed', this, this.stepResults);
      } else {
        const error = new Error(`Workflow "${this.name}" failed: ${this.errors.length} error(s)`);
        this.emit('workflow:failed', this, error);
      }

      return this.stepResults;
    } catch (error) {
      this.status = WorkflowStatus.FAILED;
      this.endTime = new Date();
      this.errors.push(error as Error);
      this.emit('workflow:failed', this, error as Error);
      throw error;
    }
  }

  /**
   * Execute a single workflow step.
   */
  private async executeStep(step: WorkflowStep): Promise<void> {
    this.emit('workflow:step:started', step, null as unknown as Task);

    try {
      // Check dependencies
      if (step.dependsOn) {
        for (const depId of step.dependsOn) {
          const depResult = this.stepResults.get(depId);
          if (!depResult || depResult.error) {
            const depTask = this.stepTasks.get(depId);
            if (!depTask || depTask.status !== TaskStatus.COMPLETED) {
              throw new Error(
                `Dependency "${depId}" for step "${step.name}" not met or failed.`
              );
            }
          }
        }
      }

      // Find an agent for this step
      const agent = this.findBestAgent(step.requiredCapabilities);
      if (!agent) {
        throw new Error(
          `No available agent with capabilities: ${step.requiredCapabilities.join(', ')}`
        );
      }

      // Create a task from this workflow step
      const task = createTask(step.name, step.input, {
        priority: step.priority,
        timeout: step.timeout,
        maxRetries: step.onFailure?.maxRetries ?? 0,
        tags: [this.name, this.id],
      });

      this.stepTasks.set(step.id, task);

      // Assign the task to the agent and wait for completion
      await new Promise<void>((resolve, reject) => {
        const onComplete = (_t: Task, output: TaskOutput) => {
          if (_t.id === task.id) {
            this.stepResults.set(step.id, output);
            agent.off('task:completed', onComplete);
            agent.off('task:failed', onFailed);
            this.emit('workflow:step:completed', step, output);
            resolve();
          }
        };

        const onFailed = (_t: Task, error: Error) => {
          if (_t.id === task.id) {
            agent.off('task:completed', onComplete);
            agent.off('task:failed', onFailed);
            this.errors.push(error);
            this.emit('workflow:step:failed', step, error);

            // Check failure transition
            if (step.onFailure?.action === 'fail') {
              reject(error);
            } else if (step.onFailure?.action === 'skip') {
              resolve();
            } else {
              reject(error);
            }
          }
        };

        agent.on('task:completed', onComplete);
        agent.on('task:failed', onFailed);

        agent.assignTask(task).catch(reject);
      });
    } catch (error) {
      this.errors.push(error as Error);
      throw error;
    }
  }

  /**
   * Cancel the workflow execution.
   */
  cancel(): void {
    this.status = WorkflowStatus.CANCELLED;
    this.endTime = new Date();
  }
}
