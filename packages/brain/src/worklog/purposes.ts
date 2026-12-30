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
  /** Answering a question about the document open in Docs, from its own text. */
  "docs_ask",
  /** Summarizing the document open in Docs. */
  "docs_summarize",
  /** Rewriting what's selected in a document, for the person to put in as a suggestion. */
  "docs_rewrite",
  /** New text for a place in a document, for the person to put in as a suggestion. */
  "docs_write",
  /** Planning a document's sections, for the person to change before anything is written. */
  "docs_outline",
  /** Writing one section of a document from its plan. */
  "docs_section",
  /** Finding a document's slips: spelling, grammar, a word missing. */
  "docs_proofread",
  /** Translating a document into a new one, a part at a time. */
  "docs_translate",
  /** Finding what of a document is to be a task, an event, a time entry, a message or an agreement, as it was asked. */
  "docs_hand_on",
  /** Docs: a reply to a comment, drafted for the person to post. */
  "docs_comment_reply",
  /** Answering a question about a conversation in Messages, from what was said in it. */
  "messages_ask",
  /** Summing up a thread in Messages. */
  "messages_thread",
  /** What's new to someone in their conversations in Messages. */
  "messages_catch_up",
  /** Answering what was typed in Messages' search, from the messages it found. */
  "messages_search",
  /** Finding what someone still has to do in a conversation in Messages. */
  "messages_tasks",
  /** Answering a question on a meeting's page, from its typed notes and the firm's records. */
  "meetings_ask",
  /** Summing up a meeting's typed notes. */
  "meetings_summarize",
  /** Finding what a meeting's notes leave to be done, for a person to make tasks of. */
  "meetings_tasks",
  /** Drafting the recap a meeting's client reads, for a person to edit and send. */
  "meetings_recap",
  /** The Spector brief on a client's or a matter's page: what's next, what's waiting, what changed. */
  "clients_brief",
  /** Listing the terms an open document defines, and the ones it uses without defining. */
  "docs_terms",
  /** Listing the dates and deadlines in an open document. */
  "docs_dates",
  /** Saying what changed in an open document since an earlier version. */
  "docs_changes",
  /** Checking an open document's amounts, dates, times and names against the firm's records. */
  "docs_records",
  /** Finding what the firm's records have for the blanks of a document (Smart fill). */
  "docs_fill",
  /** Rewording what's selected in a draft agreement, for the lawyer to use or not. */
  "agreements_reword",
  /** Finding the firm's clause for a draft agreement, or writing one, for the lawyer to use or not. */
  "agreements_write",
  /** Proofreading a draft agreement. */
  "agreements_proofread",
  /** Finding what to put right in a draft agreement before it goes out. */
  "agreements_improve",
  /** Filling in a draft agreement's blanks from its client's records. */
  "agreements_fill",
  /** Finding the closest template for an agreement, and what was asked for that it lacks. */
  "agreements_draft",
  /** Finding a signed agreement's billing terms, to compare a draft invoice with. */
  "invoices_prebill",
  /** Writing what a person did on a matter in a day, for their time entries. */
  "invoices_time",
  /** Reading the descriptions of a draft invoice's time lines, for better words and what a bill shouldn't say. */
  "invoices_narratives",
  /** Rough notes of a call or a meeting, written out as it's logged, with what they leave to be done and what has changed. */
  "clients_log",
  /** Drafting the email that follows a call, a meeting or a note, for a person to change and send themselves. */
  "clients_follow_up",
  /** What to do next on a matter that has sat in its stage too long, with the reason. */
  "clients_next_step",
  /** Something pasted (a signature, a letterhead, an engagement letter), read for the client or the people it's about. */
  "clients_paste",
  /** Turning what someone typed into the filters of a list of clients, people or matters. */
  "clients_filters",
  /** Judging which of the firm's clients and people may be the same one, written two ways, or missing a role. */
  "clients_cleanup",
  /** One line typed in Calendar, split into the parts of an event for the person to check and save. */
  "calendar_create",
  /** Finding a document's answers to a review table's questions, each with its passage, for a person to accept or not. */
  "review_tables_fill",
  /** What's at stake, still open and to be had in hand at a hearing or a meeting, from its matter's records. */
  "calendar_prep",
  /** What's still open before the hearings and meetings of someone's week, from the records of each one's own client and matter. */
  "calendar_week",
  /** What each date in a scheduling order or a letter is for, against what's on its matter's calendar. */
  "calendar_dates",
  /** A call whose caller named no purpose. */
  "unspecified",
] as const;

export type WorkPurpose = (typeof WORK_PURPOSES)[number];

/**
 * How an AI feature inside a product names a purpose: its product, then what it does, in up to three words. The database
 * takes any name of this shape (supabase/migrations/20261228001028_product_ai_purposes.sql), so adding one here is enough.
 */
export const PRODUCT_PURPOSE = /^(docs|clients|meetings|messages|calendar|agreements|review_tables|invoices)(_[a-z]{2,12}){1,3}$/;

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
