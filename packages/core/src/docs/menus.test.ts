import { describe, expect, it } from "vitest";
import {
  MENUS,
  menuCommands,
  menuForKeys,
  searchMenus,
  type MenuEntry,
  type MenuId,
} from "./menus";
import { NUMBERING_SCHEMES } from "./numbering";
import { STYLE_IDS } from "./styles";
import { SHORTCUTS, matchShortcut, parseKeys, shortcut, type KeyLike } from "./shortcuts";

/*
 * Google Docs' menus, as a pure model: each entry a command of the shortcut table, a submenu or a
 * separator, so a label or a key is only ever written in the table.
 */

/** A menu's entries as text: a command by its id, a submenu as "label > ids", a separator as "—". */
function outline(items: readonly MenuEntry[]): unknown[] {
  return items.map((entry) =>
    "command" in entry
      ? entry.command
      : "items" in entry
        ? { [entry.label]: outline(entry.items) }
        : "—",
  );
}

const menu = (id: MenuId) => MENUS.find((m) => m.id === id)!;

describe("the menus", () => {
  it("are Google Docs' seven, in order, each with its letter", () => {
    expect(MENUS.map((m) => [m.id, m.label, m.letter])).toEqual([
      ["file", "File", "F"],
      ["edit", "Edit", "E"],
      ["view", "View", "V"],
      ["insert", "Insert", "I"],
      ["format", "Format", "O"],
      ["tools", "Tools", "T"],
      ["help", "Help", "H"],
    ]);
    for (const m of MENUS) expect(m.label.toUpperCase()).toContain(m.letter);
    expect(new Set(MENUS.map((m) => m.id)).size).toBe(MENUS.length);
    expect(new Set(MENUS.map((m) => m.letter)).size).toBe(MENUS.length);
  });

  it("hold what this slice can do, and nothing a later slice brings", () => {
    expect(outline(menu("file").items)).toEqual([
      "new_document",
      "open",
      "make_copy",
      "save_as_template",
      "—",
      "share",
      { Download: ["download.docx", "download.pdf"] },
      "—",
      "rename",
      "move",
      "trash",
      "—",
      { "Version history": ["name_version", "version_history"] },
      "—",
      "page_setup",
      "print",
    ]);
    expect(outline(menu("edit").items)).toEqual([
      "undo",
      "redo",
      "—",
      "cut",
      "copy",
      "paste",
      "paste_plain",
      "—",
      "select_all",
      "delete",
      "—",
      "replace",
    ]);
    expect(outline(menu("view").items)).toEqual([
      { Mode: ["mode.editing", "mode.suggesting", "mode.viewing"] },
      "—",
      "show_ruler",
      "show_outline",
      "show_word_count",
      "—",
      "full_screen",
    ]);
    expect(outline(menu("insert").items)).toEqual([
      "link",
      "—",
      { Image: ["image.upload"] },
      "table",
      "horizontal_line",
      "footnote",
      "comment",
      "—",
      { "Headers & footers": ["header", "footer"] },
      {
        "Page numbers": [
          "page_numbers.top",
          "page_numbers.top_from_2",
          "page_numbers.bottom",
          "page_numbers.bottom_from_2",
          "—",
          "page_count",
        ],
      },
      "page_break",
      { "Table of contents": ["contents.page_numbers", "contents.links"] },
      "—",
      "insert_date",
      "smart_chips",
      "merge_field",
      "—",
      "help_me_write",
      "draft_with_ai",
      "clause",
      "save_clause",
      "—",
      {
        "Special characters": [
          "special_characters.section",
          "special_characters.paragraph",
          "special_characters.copyright",
          "special_characters.registered",
          "special_characters.trademark",
          "special_characters.em_dash",
          "special_characters.en_dash",
          "special_characters.open_quote",
          "special_characters.close_quote",
        ],
      },
    ]);
    expect(outline(menu("format").items)).toEqual([
      {
        Text: [
          "bold",
          "italic",
          "underline",
          "strikethrough",
          "—",
          "superscript",
          "subscript",
          "—",
          "font_size.increase",
          "font_size.decrease",
          "—",
          { Capitalization: ["case.lower", "case.upper", "case.title"] },
        ],
      },
      {
        "Paragraph styles": [
          { "Normal text": ["style_apply.normal", "style_update.normal"] },
          { Title: ["style_apply.title", "style_update.title"] },
          { Subtitle: ["style_apply.subtitle", "style_update.subtitle"] },
          { "Heading 1": ["style_apply.heading1", "style_update.heading1"] },
          { "Heading 2": ["style_apply.heading2", "style_update.heading2"] },
          { "Heading 3": ["style_apply.heading3", "style_update.heading3"] },
          "—",
          {
            "Heading numbering": [
              "heading_numbering.none",
              "heading_numbering.decimal",
              "heading_numbering.legal",
              "heading_numbering.multilevel",
              "heading_numbering.outline",
            ],
          },
          {
            Options: ["styles.save_firm_defaults", "styles.use_firm_defaults", "styles.reset"],
          },
        ],
      },
      {
        "Align & indent": [
          "align.left",
          "align.center",
          "align.right",
          "align.justify",
          "—",
          "indent.increase",
          "indent.decrease",
        ],
      },
      {
        "Line & paragraph spacing": [
          "line_spacing.single",
          "line_spacing.1_15",
          "line_spacing.1_5",
          "line_spacing.double",
        ],
      },
      {
        "Bullets & numbering": [
          {
            "Numbered list": [
              "numbering.decimal",
              "numbering.legal",
              "numbering.multilevel",
              "numbering.outline",
            ],
          },
          "list.bulleted",
          "list.checklist",
          "—",
          "numbering.restart",
          "numbering.continue",
        ],
      },
      {
        Table: [
          "table.insert_row_above",
          "table.insert_row_below",
          "table.insert_column_left",
          "table.insert_column_right",
          "—",
          "table.delete_row",
          "table.delete_column",
          "table.delete_table",
          "—",
          "table.merge_cells",
          "table.unmerge_cells",
          "—",
          "table.header_row",
        ],
      },
      { Image: ["image.alt_text", "image.size", "image.original_size"] },
      "—",
      "clear_formatting",
    ]);
    expect(outline(menu("tools").items)).toEqual([
      { "Spelling and grammar": ["spell_check", "proofread", "show_spelling", "—", "firm_dictionary"] },
      "word_count",
      "review_suggestions",
      "—",
      "ask_spector",
      "fill_blanks",
      "translate_document",
      { "Rewrite what's selected": ["rewrite.words", "rewrite.protective", "rewrite.plainer", "rewrite.shorter", "rewrite.formal", "rewrite.tighten", "rewrite.expand"] },
      "explain_selection",
      "ask_selection",
    ]);
    expect(outline(menu("help").items)).toEqual(["shortcuts", "menu_search"]);
  });

  it("name every command by the shortcut table, and none twice in a menu", () => {
    const ids = new Set<string>(SHORTCUTS.map((s) => s.id));
    const all: string[] = [];
    for (const m of MENUS) {
      const inMenu = menuCommands(m.items);
      for (const id of inMenu) expect(ids.has(id), `${m.id}: ${id}`).toBe(true);
      expect(new Set(inMenu).size, m.id).toBe(inMenu.length);
      all.push(...inMenu);
    }
    expect(new Set(all).size).toBe(all.length);
  });

  it("take their submenus' names from the table where it names them", () => {
    const names = menu("insert")
      .items.concat(menu("format").items)
      .flatMap((e) => ("items" in e ? [e.label] : []));
    expect(names).toContain(shortcut("special_characters").label);
    expect(names).toContain(shortcut("headers_footers").label);
    expect(names).toContain(shortcut("page_numbers").label);
    expect(names).toContain(shortcut("line_spacing").label);
    expect(names).toContain(shortcut("table").label);
    const inner = menu("format").items.flatMap((e) =>
      "items" in e ? e.items.flatMap((i) => ("items" in i ? [i.label] : [])) : [],
    );
    expect(inner).toEqual([
      shortcut("case").label,
      ...STYLE_IDS.map((id) => shortcut(`style.${id}`).label),
      shortcut("heading_numbering").label,
      "Options",
      shortcut("list.numbered").label,
    ]);
  });

  it("call each numbering scheme by its sample, as Google Docs does", () => {
    for (const scheme of NUMBERING_SCHEMES) {
      expect(shortcut(`numbering.${scheme.id}`).label).toBe(scheme.sample);
      expect(shortcut(`heading_numbering.${scheme.id}`).label).toBe(scheme.sample);
    }
  });

  it("never start or end with a separator, or have two together", () => {
    const check = (items: readonly MenuEntry[], where: string) => {
      expect(items.length, where).toBeGreaterThan(0);
      expect("separator" in items[0]!, `${where} starts with one`).toBe(false);
      expect("separator" in items[items.length - 1]!, `${where} ends with one`).toBe(false);
      items.forEach((entry, i) => {
        if ("separator" in entry) expect("separator" in items[i - 1]!, where).toBe(false);
        if ("items" in entry) check(entry.items, `${where} > ${entry.label}`);
      });
    };
    for (const m of MENUS) check(m.items, m.label);
  });

  it("have every keyed command's keys readable on both platforms", () => {
    for (const m of MENUS)
      for (const id of menuCommands(m.items)) {
        const keys = shortcut(id).keys;
        if (!keys) continue;
        expect(parseKeys(keys.mac, "mac"), `${id} on a Mac`).not.toBeNull();
        expect(parseKeys(keys.other, "other"), `${id} elsewhere`).not.toBeNull();
      }
  });
});

