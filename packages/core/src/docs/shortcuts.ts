/*
 * The document editor's commands and their keys, as Google Docs has them on a Mac (⌘), with Ctrl on
 * other systems. One table feeds the toolbar's tooltips, the menus, the shortcut list and the
 * editor's key handler, so they never disagree. A command without keys (the font, the zoom, File >
 * Rename, each special character) is here too: the table is the one list of what the editor can do
 * and what each thing is called. Some keys are the browser's own (⌘C, ⌘V, ⌘A): the table names them
 * for the menus and the shortcut list, and the editor leaves them to the browser (commands.ts).
 */

import { fold } from "../crm/search";

export type Platform = "mac" | "other";

/** How the keys are written: "⌘⇧7" on a Mac, "Ctrl+Shift+7" elsewhere. */
export interface ShortcutKeys {
  mac: string;
  other: string;
}

/** The shortcut list's groups, in Google Docs' order. */
export const SHORTCUT_GROUPS = [
  "Common actions",
  "Text formatting",
  "Paragraph formatting",
  "View",
] as const;

export type ShortcutGroup = (typeof SHORTCUT_GROUPS)[number];

export interface Shortcut {
  id: string;
  /** What the command is called, in a tooltip, a menu and the shortcut list. */
  label: string;
  /** Null for a command with no keys (the font, the zoom). */
  keys: ShortcutKeys | null;
  /** Other keys that do the same, which nothing names: people press them from habit. */
  also?: Partial<ShortcutKeys>;
  /** Where the shortcut list shows it. */
  group: ShortcutGroup;
  /**
   * Another command whose keys this one shows in a menu, because it does the same: Apply "Heading 1"
   * shows ⌘⌥1. The keys stay the other command's, so a press and the shortcut list name it once.
   */
  showsKeysOf?: string;
}

const k = (mac: string, other: string): ShortcutKeys => ({ mac, other });

