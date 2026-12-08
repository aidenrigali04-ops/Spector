import type { CheckSource } from "./start-check";

/**
 * The document each check started in this page's life came from, by run id: for Retry, and for the
 * Document tab after the check moves to its own address. Module memory only, never storage: a brief may
 * be privileged, so a refresh forgets it.
 */
const sources = new Map<string, CheckSource>();

export function rememberSource(runId: string, source: CheckSource): void {
  sources.set(runId, source);
}

export function recallSource(runId: string): CheckSource | undefined {
  return sources.get(runId);
}
