# AI Agent Task Orchestrator

> **Multi-agent task orchestration framework with automated workflow management**
>
> A powerful TypeScript framework for building, managing, and executing multi-agent AI systems with intelligent task routing, dependency resolution, and fault-tolerant workflow execution.

---

## Architecture

```
┌─────────────────────────────────────────────────────────────────────┐
│                        Orchestrator                                │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐               │
│  │  Workflow 1 │  │  Workflow 2 │  │  Workflow 3 │   ...         │
│  └──────┬──────┘  └──────┬──────┘  └──────┬──────┘               │
│         │                │                │                       │
│         ▼                ▼                ▼                       │
│  ┌──────────────────────────────────────────────────────────┐     │
│  │              Task Router & Load Balancer                  │     │
│  │    (Capability-based dispatching + priority queuing)     │     │
│  └──────────────────────┬───────────────────────────────────┘     │
│                         │                                         │
│         ┌───────────────┼───────────────┐                        │
│         ▼               ▼               ▼                         │
│  ┌──────────┐   ┌──────────┐   ┌──────────┐                      │
│  │ Agent A  │   │ Agent B  │   │ Agent C  │   ...                │
│  │ Analyst  │   │ Engineer │   │ Reviewer │                      │
│  └────┬─────┘   └────┬─────┘   └────┬─────┘                     │
│       │              │              │                            │
│       ▼              ▼              ▼                            │
│  ┌──────────────────────────────────────────────────────────┐     │
│  │              Task Execution Layer                         │    │
│  │  (Retry logic, exponential backoff, timeout handling)    │     │
│  └──────────────────────────────────────────────────────────┘     │
└─────────────────────────────────────────────────────────────────────┘
```

## Features

### 🔄 Multi-Agent Orchestration
- **Agent lifecycle management** — register, pause, resume, and shutdown agents with full state tracking
- **Role-based agents** — each agent has a defined role and set of capabilities
- **Concurrency control** — per-agent max concurrency with automatic queuing
- **Event-driven architecture** — full event system for monitoring and extensibility

### 📋 Workflow Engine
- **DAG-based execution** — define workflows with dependency chains and automatic topological sorting
- **Step transitions** — configure `continue`, `skip`, `retry`, or `fail` actions on success/failure
- **Parallel branching** — steps can run in parallel when dependencies allow
- **Fluent builder** — use `WorkflowBuilder` for clean, declarative workflow definitions

### 🧠 Intelligent Task Routing
- **Capability-based dispatching** — tasks are routed to agents that have the required capabilities
- **Load balancing** — tasks are assigned to the least-loaded compatible agent
- **Priority queuing** — tasks have priority levels (LOW, MEDIUM, HIGH, CRITICAL)

### 🛡️ Fault Tolerance
- **Retry with exponential backoff** — automatic retry with `100ms * 2^attempt` backoff (capped at 5s)
- **Timeout handling** — per-task and per-workflow timeout configuration
- **Graceful degradation** — failed steps with `skip` transition allow workflows to continue
- **Comprehensive error tracking** — all errors are captured and reported

### 📊 Observability
- **Built-in event system** — listen for task and workflow lifecycle events
- **Statistics & metrics** — per-agent and per-orchestrator stats
- **Logging** — configurable logging with timestamps and levels

## Tech Stack

| Component          | Technology                          |
|--------------------|-------------------------------------|
| Language           | TypeScript 5.3+                     |
| Runtime            | Node.js 18+                         |
| Concurrency        | async-mutex                         |
| Events             | EventEmitter3                       |
| IDs                | UUID v4                             |
| Testing            | Jest + ts-jest                      |
| Linting            | ESLint + Prettier                   |
| AI Integration     | Claude API (pluggable)              |

## Getting Started

### Prerequisites

- Node.js 18.0.0 or higher
- npm 9+ or yarn

### Installation

```bash
# Clone the repository
git clone https://github.com/andriiereth/ai-agent-task-orchestrator.git
cd ai-agent-task-orchestrator

# Install dependencies
npm install

# Build the project
npm run build

# Run the development build
npm run dev
```

## Quick Start

```typescript
import { Orchestrator, TaskPriority, TaskStatus } from './src/index';

async function main() {
  // 1. Create the orchestrator
  const orchestrator = new Orchestrator({ enableLogging: true });

  // 2. Register specialized agents
  orchestrator.registerAgents([
    {
      name: 'DataAnalyst',
      role: 'Data Analysis Specialist',
      capabilities: ['data-analysis', 'statistics', 'visualization'],
      concurrency: 2,
    },
    {
      name: 'CodeEngineer',
      role: 'Software Engineer',
      capabilities: ['coding', 'code-review', 'architecture'],
      concurrency: 3,
    },
    {
      name: 'Reviewer',
      role: 'Quality Assurance',
      capabilities: ['code-review', 'testing', 'documentation'],
      concurrency: 2,
    },
  ]);

  // 3. Build a multi-step workflow
  const workflowConfig = orchestrator
    .createWorkflowBuilder()
    .addStep({
      name: 'Analyze Requirements',
      input: {
        type: 'analysis',
        payload: { requirements: ['Build a REST API', 'Add authentication'] },
      },
      requiredCapabilities: ['data-analysis'],
      priority: TaskPriority.HIGH,
    })
    .addStep({
      name: 'Design Architecture',
      input: {
        type: 'design',
        payload: { framework: 'Express.js', database: 'PostgreSQL' },
      },
      requiredCapabilities: ['architecture'],
      dependsOn: [], // In practice, depends on step 1's ID
      priority: TaskPriority.HIGH,
    })
    .addStep({
      name: 'Implement Code',
      input: {
        type: 'implementation',
        payload: { language: 'TypeScript', features: ['REST', 'Auth'] },
      },
      requiredCapabilities: ['coding'],
      priority: TaskPriority.CRITICAL,
    })
    .addStep({
      name: 'Review & Test',
      input: {
        type: 'review',
        payload: { focus: ['security', 'performance'] },
      },
      requiredCapabilities: ['code-review'],
      priority: TaskPriority.MEDIUM,
    })
    .build('Software Development Pipeline', 'End-to-end software delivery workflow');

  // 4. Create and execute the workflow
  const workflow = orchestrator.createWorkflow(workflowConfig);
  const results = await orchestrator.executeWorkflow(workflow.id);

  // 5. Check results
  console.log(`Workflow completed with ${results.size} successful steps`);
}

main().catch(console.error);
```

