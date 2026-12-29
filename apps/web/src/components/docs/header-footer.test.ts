// @vitest-environment jsdom
import {
  DEFAULT_PAGE_SETUP,
  NO_HEIGHTS,
  pageBox,
  pageFrame,
  type DocJSON,
  type HeaderFooterAttr,
} from "@spector/core/docs";
import { Editor, type JSONContent } from "@tiptap/core";
import TextAlign from "@tiptap/extension-text-align";
import StarterKit from "@tiptap/starter-kit";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  disabledReason,
  isActive,
  isEnabled,
  runCommand,
  runFromHeaderKeys,
  type DocUi,
} from "./commands";
import { DocumentAttributes, keepTextOnSettings, setDocAttribute } from "./extensions/document";
import {
  changesOnlyHeaders,
  FROM_DOCUMENT,
  headerFooterWords,
  headersOf,
  placePageNumbersIn,
  receiveHeaderFooter,
  sendHeaderFooter,
} from "./extensions/header-footer";
import { headerExtensions } from "./extensions/header-schema";
import { PageLayout, pageLayoutKey, pageLayoutOf, setPageGeometry } from "./extensions/page-layout";
import { headerFooterAt } from "./header-footer";

/*
 * Headers and footers on real editors (Task 16): a header's editor has no history, its changes being
 * steps of the document's; a run of them is one undo step, undone from either; the text's DOM stays
 * as it is through them; and the commands act on the header while one is being edited.
 */

const text = (value: string, ...marks: string[]): JSONContent => ({
  type: "text",
  text: value,
  ...(marks.length ? { marks: marks.map((type) => ({ type })) } : {}),
});
const p = (...content: JSONContent[]): JSONContent => ({ type: "paragraph", content });
const doc = (...content: JSONContent[]): JSONContent => ({ type: "doc", content });

const made: Editor[] = [];
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, "clipboard");
  for (const editor of made.splice(0)) editor.destroy();
});

function open(content: JSONContent): Editor {
  const editor = new Editor({
    element: document.createElement("div"),
    extensions: [
      StarterKit,
      TextAlign.configure({ types: ["paragraph"] }),
      DocumentAttributes,
      PageLayout,
    ],
    content,
  });
  made.push(editor);
  return editor;
}

/** A header's editor over a document, wired as header-footer-editor.tsx wires it. */
function openHeader(main: Editor, attr: HeaderFooterAttr = "header", itsUi?: DocUi): Editor {
  const ui = itsUi ?? uiWith(() => header);
  let sending = false;
  const header: Editor = new Editor({
    element: document.createElement("div"),
    extensions: headerExtensions({
      platform: "mac",
      run: (id) => runFromHeaderKeys(id, main, ui),
      refused: () => undefined,
    }),
    onUpdate: ({ editor, transaction }) => {
      if (transaction.getMeta(FROM_DOCUMENT)) return;
      sending = true;
      sendHeaderFooter(main, editor, attr, transaction.getMeta("composition"));
      sending = false;
    },
  });
  made.push(header);
  receiveHeaderFooter(header, main.state.doc.attrs[attr]);
  main.on("transaction", () => {
    if (!sending) receiveHeaderFooter(header, main.state.doc.attrs[attr]);
  });
  return header;
}

const type = (editor: Editor, value: string) => {
  for (const char of value) editor.view.dispatch(editor.state.tr.insertText(char));
};
const textOf = (content: DocJSON | null) =>
  content?.content?.map((n) => n.content?.map((c) => c.text ?? `[${c.type}]`).join("") ?? "");

function uiWith(header: () => Editor | null) {
  return {
    nestedEditor: header,
    nestedOnly: changesOnlyHeaders,
    openHeaderFooter: vi.fn(() => true),
    leaveNested: vi.fn(),
    clipboardRefused: vi.fn(),
    openLink: vi.fn(),
  } as unknown as DocUi &
    Record<"openHeaderFooter" | "leaveNested" | "clipboardRefused", ReturnType<typeof vi.fn>>;
}

