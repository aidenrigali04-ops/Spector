import { FACT_KIND_LABELS, FACT_KINDS, FACT_LABEL_WORDS, FACT_LABELS, type FactKind, type FactLabel, type FactProposal } from "@spector/core";

/** The matter fact sheet's words (C5), shared by the server actions and the screens. Browser-safe. */

export { FACT_KIND_LABELS, FACT_KINDS, FACT_LABEL_WORDS, FACT_LABELS, type FactKind, type FactLabel, type FactProposal };

export const FACT_SHEET_HEADING = "Fact sheet";
export const FACT_SHEET_EMPTY_COPY =
  "No facts yet. Spector suggests facts from documents you ask about.";
export const ADD_FACT_COPY = "Add a fact";
export const FACT_FIELD_LABELS = { label: "Label", value: "Value", kind: "Type" } as const;
export const EDIT_FACT_COPY = "Edit";

/** Fact history (D, Slice 4): a fact is corrected, labelled, retired and restored, never deleted. */
/** "Label" is already the fact's name, so what kind of statement it is goes by "Basis". */
export const FACT_LABEL_FIELD = "Basis";
export const FACT_REASON_FIELD = "Reason for the change";
export const CHANGE_LABEL_COPY = "Change basis";
export const RETIRE_FACT_COPY = "Retire";
export const RESTORE_FACT_COPY = "Restore";
export const FACT_HISTORY_COPY = "History";
export const RETIRED_FACTS_HEADING = "Retired facts";
export const RETIRED_FACTS_NOTE =
  "Retired facts are off the fact sheet and out of chat. They are kept so earlier answers still show what they read.";
/** What each label means, under the label picker. */
export const FACT_LABEL_HELP: Record<FactLabel, string> = {
  verified: "An attorney has checked it against its source.",
  client_reported: "What the client said. Not checked against a source.",
  attorney_interpretation: "A lawyer's reading, not a sourced fact.",
  unresolved: "Nobody has decided yet. Answers that use it need review.",
};
/** How one line of a fact's history starts. */
export const FACT_CAUSE_WORDS = {
  created: "Added",
  corrected: "Corrected",
  classified: "Basis changed",
  retired: "Retired",
  restored: "Restored",
  baseline: "On the fact sheet before history was kept",
} as const;
export const FACT_REASON_REQUIRED = "Say why, in a few words.";
export const FACT_REASON_TOO_LONG = "Use 300 characters or fewer.";
export const FACT_CONFLICT_COPY =
  "Someone else changed this fact while you had it open, so nothing was saved. Cancel to see their version, then make your change again if it still applies.";
export const FACT_UNCHANGED_COPY = "Nothing was saved: that is what the fact already says.";
export const FACT_NEEDS_ATTORNEY_COPY = "Only an attorney, an admin or the owner can mark a fact verified.";
export const FACT_NEEDS_SOURCE_COPY =
  "Only a fact that came with its source can be marked verified. This one was typed in or copied from a chat answer. To verify it, add it again from the document it comes from.";

/** Under a matter chat's answer. */
export const PROPOSALS_HEADING = "Add to the fact sheet?";
export const proposalLine = (p: Pick<FactProposal, "label" | "value">) => `${p.label}: ${p.value}`;
export const ADD_PROPOSAL_COPY = "Add";
export const DISMISS_PROPOSAL_COPY = "Dismiss";
export const PROPOSAL_ADDED_COPY = "Added to the fact sheet";

/** Form and action errors. A fact or matter the member can't read and a missing one answer the same. */
export const FACT_LABEL_REQUIRED = "Enter a label.";
export const FACT_LABEL_TOO_LONG = "Use 120 characters or fewer.";
export const FACT_VALUE_REQUIRED = "Enter a value.";
export const FACT_VALUE_TOO_LONG = "Use 1,000 characters or fewer.";
export const FACT_NOT_FOUND_COPY = "This fact or matter wasn't found.";
export const FACT_FAILED_COPY = "The fact sheet couldn't be changed. Please try again.";

/** `note`: added as the member's note, because the text wasn't found word for word in its source. */
export type ApproveFactResult = { ok: true; note?: boolean } | { ok: false; error: string };

/** "Add to client context": a selection added word for word to the open matter's fact sheet. */
export const ADD_TO_CONTEXT_COPY = "Add to client context";
/** The shortcut while text is selected; the button carries it as aria-keyshortcuts. */
export const ADD_TO_CONTEXT_SHORTCUT = "Alt+Shift+A";
export const ADDED_TO_CONTEXT_COPY = "Added to client context";
export const SELECTION_TOO_LONG = "Select 1,000 characters or fewer.";
/** The fact's label: where the text came from. Cut to the fact sheet's 120 characters. */
const cut = (label: string) => (label.length <= 120 ? label : `${label.slice(0, 119).trimEnd()}…`);
/** A selection found word for word in its source: kept as a quote. */
export const fromLabel = (title: string) => cut(`From ${title.trim()}`);
/** A selection not found in its source: kept as the member's note, never as a quote. */
export const noteLabel = (title: string) => cut(`Note on ${title.trim()}`);
export const ADDED_AS_NOTE_COPY =
  "Added to client context as your note: it wasn't found word for word in its source";