const TABLE = [
  // Common actions, keyed ones in Google Docs' order; then what the File, Edit and Insert menus do
  // without keys.
  { id: "copy", label: "Copy", keys: k("⌘C", "Ctrl+C"), group: "Common actions" },
  { id: "cut", label: "Cut", keys: k("⌘X", "Ctrl+X"), group: "Common actions" },
  { id: "paste", label: "Paste", keys: k("⌘V", "Ctrl+V"), group: "Common actions" },
  {
    id: "paste_plain",
    label: "Paste without formatting",
    keys: k("⌘⇧V", "Ctrl+Shift+V"),
    group: "Common actions",
  },
  { id: "select_all", label: "Select all", keys: k("⌘A", "Ctrl+A"), group: "Common actions" },
  { id: "undo", label: "Undo", keys: k("⌘Z", "Ctrl+Z"), group: "Common actions" },
  // On Windows and Linux both redo, in browsers and in Google Docs.
  { id: "redo", label: "Redo", keys: k("⌘⇧Z", "Ctrl+Y"), also: { other: "Ctrl+Shift+Z" }, group: "Common actions" },
  { id: "link", label: "Insert link", keys: k("⌘K", "Ctrl+K"), group: "Common actions" },
  { id: "open_link", label: "Open link", keys: k("⌥Enter", "Alt+Enter"), group: "Common actions" },
  {
    id: "shortcuts",
    label: "Keyboard shortcuts",
    keys: k("⌘/", "Ctrl+/"),
    group: "Common actions",
  },
  // Every change is saved as it's typed: this saves at once.
  { id: "save", label: "Save", keys: k("⌘S", "Ctrl+S"), group: "Common actions" },
  { id: "print", label: "Print", keys: k("⌘P", "Ctrl+P"), group: "Common actions" },
  { id: "open", label: "Open", keys: k("⌘O", "Ctrl+O"), group: "Common actions" },
  { id: "find", label: "Find", keys: k("⌘F", "Ctrl+F"), group: "Common actions" },
  { id: "replace", label: "Find and replace", keys: k("⌘⇧H", "Ctrl+H"), group: "Common actions" },
  { id: "find_next", label: "Find again", keys: k("⌘G", "Ctrl+G"), group: "Common actions" },
  {
    id: "find_previous",
    label: "Find previous",
    keys: k("⌘⇧G", "Ctrl+Shift+G"),
    group: "Common actions",
  },
  {
    id: "page_break",
    label: "Page break",
    keys: k("⌘Enter", "Ctrl+Enter"),
    group: "Common actions",
  },
  {
    id: "menu_search",
    label: "Search the menus",
    keys: k("⌥/", "Alt+/"),
    group: "Common actions",
  },
  {
    id: "word_count",
    label: "Word count",
    keys: k("⌘⇧C", "Ctrl+Shift+C"),
    group: "Common actions",
  },
  {
    id: "spell_check",
    label: "Spell check",
    keys: k("⌘⌥X", "Ctrl+Alt+X"),
    group: "Common actions",
  },
  {
    id: "show_spelling",
    label: "Show spelling suggestions",
    keys: null,
    group: "Common actions",
  },
  // Spelling, grammar and slips, found by Spector and fixed one at a time or together (Slice 8, Task 43).
  { id: "proofread", label: "Proofread with AI", keys: null, group: "Common actions" },
  { id: "fill_blanks", label: "Fill in the blanks with AI", keys: null, group: "Common actions" },
  { id: "translate_document", label: "Translate document", keys: null, group: "Common actions" },
  { id: "firm_dictionary", label: "Firm dictionary", keys: null, group: "Common actions" },
  { id: "new_document", label: "New document", keys: null, group: "Common actions" },
  { id: "make_copy", label: "Make a copy", keys: null, group: "Common actions" },
  // Templates (Slice 6): File > Save as template, and Insert > Merge field.
  { id: "save_as_template", label: "Save as template", keys: null, group: "Common actions" },
  { id: "merge_field", label: "Merge field", keys: null, group: "Common actions" },
  // New text at the caret, asked for in the person's own words (Slice 8): Insert > Help me write, and by a blank line.
  { id: "help_me_write", label: "Help me write", keys: null, group: "Common actions" },
  // A whole document from a request (Slice 8, Task 40): Insert > Draft with AI, and from the Docs home.
  { id: "draft_with_ai", label: "Draft with AI", keys: null, group: "Common actions" },
  // The clause library shared with Agreements (Slice 6b): Insert > Clause, and Insert > Save as clause.
  { id: "clause", label: "Clause", keys: null, group: "Common actions" },
  { id: "save_clause", label: "Save as clause", keys: null, group: "Common actions" },
  { id: "share", label: "Share", keys: null, group: "Common actions" },
  { id: "rename", label: "Rename", keys: null, group: "Common actions" },
  { id: "move", label: "Move", keys: null, group: "Common actions" },
  { id: "trash", label: "Move to trash", keys: null, group: "Common actions" },
  { id: "delete", label: "Delete", keys: null, group: "Common actions" },
  { id: "paint_format", label: "Paint format", keys: null, group: "Common actions" },
  { id: "page_setup", label: "Page setup", keys: null, group: "Common actions" },
  // File > Download (Slice 7), from the document's last save.
  { id: "download", label: "Download", keys: null, group: "Common actions" },
  { id: "download.docx", label: "Microsoft Word (.docx)", keys: null, group: "Common actions" },
  { id: "download.pdf", label: "PDF document (.pdf)", keys: null, group: "Common actions" },
  // File > Version history (Slice 5).
  { id: "name_version", label: "Name current version", keys: null, group: "Common actions" },
  {
    id: "version_history",
    label: "See version history",
    keys: k("⌘⌥⇧H", "Ctrl+Alt+Shift+H"),
    group: "Common actions",
  },
  { id: "table", label: "Table", keys: null, group: "Common actions" },
  { id: "horizontal_line", label: "Horizontal line", keys: null, group: "Common actions" },
  { id: "footnote", label: "Footnote", keys: k("⌘⌥F", "Ctrl+Alt+F"), group: "Common actions" },
  // Insert > Image, and Format > Image for the selected one.
  { id: "image", label: "Image", keys: null, group: "Common actions" },
  { id: "image.upload", label: "Upload from computer", keys: null, group: "Common actions" },
  { id: "image.alt_text", label: "Alt text", keys: k("⌘⌥Y", "Ctrl+Alt+Y"), group: "Common actions" },
  { id: "image.size", label: "Size", keys: null, group: "Common actions" },
  { id: "image.original_size", label: "Original size", keys: null, group: "Common actions" },
  // Comments (Slice 4): Insert > Comment, and the comment list.
  { id: "comment", label: "Comment", keys: k("⌘⌥M", "Ctrl+Alt+M"), group: "Common actions" },
  {
    id: "comment_history",
    label: "Open comment history",
    keys: k("⌘⌥⇧A", "Ctrl+Alt+Shift+A"),
    group: "Common actions",
  },
  // Suggesting (Slice 4c): View > Mode, and Tools > Review suggested edits.
  { id: "mode", label: "Mode", keys: null, group: "View" },
  { id: "mode.editing", label: "Editing", keys: k("⌘⌥⇧Z", "Ctrl+Alt+Shift+Z"), group: "View" },
  { id: "mode.suggesting", label: "Suggesting", keys: k("⌘⌥⇧X", "Ctrl+Alt+Shift+X"), group: "View" },
  { id: "mode.viewing", label: "Viewing", keys: k("⌘⌥⇧C", "Ctrl+Alt+Shift+C"), group: "View" },
  { id: "review_suggestions", label: "Review suggested edits", keys: null, group: "Common actions" },
  // The assistant (Slice 8): opens beside the page, and closes. The same keys as on an agreement.
  { id: "ask_spector", label: "Ask Spector", keys: k("⌘J", "Ctrl+J"), group: "Common actions" },
  // On what's selected (Slice 8): Tools > Rewrite, Explain and Ask about this, and the button beside a selection.
  { id: "rewrite.words", label: "In your own words", keys: null, group: "Common actions" },
  { id: "rewrite.protective", label: "More protective", keys: null, group: "Common actions" },
  { id: "rewrite.plainer", label: "Plainer", keys: null, group: "Common actions" },
  { id: "rewrite.shorter", label: "Shorter", keys: null, group: "Common actions" },
  { id: "rewrite.formal", label: "More formal", keys: null, group: "Common actions" },
  { id: "rewrite.tighten", label: "Tighten", keys: null, group: "Common actions" },
  { id: "rewrite.expand", label: "Expand", keys: null, group: "Common actions" },
  { id: "explain_selection", label: "Explain what's selected", keys: null, group: "Common actions" },
  { id: "ask_selection", label: "Ask about what's selected", keys: null, group: "Common actions" },
  // Insert > Headers & footers, and Insert > Page numbers: Google Docs' four placements and Page count.
  { id: "headers_footers", label: "Headers & footers", keys: null, group: "Common actions" },
  { id: "header", label: "Header", keys: null, group: "Common actions" },
  { id: "footer", label: "Footer", keys: null, group: "Common actions" },
  { id: "page_numbers", label: "Page numbers", keys: null, group: "Common actions" },
  {
    id: "page_numbers.top",
    label: "Top right, every page",
    keys: null,
    group: "Common actions",
  },
  {
    id: "page_numbers.top_from_2",
    label: "Top right, from page 2",
    keys: null,
    group: "Common actions",
  },
  {
    id: "page_numbers.bottom",
    label: "Bottom right, every page",
    keys: null,
    group: "Common actions",
  },
  {
    id: "page_numbers.bottom_from_2",
    label: "Bottom right, from page 2",
    keys: null,
    group: "Common actions",
  },
  { id: "page_count", label: "Page count", keys: null, group: "Common actions" },
  { id: "contents", label: "Table of contents", keys: null, group: "Common actions" },
  {
    id: "contents.page_numbers",
    label: "With page numbers",
    keys: null,
    group: "Common actions",
  },
  { id: "contents.links", label: "With blue links", keys: null, group: "Common actions" },
  { id: "insert_date", label: "Date", keys: null, group: "Common actions" },
  { id: "smart_chips", label: "Smart chips", keys: null, group: "Common actions" },
  { id: "special_characters", label: "Special characters", keys: null, group: "Common actions" },
  {
    id: "special_characters.section",
    label: "Section sign",
    keys: null,
    group: "Common actions",
  },
  {
    id: "special_characters.paragraph",
    label: "Paragraph sign",
    keys: null,
    group: "Common actions",
  },
  {
    id: "special_characters.copyright",
    label: "Copyright sign",
    keys: null,
    group: "Common actions",
  },
  {
    id: "special_characters.registered",
    label: "Registered sign",
    keys: null,
    group: "Common actions",
  },
  {
    id: "special_characters.trademark",
    label: "Trademark sign",
    keys: null,
    group: "Common actions",
  },
  { id: "special_characters.em_dash", label: "Em dash", keys: null, group: "Common actions" },
  { id: "special_characters.en_dash", label: "En dash", keys: null, group: "Common actions" },
  {
    id: "special_characters.open_quote",
    label: "Opening quotation mark",
    keys: null,
    group: "Common actions",
  },
  {
    id: "special_characters.close_quote",
    label: "Closing quotation mark",
    keys: null,
    group: "Common actions",
  },

  // Text formatting.
  { id: "bold", label: "Bold", keys: k("⌘B", "Ctrl+B"), group: "Text formatting" },
  { id: "italic", label: "Italic", keys: k("⌘I", "Ctrl+I"), group: "Text formatting" },
  { id: "underline", label: "Underline", keys: k("⌘U", "Ctrl+U"), group: "Text formatting" },
  {
    id: "strikethrough",
    label: "Strikethrough",
    keys: k("⌘⇧X", "Alt+Shift+5"),
    group: "Text formatting",
  },
  { id: "superscript", label: "Superscript", keys: k("⌘.", "Ctrl+."), group: "Text formatting" },
  { id: "subscript", label: "Subscript", keys: k("⌘,", "Ctrl+,"), group: "Text formatting" },
  // Format > Text > Capitalization, each called as it leaves the text.
  { id: "case", label: "Capitalization", keys: null, group: "Text formatting" },
  { id: "case.lower", label: "lowercase", keys: null, group: "Text formatting" },
  { id: "case.upper", label: "UPPERCASE", keys: null, group: "Text formatting" },
  { id: "case.title", label: "Title Case", keys: null, group: "Text formatting" },
  { id: "font_family", label: "Font", keys: null, group: "Text formatting" },
  { id: "font_size", label: "Font size", keys: null, group: "Text formatting" },
  {
    id: "font_size.decrease",
    label: "Decrease font size",
    keys: k("⌘⇧,", "Ctrl+Shift+,"),
    group: "Text formatting",
  },
  {
    id: "font_size.increase",
    label: "Increase font size",
    keys: k("⌘⇧.", "Ctrl+Shift+."),
    group: "Text formatting",
  },
  { id: "text_color", label: "Text color", keys: null, group: "Text formatting" },
  { id: "highlight_color", label: "Highlight color", keys: null, group: "Text formatting" },
  // Paint format by keyboard: copied from here, put on what's selected later, as often as wanted.
  {
    id: "format.copy",
    label: "Copy formatting",
    keys: k("⌘⌥C", "Ctrl+Alt+C"),
    group: "Text formatting",
  },
  {
    id: "format.paste",
    label: "Paste formatting",
    keys: k("⌘⌥V", "Ctrl+Alt+V"),
    group: "Text formatting",
  },
  {
    id: "clear_formatting",
    label: "Clear formatting",
    keys: k("⌘\\", "Ctrl+\\"),
    group: "Text formatting",
  },

  // Paragraph formatting.
  { id: "style", label: "Styles", keys: null, group: "Paragraph formatting" },
  {
    id: "style.normal",
    label: "Normal text",
    keys: k("⌘⌥0", "Ctrl+Alt+0"),
    group: "Paragraph formatting",
  },
  { id: "style.title", label: "Title", keys: null, group: "Paragraph formatting" },
  { id: "style.subtitle", label: "Subtitle", keys: null, group: "Paragraph formatting" },
  {
    id: "style.heading1",
    label: "Heading 1",
    keys: k("⌘⌥1", "Ctrl+Alt+1"),
    group: "Paragraph formatting",
  },
  {
    id: "style.heading2",
    label: "Heading 2",
    keys: k("⌘⌥2", "Ctrl+Alt+2"),
    group: "Paragraph formatting",
  },
  {
    id: "style.heading3",
    label: "Heading 3",
    keys: k("⌘⌥3", "Ctrl+Alt+3"),
    group: "Paragraph formatting",
  },
  // Format > Paragraph styles > each style: Apply it, or Update it to match the selected text.
  {
    id: "style_apply.normal",
    label: 'Apply "Normal text"',
    keys: null,
    group: "Paragraph formatting",
    showsKeysOf: "style.normal",
  },
  {
    id: "style_update.normal",
    label: 'Update "Normal text" to match',
    keys: null,
    group: "Paragraph formatting",
  },
  {
    id: "style_apply.title",
    label: 'Apply "Title"',
    keys: null,
    group: "Paragraph formatting",
    showsKeysOf: "style.title",
  },
  {
    id: "style_update.title",
    label: 'Update "Title" to match',
    keys: null,
    group: "Paragraph formatting",
  },
  {
    id: "style_apply.subtitle",
    label: 'Apply "Subtitle"',
    keys: null,
    group: "Paragraph formatting",
    showsKeysOf: "style.subtitle",
  },
  {
    id: "style_update.subtitle",
    label: 'Update "Subtitle" to match',
    keys: null,
    group: "Paragraph formatting",
  },
  {
    id: "style_apply.heading1",
    label: 'Apply "Heading 1"',
    keys: null,
    group: "Paragraph formatting",
    showsKeysOf: "style.heading1",
  },
  {
    id: "style_update.heading1",
    label: 'Update "Heading 1" to match',
    keys: null,
    group: "Paragraph formatting",
  },
  {
    id: "style_apply.heading2",
    label: 'Apply "Heading 2"',
    keys: null,
    group: "Paragraph formatting",
    showsKeysOf: "style.heading2",
  },
  {
    id: "style_update.heading2",
    label: 'Update "Heading 2" to match',
    keys: null,
    group: "Paragraph formatting",
  },
  {
    id: "style_apply.heading3",
    label: 'Apply "Heading 3"',
    keys: null,
    group: "Paragraph formatting",
    showsKeysOf: "style.heading3",
  },
  {
    id: "style_update.heading3",
    label: 'Update "Heading 3" to match',
    keys: null,
    group: "Paragraph formatting",
  },
  // Format > Paragraph styles > Options.
  {
    id: "styles.save_firm_defaults",
    label: "Save as the firm's default styles",
    keys: null,
    group: "Paragraph formatting",
  },
  {
    id: "styles.use_firm_defaults",
    label: "Use the firm's default styles",
    keys: null,
    group: "Paragraph formatting",
  },
  { id: "styles.reset", label: "Reset styles", keys: null, group: "Paragraph formatting" },
  // Format > Paragraph styles > Heading numbering: off, or a scheme, each called by its sample.
  {
    id: "heading_numbering",
    label: "Heading numbering",
    keys: null,
    group: "Paragraph formatting",
  },
  { id: "heading_numbering.none", label: "None", keys: null, group: "Paragraph formatting" },
  {
    id: "heading_numbering.decimal",
    label: "1. a. i.",
    keys: null,
    group: "Paragraph formatting",
  },
  {
    id: "heading_numbering.legal",
    label: "1. 1.1 (a)",
    keys: null,
    group: "Paragraph formatting",
  },
  {
    id: "heading_numbering.multilevel",
    label: "1. 1.1. 1.1.1.",
    keys: null,
    group: "Paragraph formatting",
  },
  {
    id: "heading_numbering.outline",
    label: "I. A. 1.",
    keys: null,
    group: "Paragraph formatting",
  },
  { id: "align", label: "Align", keys: null, group: "Paragraph formatting" },
  {
    id: "align.left",
    label: "Left align",
    keys: k("⌘⇧L", "Ctrl+Shift+L"),
    group: "Paragraph formatting",
  },
  {
    id: "align.center",
    label: "Center align",
    keys: k("⌘⇧E", "Ctrl+Shift+E"),
    group: "Paragraph formatting",
  },
  {
    id: "align.right",
    label: "Right align",
    keys: k("⌘⇧R", "Ctrl+Shift+R"),
    group: "Paragraph formatting",
  },
  {
    id: "align.justify",
    label: "Justify",
    keys: k("⌘⇧J", "Ctrl+Shift+J"),
    group: "Paragraph formatting",
  },
  {
    id: "line_spacing",
    label: "Line & paragraph spacing",
    keys: null,
    group: "Paragraph formatting",
  },
  { id: "line_spacing.single", label: "Single", keys: null, group: "Paragraph formatting" },
  { id: "line_spacing.1_15", label: "1.15", keys: null, group: "Paragraph formatting" },
  { id: "line_spacing.1_5", label: "1.5", keys: null, group: "Paragraph formatting" },
  { id: "line_spacing.double", label: "Double", keys: null, group: "Paragraph formatting" },
  {
    id: "list.checklist",
    label: "Checklist",
    keys: k("⌘⇧9", "Ctrl+Shift+9"),
    group: "Paragraph formatting",
  },
  {
    id: "list.bulleted",
    label: "Bulleted list",
    keys: k("⌘⇧8", "Ctrl+Shift+8"),
    group: "Paragraph formatting",
  },
  {
    id: "list.numbered",
    label: "Numbered list",
    keys: k("⌘⇧7", "Ctrl+Shift+7"),
    group: "Paragraph formatting",
  },
  {
    id: "list.check",
    label: "Check or uncheck an item",
    keys: k("⌘⌥Enter", "Ctrl+Alt+Enter"),
    group: "Paragraph formatting",
  },
  // Bullets & numbering > Numbered list: a numbered list's scheme, each called by its sample.
  { id: "numbering.decimal", label: "1. a. i.", keys: null, group: "Paragraph formatting" },
  { id: "numbering.legal", label: "1. 1.1 (a)", keys: null, group: "Paragraph formatting" },
  {
    id: "numbering.multilevel",
    label: "1. 1.1. 1.1.1.",
    keys: null,
    group: "Paragraph formatting",
  },
  { id: "numbering.outline", label: "I. A. 1.", keys: null, group: "Paragraph formatting" },
  {
    id: "numbering.restart",
    label: "Restart numbering",
    keys: null,
    group: "Paragraph formatting",
  },
  {
    id: "numbering.continue",
    label: "Continue previous numbering",
    keys: null,
    group: "Paragraph formatting",
  },
  // Format > Table (Insert > Table is its grid picker).
  {
    id: "table.insert_row_above",
    label: "Insert row above",
    keys: null,
    group: "Paragraph formatting",
  },
  {
    id: "table.insert_row_below",
    label: "Insert row below",
    keys: null,
    group: "Paragraph formatting",
  },
  {
    id: "table.insert_column_left",
    label: "Insert column left",
    keys: null,
    group: "Paragraph formatting",
  },
  {
    id: "table.insert_column_right",
    label: "Insert column right",
    keys: null,
    group: "Paragraph formatting",
  },
  { id: "table.delete_row", label: "Delete row", keys: null, group: "Paragraph formatting" },
  { id: "table.delete_column", label: "Delete column", keys: null, group: "Paragraph formatting" },
  { id: "table.delete_table", label: "Delete table", keys: null, group: "Paragraph formatting" },
  { id: "table.merge_cells", label: "Merge cells", keys: null, group: "Paragraph formatting" },
  { id: "table.unmerge_cells", label: "Unmerge cells", keys: null, group: "Paragraph formatting" },
  { id: "table.header_row", label: "Header row", keys: null, group: "Paragraph formatting" },
  {
    id: "indent.decrease",
    label: "Decrease indent",
    keys: k("⌘[", "Ctrl+["),
    group: "Paragraph formatting",
  },
  {
    id: "indent.increase",
    label: "Increase indent",
    keys: k("⌘]", "Ctrl+]"),
    group: "Paragraph formatting",
  },

  // View.
  { id: "zoom", label: "Zoom", keys: null, group: "View" },
  { id: "show_ruler", label: "Show ruler", keys: null, group: "View" },
  { id: "show_outline", label: "Show outline", keys: null, group: "View" },
  { id: "show_word_count", label: "Show word count", keys: null, group: "View" },
  { id: "full_screen", label: "Full screen", keys: null, group: "View" },
] as const satisfies readonly Shortcut[];

