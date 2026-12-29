// @vitest-environment jsdom
import { SPECTOR_STYLES, parseStyles, type DocStyles } from "@spector/core/docs";
import { Editor, type JSONContent } from "@tiptap/core";
import { Color, FontFamily, FontSize, TextStyle } from "@tiptap/extension-text-style";
import { TextSelection } from "@tiptap/pm/state";
import StarterKit from "@tiptap/starter-kit";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  currentFontFamily,
  currentFontSize,
  setFontFamily,
  isEnabled,
  isShown,
  runCommand,
  type DocUi,
} from "./commands";
import { DocumentAttributes, replaceDocument } from "./extensions/document";
import { NamedStyle } from "./extensions/named-style";
import { styleVariables, stylesOf } from "./extensions/styles";

/*
 * Paragraph styles on a real editor (Task 15): the document's styles on its top node, drawn from CSS
 * variables; Update "<style>" to match takes the selected text's look and clears the marks that now
 * repeat it; Use the firm's default styles and Reset styles replace them; each is one undo step, and
 * the styles save with the content.
 */

let editor: Editor | null = null;
function open(content: JSONContent): Editor {
  editor = new Editor({
    extensions: [
      StarterKit,
      DocumentAttributes,
      NamedStyle,
      TextStyle,
      FontFamily,
      FontSize,
      Color,
    ],
    content,
  });
  return editor;
}
afterEach(() => {
  editor?.destroy();
  editor = null;
});

