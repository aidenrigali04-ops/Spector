import { describe, expect, it } from "vitest";
import {
  SHORTCUTS,
  SHORTCUT_GROUPS,
  SPECIAL_CHARACTERS,
  ariaKeyShortcuts,
  keysFor,
  matchShortcut,
  parseKeys,
  shortcut,
  shortcutList,
  type KeyLike,
  type Platform,
  type ShortcutId,
} from "./shortcuts";
import { STYLE_IDS } from "./styles";
import { TOOLBAR_GROUPS, TOOLBAR_IDS } from "./toolbar";

/** A key press as a browser reports it on a US keyboard, for the keys the table names. */
function press(keys: string, platform: Platform, extra: Partial<KeyLike> = {}): KeyLike {
  const combo = parseKeys(keys, platform);
  if (!combo) throw new Error(`Can't read "${keys}"`);
  const CODE: Record<string, string> = {
    "[": "BracketLeft",
    "]": "BracketRight",
    "\\": "Backslash",
    "/": "Slash",
    ".": "Period",
    ",": "Comma",
  };
  const SHIFTED: Record<string, string> = {
    "7": "&",
    "8": "*",
    "9": "(",
    "5": "%",
    ".": ">",
    ",": "<",
    "/": "?",
  };
  const k = combo.key;
  const code = /^[A-Z]$/.test(k) ? `Key${k}` : /^[0-9]$/.test(k) ? `Digit${k}` : (CODE[k] ?? k);
  const key = combo.shift && SHIFTED[k] ? SHIFTED[k] : /^[A-Z]$/.test(k) ? k.toLowerCase() : k;
  return {
    key,
    code,
    metaKey: combo.meta,
    ctrlKey: combo.ctrl,
    altKey: combo.alt,
    shiftKey: combo.shift,
    ...extra,
  };
}

