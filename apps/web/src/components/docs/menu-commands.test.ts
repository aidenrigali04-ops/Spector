// @vitest-environment jsdom
import { MENUS, menuCommands, type ShortcutId } from "@spector/core/docs";
import { Editor, type JSONContent } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import StarterKit from "@tiptap/starter-kit";
import { afterEach, describe, expect, it, vi } from "vitest";
import { dayIn, ownTimeZone } from "./chips";
import {
  hasCommand,
  isActive,
  isEnabled,
  isToggle,
  runCommand,
  runFromKeys,
  type DocUi,
  type DocView,
} from "./commands";
import { DocChips } from "./extensions/mention";
import { PageBreak } from "./extensions/page-break";

/*
 * The menus' commands (Task 8) on a real editor: each menu item has a command, the browser keeps its
 * own clipboard keys, the File items ask the page, the View items are the person's toggles, and the
 * Insert items put in what they name.
 */

const text = (value: string): JSONContent => ({ type: "text", text: value });
const doc = (...paragraphs: string[]): JSONContent => ({
  type: "doc",
  content: paragraphs.map((p) => ({ type: "paragraph", content: p ? [text(p)] : [] })),
});

let editor: Editor | null = null;
function open(content: JSONContent, editable = true): Editor {
  editor = new Editor({
    extensions: [
      StarterKit,
      PageBreak,
      DocChips({ onOpen: () => undefined, items: () => [], render: () => ({}) }),
    ],
    content,
    editable,
  });
  return editor;
}
afterEach(() => {
  editor?.destroy();
  editor = null;
});

/** A page around the editor that records what was asked of it. */
function fakeUi(shown: Partial<Record<DocView, boolean>> = {}, inTrash = false) {
  const views = {
    ruler: true,
    outline: true,
    wordCount: false,
    fullScreen: false,
    spelling: true,
    ...shown,
  };
  return {
    openLink: vi.fn(),
    openPageSetup: vi.fn(),
    download: vi.fn(),
    openFind: vi.fn(),
    openReplace: vi.fn(),
    openWordCount: vi.fn(),
    openChip: vi.fn(),
    newDocument: vi.fn(),
    openDocument: vi.fn(),
    makeCopy: vi.fn(),
    rename: vi.fn(),
    move: vi.fn(),
    trash: vi.fn(),
    inTrash: () => inTrash,
    isShown: (view: DocView) => views[view],
    show: vi.fn((view: DocView, on: boolean) => {
      views[view] = on;
    }),
    openShortcuts: vi.fn(),
    openMenuSearch: vi.fn(),
    clipboardRefused: vi.fn(),
    openTable: vi.fn(),
    firmStyles: () => null,
    mayEditFirmStyles: () => true,
    saveFirmStyles: vi.fn(),
    notify: vi.fn(),
    openHeaderFooter: vi.fn(() => true),
    leaveNested: vi.fn(),
    nestedEditor: () => null,
    nestedOnly: () => false,
    openNote: vi.fn(() => false),
    openSpellCheck: vi.fn(),
    openFirmDictionary: vi.fn(),
    spelling: () => null,
    chooseImages: vi.fn(),
    openImageAlt: vi.fn(),
    openImageSize: vi.fn(),
    openMergeField: vi.fn(),
    openClauses: vi.fn(),
    saveAsClause: vi.fn(),
    saveAsTemplate: vi.fn(),
    images: { upload: vi.fn(), resolve: vi.fn(async () => ({})), notify: vi.fn() },
    addComment: vi.fn(),
    openComments: vi.fn(),
    canComment: () => true,
    mode: () => "editing",
    setMode: () => undefined,
    reviewSuggestions: () => undefined,
    phone: () => false,
    author: () => null,
    openVersions: vi.fn(),
    nameVersion: vi.fn(),
  } satisfies DocUi;
}

const select = (e: Editor, from: number, to: number) =>
  e.view.dispatch(e.state.tr.setSelection(TextSelection.create(e.state.doc, from, to)));