export type ShortcutId = (typeof TABLE)[number]["id"];

/** Every command, in the order the shortcut list shows them. */
export const SHORTCUTS: readonly (Shortcut & { id: ShortcutId })[] = TABLE;

const BY_ID = new Map<string, Shortcut & { id: ShortcutId }>(SHORTCUTS.map((s) => [s.id, s]));

/** The character each of Insert > Special characters puts in at the caret. */
export const SPECIAL_CHARACTERS = {
  "special_characters.section": "§",
  "special_characters.paragraph": "¶",
  "special_characters.copyright": "©",
  "special_characters.registered": "®",
  "special_characters.trademark": "™",
  "special_characters.em_dash": "—",
  "special_characters.en_dash": "–",
  "special_characters.open_quote": "\u201C",
  "special_characters.close_quote": "\u201D",
} as const satisfies Partial<Record<ShortcutId, string>>;

export type SpecialCharacterId = keyof typeof SPECIAL_CHARACTERS;

/** One command's entry. */
export function shortcut(id: ShortcutId): Shortcut & { id: ShortcutId } {
  return BY_ID.get(id)!;
}

/** The keys as this platform writes them ("⌘B", "Ctrl+B"), or null when the command has none. */
export function keysFor(id: ShortcutId, platform: Platform): string | null {
  const s: Shortcut = shortcut(id);
  const keys = s.keys ?? (s.showsKeysOf ? BY_ID.get(s.showsKeysOf)?.keys : null);
  return keys?.[platform] ?? null;
}