describe("the shortcut table", () => {
  it("has each id once, with a label and a group", () => {
    const ids = SHORTCUTS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const s of SHORTCUTS) {
      expect(s.label.trim()).toBe(s.label);
      expect(s.label.length).toBeGreaterThan(0);
      // A capitalization is called as it leaves the text.
      if (s.id.startsWith("case.")) continue;
      // Sentence case: only the first letter is a capital (numbers, "&", a quoted style's name and a product's name aside).
      expect(s.label.replace(/"[^"]*"/g, '""').replace("Microsoft Word", "Microsoft").replace("Ask Spector", "Ask").slice(1)).not.toMatch(/\b[A-Z][a-z]/);
      expect(s.group.length).toBeGreaterThan(0);
    }
  });

  it("gives no two commands the same keys on either platform", () => {
    for (const platform of ["mac", "other"] as const) {
      const seen = new Map<string, string>();
      for (const s of SHORTCUTS) {
        if (!s.keys) continue;
        for (const keys of [s.keys[platform], ...(s.also?.[platform] ? [s.also[platform]] : [])]) {
          const combo = parseKeys(keys, platform);
          expect(combo, `${s.id} on ${platform}: "${keys}"`).not.toBeNull();
          const canonical = JSON.stringify(combo);
          expect(seen.get(canonical), `${s.id} and ${seen.get(canonical)} share ${keys}`).toBeUndefined();
          seen.set(canonical, s.id);
        }
      }
    }
  });

  it("writes keys as Google Docs does: ⌘ first on a Mac, Ctrl+ elsewhere", () => {
    for (const s of SHORTCUTS) {
      if (!s.keys) continue;
      // ⌘ first, or ⌥ alone for Search the menus (⌥/), as Google Docs has it.
      expect(s.keys.mac).toMatch(/^(⌘⌥?|⌥)⇧?\S+$/);
      expect(s.keys.other).toMatch(/^(Ctrl\+|Alt\+)(Alt\+)?(Shift\+)?\S+$/);
    }
    expect(keysFor("bold", "mac")).toBe("⌘B");
    expect(keysFor("bold", "other")).toBe("Ctrl+B");
    expect(keysFor("list.numbered", "mac")).toBe("⌘⇧7");
    expect(keysFor("style.heading1", "other")).toBe("Ctrl+Alt+1");
    expect(keysFor("font_family", "mac")).toBeNull();
  });

  it("has the slice's shortcuts, Google Docs' on a Mac", () => {
    const mac = (id: ShortcutId) => shortcut(id).keys?.mac;
    expect(mac("bold")).toBe("⌘B");
    expect(mac("italic")).toBe("⌘I");
    expect(mac("underline")).toBe("⌘U");
    expect(mac("link")).toBe("⌘K");
    expect(mac("style.normal")).toBe("⌘⌥0");
    expect([mac("style.heading1"), mac("style.heading2"), mac("style.heading3")]).toEqual([
      "⌘⌥1",
      "⌘⌥2",
      "⌘⌥3",
    ]);
    expect([mac("list.numbered"), mac("list.bulleted"), mac("list.checklist")]).toEqual([
      "⌘⇧7",
      "⌘⇧8",
      "⌘⇧9",
    ]);
    expect([
      mac("align.left"),
      mac("align.center"),
      mac("align.right"),
      mac("align.justify"),
    ]).toEqual(["⌘⇧L", "⌘⇧E", "⌘⇧R", "⌘⇧J"]);
    expect([mac("indent.increase"), mac("indent.decrease")]).toEqual(["⌘]", "⌘["]);
    expect(mac("clear_formatting")).toBe("⌘\\");
    expect(mac("word_count")).toBe("⌘⇧C");
    expect(mac("find")).toBe("⌘F");
    expect(mac("replace")).toBe("⌘⇧H");
    expect(mac("paste_plain")).toBe("⌘⇧V");
    expect(mac("shortcuts")).toBe("⌘/");
    expect(mac("print")).toBe("⌘P");
    expect(mac("save")).toBe("⌘S");
    expect(mac("open_link")).toBe("⌥Enter");
    expect([mac("find_next"), mac("find_previous")]).toEqual(["⌘G", "⌘⇧G"]);
    expect([mac("format.copy"), mac("format.paste")]).toEqual(["⌘⌥C", "⌘⌥V"]);
    expect(mac("list.check")).toBe("⌘⌥Enter");
    expect([mac("undo"), mac("redo")]).toEqual(["⌘Z", "⌘⇧Z"]);
  });

  it("has the menus' commands, with Google Docs' keys where it has them", () => {
    const keys = (id: ShortcutId) => shortcut(id).keys;
    expect(keys("open")).toEqual({ mac: "⌘O", other: "Ctrl+O" });
    expect(keys("cut")).toEqual({ mac: "⌘X", other: "Ctrl+X" });
    expect(keys("copy")).toEqual({ mac: "⌘C", other: "Ctrl+C" });
    expect(keys("paste")).toEqual({ mac: "⌘V", other: "Ctrl+V" });
    expect(keys("select_all")).toEqual({ mac: "⌘A", other: "Ctrl+A" });
    expect(keys("page_break")).toEqual({ mac: "⌘Enter", other: "Ctrl+Enter" });
    expect(keys("menu_search")).toEqual({ mac: "⌥/", other: "Alt+/" });
    for (const id of [
      "new_document",
      "make_copy",
      "rename",
      "move",
      "trash",
      "delete",
      "show_ruler",
      "show_outline",
      "show_word_count",
      "full_screen",
      "horizontal_line",
      "insert_date",
      "smart_chips",
      "special_characters",
    ] as const)
      expect(keys(id), id).toBeNull();
    expect(shortcut("trash").label).toBe("Move to trash");
    expect(shortcut("menu_search").label).toBe("Search the menus");
    expect(shortcut("insert_date").label).toBe("Date");
  });

  it("has each paragraph style's Apply and Update to match, which show the style's keys and have none", () => {
    for (const id of STYLE_IDS) {
      const name = shortcut(`style.${id}`).label;
      expect(shortcut(`style_apply.${id}`).label).toBe(`Apply "${name}"`);
      expect(shortcut(`style_update.${id}`).label).toBe(`Update "${name}" to match`);
      expect(shortcut(`style_apply.${id}`).keys).toBeNull();
      expect(shortcut(`style_update.${id}`).keys).toBeNull();
      // A menu shows Apply with the style's own keys, as Google Docs does.
      for (const platform of ["mac", "other"] as const) {
        expect(keysFor(`style_apply.${id}`, platform)).toBe(keysFor(`style.${id}`, platform));
        expect(ariaKeyShortcuts(`style_apply.${id}`, platform)).toBe(
          ariaKeyShortcuts(`style.${id}`, platform),
        );
        expect(keysFor(`style_update.${id}`, platform)).toBeNull();
      }
    }
    expect(keysFor("style_apply.heading1", "mac")).toBe("⌘⌥1");
    expect(keysFor("style_apply.title", "mac")).toBeNull();
    // The keys stay the style's: no press means Apply, and the shortcut list shows it once.
    const list = shortcutList("").flatMap((g) => g.items.map((s) => s.id));
    expect(list.filter((id) => id.startsWith("style_apply."))).toEqual([]);
    expect(
      [
        shortcut("styles.save_firm_defaults"),
        shortcut("styles.use_firm_defaults"),
        shortcut("styles.reset"),
      ].map((s) => [s.label, s.keys]),
    ).toEqual([
      ["Save as the firm's default styles", null],
      ["Use the firm's default styles", null],
      ["Reset styles", null],
    ]);
  });

  it("has the table's commands, with no keys", () => {
    const table = [
      ["table", "Table"],
      ["table.insert_row_above", "Insert row above"],
      ["table.insert_row_below", "Insert row below"],
      ["table.insert_column_left", "Insert column left"],
      ["table.insert_column_right", "Insert column right"],
      ["table.delete_row", "Delete row"],
      ["table.delete_column", "Delete column"],
      ["table.delete_table", "Delete table"],
      ["table.merge_cells", "Merge cells"],
      ["table.unmerge_cells", "Unmerge cells"],
      ["table.header_row", "Header row"],
    ] as const;
    for (const [id, label] of table) {
      expect(shortcut(id).label, id).toBe(label);
      expect(shortcut(id).keys, id).toBeNull();
    }
  });

  it("puts each command in a group the shortcut list knows, the view's under View", () => {
    for (const s of SHORTCUTS) expect(SHORTCUT_GROUPS).toContain(s.group);
    for (const id of ["show_ruler", "show_outline", "show_word_count", "full_screen"] as const)
      expect(shortcut(id).group).toBe("View");
    for (const id of ["open", "cut", "copy", "paste", "page_break", "menu_search"] as const)
      expect(shortcut(id).group).toBe("Common actions");
  });

  it("has the special characters, each with the character it puts in", () => {
    expect(Object.values(SPECIAL_CHARACTERS)).toEqual([
      "§",
      "¶",
      "©",
      "®",
      "™",
      "—",
      "–",
      "“",
      "”",
    ]);
    for (const id of Object.keys(SPECIAL_CHARACTERS) as ShortcutId[]) {
      expect(id.startsWith("special_characters.")).toBe(true);
      expect(shortcut(id).keys).toBeNull();
    }
    expect(shortcut("special_characters.section").label).toBe("Section sign");
  });

  it("has an entry for every toolbar control, in Google Docs' order", () => {
    const ids = new Set<string>(SHORTCUTS.map((s) => s.id));
    for (const id of TOOLBAR_IDS) expect(ids.has(id), id).toBe(true);
    expect(new Set(TOOLBAR_IDS).size).toBe(TOOLBAR_IDS.length);
    expect(TOOLBAR_GROUPS.flat()).toEqual(TOOLBAR_IDS);
    expect(TOOLBAR_IDS).toEqual([
      "undo",
      "redo",
      "print",
      "paint_format",
      "zoom",
      "style",
      "font_family",
      "font_size.decrease",
      "font_size",
      "font_size.increase",
      "bold",
      "italic",
      "underline",
      "text_color",
      "highlight_color",
      "link",
      "align",
      "line_spacing",
      "list.checklist",
      "list.bulleted",
      "list.numbered",
      "indent.decrease",
      "indent.increase",
      "clear_formatting",
    ]);
  });

  it("names the keys for screen readers", () => {
    expect(ariaKeyShortcuts("bold", "mac")).toBe("Meta+B");
    expect(ariaKeyShortcuts("list.numbered", "other")).toBe("Control+Shift+7");
    expect(ariaKeyShortcuts("style.heading2", "mac")).toBe("Meta+Alt+2");
    expect(ariaKeyShortcuts("zoom", "mac")).toBeUndefined();
  });
});