describe("a header's own link and formatting", () => {
  it("opens the link at the header's caret, not the body's, and doesn't copy the body's formatting", () => {
    const opened = vi.spyOn(window, "open").mockReturnValue(null);
    const link = (value: string, href: string) => ({ type: "text", text: value, marks: [{ type: "link", attrs: { href } }] });
    const main = open(doc(p(link("The rule", "https://court.example/rule"))));
    main.commands.setTextSelection(3);
    setDocAttribute(main, "header", doc(p(text("See "), link("the firm", "https://firm.example/"))));
    const header = openHeader(main);
    const ui = uiWith(() => header);
    header.commands.setTextSelection(2);
    expect(runFromHeaderKeys("open_link", main, ui)).toBe(false);
    header.commands.setTextSelection(7);
    expect(runFromHeaderKeys("open_link", main, ui)).toBe(true);
    expect(opened).toHaveBeenCalledExactlyOnceWith("https://firm.example/", "_blank", "noopener,noreferrer");
    expect(isEnabled("format.copy", main, ui)).toBe(false);
    expect(runFromHeaderKeys("format.copy", main, ui)).toBe(false);
    opened.mockRestore();
  });
});

describe("the document's settings", () => {
  it("change without the text being drawn again, and the text still follows its own changes", () => {
    const main = open(doc(p(text("One")), p(text("Two"))));
    const blocks = [...main.view.dom.children];
    setDocAttribute(main, "header", doc(p(text("Confidential"))));
    expect([...main.view.dom.children]).toEqual(blocks);
    expect(main.view.dom.children[0]).toBe(blocks[0]);

    main.view.dispatch(main.state.tr.insertText("!", 4).setDocAttribute("footer", doc(p())));
    expect(main.view.dom.children[0]).toBe(blocks[0]);
    expect(main.view.dom.textContent).toBe("One!Two");
    main.commands.undo();
    expect(main.view.dom.textContent).toBe("OneTwo");
  });

  it("leave the text to ProseMirror's own redraw where its view isn't the one this knows", () => {
    const view = (parts: object) => {
      const docView = { node: {}, update: () => false, updateInner: () => undefined, ...parts };
      const kept = keepTextOnSettings({ docView } as unknown as Editor["view"]);
      return { kept, own: Object.hasOwn(docView, "keepsText") };
    };
    expect(view({ damage: 0 })).toEqual({ kept: true, own: true });
    // Its mark of what must be redrawn under another name: without it, a stale text would be kept.
    expect(view({ dirty: 0 })).toEqual({ kept: false, own: false });
    expect(view({ damage: 0, updateInner: undefined })).toEqual({ kept: false, own: false });
  });
});

