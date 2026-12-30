import "server-only";
import { chatLiveConfigured, fixtureModeEnabled } from "./checks-server";
import { localDbOn } from "./local-db";

type Env = Record<string, string | undefined>;

/**
 * The AI features inside the products, each with its own switch (docs/phases/ai-slices.md). The names are what
 * SPECTOR_AI_FEATURES lists, separated by commas.
 */
export const AI_FEATURES = [
  /** Docs: a question about the open document, and its summary. */
  "docs-read",
  /** Docs: what's selected in a document rewritten, to put in as a suggestion. */
  "docs-rewrite",
  /** Docs: new text written at the cursor, to put in as a suggestion (Help me write). */
  "docs-write",
  /** Docs: a whole document from an outline the person edits, section by section (Draft with AI). */
  "docs-draft",
  /** Docs: Proofread, which lists a document's slips to fix. */
  "docs-proofread",
  /** Docs: a document translated into a new one, from Tools > Translate document. */
  "docs-translate",
  /** Docs: a task, an event, a time entry, a message or an agreement from a document, on cards to confirm, in Ask Spector's panel ("docs-read"). */
  "docs-hand-on",
  /** Docs: questions about a document's comments in Ask Spector's panel ("docs-read"), a reply drafted, and the change a comment asks for ("docs-rewrite"). */
  "docs-comments",
  /** Messages: a question about the open conversation, and a thread's summary. */
  "messages-read",
  /** Messages: what's new since someone was last there, in one channel or all of them. */
  "messages-catch-up",
  /** Messages: an answer from the messages a search found. */
  "messages-search",
  /** Messages: what's still to be done in a conversation, to make tasks of. */
  "messages-tasks",
  /** Meetings: a question on a meeting's page, and a summary of its typed notes. */
  "meetings-read",
  /** Meetings: what the notes leave to be done, to make tasks of. */
  "meetings-tasks",
  /** Meetings: a draft of the recap for the meeting's client. */
  "meetings-recap",
  /** Clients: the brief at the top of a client's or a matter's page. */
  "clients-brief",
  /** Docs: a document's defined terms, its dates, and what changed since a version, in Ask Spector's panel ("docs-read"). */
  "docs-findings",
  /** Docs: a document's blanks filled in from the firm's records, each beside where it's from (Smart fill). */
  "docs-fill",
  /** Agreements: what's selected in a draft reworded, to use or not. */
  "agreements-reword",
  /** Agreements: a clause for a draft, the library's own word for word where it has one, to use or not. */
  "agreements-write",
  /** Agreements: a draft's spelling, grammar and slips, each to fix or leave. */
  "agreements-proofread",
  /** Agreements: a draft's loose ends, each with a change to make or leave: terms, values and references, and what its template has. */
  "agreements-improve",
  /** Agreements: a draft's blanks filled in from its client's records, each beside where it's from. */
  "agreements-fill",
  /** Agreements: a whole one from a lawyer's own words, from the closest template, with what it lacks to add one at a time. */
  "agreements-draft",
  /** Review Tables: a document's answers to a table's questions, each beside its passage, to accept or dismiss (Fill with Spector). */
  "tables-fill",
  /** Invoicing: a draft beside the billing terms of the agreement the client signed. */
  "invoices-prebill",
  /** Invoicing: descriptions for a person's time, from what they did that day. */
  "invoices-time",
  /** Invoicing: better words for a draft's time lines, each to use or leave, and what its bill shouldn't say. */
  "invoices-narratives",
  /** Clients: rough notes of a call or a meeting, written out as it's logged, with tasks and changes to accept. */
  "clients-log",
  /** Clients: a draft of the email that follows a call, a meeting or a note, for a person to change and send themselves. */
  "clients-follow-up",
  /** Clients: what to do next on a stalled matter, with the reason, to make a task of. */
  "clients-next-step",
  /** Clients: a pasted signature, letterhead or engagement letter, read into Create client, Create person and Import. */
  "clients-paste",
  /** Clients: what a list should show, said in its search box, as the list's own filters. */
  "clients-filters",
  /** Clients: Look for more on the Data quality page, which proposes duplicates, names and roles to accept one by one. */
  "clients-cleanup",
  /** Calendar: an event typed in words in quick create, read into the form for the person to check and save. */
  "calendar-create",
  /** Calendar: the prep brief of a hearing or a meeting, on its card: what's at stake, what's open and what to bring, each from a record. */
  "calendar-prep",
  /** Calendar: What needs preparing in My week, which says what's still open before the hearings and meetings ahead, each from a record. */
  "calendar-week",
  /** Calendar: the dates in one of a matter's documents, sorted into what moves and what's new, for a person to put in an amended order. */
  "calendar-dates",
] as const;
export type AiFeature = (typeof AI_FEATURES)[number];

/** Whether features answer from recordings here: development on the local firm database, in fixture mode. */
export const aiRecorded = (env: Env): boolean => localDbOn(env) && fixtureModeEnabled(env);

/**
 * Whether a feature is on: always on a local copy, from recordings; on a deployment, only when SPECTOR_AI_FEATURES
 * names it and live answers are configured as the chat's are (the hosted database and its spend ledger with a cap).
 * Off, its buttons aren't drawn and its route answers 404.
 */
export function aiFeatureOn(env: Env, feature: AiFeature): boolean {
  if (localDbOn(env)) return aiRecorded(env);
  const named = (env.SPECTOR_AI_FEATURES ?? "").split(",").some((name) => name.trim() === feature);
  return named && chatLiveConfigured(env);
}
