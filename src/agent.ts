import { v4 as uuidv4 } from 'uuid';
import { Mutex } from 'async-mutex';
import { EventEmitter } from 'eventemitter3';
import { Task, TaskOutput, TaskStatus, TaskPriority, createTask, TaskInput } from './types';

/**
 * Events emitted by the Agent class.
 */
export interface AgentEvents {
  'task:assigned': (task: Task) => void;
  'task:started': (task: Task) => void;
  'task:completed': (task: Task, output: TaskOutput) => void;
  'task:failed': (task: Task, error: Error) => void;
  'task:retrying': (task: Task, attempt: number, maxRetries: number) => void;
  'status:changed': (status: AgentStatus, previous: AgentStatus) => void;
  'error': (error: Error) => void;
}

/**
 * Agent operational status.
 */
export enum AgentStatus {
  IDLE = 'idle',
  BUSY = 'busy',
  PAUSED = 'paused',
  ERROR = 'error',
  SHUTDOWN = 'shutdown',
}

/**
 * Configuration for creating an Agent.
 */
export interface AgentConfig {
  name: string;
  role: string;
  capabilities: string[];
  concurrency?: number;
  description?: string;
}

/**
 * Agent class: processes tasks with lifecycle management,
 * error handling, retry logic, and concurrency control.
 */
export class Agent extends EventEmitter<AgentEvents> {
  public readonly id: string;
  public readonly name: string;
  public readonly role: string;
  public readonly capabilities: string[];
  public readonly description: string;

  private status: AgentStatus = AgentStatus.IDLE;
  private queue: Task[] = [];
  private activeTasks: Map<string, Task> = new Map();
  private completedTasks: Map<string, Task> = new Map();
  private readonly maxConcurrency: number;
  private readonly mutex: Mutex = new Mutex();
  private errorCount: number = 0;
  private totalTasksProcessed: number = 0;

  constructor(config: AgentConfig) {
    super();
    this.id = uuidv4();
    this.name = config.name;
    this.role = config.role;
    this.capabilities = config.capabilities;
    this.description = config.description ?? `${config.name} (${config.role})`;
    this.maxConcurrency = config.concurrency ?? 1;
  }

  /**
   * Returns the current agent status.
   */
  getStatus(): AgentStatus {
    return this.status;
  }

  /**
   * Returns the number of tasks waiting in queue.
   */
  getQueueLength(): number {
    return this.queue.length;
  }

  /**
   * Returns the number of actively running tasks.
   */
  getActiveCount(): number {
    return this.activeTasks.size;
  }

  /**
   * Returns the total number of tasks processed.
   */
  getTotalProcessed(): number {
    return this.totalTasksProcessed;
  }

  /**
   * Returns stats about this agent.
   */
  getStats(): Record<string, unknown> {
    return {
      id: this.id,
      name: this.name,
      role: this.role,
      status: this.status,
      queueLength: this.queue.length,
      activeCount: this.activeTasks.size,
      completedCount: this.completedTasks.size,
      totalProcessed: this.totalTasksProcessed,
      maxConcurrency: this.maxConcurrency,
      capabilities: this.capabilities,
      errorCount: this.errorCount,
    };
  }

  /**
   * Check if this agent has a specific capability.
   */
  hasCapability(capability: string): boolean {
    return this.capabilities.includes(capability);
  }

  /**
   * Check if this agent has all the given capabilities.
   */
  hasCapabilities(capabilities: string[]): boolean {
    return capabilities.every((c) => this.capabilities.includes(c));
  }

  /**
   * Assign a task to this agent. If the agent is at max concurrency,
   * the task is queued.
   */
  async assignTask(task: Task): Promise<void> {
    const release = await this.mutex.acquire();
    try {
      if (this.status === AgentStatus.SHUTDOWN) {
        throw new Error(`Agent "${this.name}" is shut down and cannot accept tasks.`);
      }

      if (this.status === AgentStatus.PAUSED) {
        this.queue.push(task);
        return;
      }

      if (this.activeTasks.size >= this.maxConcurrency) {
        this.queue.push(task);
        this.emit('task:assigned', task);
        return;
      }

      await this.startTask(task);
    } finally {
      release();
    }
  }

  /**
   * Pause the agent — no new tasks start, queued ones stay queued.
   */
  async pause(): Promise<void> {
    const release = await this.mutex.acquire();
    try {
      const previous = this.status;
      this.status = AgentStatus.PAUSED;
      this.emit('status:changed', this.status, previous);
    } finally {
      release();
    }
  }