describe("the menus' commands", () => {
  it("has a command for every menu item: only what works is shown", () => {
    const missing = MENUS.flatMap((m) => menuCommands(m.items)).filter((id) => !hasCommand(id));
    expect(missing).toEqual([]);
  });

  it("shows a check for a toggle, but not for Insert > Link, which opens the link box", () => {
    for (const id of ["bold", "show_ruler", "paint_format"] as ShortcutId[])
      expect(isToggle(id), id).toBe(true);
    for (const id of ["link", "full_screen", "undo", "word_count"] as ShortcutId[])
      expect(isToggle(id), id).toBe(false);
  });

  it("leaves the clipboard's keys and Select all's to the browser", () => {
    const e = open(doc("Some text"));
    const ui = fakeUi();
    select(e, 1, 5);
    for (const id of ["cut", "copy", "paste", "paste_plain", "select_all"] as ShortcutId[])
      expect(runFromKeys(id, e, ui)).toBe(false);
    expect(e.state.doc.textContent).toBe("Some text");
    expect(e.state.selection.from).toBe(1);
    // A key the editor owns still runs.
    expect(runFromKeys("bold", e, ui)).toBe(true);
    expect(e.isActive("bold")).toBe(true);
  });
});

describe("File", () => {
  it("asks the page, and works in text changed elsewhere", () => {
    const e = open(doc("Text"), false);
    const ui = fakeUi();
    for (const [id, call] of [
      ["new_document", ui.newDocument],
      ["open", ui.openDocument],
      ["make_copy", ui.makeCopy],
      ["rename", ui.rename],
      ["move", ui.move],
      ["trash", ui.trash],
    ] as const) {
      expect(isEnabled(id, e, ui)).toBe(true);
      expect(runCommand(id, e, ui)).toBe(true);
      expect(call).toHaveBeenCalledOnce();
    }
  });

  it("can't copy, rename, move or trash a document in the trash, and can still open another", () => {
    const e = open(doc("Text"), false);
    const ui = fakeUi({}, true);
    for (const id of ["make_copy", "rename", "move", "trash"] as const) {
      expect(isEnabled(id, e, ui)).toBe(false);
      expect(runCommand(id, e, ui)).toBe(false);
    }
    expect(ui.makeCopy).not.toHaveBeenCalled();
    expect(isEnabled("new_document", e, ui)).toBe(true);
    expect(isEnabled("open", e, ui)).toBe(true);
  });
});

describe("Tools > Spelling and grammar", () => {
  it("opens Spell check, turning the underlines on first, in text that can be edited only", () => {
    const e = open(doc("Text"));
    const ui = fakeUi({ spelling: false });
    expect(runCommand("spell_check", e, ui)).toBe(true);
    expect(ui.show).toHaveBeenCalledWith("spelling", true);
    expect(ui.openSpellCheck).toHaveBeenCalledOnce();
    expect(isEnabled("spell_check", open(doc("Text"), false), fakeUi())).toBe(false);
  });

  it("shows and hides the underlines, with a check, and opens the firm's dictionary anywhere", () => {
    const e = open(doc("Text"), false);
    const ui = fakeUi();
    expect(isToggle("show_spelling")).toBe(true);
    expect(isActive("show_spelling", e, ui)).toBe(true);
    expect(runCommand("show_spelling", e, ui)).toBe(true);
    expect(isActive("show_spelling", e, ui)).toBe(false);
    expect(runCommand("firm_dictionary", e, ui)).toBe(true);
    expect(ui.openFirmDictionary).toHaveBeenCalledOnce();
  });
});

describe("Edit", () => {
  it("has nothing to cut, copy or delete without a selection", () => {
    const e = open(doc("Text"));
    const ui = fakeUi();
    for (const id of ["cut", "copy", "delete"] as const) expect(isEnabled(id, e, ui)).toBe(false);
    select(e, 1, 3);
    for (const id of ["cut", "copy", "delete"] as const) expect(isEnabled(id, e, ui)).toBe(true);
  });

  it("copies from text that can't be edited, and cuts only from text that can", () => {
    const e = open(doc("Text"), false);
    select(e, 1, 3);
    expect(isEnabled("copy", e, fakeUi())).toBe(true);
    expect(isEnabled("cut", e, fakeUi())).toBe(false);
    expect(isEnabled("paste", e, fakeUi())).toBe(false);
  });

  it("deletes the selection", () => {
    const e = open(doc("Some text"));
    select(e, 1, 6);
    expect(runCommand("delete", e, fakeUi())).toBe(true);
    expect(e.state.doc.textContent).toBe("text");
  });

  it("selects all, in text that can't be edited too", () => {
    const e = open(doc("One", "Two"), false);
    expect(runCommand("select_all", e, fakeUi())).toBe(true);
    expect(e.state.selection.from).toBe(0);
    expect(e.state.selection.to).toBe(e.state.doc.content.size);
  });

  it("says when the browser won't let the menu copy", async () => {
    const e = open(doc("Some text"));
    select(e, 1, 5);
    const ui = fakeUi();
    Object.defineProperty(navigator, "clipboard", {
      value: { write: () => Promise.reject(new DOMException("No", "NotAllowedError")) },
      configurable: true,
    });
    vi.stubGlobal("ClipboardItem", class {});
    try {
      expect(runCommand("cut", e, ui)).toBe(true);
      await vi.waitFor(() => expect(ui.clipboardRefused).toHaveBeenCalledWith("cut"));
      expect(e.state.doc.textContent).toBe("Some text");
    } finally {
      Reflect.deleteProperty(navigator, "clipboard");
      vi.unstubAllGlobals();
    }
  });
});