describe("matchShortcut", () => {
  it("finds every command from its own keys, on a Mac and elsewhere", () => {
    for (const platform of ["mac", "other"] as const) {
      for (const s of SHORTCUTS) {
        if (!s.keys) continue;
        expect(
          matchShortcut(press(s.keys[platform], platform), platform),
          `${s.id}: ${s.keys[platform]}`,
        ).toBe(s.id);
      }
    }
  });

  it("redoes with Ctrl+Shift+Z too, off a Mac, and names Ctrl+Y", () => {
    expect(matchShortcut(press("Ctrl+Shift+Z", "other"), "other")).toBe("redo");
    expect(matchShortcut(press("Ctrl+Y", "other"), "other")).toBe("redo");
    expect(matchShortcut(press("Ctrl+Z", "other"), "other")).toBe("undo");
    expect(keysFor("redo", "other")).toBe("Ctrl+Y");
    expect(matchShortcut(press("Ctrl+Shift+Z", "other"), "mac")).toBeNull();
  });

  it("wants ⌘ on a Mac and Ctrl elsewhere, and every modifier exactly", () => {
    const b = { key: "b", code: "KeyB", altKey: false, shiftKey: false };
    expect(matchShortcut({ ...b, metaKey: true, ctrlKey: false }, "mac")).toBe("bold");
    expect(matchShortcut({ ...b, metaKey: false, ctrlKey: true }, "mac")).toBeNull();
    expect(matchShortcut({ ...b, metaKey: false, ctrlKey: true }, "other")).toBe("bold");
    expect(matchShortcut({ ...b, metaKey: true, ctrlKey: false }, "other")).toBeNull();
    expect(
      matchShortcut({ ...b, metaKey: true, ctrlKey: false, shiftKey: true }, "mac"),
    ).toBeNull();
    expect(matchShortcut({ ...b, metaKey: false, ctrlKey: false }, "mac")).toBeNull();
  });

  it("reads keys the way a keyboard sends them", () => {
    // ⌥ on a Mac turns 1 into ¡; Shift turns 7 into &: the key's place still says which.
    expect(
      matchShortcut(
        { key: "¡", code: "Digit1", metaKey: true, ctrlKey: false, altKey: true, shiftKey: false },
        "mac",
      ),
    ).toBe("style.heading1");
    expect(
      matchShortcut(
        { key: "&", code: "Digit7", metaKey: true, ctrlKey: false, altKey: false, shiftKey: true },
        "mac",
      ),
    ).toBe("list.numbered");
    // Chrome on a Mac reports ⌘⇧Z as a lowercase z.
    expect(
      matchShortcut(
        { key: "z", code: "KeyZ", metaKey: true, ctrlKey: false, altKey: false, shiftKey: true },
        "mac",
      ),
    ).toBe("redo");
    // A Latin layout that isn't QWERTY (Dvorak): the letter typed counts, not the key's place.
    expect(
      matchShortcut(
        { key: "b", code: "KeyN", metaKey: true, ctrlKey: false, altKey: false, shiftKey: false },
        "mac",
      ),
    ).toBe("bold");
    expect(
      matchShortcut(
        { key: "q", code: "KeyB", metaKey: true, ctrlKey: false, altKey: false, shiftKey: false },
        "mac",
      ),
    ).toBeNull();
    // A layout without Latin letters (Russian): the key's place.
    expect(
      matchShortcut(
        { key: "и", code: "KeyB", metaKey: false, ctrlKey: true, altKey: false, shiftKey: false },
        "other",
      ),
    ).toBe("bold");
    expect(
      matchShortcut(
        { key: ">", code: "Period", metaKey: true, ctrlKey: false, altKey: false, shiftKey: true },
        "mac",
      ),
    ).toBe("font_size.increase");
  });

  it("reads ⌥ on a Mac by the key's place: ⌥/ types ÷", () => {
    const alt = { metaKey: false, ctrlKey: false, altKey: true, shiftKey: false };
    expect(matchShortcut({ key: "÷", code: "Slash", ...alt }, "mac")).toBe("menu_search");
    expect(matchShortcut({ key: "/", code: "Slash", ...alt }, "other")).toBe("menu_search");
    // Another key that happens to type a slash with ⌥ isn't ⌥/.
    expect(matchShortcut({ key: "/", code: "Digit7", ...alt }, "mac")).toBeNull();
  });

  it("finds ⌘Enter, a named key", () => {
    expect(
      matchShortcut(
        {
          key: "Enter",
          code: "Enter",
          metaKey: true,
          ctrlKey: false,
          altKey: false,
          shiftKey: false,
        },
        "mac",
      ),
    ).toBe("page_break");
    expect(
      matchShortcut(
        {
          key: "Enter",
          code: "Enter",
          metaKey: false,
          ctrlKey: true,
          altKey: false,
          shiftKey: false,
        },
        "other",
      ),
    ).toBe("page_break");
  });

  it("ignores keys that aren't in the table, and bare keys", () => {
    expect(
      matchShortcut(
        { key: "q", code: "KeyQ", metaKey: true, ctrlKey: false, altKey: false, shiftKey: false },
        "mac",
      ),
    ).toBeNull();
    expect(
      matchShortcut(
        { key: "b", code: "KeyB", metaKey: false, ctrlKey: false, altKey: false, shiftKey: false },
        "other",
      ),
    ).toBeNull();
    expect(
      matchShortcut(
        {
          key: "Meta",
          code: "MetaLeft",
          metaKey: true,
          ctrlKey: false,
          altKey: false,
          shiftKey: false,
        },
        "mac",
      ),
    ).toBeNull();
  });
});