describe("a header's editor", () => {
  it("puts what's typed in the document's settings, never in its text", () => {
    const main = open(doc(p(text("Body"))));
    const header = openHeader(main);
    type(header, "Marrow & Lisle");
    expect(textOf(headersOf(main.state.doc.attrs).header)).toEqual(["Marrow & Lisle"]);
    expect(main.state.doc.textContent).toBe("Body");
    expect(main.getJSON().attrs?.header).toEqual(main.state.doc.attrs.header);
  });

  it("undoes a run of typing in one step, through the document's history, and shows it", () => {
    vi.useFakeTimers({ now: 1_000_000 });
    const main = open(doc(p(text("Body"))));
    const header = openHeader(main);
    type(header, "Draft");
    vi.advanceTimersByTime(2000);
    type(header, " two");
    expect(header.state.doc.textContent).toBe("Draft two");

    main.commands.undo();
    expect(header.state.doc.textContent).toBe("Draft");
    main.commands.undo();
    expect(header.state.doc.textContent).toBe("");
    expect(main.state.doc.attrs.header).toBeNull();
    expect(main.state.doc.textContent).toBe("Body");
    main.commands.redo();
    expect(header.state.doc.textContent).toBe("Draft");
  });

  it("undoes an input method's composition in one step, however long it took", () => {
    vi.useFakeTimers({ now: 1_000_000 });
    const main = open(doc(p(text("Body"))));
    const header = openHeader(main);
    const compose = (value: string, id: number) =>
      header.view.dispatch(header.state.tr.insertText(value).setMeta("composition", id));
    for (const value of ["に", "ほ", "ん"]) {
      compose(value, 1);
      vi.advanceTimersByTime(2000);
    }
    compose("語", 2);
    main.commands.undo();
    expect(header.state.doc.textContent).toBe("にほん");
    main.commands.undo();
    expect(header.state.doc.textContent).toBe("");
  });

  it("leaves an address that isn't a link in the document as it is", () => {
    const main = open(doc(p(text("Body"))));
    setDocAttribute(main, "header", doc(p(text("www.example.com and more"))));
    const header = openHeader(main);
    const linked = () => JSON.stringify(header.getJSON()).includes('"link"');
    expect(linked()).toBe(false);
    header.commands.clearContent(true);
    type(header, "www.example.com ");
    expect(linked()).toBe(true);
    // As the bar's "Remove link" does.
    header.chain().setTextSelection(3).extendMarkRange("link").unsetLink().run();
    expect(linked()).toBe(false);
    expect(textOf(headersOf(main.state.doc.attrs).header)).toEqual(["www.example.com "]);
    expect(JSON.stringify(main.state.doc.attrs.header)).not.toContain('"link"');
  });

  it("is read aloud a line at a time, its page fields by name", () => {
    const field = (name: string): JSONContent => ({ type: name });
    const lines = doc(
      p(text("Marrow & Lisle "), text("LLP", "bold")),
      p(),
      p(text("Page "), field("pageNumber"), text(" of "), field("pageCount")),
    );
    expect(headerFooterWords(lines as DocJSON)).toEqual([
      "Marrow & Lisle LLP",
      "Page [page number] of [page count]",
    ]);
  });

  it("keeps the header's undo steps apart from the text's", () => {
    const main = open(doc(p(text("Body"))));
    const header = openHeader(main);
    main.view.dispatch(main.state.tr.insertText("A", 1));
    type(header, "Head");
    main.view.dispatch(main.state.tr.insertText("B", 1));
    main.commands.undo();
    expect(main.state.doc.textContent).toBe("ABody");
    expect(header.state.doc.textContent).toBe("Head");
    main.commands.undo();
    expect(header.state.doc.textContent).toBe("");
    expect(main.state.doc.textContent).toBe("ABody");
  });

  it("stores nothing for a header with nothing in it", () => {
    const main = open(doc(p(text("Body"))));
    const header = openHeader(main);
    const before = main.state.doc;
    header.commands.splitBlock();
    expect(main.state.doc).toBe(before);
    type(header, "x");
    header.commands.clearContent(true);
    expect(main.state.doc.attrs.header).toBeNull();
  });

  it("takes paragraphs, bold, italic, underline and links, and drops the rest of a paste", () => {
    const main = open(doc(p(text("Body"))));
    const header = openHeader(main);
    header.commands.insertContent(
      "<h1>Title</h1><ul><li><s>Item</s> <b>bold</b></li></ul><table><tr><td>Cell</td></tr></table>",
    );
    const types = new Set<string>();
    header.state.doc.descendants((node) => {
      types.add(node.type.name);
      for (const mark of node.marks) types.add(mark.type.name);
    });
    expect([...types].sort()).toEqual(["bold", "paragraph", "text"]);
  });
});