/** A key combination, read from how the table writes it. */
export interface KeyCombo {
  meta: boolean;
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  /** A capital letter, a digit, a punctuation mark, or a named key ("Enter"). */
  key: string;
}

/** Reads "⌘⌥1" (Mac) or "Ctrl+Alt+1" (other): null when it isn't a combination. */
export function parseKeys(text: string, platform: Platform): KeyCombo | null {
  const combo: KeyCombo = { meta: false, ctrl: false, alt: false, shift: false, key: "" };
  if (platform === "mac") {
    let rest = text;
    const MODS: Record<string, keyof Omit<KeyCombo, "key">> = {
      "⌘": "meta",
      "⌃": "ctrl",
      "⌥": "alt",
      "⇧": "shift",
    };
    while (rest && MODS[rest[0]!]) {
      combo[MODS[rest[0]!]!] = true;
      rest = rest.slice(1);
    }
    combo.key = rest;
  } else {
    const parts = text.split("+");
    // "Ctrl++" would end in an empty part; no command uses the plus key.
    combo.key = parts.pop() ?? "";
    for (const part of parts) {
      if (part === "Ctrl") combo.ctrl = true;
      else if (part === "Alt") combo.alt = true;
      else if (part === "Shift") combo.shift = true;
      else return null;
    }
  }
  if (!combo.key || (!combo.meta && !combo.ctrl && !combo.alt)) return null;
  if (combo.key.length === 1) combo.key = combo.key.toUpperCase();
  return combo;
}