describe("menuForKeys", () => {
  const press = (code: string, mods: Partial<KeyLike>, key = code.slice(3).toLowerCase()) => ({
    key,
    code,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    ...mods,
  });

  it("opens a menu with Ctrl+⌥+its letter on a Mac, as Google Docs does", () => {
    // ⌥ changes the character typed (ƒ), so the key's place says which letter.
    expect(menuForKeys(press("KeyF", { ctrlKey: true, altKey: true }, "ƒ"), "mac")).toBe("file");
    expect(menuForKeys(press("KeyO", { ctrlKey: true, altKey: true }, "ø"), "mac")).toBe("format");
    expect(menuForKeys(press("KeyH", { ctrlKey: true, altKey: true }, "˙"), "mac")).toBe("help");
    // Not with ⌘, Shift, or ⌥ alone.
    expect(menuForKeys(press("KeyF", { altKey: true }, "ƒ"), "mac")).toBeNull();
    expect(
      menuForKeys(press("KeyF", { ctrlKey: true, altKey: true, metaKey: true }), "mac"),
    ).toBeNull();
    expect(
      menuForKeys(press("KeyF", { ctrlKey: true, altKey: true, shiftKey: true }), "mac"),
    ).toBeNull();
  });

  it("opens a menu with Alt+its letter elsewhere", () => {
    expect(menuForKeys(press("KeyF", { altKey: true }), "other")).toBe("file");
    expect(menuForKeys(press("KeyE", { altKey: true }), "other")).toBe("edit");
    expect(menuForKeys(press("KeyV", { altKey: true }), "other")).toBe("view");
    expect(menuForKeys(press("KeyI", { altKey: true }), "other")).toBe("insert");
    expect(menuForKeys(press("KeyT", { altKey: true }), "other")).toBe("tools");
    // AltGr is Ctrl+Alt: a character being typed, not a menu.
    expect(menuForKeys(press("KeyE", { altKey: true, ctrlKey: true }, "€"), "other")).toBeNull();
    expect(menuForKeys(press("KeyQ", { altKey: true }), "other")).toBeNull();
    expect(menuForKeys(press("KeyF", {}), "other")).toBeNull();
    // A layout without Latin letters: the key's place.
    expect(menuForKeys(press("KeyF", { altKey: true }, "а"), "other")).toBe("file");
  });

  it("never takes a key the shortcut table has", () => {
    for (const m of MENUS) {
      const code = `Key${m.letter}`;
      const mac = press(code, { ctrlKey: true, altKey: true });
      const other = press(code, { altKey: true });
      expect(matchShortcut(mac, "mac"), m.id).toBeNull();
      expect(matchShortcut(other, "other"), m.id).toBeNull();
    }
  });
});