  /**
   * Resume the agent — starts processing queued tasks.
   */
  async resume(): Promise<void> {
    const release = await this.mutex.acquire();
    try {
      const previous = this.status;
      this.status = AgentStatus.IDLE;
      this.emit('status:changed', this.status, previous);
      this.drainQueue();
    } finally {
      release();
    }
  }

  /**
   * Gracefully shut down the agent.
   */
  async shutdown(): Promise<void> {
    const release = await this.mutex.acquire();
    try {
      const previous = this.status;
      this.status = AgentStatus.SHUTDOWN;
      this.emit('status:changed', this.status, previous);
      this.queue = [];
      this.removeAllListeners();
    } finally {
      release();
    }
  }

  /**
   * Start processing a task immediately.
   */
  private async startTask(task: Task): Promise<void> {
    task.status = TaskStatus.RUNNING;
    task.startedAt = new Date();
    task.assignedAgent = this.name;
    this.activeTasks.set(task.id, task);

    if (this.activeTasks.size >= this.maxConcurrency) {
      this.status = AgentStatus.BUSY;
    }

    this.emit('task:started', task);

    try {
      const output = await this.processTask(task);
      this.handleTaskSuccess(task, output);
    } catch (error) {
      await this.handleTaskError(task, error as Error);
    }
  }

  /**
   * Core task processing logic. Override this in subclasses to customize.
   * Default: simulates processing with type-based dispatch.
   */
  protected async processTask(task: Task): Promise<TaskOutput> {
    const startTime = Date.now();

    // Simulate processing delay proportional to priority
    const baseDelay = 100;
    const priorityMultiplier = task.priority === TaskPriority.CRITICAL ? 2
      : task.priority === TaskPriority.HIGH ? 1.5
      : task.priority === TaskPriority.MEDIUM ? 1
      : 0.5;
    const delay = Math.min(baseDelay * priorityMultiplier, 2000);
    await new Promise((resolve) => setTimeout(resolve, delay));

    const duration = Date.now() - startTime;

    return {
      result: {
        processed: true,
        taskName: task.name,
        taskType: task.input.type,
        agentName: this.name,
        agentRole: this.role,
        payload: task.input.payload,
        timestamp: new Date().toISOString(),
      },
      duration,
      metadata: {
        agentId: this.id,
        processingDelay: delay,
        priority: task.priority,
      },
    };
  }

  /**
   * Handle successful task completion.
   */
  private handleTaskSuccess(task: Task, output: TaskOutput): void {
    task.status = TaskStatus.COMPLETED;
    task.output = output;
    task.completedAt = new Date();
    this.activeTasks.delete(task.id);
    this.completedTasks.set(task.id, task);
    this.totalTasksProcessed++;
    this.errorCount = 0;

    this.emit('task:completed', task, output);

    // Update agent status
    if (this.activeTasks.size === 0 && this.queue.length === 0) {
      this.status = AgentStatus.IDLE;
      this.emit('status:changed', this.status, AgentStatus.BUSY);
    }

    this.drainQueue();
  }

  /**
   * Handle task failure with retry logic.
   */
  private async handleTaskError(task: Task, error: Error): Promise<void> {
    task.retryCount++;

    if (task.retryCount <= task.maxRetries) {
      task.status = TaskStatus.RETRYING;
      this.errorCount++;
      this.emit('task:retrying', task, task.retryCount, task.maxRetries);

      // Exponential backoff
      const backoff = Math.min(100 * Math.pow(2, task.retryCount), 5000);
      await new Promise((resolve) => setTimeout(resolve, backoff));

      try {
        const output = await this.processTask(task);
        this.handleTaskSuccess(task, output);
      } catch (retryError) {
        await this.handleTaskError(task, retryError as Error);
      }
    } else {
      task.status = TaskStatus.FAILED;
      task.output = {
        result: null,
        error: error.message,
        duration: Date.now() - (task.startedAt?.getTime() ?? Date.now()),
      };
      task.completedAt = new Date();
      this.activeTasks.delete(task.id);
      this.completedTasks.set(task.id, task);
      this.totalTasksProcessed++;
      this.errorCount++;

      this.emit('task:failed', task, error);

      if (this.activeTasks.size === 0 && this.queue.length === 0) {
        this.status = AgentStatus.IDLE;
      }

      this.drainQueue();
    }
  }

  /**
   * Process the next task in the queue.
   */
  private drainQueue(): void {
    while (this.queue.length > 0 && this.activeTasks.size < this.maxConcurrency) {
      const nextTask = this.queue.shift();
      if (nextTask) {
        this.startTask(nextTask).catch((err) => {
          this.emit('error', err as Error);
        });
      }
    }
  }
}
