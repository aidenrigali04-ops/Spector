/**
 * The browser's side of `DELETE /api/checks/<id>`: what the server answered, in words for the dialog.
 * Browser-safe and free of React, so it can be tested.
 */

export const DELETE_TITLE = "Delete this check?";
export const DELETE_DESCRIPTION = "The brief's text and its results are removed from this computer. This can't be undone.";
export const DELETE_LABEL = "Delete";
export const DELETE_CANCEL_LABEL = "Cancel";
export const DELETE_RUNNING_COPY = "This check is still running. Stop it first.";
export const DELETE_UNAVAILABLE_COPY = "Spector couldn't delete this check right now. Please try again.";

export type DeleteResult = { kind: "deleted" } | { kind: "failed"; message: string; retry: boolean };

type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

/**
 * 204 deleted. 404 means it is already gone (or isn't this person's), which is what they asked for, so it
 * counts as deleted. 409 means it is still running: stop it first, and Try again can't help. Anything else,
 * including no connection, leaves the check in place and may be tried again.
 */
export async function deleteCheckRequest(
  id: string,
  { fetch: fetchImpl = (url, init) => fetch(url, init) }: { fetch?: FetchLike } = {},
): Promise<DeleteResult> {
  try {
    const res = await fetchImpl(`/api/checks/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (res.status === 204 || res.status === 404) return { kind: "deleted" };
    if (res.status === 409) return { kind: "failed", message: DELETE_RUNNING_COPY, retry: false };
  } catch {
    // Said below, like any other answer that isn't a delete.
  }
  return { kind: "failed", message: DELETE_UNAVAILABLE_COPY, retry: true };
}
