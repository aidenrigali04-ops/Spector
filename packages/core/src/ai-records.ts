/*
 * The firm's records as an AI feature reads them (docs/phases/ai-slices.md): each with what it is, whose it is and
 * where it opens, so that what's said of it links to it. They're read on the server as the person asking.
 */

export const AI_RECORD_KINDS = ["client", "contacts", "matter", "fact", "agreement", "offer", "invoice", "unbilled", "event", "task", "note", "meeting", "page", "document", "waiting", "promise", "update", "comment"] as const;
export type AiRecordKind = (typeof AI_RECORD_KINDS)[number];

/** Where something said comes from, when it's one of the firm's records. */
export interface RecordLink {
  kind: AiRecordKind;
  /** What it's called: an agreement's title, "Invoice 2026-0004". */
  title: string;
  /** The client or matter it's filed to: "Matter 2026-0001 Bellhaven contract dispute". */
  of: string;
  href: string;
  /** What to know before it's relied on, said beside the link: a fact is only "Client-reported", a page "Needs review". */
  mark?: string;
}

export interface AiRecord extends RecordLink {
  /** What it says, as the model reads it. */
  text: string;
  /**
   * When it happened, or last changed: a moment, or a day (2026-12-15). Left out where that isn't known: a client, an
   * event to come, an invoice (it may have been paid since it was issued). For the server's own checks, never in a link.
   */
  at?: string;
  /**
   * Whose it is, by id: a matter's, or a client's own with no matter. For a feature that reads several clients at once and
   * holds each thing said to one of them. For the server's own checks, never in a link or a prompt.
   */
  filed?: { clientId: string; matterId: string | null };
}
