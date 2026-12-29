import { fold } from "../crm/search";
import { REWRITE_STYLES } from "./rewrite";
import { shortcut, type KeyLike, type Platform, type ShortcutId } from "./shortcuts";
import { STYLE_IDS } from "./styles";

/*
 * Google Docs' menus over the editor (File, Edit, View, Insert, Format, Tools, Help), as a pure model.
 * An entry is a command of the shortcut table (by its id), a submenu, or a separator: a command's
 * label and keys are only ever the table's, so the menus, the toolbar, the shortcut list and the keys
 * never disagree. A submenu takes its name from the table where the table names it (Special
 * characters, Headers & footers, Page numbers, Line & paragraph spacing, each paragraph style,
 * Table, Download). Only what works is in a menu, and what is off for a firm (Ask Spector) isn't drawn.
 *
 * A menu opens from the keyboard with Ctrl+⌥+its letter on a Mac and Alt+its letter elsewhere, as
 * Google Docs does (menuForKeys).
 */

export type MenuId = "file" | "edit" | "view" | "insert" | "format" | "tools" | "help";

export type MenuEntry =
  { command: ShortcutId } | { label: string; items: readonly MenuEntry[] } | { separator: true };

export interface Menu {
  id: MenuId;
  label: string;
  /** The letter that opens it from the keyboard, a capital in its label. */
  letter: string;
  items: readonly MenuEntry[];
}

const c = (command: ShortcutId): MenuEntry => ({ command });
const sub = (label: string, ...items: MenuEntry[]): MenuEntry => ({ label, items });
const SEPARATOR: MenuEntry = { separator: true };

export const MENUS: readonly Menu[] = [
  {
    id: "file",
    label: "File",
    letter: "F",
    items: [
      c("new_document"),
      c("open"),
      c("make_copy"),
      c("save_as_template"),
      SEPARATOR,
      c("share"),
      sub(shortcut("download").label, c("download.docx"), c("download.pdf")),
      SEPARATOR,
      c("rename"),
      c("move"),
      c("trash"),
      SEPARATOR,
      sub("Version history", c("name_version"), c("version_history")),
      SEPARATOR,
      c("page_setup"),
      c("print"),
    ],
  },
  {
    id: "edit",
    label: "Edit",
    letter: "E",
    items: [
      c("undo"),
      c("redo"),
      SEPARATOR,
      c("cut"),
      c("copy"),
      c("paste"),
      c("paste_plain"),
      SEPARATOR,
      c("select_all"),
      c("delete"),
      SEPARATOR,
      c("replace"),
    ],
  },
  {
    id: "view",
    label: "View",
    letter: "V",
    items: [
      sub(shortcut("mode").label, c("mode.editing"), c("mode.suggesting"), c("mode.viewing")),
      SEPARATOR,
      c("show_ruler"),
      c("show_outline"),
      c("show_word_count"),
      SEPARATOR,
      c("full_screen"),
    ],
  },
  {
    id: "insert",
    label: "Insert",
    letter: "I",
    items: [
      c("link"),
      SEPARATOR,
      sub(shortcut("image").label, c("image.upload")),
      c("table"),
      c("horizontal_line"),
      c("footnote"),
      c("comment"),
      SEPARATOR,
      sub(shortcut("headers_footers").label, c("header"), c("footer")),
      sub(
        shortcut("page_numbers").label,
        c("page_numbers.top"),
        c("page_numbers.top_from_2"),
        c("page_numbers.bottom"),
        c("page_numbers.bottom_from_2"),
        SEPARATOR,
        c("page_count"),
      ),
      c("page_break"),
      sub(shortcut("contents").label, c("contents.page_numbers"), c("contents.links")),
      SEPARATOR,
      c("insert_date"),
      c("smart_chips"),
      c("merge_field"),
      SEPARATOR,
      c("help_me_write"),
      c("draft_with_ai"),
      c("clause"),
      c("save_clause"),
      SEPARATOR,
      sub(
        shortcut("special_characters").label,
        c("special_characters.section"),
        c("special_characters.paragraph"),
        c("special_characters.copyright"),
        c("special_characters.registered"),
        c("special_characters.trademark"),
        c("special_characters.em_dash"),
        c("special_characters.en_dash"),
        c("special_characters.open_quote"),
        c("special_characters.close_quote"),
      ),
    ],
  },
  {
    id: "format",
    label: "Format",
    letter: "O",
    items: [
      sub(
        "Text",
        c("bold"),
        c("italic"),
        c("underline"),
        c("strikethrough"),
        SEPARATOR,
        c("superscript"),
        c("subscript"),
        SEPARATOR,
        c("font_size.increase"),
        c("font_size.decrease"),
        SEPARATOR,
        sub(shortcut("case").label, c("case.lower"), c("case.upper"), c("case.title")),
      ),
      sub(
        "Paragraph styles",
        ...STYLE_IDS.map((id) =>
          sub(shortcut(`style.${id}`).label, c(`style_apply.${id}`), c(`style_update.${id}`)),
        ),
        SEPARATOR,
        sub(
          shortcut("heading_numbering").label,
          c("heading_numbering.none"),
          c("heading_numbering.decimal"),
          c("heading_numbering.legal"),
          c("heading_numbering.multilevel"),
          c("heading_numbering.outline"),
        ),
        sub(
          "Options",
          c("styles.save_firm_defaults"),
          c("styles.use_firm_defaults"),
          c("styles.reset"),
        ),
      ),
      sub(
        "Align & indent",
        c("align.left"),
        c("align.center"),
        c("align.right"),
        c("align.justify"),
        SEPARATOR,
        c("indent.increase"),
        c("indent.decrease"),
      ),
      sub(
        shortcut("line_spacing").label,
        c("line_spacing.single"),
        c("line_spacing.1_15"),
        c("line_spacing.1_5"),
        c("line_spacing.double"),
      ),
      sub(
        "Bullets & numbering",
        sub(
          shortcut("list.numbered").label,
          c("numbering.decimal"),
          c("numbering.legal"),
          c("numbering.multilevel"),
          c("numbering.outline"),
        ),
        c("list.bulleted"),
        c("list.checklist"),
        SEPARATOR,
        c("numbering.restart"),
        c("numbering.continue"),
      ),
      sub(
        shortcut("table").label,
        c("table.insert_row_above"),
        c("table.insert_row_below"),
        c("table.insert_column_left"),
        c("table.insert_column_right"),
        SEPARATOR,
        c("table.delete_row"),
        c("table.delete_column"),
        c("table.delete_table"),
        SEPARATOR,
        c("table.merge_cells"),
        c("table.unmerge_cells"),
        SEPARATOR,
        c("table.header_row"),
      ),
      sub(shortcut("image").label, c("image.alt_text"), c("image.size"), c("image.original_size")),
      SEPARATOR,
      c("clear_formatting"),
    ],
  },
  {
    id: "tools",
    label: "Tools",
    letter: "T",
    items: [
      sub(
        "Spelling and grammar",
        c("spell_check"),
        c("proofread"),
        c("show_spelling"),
        SEPARATOR,
        c("firm_dictionary"),
      ),
      c("word_count"),
      c("review_suggestions"),
      SEPARATOR,
      c("ask_spector"),
      c("fill_blanks"),
      c("translate_document"),
      sub("Rewrite what's selected", c("rewrite.words"), ...REWRITE_STYLES.map((style) => c(`rewrite.${style}`))),
      c("explain_selection"),
      c("ask_selection"),
    ],
  },
  { id: "help", label: "Help", letter: "H", items: [c("shortcuts"), c("menu_search")] },
];

