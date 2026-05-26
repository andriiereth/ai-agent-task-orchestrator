import { Agent, AgentConfig, AgentStatus } from './agent';
import { Workflow, WorkflowBuilder, WorkflowConfig, WorkflowStatus, WorkflowStep, WorkflowTransition } from './workflow';
import { Task, TaskOutput, TaskStatus, TaskPriority, TaskInput, TaskConfig, createTask } from './types';

export {
  Agent,
  AgentConfig,
  AgentStatus,
  Workflow,
  WorkflowBuilder,
  WorkflowConfig,
  WorkflowStatus,
  WorkflowStep,
  WorkflowTransition,
  Task,
  TaskOutput,
  TaskStatus,
  TaskPriority,
  TaskInput,
  TaskConfig,
  createTask,
};

/**
 * OrchestratorConfig: top-level configuration for the orchestration system.
 */
export interface OrchestratorConfig {
  maxAgents: number;
  defaultTaskTimeout: number;
  enableLogging: boolean;
}

/**
 * Orchestrator class: the main entry point for managing agents
 * and executing multi-step workflows.
 *
 * Features:
 * - Multi-agent lifecycle management (register, pause, resume, shutdown)
 * - Workflow creation and execution with dependency resolution
 * - Intelligent agent-to-task assignment based on capabilities
 * - Load balancing across agents
 * - Retry logic with exponential backoff
 * - Event-driven architecture
 * - Comprehensive metrics and statistics
 */
export class Orchestrator {
  private agents: Map<string, Agent> = new Map();
  private workflows: Map<string, Workflow> = new Map();
  private readonly config: OrchestratorConfig;
  private isRunning: boolean = false;
  private totalWorkflowsExecuted: number = 0;
  private totalTasksRouted: number = 0;

  constructor(config?: Partial<OrchestratorConfig>) {
    this.config = {
      maxAgents: config?.maxAgents ?? 50,
      defaultTaskTimeout: config?.defaultTaskTimeout ?? 60_000,
      enableLogging: config?.enableLogging ?? true,
    };
  }

  /**
   * Register a new agent with the orchestrator.
   */
  registerAgent(config: AgentConfig): Agent {
    if (this.agents.size >= this.config.maxAgents) {
      throw new Error(`Maximum agent limit (${this.config.maxAgents}) reached.`);
    }

    const agent = new Agent(config);
    this.agents.set(agent.name, agent);

    this.log(`Agent registered: ${agent.name} (${agent.role})`);

    agent.on('task:completed', (task, output) => {
      this.log(`[${agent.name}] Task "${task.name}" completed in ${output.duration}ms`);
    });

    agent.on('task:failed', (task, error) => {
      this.log(`[${agent.name}] Task "${task.name}" failed: ${error.message}`, 'warn');
    });

    agent.on('task:retrying', (task, attempt, maxRetries) => {
      this.log(`[${agent.name}] Retrying task "${task.name}" (${attempt}/${maxRetries})`);
    });

    return agent;
  }

  /**
   * Register multiple agents at once.
   */
  registerAgents(configs: AgentConfig[]): Agent[] {
    return configs.map((cfg) => this.registerAgent(cfg));
  }

  /**
   * Get a registered agent by name.
   */
  getAgent(name: string): Agent | undefined {
    return this.agents.get(name);
  }

  /**
   * List all registered agents.
   */
  listAgents(): Agent[] {
    return Array.from(this.agents.values());
  }

  /**
   * Create a new workflow and optionally execute it.
   */
  createWorkflow(config: WorkflowConfig): Workflow {
    const workflow = new Workflow(config);

    // Auto-register all agents with the workflow
    for (const agent of this.agents.values()) {
      workflow.registerAgent(agent);
    }

    this.workflows.set(workflow.id, workflow);

    workflow.on('workflow:completed', (wf, results) => {
      this.totalWorkflowsExecuted++;
      this.log(`Workflow "${wf.name}" completed with ${results.size} step(s)`);
    });

    workflow.on('workflow:failed', (wf, error) => {
      this.log(`Workflow "${wf.name}" failed: ${error.message}`, 'error');
    });

    return workflow;
  }

