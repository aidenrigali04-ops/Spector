import { RunEvent, type RunEventInput } from "@spector/core";

export interface RunEventSink {
  write(event: RunEvent): void | Promise<void>;
}

/** Collects events in memory: tests, evals, and the in-process live panel. */
export class MemorySink implements RunEventSink {
  readonly events: RunEvent[] = [];
  write(event: RunEvent): void {
    this.events.push(event);
  }
}

export interface RunEmitterOptions {
  /**
   * The seq of the first event. A run split into steps (a durable workflow) builds one emitter per step and
   * starts each where the previous step's `nextSeq` left off, so seqs keep increasing across steps.
   */
  startSeq?: number;
}

/**
 * Emits the append-only RunEvent log for one run (PLAN.md §3.2). Assigns seq and timestamps,
 * validates every event against the schema, and fans out to all sinks.
 */
export class RunEmitter {
  #seq: number;

  constructor(
    readonly runId: string,
    private readonly sinks: RunEventSink[],
    private readonly now: () => Date = () => new Date(),
    options: RunEmitterOptions = {},
  ) {
    this.#seq = options.startSeq ?? 0;
  }

  /** The seq the next event will get: where a following step's emitter should start. */
  get nextSeq(): number {
    return this.#seq;
  }

  async emit(input: RunEventInput): Promise<RunEvent> {
    const event = RunEvent.parse({ ...input, runId: this.runId, seq: this.#seq++, at: this.now().toISOString() });
    await Promise.all(this.sinks.map((s) => s.write(event)));
    return event;
  }

  /** Times a pipeline step and emits step_started / step_completed around it. */
  async step<T>(step: Extract<RunEventInput, { type: "step_started" }>["step"], fn: () => Promise<T>): Promise<T> {
    const started = this.now().getTime();
    await this.emit({ type: "step_started", step });
    const result = await fn();
    await this.emit({ type: "step_completed", step, durationMs: this.now().getTime() - started });
    return result;
  }
}