describe("undo and redo in a header", () => {
  /** The browser's own undo or redo, as its Edit menu asks for it. */
  const browsers = (editor: Editor, inputType: "historyUndo" | "historyRedo") => {
    const event = new InputEvent("beforeinput", { inputType, bubbles: true, cancelable: true });
    editor.view.dom.dispatchEvent(event);
    return event.defaultPrevented;
  };

  it("do nothing past the end, and never leave the key to the browser", () => {
    const main = open(doc(p(text("Body"))));
    setDocAttribute(main, "header", doc(p(text("Acme"))));
    const stored = open(main.getJSON());
    const header = openHeader(stored);
    const ui = uiWith(() => header);
    expect(isEnabled("undo", stored, ui)).toBe(false);
    for (const id of ["undo", "redo"] as const)
      expect(runFromHeaderKeys(id, stored, ui), id).toBe(true);
    expect(header.state.doc.textContent).toBe("Acme");
    expect(stored.state.doc.attrs.header).toEqual(doc(p(text("Acme"))));
  });

  it("from the browser's own menu are the document's", () => {
    const main = open(doc(p(text("Body"))));
    const header = openHeader(main);
    type(header, "Acme");
    expect(browsers(header, "historyUndo")).toBe(true);
    expect(header.state.doc.textContent).toBe("");
    expect(browsers(header, "historyUndo")).toBe(true);
    expect(browsers(header, "historyRedo")).toBe(true);
    expect(header.state.doc.textContent).toBe("Acme");
    expect(textOf(headersOf(main.state.doc.attrs).header)).toEqual(["Acme"]);
  });

  it("stay in the header while they change headers, and go to the text once they change it", () => {
    const main = open(doc(p(text("Body"))));
    main.view.dispatch(main.state.tr.insertText("A sentence. ", 1));
    let editing: Editor | null = null;
    const ui = uiWith(() => editing);
    ui.leaveNested.mockImplementation(() => (editing = null));
    const header = openHeader(main, "header", ui);
    editing = header;
    type(header, "Head");
    setDocAttribute(main, "differentFirstPage", true);
    const scrolls: boolean[] = [];
    main.on("transaction", ({ transaction }) => scrolls.push(transaction.scrolledIntoView));

    expect(runFromHeaderKeys("undo", main, ui)).toBe(true);
    expect(runFromHeaderKeys("undo", main, ui)).toBe(true);
    expect(headersOf(main.state.doc.attrs)).toMatchObject({
      header: null,
      differentFirstPage: false,
    });
    expect(ui.leaveNested).not.toHaveBeenCalled();
    expect(scrolls).toEqual([false, false]);

    expect(runFromHeaderKeys("undo", main, ui)).toBe(true);
    expect(ui.leaveNested).toHaveBeenCalledTimes(1);
    expect(main.state.doc.textContent).toBe("Body");
    expect(scrolls).toEqual([false, false, true]);

    // Redo, from a header opened again.
    editing = header;
    expect(runFromHeaderKeys("redo", main, ui)).toBe(true);
    expect(ui.leaveNested).toHaveBeenCalledTimes(2);
    expect(main.state.doc.textContent).toBe("A sentence. Body");
    editing = header;
    expect(runFromHeaderKeys("redo", main, ui)).toBe(true);
    expect(ui.leaveNested).toHaveBeenCalledTimes(2);
    expect(header.state.doc.textContent).toBe("Head");
  });
});

describe("Edit's items in a header", () => {
  /** The system's clipboard, holding text as the menu's Copy wrote it. */
  function clipboard() {
    const held: Record<string, Blob> = {};
    // jsdom has none, and ProseMirror makes one for a paste it's handed.
    vi.stubGlobal("ClipboardEvent", class extends Event {});
    vi.stubGlobal(
      "ClipboardItem",
      class {
        constructor(readonly data: Record<string, Blob>) {}
      },
    );
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        write: ([item]: { data: Record<string, Blob> }[]) =>
          Promise.resolve(void Object.assign(held, item!.data)),
        read: () =>
          Promise.resolve([
            { types: Object.keys(held), getType: (type: string) => Promise.resolve(held[type]) },
          ]),
        readText: () => held["text/plain"]!.text(),
      },
    });
    return () => held["text/plain"]?.text();
  }

  it("act on it, on by its own selection, and leave the text as it is", async () => {
    const copied = clipboard();
    const main = open(doc(p(text("A clause of the text"))));
    const header = openHeader(main);
    const ui = uiWith(() => header);
    type(header, "Marrow Lisle");
    main.commands.setTextSelection({ from: 1, to: 9 });
    const inText = main.state.doc.textContent;

    // Nothing selected in the header, though there is in the text.
    for (const id of ["cut", "copy", "delete"] as const)
      expect(isEnabled(id, main, ui), id).toBe(false);
    for (const id of ["paste", "paste_plain", "select_all"] as const)
      expect(isEnabled(id, main, ui), id).toBe(true);
    expect(disabledReason("copy", main, ui)).toBeNull();

    header.commands.setTextSelection({ from: 1, to: 7 });
    expect(isEnabled("copy", main, ui)).toBe(true);
    expect(runCommand("copy", main, ui)).toBe(true);
    await vi.waitFor(async () => expect(await copied()).toBe("Marrow"));

    expect(runCommand("delete", main, ui)).toBe(true);
    expect(header.state.doc.textContent).toBe(" Lisle");
    expect(runCommand("select_all", main, ui)).toBe(true);
    expect(main.state.selection).toMatchObject({ from: 1, to: 9 });
    expect(runCommand("cut", main, ui)).toBe(true);
    await vi.waitFor(() => expect(main.state.doc.attrs.header).toBeNull());
    expect(await copied()).toBe(" Lisle");

    expect(runCommand("paste", main, ui)).toBe(true);
    await vi.waitFor(() => expect(header.state.doc.textContent).toBe(" Lisle"));
    expect(main.state.doc.textContent).toBe(inText);
  });

  it("Paste without formatting takes no marks, the caret's included", async () => {
    clipboard();
    const main = open(doc(p(text("Body"))));
    const header = openHeader(main);
    const ui = uiWith(() => header);
    type(header, "Bold");
    header.commands.setTextSelection({ from: 1, to: 5 });
    header.commands.toggleBold();
    runCommand("copy", main, ui);
    header.commands.setTextSelection(5);
    runCommand("paste_plain", main, ui);
    await vi.waitFor(() =>
      expect(headersOf(main.state.doc.attrs).header).toEqual(
        doc(p(text("Bold", "bold"), text("Bold"))),
      ),
    );
  });
});

