/**
 * Why a model call was made: one name per stage that calls a model today. The only list; every caller in
 * packages/brain/src names one (a test checks). Product names only: never a provider or a model.
 */
export const WORK_PURPOSES = [
  /** The chat's router: answer, clarify or check. */
  "route",
  /** Writing a chat answer. */
  "compose",
  /** Writing a chat's free-text general answer (streamed). */
  "chat_general",
  /** Folding a long chat's older turns into its summary. */
  "summarize",
  /** Proposing facts for a matter's fact sheet. */
  "propose_facts",
  /** Proposing a change to the firm's records that the member asked for in chat. */
  "propose_changes",
  /** Suggesting the next prompts under a chat answer. */
  "suggest_next",
  /** Writing the case searches a Research answer is built on. */
  "research_search",
  /** The auditor's reading of whether a case supports a proposition. */
  "support_audit",
  /** The tie-breaker's reading of the same. */
  "support_tiebreak",
  /** Labelling one citing excerpt's treatment of a case. */
  "treatment_classify",
  /** Transcribing a scanned page of a matter's record (OCR). */
  "read_record_page",
  /** Comparing a draft's statements of fact with a matter's own sources. */
  "matter_fact_check",
  /** Writing a first draft of a document from a matter's own sources. */
  "matter_draft",
  /** A call whose caller named no purpose. */
  "unspecified",
] as const;

export type WorkPurpose = (typeof WORK_PURPOSES)[number];

/**
 * Who asked for a model call and why. Every field is optional: brain callers set `purpose`; the app adds the
 * ids it knows (`withCallContext`). Ids only, never text.
 */
export interface CallContext {
  purpose?: WorkPurpose;
  /** The firm (workspace). */
  firmId?: string;
  memberId?: string;
  matterId?: string | null;
  /** The workflow run id of a check. */
  runId?: string;
  conversationId?: string;
  /**
   * A call started before its answer is known to be wanted (the early general answer): its entry waits for this,
   * and is logged `discarded` when it resolves false.
   */
  heldFor?: Promise<boolean>;
}