  /**
   * Create a workflow using the fluent builder pattern.
   */
  createWorkflowBuilder(): WorkflowBuilder {
    return new WorkflowBuilder();
  }

  /**
   * Execute a workflow by ID.
   */
  async executeWorkflow(workflowId: string): Promise<Map<string, TaskOutput>> {
    const workflow = this.workflows.get(workflowId);
    if (!workflow) {
      throw new Error(`Workflow "${workflowId}" not found.`);
    }

    this.isRunning = true;
    try {
      return await workflow.execute();
    } finally {
      this.isRunning = false;
    }
  }

  /**
   * Route a single task to the best available agent based on capabilities.
   */
  async routeTask(
    name: string,
    input: TaskInput,
    requiredCapabilities: string[],
    priority?: TaskPriority,
  ): Promise<TaskOutput> {
    const agent = this.findBestAgent(requiredCapabilities);
    if (!agent) {
      throw new Error(`No agent found with capabilities: ${requiredCapabilities.join(', ')}`);
    }

    const task = createTask(name, input, {
      priority: priority ?? TaskPriority.MEDIUM,
      timeout: this.config.defaultTaskTimeout,
    });

    this.totalTasksRouted++;

    return new Promise((resolve, reject) => {
      agent.once('task:completed', (_task: Task, output: TaskOutput) => {
        if (_task.id === task.id) resolve(output);
      });
      agent.once('task:failed', (_task: Task, error: Error) => {
        if (_task.id === task.id) reject(error);
      });
      agent.assignTask(task).catch(reject);
    });
  }

  /**
   * Pause all agents in the orchestrator.
   */
  async pauseAll(): Promise<void> {
    const promises = Array.from(this.agents.values()).map((a) => a.pause());
    await Promise.all(promises);
    this.log('All agents paused');
  }

  /**
   * Resume all agents.
   */
  async resumeAll(): Promise<void> {
    const promises = Array.from(this.agents.values()).map((a) => a.resume());
    await Promise.all(promises);
    this.log('All agents resumed');
  }

  /**
   * Shut down the orchestrator and all agents gracefully.
   */
  async shutdown(): Promise<void> {
    this.log('Shutting down orchestrator...');
    const promises = Array.from(this.agents.values()).map((a) => a.shutdown());
    await Promise.all(promises);
    this.agents.clear();
    this.workflows.clear();
    this.isRunning = false;
    this.log('Orchestrator shut down');
  }

  /**
   * Get orchestrator-wide statistics.
   */
  getStats(): Record<string, unknown> {
    const agentStats = Array.from(this.agents.values()).map((a) => a.getStats());
    return {
      config: this.config,
      isRunning: this.isRunning,
      totalAgents: this.agents.size,
      totalWorkflows: this.workflows.size,
      totalWorkflowsExecuted: this.totalWorkflowsExecuted,
      totalTasksRouted: this.totalTasksRouted,
      activeWorkflows: Array.from(this.workflows.values())
        .filter((w) => w.getStatus() === WorkflowStatus.RUNNING)
        .length,
      agents: agentStats,
    };
  }

  /**
   * Find the best agent for a given set of required capabilities.
   */
  private findBestAgent(requiredCapabilities: string[]): Agent | undefined {
    const candidates: Agent[] = [];

    for (const agent of this.agents.values()) {
      if (agent.hasCapabilities(requiredCapabilities) && agent.getStatus() !== AgentStatus.SHUTDOWN) {
        candidates.push(agent);
      }
    }

    if (candidates.length === 0) return undefined;

    // Load balance: pick agent with fewest active tasks
    candidates.sort((a, b) => a.getActiveCount() - b.getActiveCount());
    return candidates[0];
  }

  /**
   * Internal logging.
   */
  private log(message: string, level: 'info' | 'warn' | 'error' = 'info'): void {
    if (!this.config.enableLogging) return;

    const timestamp = new Date().toISOString();
    const prefix = level === 'error' ? '❌' : level === 'warn' ? '⚠️' : 'ℹ️';
    console.log(`[${timestamp}] ${prefix} [Orchestrator] ${message}`);
  }
}

// Export a default singleton for convenience
export default Orchestrator;