describe("searchMenus", () => {
  it("finds every menu command by its label, with where it is", () => {
    expect(searchMenus("word count")).toEqual([
      { id: "show_word_count", label: "Show word count", path: ["View"] },
      { id: "word_count", label: "Word count", path: ["Tools"] },
    ]);
    expect(searchMenus("em dash")).toEqual([
      {
        id: "special_characters.em_dash",
        label: "Em dash",
        path: ["Insert", "Special characters"],
      },
    ]);
  });

  it("is case and accent blind, in the menus' order, each command once", () => {
    const ids = (query: string) => searchMenus(query).map((r) => r.id);
    expect(ids("INDENT").slice(0, 2)).toEqual(["indent.increase", "indent.decrease"]);
    expect(ids("pàste")).toEqual(["paste", "paste_plain"]);
    expect(ids("zzz")).toEqual([]);
  });

  it("finds a submenu's commands by its name, after those of that name themselves", () => {
    const found = searchMenus("numbered list");
    expect(found.map((r) => r.id)).toEqual([
      "numbering.decimal",
      "numbering.legal",
      "numbering.multilevel",
      "numbering.outline",
    ]);
    expect(found[0]!.path).toEqual(["Format", "Bullets & numbering", "Numbered list"]);
    const indents = searchMenus("indent").map((r) => r.id);
    expect(indents.indexOf("align.left")).toBeGreaterThan(indents.indexOf("indent.decrease"));
    // Not a whole menu by its own name.
    expect(searchMenus("format").some((r) => r.id === "bold")).toBe(false);
  });

  it("lists every menu command when nothing is typed", () => {
    const all = MENUS.flatMap((m) => menuCommands(m.items));
    expect(searchMenus("").map((r) => r.id)).toEqual(all);
    expect(searchMenus("   ").map((r) => r.id)).toEqual(all);
  });
});