/** The keys as aria-keyshortcuts says them ("Meta+B", "Control+Shift+7"), for screen readers. */
export function ariaKeyShortcuts(id: ShortcutId, platform: Platform): string | undefined {
  const keys = keysFor(id, platform);
  const combo = keys ? parseKeys(keys, platform) : null;
  if (!combo) return undefined;
  const parts = [
    combo.meta && "Meta",
    combo.ctrl && "Control",
    combo.alt && "Alt",
    combo.shift && "Shift",
    combo.key,
  ].filter(Boolean);
  return parts.join("+");
}

/** A key press, as much of a KeyboardEvent as matching needs (a menu's letter too, menus.ts). */
export interface KeyLike {
  key: string;
  code: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

/** Where each punctuation key sits, for a press whose character Shift or ⌥ changed. */
const PUNCTUATION_CODE: Record<string, string> = {
  "[": "BracketLeft",
  "]": "BracketRight",
  "\\": "Backslash",
  "/": "Slash",
  ".": "Period",
  ",": "Comma",
  ";": "Semicolon",
  "'": "Quote",
  "-": "Minus",
  "=": "Equal",
  "`": "Backquote",
};

/**
 * Whether a press is the table's key. `byPlace` reads the key's place on the keyboard alone: ⌥ on a Mac
 * changes the character typed (⌥/ types ÷, ⌥F ƒ), so there the place is all a press says.
 */
function keyMatches(token: string, event: KeyLike, byPlace: boolean): boolean {
  if (byPlace) {
    if (/^[A-Z]$/.test(token)) return event.code === `Key${token}`;
    if (/^[0-9]$/.test(token)) return event.code === `Digit${token}`;
    const code = PUNCTUATION_CODE[token];
    if (code) return event.code === code;
    return event.key === token;
  }
  if (/^[A-Z]$/.test(token)) {
    const typed = event.key.length === 1 ? event.key.toUpperCase() : "";
    // A Latin letter typed counts as itself, whatever the layout (Dvorak's B is where QWERTY's N is).
    if (/^[A-Z]$/.test(typed)) return typed === token;
    // ⌥ on a Mac, or a layout without Latin letters: the key's place on the keyboard.
    return event.code === `Key${token}`;
  }
  if (/^[0-9]$/.test(token)) return event.key === token || event.code === `Digit${token}`;
  const code = PUNCTUATION_CODE[token];
  if (code) return event.key === token || event.code === code;
  return event.key === token;
}

type Compiled = { id: ShortcutId; combo: KeyCombo };
const compiled: Record<Platform, Compiled[]> = { mac: [], other: [] };
for (const s of SHORTCUTS) {
  if (!s.keys) continue;
  for (const platform of ["mac", "other"] as const)
    for (const keys of [s.keys[platform], s.also?.[platform]]) {
      const combo = keys ? parseKeys(keys, platform) : null;
      if (combo) compiled[platform].push({ id: s.id, combo });
    }
}

/** The command these keys are for on this platform, or null. Every modifier must match exactly. */
export function matchShortcut(event: KeyLike, platform: Platform): ShortcutId | null {
  if (
    event.key === "Meta" ||
    event.key === "Control" ||
    event.key === "Alt" ||
    event.key === "Shift"
  )
    return null;
  for (const { id, combo } of compiled[platform]) {
    if (
      event.metaKey !== combo.meta ||
      event.ctrlKey !== combo.ctrl ||
      event.altKey !== combo.alt ||
      event.shiftKey !== combo.shift
    )
      continue;
    if (keyMatches(combo.key, event, platform === "mac" && combo.alt)) return id;
  }
  return null;
}

/**
 * The shortcut list (⌘/): every command with keys, by the table's groups in Google Docs' order, and
 * within a group as the table has them. `query` keeps those whose label holds it, case and accent
 * blind ("indent" finds both indents). Groups left empty are left out.
 */
export function shortcutList(
  query: string,
): { group: ShortcutGroup; items: (Shortcut & { id: ShortcutId })[] }[] {
  const needle = fold(query.trim());
  return SHORTCUT_GROUPS.map((group) => ({
    group,
    items: SHORTCUTS.filter((s) => s.group === group && s.keys && fold(s.label).includes(needle)),
  })).filter((g) => g.items.length > 0);
}
