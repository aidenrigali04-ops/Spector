import { z } from "zod";
import { Badge } from "./badge";
import { CheckKind, CheckOutcome } from "./checks";
import { AuthorityKind } from "./legal";
import { RunMode } from "./modes";
import { TreatmentStatus } from "./treatment";

/**
 * RunEvents: the typed, append-only log every Brain run emits (PLAN.md §3.2).
 * One log feeds four things: the live verification panel, the replayable audit trail,
 * the AI-use certification, and eval data. Never put provider model names in payloads.
 */
const base = {
  runId: z.string().min(1),
  /** Monotonic per run, starting at 0. */
  seq: z.number().int().nonnegative(),
  /** ISO-8601 timestamp. */
  at: z.string(),
};

export const PipelineStep = z.enum([
  "read_document",
  "find_citations",
  "look_up",
  "route",
  "premise_check",
  "plan",
  "research",
  "compose",
  "verify",
  "opposing_counsel",
  "calibrate",
]);
export type PipelineStep = z.infer<typeof PipelineStep>;

export const RunEvent = z.discriminatedUnion("type", [
  z.object({
    ...base,
    type: z.literal("run_started"),
    task: z.string(),
    /**
     * The profile the server ran. Server-side only: the stream to the browser drops it and sends `mode`.
     * Optional so the browser-bound event parses without it; recorded runs that carry it still parse.
     */
    spectorModel: z.string().optional(),
    /** The depth the user chose. Optional so runs recorded before modes existed still parse. */
    mode: RunMode.optional(),
    /** Name of the uploaded document, when the run checks one. */
    documentName: z.string().optional(),
    /** How many citations this run will check before marking the rest unchecked. */
    citationLimit: z.number().int().positive().optional(),
  }),
  z.object({ ...base, type: z.literal("step_started"), step: PipelineStep }),
  z.object({ ...base, type: z.literal("step_completed"), step: PipelineStep, durationMs: z.number().nonnegative() }),
  z.object({
    ...base,
    type: z.literal("citation_extracted"),
    citationId: z.string(),
    rawText: z.string(),
    /** What the document cites this authority for. */
    proposition: z.string().optional(),
    /** Text the document quotes from this authority. */
    quotedText: z.string().optional(),
    pinCite: z.string().optional(),
    authorityKind: AuthorityKind.optional(),
  }),
  z.object({
    ...base,
    type: z.literal("source_opened"),
    citationId: z.string().optional(),
    sourceId: z.string(),
    sourceLabel: z.string(),
  }),
  z.object({
    ...base,
    type: z.literal("passage_matched"),
    citationId: z.string(),
    passageId: z.string(),
    page: z.number().int().optional(),
  }),
  z.object({
    ...base,
    type: z.literal("check_completed"),
    citationId: z.string(),
    kind: CheckKind,
    outcome: CheckOutcome,
    reason: z.string(),
    /** Source text the check compared against (shown in the panel and the report). */
    evidenceText: z.string().optional(),
    /** The text as the document quoted it, for quote checks. */
    quotedText: z.string().optional(),
    /** Treatment checks: the structured status (line, passages with links, sources, limits). */
    treatment: TreatmentStatus.optional(),
  }),
  z.object({ ...base, type: z.literal("badge_assigned"), citationId: z.string(), badge: Badge }),
  z.object({ ...base, type: z.literal("claim_repaired"), claimId: z.string(), attempt: z.number().int().positive() }),
  z.object({ ...base, type: z.literal("claim_removed"), claimId: z.string(), reason: z.string() }),
  z.object({ ...base, type: z.literal("run_completed"), durationMs: z.number().nonnegative() }),
  z.object({ ...base, type: z.literal("run_failed"), error: z.string() }),
  /**
   * The run is waiting for a source's request limit to clear before it can finish some citations. `until` is
   * when it asks again (ISO-8601); `citations` is how many are still waiting on it.
   */
  z.object({ ...base, type: z.literal("source_waiting"), until: z.string(), citations: z.number().int().positive() }),
  /** The user stopped the run. The step in flight finishes; nothing after it runs. */
  z.object({ ...base, type: z.literal("run_stopped") }),
]);
export type RunEvent = z.infer<typeof RunEvent>;
export type RunEventType = RunEvent["type"];

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
/** What callers pass to an emitter; runId/seq/at are filled in by the emitter. */
export type RunEventInput = DistributiveOmit<RunEvent, "runId" | "seq" | "at">;

/** The events that end a run: nothing comes after them. */
export function isTerminalEvent(e: RunEvent): boolean {
  return e.type === "run_completed" || e.type === "run_failed" || e.type === "run_stopped";
}