describe("the commands", () => {
  it("number the pages as one undo step, shown in a header being edited", () => {
    const main = open(doc(p(text("Body"))));
    const header = openHeader(main);
    placePageNumbersIn(main, "top_from_2");
    const set = headersOf(main.state.doc.attrs);
    expect(textOf(set.header)).toEqual(["[pageNumber]"]);
    expect(set).toMatchObject({ differentFirstPage: true, firstHeader: null });
    expect(header.getJSON().content?.[0]?.content).toEqual([{ type: "pageNumber" }]);
    main.commands.undo();
    expect(headersOf(main.state.doc.attrs)).toMatchObject({
      header: null,
      differentFirstPage: false,
    });
  });

  it("number from page 2 after every page, and make no undo step when there's nothing to change", () => {
    const main = open(doc(p(text("Body"))));
    setDocAttribute(main, "differentFirstPage", true);
    placePageNumbersIn(main, "top");
    expect(headersOf(main.state.doc.attrs).firstHeader).not.toBeNull();
    expect(placePageNumbersIn(main, "top_from_2")).toBe(true);
    expect(headersOf(main.state.doc.attrs)).toMatchObject({ firstHeader: null });

    const before = main.state;
    expect(placePageNumbersIn(main, "top_from_2")).toBe(false);
    expect(main.state).toBe(before);
    main.commands.undo();
    expect(textOf(headersOf(main.state.doc.attrs).firstHeader)).toEqual(["[pageNumber]"]);
  });

  it("put a page count only where a header or footer is being edited", () => {
    const main = open(doc(p(text("Body"))));
    const header = openHeader(main, "footer");
    let editing: Editor | null = null;
    const ui = uiWith(() => editing);
    expect(isEnabled("page_count", main, ui)).toBe(false);
    expect(disabledReason("page_count", main, ui)).toBe("Only in a header or footer");
    expect(runCommand("page_count", main, ui)).toBe(false);

    editing = header;
    type(header, "Page 1 of ");
    expect(isEnabled("page_count", main, ui)).toBe(true);
    expect(runCommand("page_count", main, ui)).toBe(true);
    type(header, ".");
    expect(textOf(headersOf(main.state.doc.attrs).footer)).toEqual(["Page 1 of [pageCount]."]);
  });

  it("format the header being edited, and are off where a header can't take them", () => {
    const main = open(doc(p(text("Body"))));
    const header = openHeader(main);
    let editing: Editor | null = header;
    const ui = uiWith(() => editing);
    type(header, "Head");
    header.commands.setTextSelection({ from: 1, to: 5 });
    expect(runCommand("bold", main, ui)).toBe(true);
    expect(runCommand("align.center", main, ui)).toBe(true);
    expect(isActive("bold", main, ui)).toBe(true);
    expect(isActive("align.center", main, ui)).toBe(true);
    expect(headersOf(main.state.doc.attrs).header).toEqual(
      doc({ ...p(text("Head", "bold")), attrs: { textAlign: "center" } }),
    );
    expect(main.isActive("bold")).toBe(false);

    for (const id of ["list.bulleted", "align.justify", "style.heading1", "link"] as const) {
      expect(isEnabled(id, main, ui), id).toBe(false);
      expect(disabledReason(id, main, ui), id).toBe("Not in a header or footer");
      expect(runCommand(id, main, ui), id).toBe(false);
      // Its key stops there: ⌘K isn't the app's search from a header.
      expect(runFromHeaderKeys(id, main, ui), id).toBe(true);
    }
    expect(runFromHeaderKeys("paste", main, ui)).toBe(false);

    expect(runFromHeaderKeys("undo", main, ui)).toBe(true);
    expect(isActive("align.center", main, ui)).toBe(false);

    editing = null;
    expect(isEnabled("list.bulleted", main, ui)).toBe(true);
    expect(isActive("bold", main, ui)).toBe(false);
  });

  it("open a header, or number pages, only where there are pages", () => {
    const main = open(doc(p(text("Body"))));
    const ui = uiWith(() => null);
    for (const id of ["header", "footer", "page_numbers.top"] as const) {
      expect(isEnabled(id, main, ui), id).toBe(false);
      expect(disabledReason(id, main, ui), id).toBe("Not shown without pages");
    }
    setPageGeometry(main, { textHeight: 864, gap: 204, textWidth: 624, scale: 1 });
    expect(runCommand("header", main, ui)).toBe(true);
    expect(ui.openHeaderFooter).toHaveBeenCalledWith("header");
    expect(runCommand("page_numbers.bottom", main, ui)).toBe(true);
    expect(textOf(headersOf(main.state.doc.attrs).footer)).toEqual(["[pageNumber]"]);
  });
});