/** Every command in these entries, submenus' included, in order. */
export function menuCommands(items: readonly MenuEntry[]): ShortcutId[] {
  return items.flatMap((entry) =>
    "command" in entry ? [entry.command] : "items" in entry ? menuCommands(entry.items) : [],
  );
}

/**
 * The menu these keys open: Ctrl+⌥+its letter on a Mac, Alt+its letter elsewhere (AltGr, which is
 * Ctrl+Alt, types a character instead). A Latin letter typed counts as itself; otherwise (⌥ on a Mac
 * changes the character, ƒ for F; a layout without Latin letters) the key's place on the keyboard.
 */
export function menuForKeys(event: KeyLike, platform: Platform): MenuId | null {
  if (event.metaKey || event.shiftKey || !event.altKey) return null;
  if (event.ctrlKey !== (platform === "mac")) return null;
  const typed = event.key.length === 1 ? event.key.toUpperCase() : "";
  const letter =
    platform === "other" && /^[A-Z]$/.test(typed)
      ? typed
      : /^Key[A-Z]$/.test(event.code)
        ? event.code.slice(3)
        : null;
  return MENUS.find((m) => m.letter === letter)?.id ?? null;
}

/** A command as menu search lists it: its label, and the menus it's under ("Insert", "Special characters"). */
export interface MenuSearchResult {
  id: ShortcutId;
  label: string;
  path: string[];
}

function collect(items: readonly MenuEntry[], path: string[], into: MenuSearchResult[]): void {
  for (const entry of items) {
    if ("command" in entry)
      into.push({ id: entry.command, label: shortcut(entry.command).label, path });
    else if ("items" in entry) collect(entry.items, [...path, entry.label], into);
  }
}

const EVERY_COMMAND: readonly MenuSearchResult[] = (() => {
  const all: MenuSearchResult[] = [];
  for (const menu of MENUS) collect(menu.items, [menu.label], all);
  return all;
})();

/**
 * Help > Search the menus (⌥/): every menu command whose label holds what's typed, then those in a submenu
 * whose name does ("Numbered list", its samples), case and accent blind, in the menus' order; all of them
 * when nothing is typed.
 */
export function searchMenus(query: string): MenuSearchResult[] {
  const needle = fold(query.trim());
  const holds = (label: string) => fold(label).includes(needle);
  const named = EVERY_COMMAND.filter((r) => holds(r.label));
  // Not by a menu's own name: "Format" would list all of it.
  const inside = EVERY_COMMAND.filter((r) => !holds(r.label) && r.path.slice(1).some(holds));
  return [...named, ...inside];
}