## Advanced Usage

### Event Monitoring

```typescript
workflow.on('workflow:step:completed', (step, output) => {
  console.log(`✅ Step "${step.name}" completed in ${output.duration}ms`);
});

workflow.on('workflow:step:failed', (step, error) => {
  console.error(`❌ Step "${step.name}" failed: ${error.message}`);
});
```

### Direct Task Routing

```typescript
const result = await orchestrator.routeTask(
  'Analyze Dataset',
  {
    type: 'data-processing',
    payload: { dataset: 'sales_2024.csv', operations: ['clean', 'aggregate'] },
  },
  ['data-analysis'],
  TaskPriority.HIGH,
);
```

### Custom Agent Logic

Extend the `Agent` class to implement custom task processing:

```typescript
class CustomAgent extends Agent {
  protected async processTask(task: Task): Promise<TaskOutput> {
    // Your custom AI logic here — e.g., call Claude API
    const startTime = Date.now();
    const result = await callClaudeAPI(task.input.payload);
    return {
      result,
      duration: Date.now() - startTime,
      metadata: { model: 'claude-3-opus' },
    };
  }
}
```

## API Reference

### Orchestrator

| Method | Description |
|--------|-------------|
| `registerAgent(config)` | Register a new agent |
| `registerAgents(configs)` | Register multiple agents |
| `getAgent(name)` | Get agent by name |
| `listAgents()` | List all registered agents |
| `createWorkflow(config)` | Create a workflow |
| `createWorkflowBuilder()` | Create a fluent workflow builder |
| `executeWorkflow(id)` | Execute a workflow by ID |
| `routeTask(name, input, capabilities)` | Route a single task to an agent |
| `pauseAll()` | Pause all agents |
| `resumeAll()` | Resume all agents |
| `shutdown()` | Gracefully shut down the orchestrator |
| `getStats()` | Get orchestrator statistics |

### Agent

| Method | Description |
|--------|-------------|
| `assignTask(task)` | Assign a task to this agent |
| `pause()` | Pause task processing |
| `resume()` | Resume task processing |
| `shutdown()` | Shut down the agent |
| `getStatus()` | Get agent status |
| `getStats()` | Get agent statistics |
| `hasCapability(cap)` | Check if agent has a capability |
| `hasCapabilities(caps)` | Check if agent has all capabilities |

### Workflow

| Method | Description |
|--------|-------------|
| `registerAgent(agent)` | Register an agent |
| `registerAgents(agents)` | Register multiple agents |
| `execute()` | Execute the workflow |
| `cancel()` | Cancel the workflow |
| `getStatus()` | Get workflow status |
| `getStats()` | Get workflow statistics |
| `getResults()` | Get all step results |
| `getStepResult(stepId)` | Get result for a specific step |

## Events Reference

### Agent Events

| Event | Payload | Description |
|-------|---------|-------------|
| `task:assigned` | `Task` | Task queued for this agent |
| `task:started` | `Task` | Task processing started |
| `task:completed` | `Task, TaskOutput` | Task completed successfully |
| `task:failed` | `Task, Error` | Task failed after all retries |
| `task:retrying` | `Task, attempt, max` | Task is being retried |
| `status:changed` | `status, previous` | Agent status changed |
| `error` | `Error` | Agent encountered an error |

### Workflow Events

| Event | Payload | Description |
|-------|---------|-------------|
| `workflow:started` | `Workflow` | Workflow execution started |
| `workflow:step:started` | `WorkflowStep, Task` | A step began execution |
| `workflow:step:completed` | `WorkflowStep, TaskOutput` | A step completed |
| `workflow:step:failed` | `WorkflowStep, Error` | A step failed |
| `workflow:completed` | `Workflow, Map<stepId, TaskOutput>` | Workflow completed |
| `workflow:failed` | `Workflow, Error` | Workflow failed |
| `workflow:error` | `Error` | Workflow error |

## Project Structure

```
ai-agent-task-orchestrator/
├── src/
│   ├── index.ts          # Orchestrator class (main entry point)
│   ├── agent.ts          # Agent class with lifecycle management
│   ├── workflow.ts       # Workflow engine with DAG execution
│   └── types.ts          # Shared types and interfaces
├── dist/                 # Compiled JavaScript output
├── package.json
├── tsconfig.json
├── .gitignore
└── README.md
```

## License

MIT © [Andrii Ereth](https://github.com/andriiereth)