describe("the pages drawn", () => {
  it("are told when the layout is done, even when its last work moved no page", async () => {
    const editor = open(doc(p(text("One.")), p(text("Two."))));
    const geometry = { textHeight: 864, gap: 216, textWidth: 624, scale: 1 };
    const layout = () => editor.view.dom.getAttribute("data-layout");
    setPageGeometry(editor, { ...geometry, first: { textHeight: 864, gap: 216 } });
    await vi.waitFor(() => expect(layout()).toBe("done"));

    // A change that moves no page: the layout sends no transaction (typing would pay for it).
    const pagesDone = vi.fn(() => pageLayoutOf(editor.state));
    const laidOut = vi.fn();
    editor.on("pagesDone", pagesDone);
    editor.commands.insertContentAt(1, "More. ");
    expect(layout()).toBe("pending");
    editor.on("transaction", laidOut);
    await vi.waitFor(() => expect(layout()).toBe("done"));
    expect(laidOut).not.toHaveBeenCalled();
    expect(pagesDone).toHaveBeenCalledTimes(1);
    expect(pagesDone).toHaveReturnedWith({ pages: 1, done: true });
  });
});

describe("the caret followed as pages move it", () => {
  it("isn't, when it's a header that changed the pages", () => {
    const editor = open(doc(p(text("One."))));
    const geometry = (top: number) => ({
      textHeight: 960 - top,
      gap: 108 + top,
      first: { textHeight: 960 - top, gap: 108 + top },
      textWidth: 624,
      scale: 1,
    });
    const follows = () => pageLayoutKey.getState(editor.state)?.follow;
    setPageGeometry(editor, geometry(96));
    editor.view.dispatch(editor.state.tr.insertText("More. ", 1).scrollIntoView());
    expect(follows()).toBe(true);
    setPageGeometry(editor, geometry(120));
    expect(follows()).toBe(false);
  });
});

describe("where a click is", () => {
  const box = pageBox(DEFAULT_PAGE_SETUP);
  const at = (y: number, header = 0) =>
    headerFooterAt(y, {
      box,
      frame: pageFrame(box, { ...NO_HEIGHTS, firstHeader: header }, true),
      pages: 2,
    });

  it("is a page's header in its top margin and its footer in its bottom one", () => {
    expect(at(10)).toEqual({ page: 0, kind: "header" });
    expect(at(96)).toBeNull();
    expect(at(1056 - 10)).toEqual({ page: 0, kind: "footer" });
    // The desk between the pages.
    expect(at(1056 + 6)).toBeNull();
    expect(at(1068 + 10)).toEqual({ page: 1, kind: "header" });
    expect(at(1068 + 1056 + 20)).toBeNull();
  });

  it("is in a header taller than the margin, on the pages that draw it", () => {
    expect(at(140, 100)).toEqual({ page: 0, kind: "header" });
    expect(at(1068 + 140, 100)).toBeNull();
  });
});
