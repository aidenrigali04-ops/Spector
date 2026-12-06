/** The elements focus can land on after a check starts, in order of preference. */
export const START_FOCUS_IDS = ["live-panel-title", "document-card"] as const;

/**
 * Moves keyboard focus to the first of `ids` that exists, so it is never left on `<body>` when the control
 * that had it goes away (the pill is reset once a check starts). Returns the id focused, or null.
 */
export function focusFirst(
  doc: Pick<Document, "getElementById">,
  ids: readonly string[] = START_FOCUS_IDS,
): string | null {
  for (const id of ids) {
    const el = doc.getElementById(id);
    if (el) {
      el.focus();
      return id;
    }
  }
  return null;
}
