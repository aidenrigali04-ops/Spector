/**
 * The words for answer preferences, remembered items and summarized chats (C6), shared by the server and
 * the screens. Browser-safe.
 */

/** `/remember <text>` in a chat: the reply, and the reply when nothing follows the command. */
export const REMEMBERED_COPY = "Remembered. See or delete it in Settings.";
export const REMEMBER_EMPTY_COPY = "Type what to remember after /remember.";
export const REMEMBER_TOO_LONG_COPY = "Use 500 characters or fewer after /remember.";
/** The item couldn't be saved. */
export const REMEMBER_FAILED_COPY = "Couldn't remember that. Try again.";

/** Settings, section "Answers". */
export const ANSWERS_HEADING = "Answers";
export const ANSWERS_DESCRIPTION = "Saved to your account when you select Save.";
export const ANSWER_LENGTH_LABEL = "Answer length";
export const ANSWER_LENGTH_OPTIONS = { short: "Short", standard: "Standard" } as const;
export const DEFAULT_JURISDICTION_LABEL = "Default jurisdiction";
export const DEFAULT_JURISDICTION_HINT = "Used when a matter doesn't set one.";
export const CITATION_STYLE_LABEL = "Citation style";
export const CITATION_STYLE_OPTIONS = { bluebook: "Bluebook", plain: "Plain" } as const;
export const SAVE_COPY = "Save";
export const JURISDICTION_TOO_LONG = "Use 120 characters or fewer.";
/** The database's cap on a default jurisdiction (`@spector/db`'s `JURISDICTION_MAX`; a test keeps them equal). */
export const JURISDICTION_MAX = 120;
/** The count under the field shows from this length on. */
export const JURISDICTION_COUNT_FROM = 100;
export const jurisdictionCount = (n: number) => `${n} of ${JURISDICTION_MAX} characters`;
export const PREFERENCES_FAILED_COPY = "Your answer settings couldn't be saved. Please try again.";

/** Settings, section "Remembered". */
export const REMEMBERED_HEADING = "Remembered";
export const REMEMBERED_DESCRIPTION = "Saved to your account. Spector uses these in your chats.";
export const REMEMBERED_EMPTY_COPY = "Nothing remembered yet.";
export const ALL_CHATS_COPY = "All chats";
export const thisMatterCopy = (matterName: string) => `This matter: ${matterName}`;
export const DELETE_MEMORY_COPY = "Delete";
export const MEMORY_NOT_FOUND_COPY = "This item wasn't found.";
export const MEMORY_FAILED_COPY = "This item couldn't be deleted. Please try again.";

/** A summarized chat, above the older messages. */
export const SUMMARIZED_NOTICE = "Earlier messages are summarized for Spector.";
export const SHOW_SUMMARY_COPY = "Show summary";
export const HIDE_SUMMARY_COPY = "Hide summary";

/** Announced (screen readers) after a save or a delete on Settings. */
export const PREFERENCES_SAVED_COPY = "Answer settings saved.";
export const MEMORY_DELETED_COPY = "Deleted from Remembered.";
/** Settings couldn't read the member's answer settings or remembered items. */
export const ANSWER_SETTINGS_LOAD_FAILED = "Couldn't load your answer settings.";

/** Where a remembered item applies, as its row shows it. */
export function memoryScope(item: { matterName: string | null }): string {
  return item.matterName === null ? ALL_CHATS_COPY : thisMatterCopy(item.matterName);
}
