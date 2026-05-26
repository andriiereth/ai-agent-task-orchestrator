import { v4 as uuidv4 } from 'uuid';

/**
 * Represents the status of an agent task.
 */
export enum TaskStatus {
  PENDING = 'pending',
  RUNNING = 'running',
  COMPLETED = 'completed',
  FAILED = 'failed',
  CANCELLED = 'cancelled',
  RETRYING = 'retrying',
}

/**
 * Represents the priority level of a task.
 */
export enum TaskPriority {
  LOW = 0,
  MEDIUM = 1,
  HIGH = 2,
  CRITICAL = 3,
}

/**
 * Input data passed to an agent for processing.
 */
export interface TaskInput {
  type: string;
  payload: Record<string, unknown>;
  metadata?: Record<string, unknown>;
}

/**
 * Output data produced by an agent after processing.
 */
export interface TaskOutput {
  result: unknown;
  error?: string;
  duration: number;
  metadata?: Record<string, unknown>;
}

/**
 * Task configuration for the agent system.
 */
export interface TaskConfig {
  id: string;
  name: string;
  description?: string;
  input: TaskInput;
  priority: TaskPriority;
  maxRetries: number;
  timeout: number;
  dependencies?: string[];
  tags?: string[];
}

/**
 * Full task entity with runtime state.
 */
export interface Task extends TaskConfig {
  status: TaskStatus;
  output?: TaskOutput;
  retryCount: number;
  createdAt: Date;
  startedAt?: Date;
  completedAt?: Date;
  assignedAgent?: string;
}

/**
 * Create a new task with default values.
 */
export function createTask(
  name: string,
  input: TaskInput,
  options?: Partial<TaskConfig>,
): Task {
  return {
    id: uuidv4(),
    name,
    description: options?.description,
    input,
    priority: options?.priority ?? TaskPriority.MEDIUM,
    maxRetries: options?.maxRetries ?? 3,
    timeout: options?.timeout ?? 30_000,
    dependencies: options?.dependencies,
    tags: options?.tags,
    status: TaskStatus.PENDING,
    retryCount: 0,
    createdAt: new Date(),
  };
}
