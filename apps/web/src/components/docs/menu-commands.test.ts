// @vitest-environment jsdom
import { MENUS, menuCommands, type ShortcutId } from "@spector/core/docs";
import { Editor, type JSONContent } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import StarterKit from "@tiptap/starter-kit";
import { afterEach, describe, expect, it, vi } from "vitest";
import { dayIn, ownTimeZone } from "./chips";
import {
  disabledReason,
  hasCommand,
  isActive,
  isEnabled,
  isToggle,
  runCommand,
  runFromKeys,
  type DocUi,
  type DocView,
} from "./commands";
import { DOC_EXTENSIONS } from "./doc-body";
import { findStateOf, PLAIN_FIND, setFind } from "./extensions/find-highlight";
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
    print: vi.fn(),
    saveNow: vi.fn(),
    share: vi.fn(),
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
    toggleAssistant: vi.fn(),
    rewriteSelection: null,
    askSelection: null,
    helpMeWrite: null,
    draftWithAi: null,
    proofread: null,
    fillBlanks: null,
    translate: null,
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

describe("Spector on what's selected", () => {
  it("is about the text, so it's off while a header or a footnote is being edited", () => {
    const nested = open(doc("In the header"));
    const text = open(doc("Client shall pay."));
    select(text, 1, 7);
    const ui = { ...fakeUi(), rewriteSelection: vi.fn(), askSelection: vi.fn() };
    for (const id of ["explain_selection", "ask_selection", "rewrite.plainer"] as ShortcutId[]) {
      expect(isEnabled(id, text, ui), id).toBe(true);
      const inHeader = { ...ui, nestedEditor: () => nested };
      expect(isEnabled(id, text, inHeader), id).toBe(false);
      expect(disabledReason(id, text, inHeader), id).toBe("Not in a header or footer");
      expect(runCommand(id, text, inHeader), id).toBe(false);
    }
    expect(ui.askSelection).not.toHaveBeenCalled();
    expect(runCommand("explain_selection", text, ui)).toBe(true);
    nested.destroy();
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

describe("commands Google Docs has by keyboard", () => {
  /** An editor with everything a document can hold. */
  function full(content: JSONContent, editable = true): Editor {
    editor = new Editor({ extensions: DOC_EXTENSIONS, content, editable });
    return editor;
  }

  it("opens Share and saves from anywhere, also where the text can't be edited, but doesn't share what's in the trash", () => {
    const e = open(doc("Some text"), false);
    const ui = fakeUi();
    expect([isEnabled("share", e, ui), isEnabled("save", e, ui)]).toEqual([true, true]);
    runCommand("share", e, ui);
    expect(ui.share).toHaveBeenCalledOnce();
    expect(runFromKeys("save", e, ui)).toBe(true);
    expect(ui.saveNow).toHaveBeenCalledOnce();
    expect(isEnabled("share", e, fakeUi({}, true))).toBe(false);
  });

  it("changes the letters' case only with something selected", () => {
    const e = open(doc("some text"));
    const ui = fakeUi();
    expect(isEnabled("case.upper", e, ui)).toBe(false);
    select(e, 1, 5);
    expect(isEnabled("case.upper", e, ui)).toBe(true);
    runCommand("case.upper", e, ui);
    expect(e.getText()).toBe("SOME text");
    runCommand("case.lower", e, ui);
    expect(e.getText()).toBe("some text");
    runCommand("case.title", e, ui);
    expect(e.getText()).toBe("Some text");
  });

  it("copies formatting and pastes it as often as it's asked for", () => {
    const e = full({
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "Bold", marks: [{ type: "bold" }] }, text(" one two")] },
      ],
    });
    const ui = fakeUi();
    select(e, 6, 9);
    runCommand("format.paste", e, ui);
    expect(ui.notify).toHaveBeenCalledWith("Copy some formatting first");
    select(e, 1, 5);
    runCommand("format.copy", e, ui);
    select(e, 6, 9);
    runCommand("format.paste", e, ui);
    // With nothing selected, the word at the caret takes it.
    select(e, 11, 11);
    runCommand("format.paste", e, ui);
    const marked = ((e.getJSON() as JSONContent).content![0]!.content ?? []).filter((n) => n.marks?.length).map((n) => n.text);
    expect(marked).toEqual(["Bold", "one", "two"]);
    expect(ui.notify).toHaveBeenCalledOnce();
  });

  it("ticks the checklist item at the caret, and unticks only when every one selected is ticked", () => {
    const item = (t: string, checked: boolean, ...inside: JSONContent[]): JSONContent => ({
      type: "taskItem",
      attrs: { checked },
      content: [{ type: "paragraph", content: [text(t)] }, ...inside],
    });
    const list = (...items: JSONContent[]): JSONContent => ({ type: "taskList", content: items });
    const e = full({
      type: "doc",
      content: [list(item("File", false, list(item("Serve", false))), item("Docket", true)), { type: "paragraph", content: [text("After")] }],
    });
    const ui = fakeUi();
    const place = (t: string) => {
      let at = 0;
      e.state.doc.descendants((n, pos) => {
        if (n.isText && n.text === t) at = pos;
      });
      return at;
    };
    const ticked = () => {
      const on: string[] = [];
      e.state.doc.descendants((n) => {
        if (n.type.name === "taskItem" && n.attrs.checked) on.push(n.firstChild!.textContent);
      });
      return on;
    };
    select(e, place("Serve"), place("Serve"));
    runCommand("list.check", e, ui);
    // Its own box, not the box of the item it's under.
    expect(ticked()).toEqual(["Serve", "Docket"]);
    select(e, place("File"), place("Docket") + 2);
    runCommand("list.check", e, ui);
    expect(ticked()).toEqual(["File", "Serve", "Docket"]);
    runCommand("list.check", e, ui);
    expect(ticked()).toEqual([]);
    e.commands.undo();
    expect(ticked()).toEqual(["File", "Serve", "Docket"]);
    // Outside a checklist the key is left alone.
    select(e, place("After"), place("After"));
    expect(runFromKeys("list.check", e, ui)).toBe(false);
  });

  it("opens the link at the caret in a tab of its own, and leaves the key alone where there's none", () => {
    const opened = vi.spyOn(window, "open").mockReturnValue(null);
    const e = full({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [{ type: "text", text: "The rule", marks: [{ type: "link", attrs: { href: "https://court.example/rule" } }] }, text(" says so")],
        },
      ],
    });
    const ui = fakeUi();
    select(e, 14, 14);
    expect(runFromKeys("open_link", e, ui)).toBe(false);
    select(e, 3, 3);
    expect(runFromKeys("open_link", e, ui)).toBe(true);
    expect(opened).toHaveBeenCalledExactlyOnceWith("https://court.example/rule", "_blank", "noopener,noreferrer");
    opened.mockRestore();
  });

  it("goes from match to match while find is open, and opens find when it isn't", () => {
    const e = full(doc("rent and rent and rent"));
    const ui = fakeUi();
    runCommand("find_next", e, ui);
    expect(ui.openFind).toHaveBeenCalledOnce();
    setFind(e, "rent", PLAIN_FIND);
    const at = () => findStateOf(e.state).current;
    const first = at();
    runCommand("find_next", e, ui);
    expect(at()).not.toBe(first);
    runCommand("find_previous", e, ui);
    expect(at()).toBe(first);
    expect(ui.openFind).toHaveBeenCalledOnce();
  });
});
