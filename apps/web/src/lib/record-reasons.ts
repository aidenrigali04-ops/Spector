/*
 * Why a record or a page wasn't read, as it's stored beside it and shown. They're in one place because two things are
 * decided by them: whether trying a record again can help, and which pages were left unread for the client's choice.
 * So a stored one has to be known for good: when these words change, the ones they replace stay on the list.
 */

/** A scanned page whose client had said no to AI use, when it was that page's turn. */
export const DECLINED_PAGE = "This client declined AI use, so Spector didn't read this page's image.";

export const COULD_NOT_READ = "Spector couldn't finish reading this record.";
export const COULD_NOT_START = "Spector couldn't start reading this record.";
export const SPENDING_LIMIT = "Spector reached its AI spending limit before it finished reading this record.";
/** A second reading that couldn't read what was left of a record whose other pages can be used. */
export const PAGES_LEFT = "Spector couldn't read the pages that were left.";

/** What passed, and may not come back. Any other reason is about the file itself, which no second reading changes. */
const PASSING: ReadonlySet<string> = new Set([
  COULD_NOT_READ,
  COULD_NOT_START,
  SPENDING_LIMIT,
  // Said by the brain's `publicErrorMessage`.
  "Spector is not fully configured yet.",
  // Stored before December 30, 2026.
  "Spector couldn't read this record. Remove it and add it again.",
  "Spector couldn't start reading this record. Remove it and add it again.",
  "Spector hit a problem generating this answer. Please try again.",
  "This run stopped because Spector reached its spending limit. Nothing more was checked.",
]);

/** Whether reading a record that failed for this reason again can end any other way. */
export const canReadAgain = (failure: string | null): boolean => failure !== null && PASSING.has(failure);
