import type { RunEvent } from "@spector/core";

/**
 * Adds `incoming` events to a run's log: one event per seq (the copy already held wins), in seq order.
 * Batches may arrive out of order, repeat after a reconnect or a refresh, or skip a seq (a failed write);
 * a gap is never waited on. Returns `existing` itself when nothing new arrived.
 */
export function mergeEvents(existing: readonly RunEvent[], incoming: readonly RunEvent[]): RunEvent[] {
  const seen = new Set(existing.map((e) => e.seq));
  const added: RunEvent[] = [];
  for (const e of incoming) {
    if (seen.has(e.seq)) continue;
    seen.add(e.seq);
    added.push(e);
  }
  if (added.length === 0) return existing as RunEvent[];
  return [...existing, ...added].sort((a, b) => a.seq - b.seq);
}
