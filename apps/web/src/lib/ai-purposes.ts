/** What each model call was for, in words: the AI work log and the Defense Report read them from here. */
const PURPOSES: Record<string, string> = {
  route: "Reading the question",
  compose: "Writing an answer",
  chat_general: "Chat",
  summarize: "Summary",
  propose_facts: "Suggesting matter facts",
  suggest_next: "Suggesting next prompts",
  research_search: "Searching case law",
  support_audit: "Checking support",
  support_tiebreak: "Second look at support",
  treatment_classify: "Checking later treatment",
  docs_ask: "Answering from a document",
  docs_summarize: "Summarizing a document",
  docs_rewrite: "Rewriting part of a document",
  docs_write: "Writing in a document",
  docs_outline: "Planning a document",
  docs_section: "Drafting a section of a document",
  docs_proofread: "Proofreading a document",
  messages_ask: "Answering from a conversation",
  messages_thread: "Summing up a thread",
  messages_catch_up: "Catching up on messages",
  messages_search: "Answering from a messages search",
  messages_tasks: "Finding action items in messages",
  meetings_ask: "Answering from a meeting's notes",
  meetings_summarize: "Summing up a meeting's notes",
  meetings_tasks: "Finding tasks in a meeting's notes",
  meetings_recap: "Drafting a meeting's recap",
  clients_brief: "Writing a client or matter brief",
  docs_terms: "Listing a document's defined terms",
  docs_dates: "Listing a document's dates",
  docs_changes: "Saying what changed in a document",
  docs_records: "Checking a document against the records",
  unspecified: "Other",
};

/** A purpose not listed shows its name in words. */
export const purposeLabel = (name: string): string =>
  PURPOSES[name] ?? name.replaceAll("_", " ").replace(/^\w/, (c) => c.toUpperCase());