function testUi(firm: DocStyles | null = null, admin = true) {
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
    inTrash: () => false,
    isShown: () => false,
    show: vi.fn(),
    openShortcuts: vi.fn(),
    openMenuSearch: vi.fn(),
    clipboardRefused: vi.fn(),
    openTable: vi.fn(),
    firmStyles: () => firm,
    mayEditFirmStyles: () => admin,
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

type Mark = { type: string; attrs?: Record<string, unknown> };
const t = (text: string, ...marks: Mark[]): JSONContent => ({
  type: "text",
  text,
  ...(marks.length ? { marks } : {}),
});
const h1 = (...content: JSONContent[]): JSONContent => ({
  type: "heading",
  attrs: { level: 1 },
  content,
});
const p = (...content: JSONContent[]): JSONContent => ({ type: "paragraph", content });
const doc = (...content: JSONContent[]): JSONContent => ({ type: "doc", content });
const bold: Mark = { type: "bold" };
const italic: Mark = { type: "italic" };
const look = (attrs: Record<string, unknown>): Mark => ({ type: "textStyle", attrs });

const select = (e: Editor, from: number, to: number) =>
  e.view.dispatch(e.state.tr.setSelection(TextSelection.create(e.state.doc, from, to)));
/** Each text node's text and marks, as saved. */
const texts = (e: Editor) => {
  const out: { text: string; marks: string[] }[] = [];
  e.state.doc.descendants((node) => {
    if (node.isText)
      out.push({
        text: node.text ?? "",
        marks: node.marks.map((m) =>
          m.type.name === "textStyle"
            ? `textStyle ${JSON.stringify(
                Object.fromEntries(
                  Object.entries(m.attrs)
                    .filter(([, v]) => v != null)
                    .sort(([a], [b]) => a.localeCompare(b)),
                ),
              )}`
            : m.type.name,
        ),
      });
  });
  return out;
};

const FIRM: DocStyles = (() => {
  const styles = parseStyles(null);
  styles.normal = { ...styles.normal, font: "Times New Roman", size: 11 };
  return styles;
})();

describe("a document's styles", () => {
  it("are Spector's for a document without its own, and save with the content once set", () => {
    const e = open(doc(p(t("Text"))));
    expect(stylesOf(e.state.doc)).toEqual(SPECTOR_STYLES);
    expect(e.getJSON().attrs?.styles).toBeNull();
    const ui = testUi(FIRM);
    expect(runCommand("styles.use_firm_defaults", e, ui)).toBe(true);
    expect(e.getJSON().attrs?.styles).toEqual(FIRM);
    // Opened again, they come with the text.
    const other = new Editor({ extensions: [StarterKit, DocumentAttributes], content: "" });
    replaceDocument(other, e.getJSON() as never, { emitUpdate: false });
    expect(stylesOf(other.state.doc)).toEqual(FIRM);
    other.destroy();
  });

  it("are drawn from CSS variables, the same string for the same styles", () => {
    const e = open(doc(p(t("Text"))));
    const css = styleVariables(stylesOf(e.state.doc));
    expect(css).toContain("--doc-style-normal-font: var(--font-serif)");
    expect(css).toContain("--doc-style-normal-size: 12pt");
    expect(css).toContain("--doc-style-normal-color: var(--ink)");
    expect(css).toContain("--doc-style-h1-size: 20pt");
    expect(css).toContain("--doc-style-h1-weight: 600");
    expect(css).toContain("--doc-style-h1-style: normal");
    // Spector's Subtitle has no colour of its own: the page's muted ink, light or dark.
    expect(css).toContain("--doc-style-subtitle-color: var(--muted)");
    expect(styleVariables(stylesOf(e.state.doc))).toBe(css);
    // A grey someone picks is that grey.
    const grey = parseStyles(null);
    grey.subtitle = { ...grey.subtitle, color: "#666666" };
    expect(styleVariables(grey)).toContain("--doc-style-subtitle-color: #666666");
    const firm = styleVariables(FIRM);
    expect(firm).toContain("--doc-style-normal-font: 'Times New Roman', serif");
    expect(firm).toContain("--doc-style-normal-size: 11pt");
  });

  it("give the toolbar its size and font where the text sets none", () => {
    const e = open(doc(h1(t("Terms")), p(t("Body"), t(" small", look({ fontSize: "9pt" })))));
    const ui = testUi(FIRM);
    select(e, 2, 2);
    expect(currentFontSize(e)).toBe(20);
    expect(currentFontFamily(e)).toBeNull();
    runCommand("styles.use_firm_defaults", e, ui);
    select(e, 9, 9);
    expect(currentFontSize(e)).toBe(11);
    expect(currentFontFamily(e)).toBe("Times New Roman");
    // A mark still wins.
    select(e, 14, 14);
    expect(currentFontSize(e)).toBe(9);
  });
});

describe("the page's own font, picked from the toolbar", () => {
  const fonts = (e: Editor) => {
    const found: unknown[] = [];
    e.state.doc.descendants((node) => {
      if (node.isText) found.push(node.marks[0]?.attrs.fontFamily ?? null);
    });
    return found;
  };

  it("takes a font off the text, or says the page's where the paragraph's style has another", () => {
    const e = open(doc(p(t("Body", look({ fontFamily: "Georgia" })))));
    select(e, 1, 5);
    setFontFamily(e, null);
    expect(fonts(e)).toEqual([null]);

    runCommand("styles.use_firm_defaults", e, testUi(FIRM));
    expect(currentFontFamily(e)).toBe("Times New Roman");
    setFontFamily(e, null);
    expect(fonts(e)).toEqual(["var(--font-serif)"]);
    expect(currentFontFamily(e)).toBeNull();

    // The style can take it from the text, which then says nothing itself.
    expect(runCommand("style_update.normal", e, testUi())).toBe(true);
    expect(stylesOf(e.state.doc).normal.font).toBeNull();
    expect(fonts(e)).toEqual([null]);
  });
});

describe('Update "<style>" to match', () => {
  it("takes the selected text's look, keeps the style's own where it sets none, and is one undo step", () => {
    const red = look({ color: "#CC0000", fontSize: "24pt", fontFamily: "Georgia" });
    const e = open(
      doc(
        h1(t("Terms", red, italic)),
        p(t("Between the parties.")),
        h1(t("Payment")),
        h1(t("Notices", look({ color: "#cc0000", fontSize: "18pt" }))),
      ),
    );
    select(e, 1, 6);
    expect(runCommand("style_update.heading1", e, testUi())).toBe(true);
    expect(stylesOf(e.state.doc).heading1).toEqual({
      font: "Georgia",
      size: 24,
      bold: true,
      italic: true,
      color: "#cc0000",
    });
    // Normal text is as it was.
    expect(stylesOf(e.state.doc).normal).toEqual(SPECTOR_STYLES.normal);
    // The marks that now say what the style says come off; one that differs (18pt) stays.
    expect(texts(e)).toEqual([
      { text: "Terms", marks: [] },
      { text: "Between the parties.", marks: [] },
      { text: "Payment", marks: [] },
      { text: "Notices", marks: ['textStyle {"fontSize":"18pt"}'] },
    ]);
    e.commands.undo();
    expect(stylesOf(e.state.doc)).toEqual(SPECTOR_STYLES);
    expect(texts(e)[0]!.marks).toEqual([
      'textStyle {"color":"#CC0000","fontFamily":"Georgia","fontSize":"24pt"}',
      "italic",
    ]);
  });

  it("reads the caret's marks with nothing selected, and keeps a font or colour a style can't hold off it", () => {
    const e = open(
      doc(p(t("Plain "), t("bold", bold, look({ fontFamily: "Comic Sans MS", color: "#123456" })))),
    );
    select(e, 9, 9);
    expect(runCommand("style_update.normal", e, testUi())).toBe(true);
    expect(stylesOf(e.state.doc).normal).toEqual({ ...SPECTOR_STYLES.normal, bold: true });
    // The bold mark repeats the style now; the font and colour it can't hold stay on the text.
    expect(texts(e)[1]).toEqual({
      text: "bold",
      marks: ['textStyle {"color":"#123456","fontFamily":"Comic Sans MS"}'],
    });
  });
});

describe("Paragraph styles > Options", () => {
  it("uses the firm's defaults, or Spector's when it has none, each one undo step, and says so", () => {
    const e = open(doc(p(t("Text"))));
    const ui = testUi(FIRM);
    expect(runCommand("styles.use_firm_defaults", e, ui)).toBe(true);
    expect(stylesOf(e.state.doc)).toEqual(FIRM);
    expect(ui.notify).toHaveBeenLastCalledWith("Firm's default styles applied");
    expect(runCommand("styles.reset", e, ui)).toBe(true);
    expect(stylesOf(e.state.doc)).toEqual(SPECTOR_STYLES);
    expect(ui.notify).toHaveBeenLastCalledWith("Styles reset");
    // Nothing to change, and it doesn't say it did.
    runCommand("styles.reset", e, ui);
    expect(ui.notify).toHaveBeenLastCalledWith("This document already has Spector's own styles");
    e.commands.undo();
    expect(stylesOf(e.state.doc)).toEqual(FIRM);

    const none = testUi(null);
    expect(runCommand("styles.use_firm_defaults", e, none)).toBe(true);
    expect(stylesOf(e.state.doc)).toEqual(SPECTOR_STYLES);
  });

  it("saves the document's styles as the firm's, offered to owners and admins only, read-only too", () => {
    const e = open(doc(p(t("Text"))));
    const admin = testUi(null, true);
    runCommand("styles.use_firm_defaults", e, testUi(FIRM));
    e.setEditable(false);
    expect(isShown("styles.save_firm_defaults", admin)).toBe(true);
    expect(isEnabled("styles.save_firm_defaults", e, admin)).toBe(true);
    expect(runCommand("styles.save_firm_defaults", e, admin)).toBe(true);
    expect(admin.saveFirmStyles).toHaveBeenCalledWith(FIRM);
    // Using or resetting changes the document: not while it can't be edited.
    expect(isEnabled("styles.reset", e, admin)).toBe(false);

    const member = testUi(null, false);
    expect(isShown("styles.save_firm_defaults", member)).toBe(false);
    expect(runCommand("styles.save_firm_defaults", e, member)).toBe(false);
    expect(member.saveFirmStyles).not.toHaveBeenCalled();
    expect(isShown("styles.reset", member)).toBe(true);
  });
});