describe("View", () => {
  it("is the person's toggles, shown checked when on, and works read-only", () => {
    const e = open(doc("Text"), false);
    const ui = fakeUi({ ruler: true, outline: false, wordCount: true });
    expect(isActive("show_ruler", e, ui)).toBe(true);
    expect(isActive("show_outline", e, ui)).toBe(false);
    expect(isActive("show_word_count", e, ui)).toBe(true);
    expect(isEnabled("show_ruler", e, ui)).toBe(true);
    runCommand("show_ruler", e, ui);
    runCommand("show_outline", e, ui);
    expect(ui.show).toHaveBeenNthCalledWith(1, "ruler", false);
    expect(ui.show).toHaveBeenNthCalledWith(2, "outline", true);
    expect(isActive("show_ruler", e, ui)).toBe(false);
  });

  it("goes full screen", () => {
    const e = open(doc("Text"), false);
    const ui = fakeUi();
    expect(runCommand("full_screen", e, ui)).toBe(true);
    expect(ui.show).toHaveBeenCalledWith("fullScreen", true);
  });
});

describe("Insert", () => {
  it("puts a special character in at the caret", () => {
    const e = open(doc("A B"));
    e.commands.setTextSelection(2);
    expect(runCommand("special_characters.em_dash", e, fakeUi())).toBe(true);
    expect(runCommand("special_characters.section", e, fakeUi())).toBe(true);
    expect(e.state.doc.textContent).toBe("A—§ B");
  });

  it("puts a horizontal line and a page break in", () => {
    const e = open(doc("Before", "After"));
    e.commands.setTextSelection(7);
    expect(runCommand("horizontal_line", e, fakeUi())).toBe(true);
    expect(runCommand("page_break", e, fakeUi())).toBe(true);
    const types = e.getJSON().content?.map((n) => n.type);
    expect(types).toContain("horizontalRule");
    expect(types).toContain("pageBreak");
  });

  it("puts today's date chip in, as the @ menu's Today does", () => {
    const e = open(doc("Due "));
    e.commands.setTextSelection(5);
    expect(runCommand("insert_date", e, fakeUi())).toBe(true);
    const inline: JSONContent[] = e.getJSON().content?.[0]?.content ?? [];
    const chip = inline.find((n) => n.type === "mention");
    expect(chip?.attrs).toMatchObject({ kind: "date", date: dayIn(ownTimeZone(), new Date()) });
  });

  it("types an @ for the chip menu, after a space where a word ends", () => {
    const e = open(doc("Call"));
    e.commands.setTextSelection(5);
    expect(runCommand("smart_chips", e, fakeUi())).toBe(true);
    expect(e.state.doc.textContent).toBe("Call @");
    const blank = open(doc(""));
    blank.commands.setTextSelection(1);
    runCommand("smart_chips", blank, fakeUi());
    expect(blank.state.doc.textContent).toBe("@");
  });

  it("puts nothing in text that can't be edited", () => {
    const e = open(doc("Text"), false);
    for (const id of [
      "insert_date",
      "smart_chips",
      "page_break",
      "special_characters.em_dash",
    ] as const)
      expect(isEnabled(id, e, fakeUi())).toBe(false);
  });
});

describe("Help", () => {
  it("opens the shortcut list and menu search, read-only too", () => {
    const e = open(doc("Text"), false);
    const ui = fakeUi();
    expect(runCommand("shortcuts", e, ui)).toBe(true);
    expect(runCommand("menu_search", e, ui)).toBe(true);
    expect(ui.openShortcuts).toHaveBeenCalledOnce();
    expect(ui.openMenuSearch).toHaveBeenCalledOnce();
  });
});
