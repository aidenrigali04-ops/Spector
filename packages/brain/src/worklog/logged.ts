import { listedPriceForModel } from "../profiles";
import { BrainError, type StructuredModel, type StructuredRequest, type StructuredResult } from "../providers/types";
import { watchSettlements, type SettledSpend } from "../spend/meter";
import type { WorkLogEntry, WorkLogSink, WorkOutcome } from "./entry";
import type { CallContext } from "./purposes";

let warned = false;

/** Tests only: lets the once-per-process warning fire again. */
export function resetWorkLogWarning(): void {
  warned = false;
}

function warnOnce(runId: string | null): void {
  if (warned) return;
  warned = true;
  // No detail from the error: it could hold ids or text. The run id only.
  console.error("Writing the AI work log failed; calls go on unlogged.", runId ? { runId } : {});
}

const outcomeOf = (err: unknown): WorkOutcome => (err instanceof BrainError ? err.code : "error");

export interface LoggedModel extends StructuredModel {
  /** Waits for every entry handed to the sink so far (never throws). */
  flush(): Promise<void>;
}

/**
 * `inner`, with one work-log entry per call: timed, its outcome, tokens and the cost the spend ledger settled
 * (`watchSettlements`; 0 when no live call was made, as in fixture mode). The sink is never awaited and its
 * failures never reach the caller: the result or error is exactly `inner`'s.
 */
export function loggedModel(inner: StructuredModel, sink: WorkLogSink, now: () => Date = () => new Date()): LoggedModel {
  const pending = new Set<Promise<void>>();

  const write = (entry: WorkLogEntry) => {
    let p: Promise<void>;
    try {
      p = Promise.resolve(sink.record(entry)).catch(() => warnOnce(entry.runId));
    } catch {
      warnOnce(entry.runId);
      return;
    }
    pending.add(p);
    void p.finally(() => pending.delete(p));
  };

  return {
    async generate<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
      const started = now();
      const settled: SettledSpend[] = [];
      const entry = (outcome: WorkOutcome, result?: StructuredResult<T>): WorkLogEntry => {
        const c: CallContext = req.context ?? {};
        const sum = (k: "usd" | "inputTokens" | "outputTokens" | "cacheReadTokens") => settled.reduce((n, s) => n + s[k], 0);
        return {
          at: started.toISOString(),
          purpose: c.purpose ?? "unspecified",
          firmId: c.firmId ?? null,
          memberId: c.memberId ?? null,
          matterId: c.matterId ?? null,
          runId: c.runId ?? null,
          conversationId: c.conversationId ?? null,
          tier: settled.at(-1)?.key ?? listedPriceForModel(req.binding.model)?.ledgerKey ?? null,
          inputTokens: settled.length ? sum("inputTokens") : (result?.usage.inputTokens ?? 0),
          outputTokens: settled.length ? sum("outputTokens") : (result?.usage.outputTokens ?? 0),
          cacheReadTokens: settled.length ? sum("cacheReadTokens") : (result?.usage.cacheReadTokens ?? 0),
          costUsd: sum("usd"),
          durationMs: Math.max(0, now().getTime() - started.getTime()),
          servedByFallback: result?.servedByFallback ?? false,
          outcome,
        };
      };
      let result: StructuredResult<T>;
      try {
        result = await watchSettlements((s) => settled.push(s), () => inner.generate(req));
      } catch (err) {
        write(entry(outcomeOf(err)));
        throw err;
      }
      write(entry("ok", result));
      return result;
    },
    async flush() {
      while (pending.size) await Promise.all([...pending]);
    },
  };
}

/** `model` with the app's ids added to every request's context (the caller's purpose is kept). */
export function withCallContext(model: StructuredModel, ids: Omit<CallContext, "purpose">): StructuredModel {
  return { generate: (req) => model.generate({ ...req, context: { ...req.context, ...ids } }) };
}
