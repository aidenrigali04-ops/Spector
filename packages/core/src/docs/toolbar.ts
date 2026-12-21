import type { ShortcutId } from "./shortcuts";

/*
 * The editor's toolbar, in Google Docs' order, as groups between separators. When the window is
 * narrow, the groups that don't fit go under More, last group first, as in Google Docs. Spelling,
 * Comment and the mode menu join with their slices.
 */
export const TOOLBAR_GROUPS = [
  ["undo", "redo", "print", "paint_format"],
  ["zoom"],
  ["style"],
  ["font_family"],
  ["font_size.decrease", "font_size", "font_size.increase"],
  ["bold", "italic", "underline", "text_color", "highlight_color"],
  ["link", "insert_image"],
  ["align", "line_spacing"],
  ["list.checklist", "list.bulleted", "list.numbered", "indent.decrease", "indent.increase"],
  ["clear_formatting"],
] as const satisfies readonly (readonly ShortcutId[])[];

export type ToolbarId = (typeof TOOLBAR_GROUPS)[number][number];

/** Every toolbar control, in order. */
export const TOOLBAR_IDS: readonly ToolbarId[] = TOOLBAR_GROUPS.flat();
