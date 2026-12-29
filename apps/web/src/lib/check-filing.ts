/** Filing a check to a matter (F6): the copy and shapes the server action and the dialog share. Browser-safe. */

export const FILE_NOT_FOUND_COPY = "This check or matter wasn't found.";
export const FILE_NOT_YOURS_COPY = "Only the person who ran this check can file it.";
export const FILE_VIEW_ONLY_COPY = "You can view that matter, not work on it, so a check can't be filed to it or moved off it.";
export const FILE_FAILED_COPY = "This check couldn't be filed. Please try again.";

export type FileCheckResult = { ok: true; matter: { id: string; name: string } } | { ok: false; error: string };

/** A matter a check can be filed to, as the dialog's select shows it: "<matter> · <client>". */
export interface FilingTarget {
  id: string;
  name: string;
  /** The matter's client: a chat started on the matter is checked against it (D1). */
  clientId: string;
  clientName: string;
}

/** "Filed to Bellhaven contract dispute": the check's action row, its announcement and History's row. */
export const filedToLine = (name: string) => `Filed to ${name}`;