describe("shortcutList", () => {
  it("is every row with keys, grouped in Google Docs' order", () => {
    const list = shortcutList("");
    expect(list.map((g) => g.group)).toEqual(
      SHORTCUT_GROUPS.filter((group) => SHORTCUTS.some((s) => s.group === group && s.keys)),
    );
    const listed = list.flatMap((g) => g.items.map((s) => s.id));
    expect(listed).toEqual(
      SHORTCUTS.filter((s) => s.keys)
        .map((s) => s.id)
        .sort(byGroup),
    );
    for (const g of list) for (const s of g.items) expect(s.group).toBe(g.group);
  });

  it("filters by label as you type, case and accent blind", () => {
    const ids = (query: string) => shortcutList(query).flatMap((g) => g.items.map((s) => s.id));
    expect(ids("indent")).toEqual(["indent.decrease", "indent.increase"]);
    expect(ids("  INDENT ")).toEqual(["indent.decrease", "indent.increase"]);
    expect(ids("héading 1")).toEqual(["style.heading1"]);
    expect(ids("paste")).toEqual(["paste", "paste_plain", "format.paste"]);
    expect(ids("no such command")).toEqual([]);
    // Rows without keys aren't in the list, whatever is typed.
    expect(ids("zoom")).toEqual([]);
  });
});

/** Orders ids as the shortcut list does: by group, then as the table has them. */
function byGroup(a: string, b: string): number {
  const at = (id: string) => SHORTCUTS.findIndex((s) => s.id === id);
  const group = (id: string) => SHORTCUT_GROUPS.indexOf(SHORTCUTS[at(id)]!.group);
  return group(a) - group(b) || at(a) - at(b);
}
