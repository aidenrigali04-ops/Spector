import {
  MERGE_FIELD,
  PAGE_FONT_FAMILY,
  SPECIAL_CHARACTERS,
  parseStyles,
  stepFontSize,
  type ContentsStyle,
  type DocStyles,
  type HeaderFooterKind,
  type LetterCase,
  type NamedStyle,
  type NumberingScheme,
  type PageNumberPlacement,
  type RewriteStyle,
  type ShortcutId,
  type SpecialCharacterId,
} from "@spector/core/docs";
import { getMarkAttributes, getMarkRange, type Editor } from "@tiptap/core";
import { redoNoScroll, undoNoScroll } from "@tiptap/pm/history";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { TextSelection, type Transaction } from "@tiptap/pm/state";
import { canInsertClause } from "./clauses";
import { chipAttrs, dayIn, ownTimeZone, type ChipAttrs } from "./chips";
import { copySelection, pasteClipboard, pastePlainClipboard } from "./clipboard";
import { canInsertContents } from "./extensions/contents";
import { canInsertImage, selectedImage, type ImageHost } from "./extensions/image";
import { isSuggesting, type SuggestionAuthor } from "./extensions/suggestions";
import {
  bodyState,
  canInsertFootnote,
  insertFootnote,
  isFootnote,
  isMarkOn,
  outsideNotes,
  textOf,
} from "./extensions/footnote";
import { findStateOf, revealCurrentMatch, stepFind } from "./extensions/find-highlight";
import { insertPageField, placePageNumbersIn } from "./extensions/header-footer";
import { DEFAULT_LINE_SPACING, lineSpacingOf, type LineSpacing } from "./extensions/line-spacing";
import { insertChip } from "./extensions/mention";
import {
  continueNumbering,
  currentHeadingNumbering,
  currentListScheme,
  inNumberedList,
  restartNumbering,
  setHeadingNumbering,
  setListScheme,
} from "./extensions/numbering";
import { pageLayoutKey } from "./extensions/page-layout";
import type { SpellingHost } from "./extensions/spelling";
import { isPainting } from "./extensions/paint-format";
import {
  pointsOf,
  setStyles,
  styleOfBlock,
  stylesOf,
  updateStyleToMatch,
} from "./extensions/styles";
import {
  hasHeaderRow,
  inTable,
  selectsCells,
  tableCommand,
  toggleHeaderRow,
} from "./extensions/table";

import { setLetterCase } from "./letter-case";
import { holdWords, spotsOf } from "./rewrite-selection";

export { pointsOf };

/*
 * What the editor can do, by the ids in @spector/core's shortcut table: the toolbar, the key
 * handler and the menus (Task 8) all call these, so a command does the same thing whichever way
 * it's asked for. Commands work on the editor's selection and never move the keyboard: whoever
 * asked decides where focus goes next (the toolbar keeps it, a menu gives it back to the text).
 *
 * - runCommand(id, editor, ui): does it; false when there's no such command or it can't run now.
 * - runFromKeys(id, editor, ui): the same for a key press, except the keys the browser does itself
 *   (⌘C, ⌘X, ⌘V, ⌘⇧V, ⌘A), which ProseMirror's own clipboard and selection handling take.
 * - isActive(id, editor, ui): whether a toggle (Bold, Checklist, Heading 1, Show ruler…) is on.
 * - isEnabled(id, editor, ui): whether it can run (nothing to undo; a document that can't be
 *   edited).
 * - The valued controls (font, size, colors, style, spacing, link) have their own setters and
 *   readers below, which the menus' submenus call too.
 *
 * While a header or footer is being edited (header-footer.tsx), a command that works on text acts on
 * it where it can (bold, italic, underline, alignment, Page count, Edit's items), runs as ever where
 * its change is the document's (undo, page numbers), and is off otherwise, with the reason.
 */

/** What a command may ask of the screen around the editor. */
export interface DocUi {
  /** Opens the link box at the selection (Insert link, ⌘K). */
  openLink: () => void;
  /** Opens File > Page setup. */
  openPageSetup: () => void;
  /** Opens the find box at the top right of the page (Find, ⌘F); again, it takes the keyboard back. */
  openFind: () => void;
  /** Opens Edit > Find and replace (⌘⇧H). */
  openReplace: () => void;
  /** Opens Tools > Word count (⌘⇧C). */
  openWordCount: () => void;
  /** Opens what a person, client, matter or document chip names in the preview (a date chip has its picker). */
  openChip: (chip: ChipAttrs) => void;
  /** Saves at once (⌘S), though every change is saved as it's typed. */
  saveNow: () => void;
  /** Print (⌘P): the pages as they're drawn. */
  print: () => void;
  /** File > Share: opens the Share dialog. */
  share: () => void;
  /** File > New document: asks where to file it, then opens it here. */
  newDocument: () => void;
  /** File > Open (⌘O): finds another document to open. */
  openDocument: () => void;
  /** File > Make a copy: copies this document and opens the copy. */
  makeCopy: () => void;
  /** File > Download: the document as a Word file or a PDF, from its last save (doc-download.ts). */
  download: (format: "docx" | "pdf") => void;
  /** File > Rename: the title takes the keyboard, selected. */
  rename: () => void;
  /** File > Move: asks where to file it. */
  move: () => void;
  /** File > Move to trash: trashes it and goes to the Docs home, with Undo. */
  trash: () => void;
  /** The document is in the trash: it can't be copied, renamed, moved or trashed. */
  inTrash: () => boolean;
  /** Whether a part of the page is shown: the ruler, the outline, the word count, full screen. */
  isShown: (view: DocView) => boolean;
  /** Shows or hides it (the first three are the person's, kept in this browser). */
  show: (view: DocView, on: boolean) => void;
  /** Help > Keyboard shortcuts (⌘/). */
  openShortcuts: () => void;
  /** Help > Search the menus (⌥/). */
  openMenuSearch: () => void;
  /**
   * The browser wouldn't let the page use the clipboard: the page says which keys to use instead.
   * `keys` when it was ⌘⇧V itself, read from the clipboard where the browser didn't paste.
   */
  clipboardRefused: (id: ClipboardCommand, from?: "menu" | "keys") => void;
  /** Insert > Table: the grid picker. */
  openTable: () => void;
  /** The firm's default paragraph styles as the page last heard them; null when it has none. */
  firmStyles: () => DocStyles | null;
  /** Whether this person may save the firm's default styles (owners and admins; the database decides). */
  mayEditFirmStyles: () => boolean;
  /** Paragraph styles > Options > Save as the firm's default styles: the page saves them and says so. */
  saveFirmStyles: (styles: DocStyles) => void;
  /** Says what a command did, in the page's toast ("Styles reset"). */
  notify: (message: string) => void;
  /**
   * Insert > Headers & footers: opens the header or footer of the caret's page, to edit in place;
   * false where there are no pages (Pageless, a narrow window).
   */
  openHeaderFooter: (kind: HeaderFooterKind) => boolean;
  /** Back to the text from the header, footer or footnote being edited in place: the text takes the keyboard. */
  leaveNested: () => void;
  /** The header's, footer's or footnote's own editor while one is being edited in place, else null. */
  nestedEditor: () => Editor | null;
  /** Whether a change (an undo) touches only what's being edited in place: the headers, or the open footnote. */
  nestedOnly: (tr: Transaction) => boolean;
  /** Opens the footnote whose reference is at `pos`, to edit in place, with the keyboard; false where there's none. */
  openNote: (pos: number) => boolean;
  /** Tools > Spelling and grammar > Spell check (⌘⌥X): the dialog that steps through the misspellings. */
  openSpellCheck: () => void;
  /** Tools > Spelling and grammar > Firm dictionary. */
  openFirmDictionary: () => void;
  /** What spelling needs of the page while Show spelling suggestions is on; null while it's off. */
  spelling: () => SpellingHost | null;
  /** Insert > Image > Upload from computer: the browser's file picker, its images uploaded at the caret. */
  chooseImages: () => void;
  /** Format > Image > Alt text (⌘⌥Y) and Size: their dialogs, for the selected image. */
  openImageAlt: () => void;
  openImageSize: () => void;
  /** Insert > Merge field: the field picker. */
  openMergeField: () => void;
  /** Insert > Clause: the firm's clause library, searched. */
  openClauses: () => void;
  /** Insert > Save as clause: names what's selected and puts it in the library. */
  saveAsClause: () => void;
  /** File > Save as template: names it and files it in the gallery. */
  saveAsTemplate: () => void;
  /** Where the text's images go up, and how another document's are made this one's. Read once. */
  images: ImageHost;
  /** Insert > Comment (⌘⌥M): a new comment on what's selected, or the word at the cursor. */
  addComment: () => void;
  /** Open comment history (⌘⌥⇧A): every thread, open and resolved. */
  openComments: () => void;
  /** Whether this person may comment here now (not on a document in the trash). */
  canComment: () => boolean;
  /** File > Version history > See version history (⌘⌥⇧H). */
  openVersions: () => void;
  /** File > Version history > Name current version. */
  nameVersion: () => void;
  /** View > Mode: Editing, Suggesting or Viewing, this person's, as Google Docs has it. */
  mode: () => DocMode;
  setMode: (mode: DocMode) => void;
  /** Tools > Ask Spector (⌘J): opens the assistant beside the page, or puts it away. Null where it's off. */
  toggleAssistant: (() => void) | null;
  /** Insert > Help me write: a card at the caret that takes a request; null where that's off. */
  helpMeWrite: (() => void) | null;
  /** Insert > Draft with AI: a whole document from a request, beside the page; null where that's off. */
  draftWithAi: (() => void) | null;
  /** Tools > Spelling and grammar > Proofread with AI: what it finds is listed beside the page; null where that's off. */
  proofread: (() => void) | null;
  /** Tools > Fill in the blanks with AI: what the records have for each is listed beside the page; null where that's off. */
  fillBlanks: (() => void) | null;
  /** Tools > Translate document; null where it's off. */
  translate: (() => void) | null;
  /** Rewrites what's selected, as a suggestion to look at first: one of the menu's ways, or with null in their own words. Null where that's off. */
  rewriteSelection: ((style: RewriteStyle | null) => void) | null;
  /** Explains what's selected, or takes a question about it, beside the page; null where Ask Spector is off. */
  askSelection: ((how: "explain" | "ask") => void) | null;
  /** Tools > Review suggested edits: the count, Accept all, Reject all, and each in turn. */
  reviewSuggestions: () => void;
  /** Who's editing, as a suggestion they make is signed. Read once. */
  author: () => SuggestionAuthor | null;
  /** Whether the window is a phone's, where editing is text only. */
  phone: () => boolean;
}

/**
 * How this person works on the document (View > Mode): Editing changes it, Suggesting marks each change for
 * someone to accept or reject, Viewing reads it as it would be with every suggestion accepted.
 */
export type DocMode = "editing" | "suggesting" | "viewing";

/**
 * A part of the page View shows or hides, and Tools > Spelling and grammar > Show spelling suggestions (the
 * underlines, the person's).
 */
export type DocView = "ruler" | "outline" | "wordCount" | "fullScreen" | "spelling";

/** Edit's items that use the clipboard. */
export type ClipboardCommand = "cut" | "copy" | "paste" | "paste_plain";

/**
 * Runs an editor command from outside the editor's own controls: `window.dispatchEvent(new
 * CustomEvent(DOC_COMMAND_EVENT, { detail: { id } }))`. The open editor runs it as if its menu had.
 */
export const DOC_COMMAND_EVENT = "spector:docs-command";

export interface DocCommand {
  run: (editor: Editor, ui: DocUi) => boolean;
  /** `ui` is there when a menu asks; the toolbar asks about the text's own toggles only. */
  isActive?: (editor: Editor, ui?: DocUi) => boolean;
  isEnabled?: (editor: Editor, ui?: DocUi) => boolean;
  /** False for one that doesn't change the document (Print): it works when the document can't be edited. */
  edits?: boolean;
  /**
   * Its keys are the browser's own (⌘C, ⌘V, ⌘A): a key press is left to the browser and
   * ProseMirror.
   */
  browserKeys?: boolean;
  /**
   * False when `isActive` lights the toolbar's button but the menu item isn't a check (Insert >
   * Link opens the link box, on a link or not).
   */
  menuCheck?: false;
  /** Whether the menus offer it to this person at all (Save as the firm's default styles). */
  isShown?: (ui: DocUi) => boolean;
  /** Why it can't run now, said beside it in a menu ("Not in a table"); null to say nothing. */
  whyDisabled?: (editor: Editor) => string | null;
  /**
   * While a header or footer is being edited: what it does there, on that editor, whether it's on
   * there and whether it can run; "document" when it runs as ever (its change is the document's: undo,
   * page numbers); "off" when it's about the text, which isn't what's being worked on. Unset, a command that
   * changes text is off there.
   */
  inHeader?:
    | "document"
    | "off"
    | {
        run: (header: Editor, ui: DocUi) => boolean;
        isActive?: (header: Editor) => boolean;
        isEnabled?: (header: Editor) => boolean;
      };
}

/* ───────────────────────────── readers ───────────────────────────── */

const TEXT_BLOCKS = new Set(["paragraph", "heading"]);
export type Alignment = "left" | "center" | "right" | "justify";

/** The paragraph style where the selection starts. */
export function currentStyle(editor: Editor): NamedStyle {
  return styleOfBlock(editor.state.selection.$from.parent) ?? "normal";
}

/** The size where the selection starts: what's set on the text, or its paragraph style's. */
export function currentFontSize(editor: Editor): number {
  return (
    pointsOf(editor.getAttributes("textStyle").fontSize) ??
    stylesOf(editor.state.doc)[currentStyle(editor)].size
  );
}

/** The font where the selection starts: what's set on the text, or its paragraph style's; null is the page's own. */
export function currentFontFamily(editor: Editor): string | null {
  const family = editor.getAttributes("textStyle").fontFamily;
  if (typeof family === "string" && family) return family === PAGE_FONT_FAMILY ? null : family;
  return stylesOf(editor.state.doc)[currentStyle(editor)].font;
}

export function currentTextColor(editor: Editor): string | null {
  const color = editor.getAttributes("textStyle").color;
  return typeof color === "string" && color ? color.toLowerCase() : null;
}

export function currentHighlight(editor: Editor): string | null {
  if (!isMarkOn(editor.state, "highlight")) return null;
  const color = editor.getAttributes("highlight").color;
  return typeof color === "string" && color ? color.toLowerCase() : "#ffff00";
}

export function currentAlign(editor: Editor): Alignment {
  const align = editor.state.selection.$from.parent.attrs.textAlign;
  return align === "center" || align === "right" || align === "justify" ? align : "left";
}

export function currentLineSpacing(editor: Editor): string {
  return (
    lineSpacingOf(editor.state.selection.$from.parent.attrs.lineHeight) ?? DEFAULT_LINE_SPACING
  );
}

/** The link the selection is in (its address and text), or null. */
export function currentLink(
  editor: Editor,
): { href: string; text: string; from: number; to: number } | null {
  const { state } = editor;
  const type = state.schema.marks.link;
  if (!type || !isMarkOn(editor.state, "link")) return null;
  const range =
    getMarkRange(state.selection.$from, type) ??
    getMarkRange(state.doc.resolve(state.selection.from + 1), type);
  if (!range) return null;
  const href = getMarkAttributes(bodyState(state), "link").href;
  return {
    href: typeof href === "string" ? href : "",
    text: textOf(state.doc, range.from, range.to, " "),
    ...range,
  };
}

/* ───────────────────────────── setters ───────────────────────────── */

export function setStyle(editor: Editor, style: NamedStyle): boolean {
  if (style === "heading1" || style === "heading2" || style === "heading3") {
    return editor
      .chain()
      .setHeading({ level: Number(style.slice(-1)) as 1 | 2 | 3 })
      .run();
  }
  return editor
    .chain()
    .setParagraph()
    .updateAttributes("paragraph", { namedStyle: style === "normal" ? null : style })
    .run();
}

/**
 * A font from the list; null is the page's own, which takes any other off. In a style that has a font, that would
 * bring the style's back, so there the text says the page's.
 */
export function setFontFamily(editor: Editor, family: string | null): boolean {
  const own = family ?? (stylesHaveFont(editor) ? PAGE_FONT_FAMILY : null);
  return own ? editor.chain().setFontFamily(own).run() : editor.chain().unsetFontFamily().run();
}

/** Whether a style of the paragraphs in the selection has a font of its own. */
function stylesHaveFont(editor: Editor): boolean {
  const { doc, selection } = editor.state;
  const styles = stylesOf(doc);
  let has = false;
  for (const { $from, $to } of selection.ranges)
    doc.nodesBetween($from.pos, $to.pos, (node) => {
      if (node.isTextblock) has ||= styles[styleOfBlock(node) ?? "normal"].font !== null;
      return !has && !node.isTextblock;
    });
  return has;
}

export function setFontSize(editor: Editor, pt: number): boolean {
  return editor.chain().setFontSize(`${pt}pt`).run();
}

export function setTextColor(editor: Editor, color: string | null): boolean {
  return color ? editor.chain().setColor(color).run() : editor.chain().unsetColor().run();
}

export function setHighlight(editor: Editor, color: string | null): boolean {
  return color
    ? editor.chain().setHighlight({ color }).run()
    : editor.chain().unsetHighlight().run();
}

/** Whether an editor aligns paragraphs: a footnote's doesn't (it's one run of lines). */
export const aligns = (editor: Editor): boolean => "setTextAlign" in editor.commands;

export function setAlign(editor: Editor, align: Alignment): boolean {
  return aligns(editor) && editor.chain().setTextAlign(align).run();
}

export function setLineSpacing(editor: Editor, spacing: LineSpacing): boolean {
  return editor.chain().setLineSpacing(spacing).run();
}

/**
 * An address as typed, made a link: "example.com" is https://example.com, "name@firm.example" a
 * mailto. Only web, mail and phone links: anything else (javascript:, data:) is null.
 */
export function normalizeHref(input: string): string | null {
  const text = input.trim();
  if (!text || /\s/.test(text)) return null;
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(text)?.[1]?.toLowerCase();
  if (scheme) return ["http", "https", "mailto", "tel"].includes(scheme) ? text : null;
  if (/^[^@/]+@[^@/]+\.[^@/]+$/.test(text)) return `mailto:${text}`;
  if (text.startsWith("//")) return `https:${text}`;
  return `https://${text}`;
}

/**
 * Makes the selection (or the link it's in) a link to `href`, with `text` as its words: what's
 * selected is replaced when the text was changed, and inserted when nothing was selected. The caret
 * ends after the link, as in Google Docs. Footnotes among the old words come after the new ones. False
 * when the address isn't one.
 */
export function applyLink(editor: Editor, { text, href }: { text: string; href: string }): boolean {
  const url = normalizeHref(href);
  const type = editor.schema.marks.link;
  if (!url || !type) return false;
  const existing = currentLink(editor);
  const { from, to } = existing ?? editor.state.selection;
  const current = textOf(editor.state.doc, from, to, " ");
  const label = text.trim() || current || url;
  const notes: ProseMirrorNode[] = [];
  if (label !== current)
    outsideNotes(editor.state.doc, from, to, (node) => {
      if (isFootnote(node)) notes.push(node);
    });
  return editor
    .chain()
    .command(({ tr }) => {
      if (label !== current) tr.insertText(label, from, to);
      const end = label === current ? to : from + label.length;
      if (notes.length) tr.insert(end, notes);
      tr.removeMark(from, end, type).addMark(from, end, type.create({ href: url }));
      tr.setSelection(TextSelection.create(tr.doc, end));
      tr.removeStoredMark(type);
      return true;
    })
    .run();
}

/** Takes the link off the text it's on, keeping the words. */
export function removeLink(editor: Editor): boolean {
  return editor.chain().extendMarkRange("link").unsetLink().run();
}

/* ───────────────────────────── the commands ───────────────────────────── */

const toggle = (name: string, run: (editor: Editor) => boolean): DocCommand => ({
  run: (editor) => run(editor),
  // Read off the text alone: what's in a footnote among it is neither here nor there.
  isActive: (editor) =>
    editor.schema.marks[name] ? isMarkOn(editor.state, name) : editor.isActive(name),
});
/** A toggle a header's text has too (bold, italic, underline). */
const headerToggle = (name: string, run: (editor: Editor) => boolean): DocCommand => ({
  ...toggle(name, run),
  inHeader: { run, isActive: (header) => header.isActive(name) },
});

/** The list item the selection is in, for indenting by nesting. */
function listItemAt(editor: Editor): "listItem" | "taskItem" | null {
  const { $from } = editor.state.selection;
  for (let depth = $from.depth; depth > 0; depth--) {
    const name = $from.node(depth).type.name;
    if (name === "listItem" || name === "taskItem") return name;
  }
  return null;
}

const style = (name: NamedStyle): DocCommand => ({
  run: (editor) => setStyle(editor, name),
  isActive: (editor) => currentStyle(editor) === name,
});
/** Paragraph styles > a style > Apply: the same as the style's own command, without its check. */
const applyStyle = (name: NamedStyle): DocCommand => ({ run: (editor) => setStyle(editor, name) });
/** Paragraph styles > a style > Update "<style>" to match. */
const updateStyle = (name: NamedStyle): DocCommand => ({
  run: (editor) => updateStyleToMatch(editor, name),
});
/** Paragraph styles > Options > Use the firm's default styles, or Reset styles: Spector's. */
const replaceStyles = (
  from: (ui: DocUi) => DocStyles | null,
  said: string,
  already: string,
): DocCommand => ({
  run: (editor, ui) => {
    ui.notify(setStyles(editor, parseStyles(from(ui))) ? said : already);
    return true;
  },
});

const NOT_IN_TABLE = "Not in a table";
/** One of Format > Table's items: off, with the reason, when the caret isn't in a table. */
const table = (
  act: Parameters<typeof tableCommand>[0],
  reason: (editor: Editor) => string | null = () => null,
): DocCommand => ({
  ...tableCommand(act),
  whyDisabled: (editor) => (inTable(editor) ? reason(editor) : NOT_IN_TABLE),
});

/** Insert > Image > Upload from computer: anywhere but code. */
const insertImage: DocCommand = {
  run: (_editor, ui) => {
    ui.chooseImages();
    return true;
  },
  isEnabled: (editor) => canInsertImage(editor.state),
  whyDisabled: () => "Not in code",
};

/** Format > Image: on the selected image. */
const imageCommand = (run: DocCommand["run"]): DocCommand => ({
  run: (editor, ui) => (selectedImage(editor.state) ? run(editor, ui) : false),
  isEnabled: (editor) => selectedImage(editor.state) !== null,
  whyDisabled: () => "Select an image first",
});

/** Insert > Table of contents: in the body's own text, not in a table, a list or a quote. */
const contents = (style: ContentsStyle): DocCommand => ({
  run: (editor) => editor.chain().focus().insertTableOfContents(style).run(),
  isEnabled: (editor) => canInsertContents(editor.state),
  whyDisabled: () => "Not in a table, list or quote",
});

const align = (to: Alignment): DocCommand => ({
  run: (editor) => setAlign(editor, to),
  isActive: (editor) => currentAlign(editor) === to,
  // A header's paragraphs are aligned left, centre or right.
  ...(to === "justify"
    ? {}
    : {
        inHeader: {
          run: (header: Editor) => setAlign(header, to),
          isEnabled: aligns,
          isActive: (header: Editor) => currentAlign(header) === to,
        },
      }),
});
const spacing = (to: LineSpacing): DocCommand => ({
  run: (editor) => setLineSpacing(editor, to),
  isActive: (editor) => currentLineSpacing(editor) === to,
});
/** Bullets & numbering > Numbered list > a scheme: checked for the selection's list's. */
const listScheme = (to: NumberingScheme): DocCommand => ({
  run: (editor) => setListScheme(editor, to),
  isActive: (editor) => currentListScheme(editor) === to,
});
/** Paragraph styles > Heading numbering > None or a scheme: checked for the document's. */
const headingNumbering = (to: NumberingScheme | null): DocCommand => ({
  run: (editor) => setHeadingNumbering(editor, to),
  isActive: (editor) => currentHeadingNumbering(editor) === to,
});
const fontStep = (by: 1 | -1): DocCommand => ({
  run: (editor) => setFontSize(editor, stepFontSize(currentFontSize(editor), by)),
});

/** Takes what was set on the text off (a link stays), and the paragraphs' alignment, spacing and indents. Styles and lists stay. */
function clearFormatting(editor: Editor): boolean {
  return editor
    .chain()
    .command(({ tr, state }) => {
      const { from, to, empty } = state.selection;
      if (empty)
        tr.setStoredMarks(state.selection.$from.marks().filter((m) => m.type.name === "link"));
      else
        for (const type of Object.values(state.schema.marks))
          if (type.name !== "link") tr.removeMark(from, to, type);
      state.doc.nodesBetween(from, to, (node, pos) => {
        if (!TEXT_BLOCKS.has(node.type.name)) return true;
        const attrs = { ...node.attrs };
        if ("textAlign" in attrs) attrs.textAlign = null;
        if ("lineHeight" in attrs) attrs.lineHeight = null;
        for (const name of ["indentLeft", "indentFirstLine", "indentRight"])
          if (name in attrs) attrs[name] = 0;
        tr.setNodeMarkup(pos, undefined, attrs);
        return false;
      });
      return true;
    })
    .run();
}

/** Headers and footers are drawn on pages: none on Pageless or in a window too narrow for a page. */
const hasPages = (editor: Editor) => Boolean(pageLayoutKey.getState(editor.state)?.geometry);
const NO_PAGES = "Not shown without pages";
/** Insert > Headers & footers > Header or Footer. */
const headerFooter = (kind: HeaderFooterKind): DocCommand => ({
  run: (_editor, ui) => ui.openHeaderFooter(kind),
  isEnabled: hasPages,
  whyDisabled: () => NO_PAGES,
  inHeader: "document",
});
/** Insert > Page numbers > one of Google Docs' four placements. */
const pageNumbers = (placement: PageNumberPlacement): DocCommand => ({
  run: (editor) => placePageNumbersIn(editor, placement),
  isEnabled: hasPages,
  whyDisabled: () => NO_PAGES,
  inHeader: "document",
});

/** One of File's items: the page does it, and not for a document in the trash. */
const fileAction = (ask: (ui: DocUi) => void, inTrashToo = false): DocCommand => ({
  edits: false,
  run: (_editor, ui) => {
    if (!inTrashToo && ui.inTrash()) return false;
    ask(ui);
    return true;
  },
  isEnabled: (_editor, ui) => inTrashToo || !ui?.inTrash(),
});

/** Tools > Rewrite what's selected: it comes back to look at first, and goes in as a suggestion. */
const rewrite = (style: RewriteStyle | null): DocCommand => ({
  run: (editor, ui) => {
    if (!ui.rewriteSelection || !holdWords(editor.state.doc, spotsOf(editor.state))) return false;
    ui.rewriteSelection(style);
    return true;
  },
  isEnabled: (editor) => holdWords(editor.state.doc, spotsOf(editor.state)),
  whyDisabled: () => SELECT_FIRST,
  isShown: (ui) => ui.rewriteSelection !== null,
});

/** Explain and Ask about what's selected, answered beside the page. */
const aboutSelection = (how: "explain" | "ask"): DocCommand => ({
  edits: false,
  run: (editor, ui) => {
    if (!ui.askSelection || !holdWords(editor.state.doc, spotsOf(editor.state))) return false;
    ui.askSelection(how);
    return true;
  },
  isEnabled: (editor, ui) => !ui?.inTrash() && holdWords(editor.state.doc, spotsOf(editor.state)),
  whyDisabled: () => SELECT_FIRST,
  isShown: (ui) => ui.askSelection !== null,
  inHeader: "off",
});
const SELECT_FIRST = "Select some text first";

/** View > Mode's items: a check on the one this person is in. They work while the document can't be edited. */
const mode = (to: DocMode): DocCommand => ({
  edits: false,
  run: (_, ui) => {
    ui.setMode(to);
    return true;
  },
  isActive: (_, ui) => ui?.mode() === to,
});

/** One of View's toggles, kept per person. */
const view = (part: DocView): DocCommand => ({
  edits: false,
  run: (_editor, ui) => {
    ui.show(part, !ui.isShown(part));
    return true;
  },
  isActive: (_editor, ui) => ui?.isShown(part) ?? false,
});

/** Find again and Find previous: from match to match while find is open; else find opens, on the last words it had. */
const findAgain = (by: 1 | -1): DocCommand => ({
  edits: false,
  run: (editor, ui) => {
    if (!findStateOf(editor.state).active) {
      ui.openFind();
      return true;
    }
    stepFind(editor, by);
    revealCurrentMatch(editor);
    return true;
  },
});

/** The checklist items the selection's text is in: each item whose own first paragraph it touches. */
function checkItemsAt(editor: Editor): { pos: number; checked: boolean }[] {
  const { doc, selection } = editor.state;
  const items: { pos: number; checked: boolean }[] = [];
  doc.nodesBetween(selection.from, selection.to, (node, pos) => {
    if (node.type.name === "taskItem" && selection.from <= pos + 1 + (node.firstChild?.nodeSize ?? 0))
      items.push({ pos, checked: Boolean(node.attrs.checked) });
    return !node.isTextblock;
  });
  return items;
}

/** Ticks the checklist items the selection is in, or unticks them when every one is ticked. */
function toggleChecked(editor: Editor): boolean {
  const items = checkItemsAt(editor);
  if (!items.length) return false;
  const checked = !items.every((item) => item.checked);
  return editor
    .chain()
    .command(({ tr }) => {
      for (const item of items) tr.setNodeAttribute(item.pos, "checked", checked);
      return true;
    })
    .run();
}

const hasSelection = (editor: Editor) => !editor.state.selection.empty;

/** One of Edit's items that does the same to the text or to a header being edited, whichever has the keyboard. */
const onEither = (
  command: Pick<DocCommand, "edits" | "browserKeys"> & {
    run: (editor: Editor, ui: DocUi) => boolean;
    isEnabled?: (editor: Editor) => boolean;
  },
): DocCommand => ({
  ...command,
  inHeader: { run: command.run, isEnabled: command.isEnabled },
});

/** Format > Text > Capitalization > one of its three, on what's selected. */
const letterCase = (to: LetterCase): DocCommand => ({
  ...onEither({ run: (editor) => setLetterCase(editor, to), isEnabled: hasSelection }),
  whyDisabled: () => "Select some text first",
});

/** Edit's clipboard items, from the menu (their keys are the browser's). */
const clipboard = (
  id: ClipboardCommand,
  act: (editor: Editor) => Promise<"done" | "refused">,
  options: { edits?: boolean; isEnabled?: (editor: Editor) => boolean } = {},
): DocCommand =>
  onEither({
    ...options,
    browserKeys: true,
    run: (editor, ui) => {
      void act(editor).then((outcome) => {
        if (outcome === "refused") ui.clipboardRefused(id);
      });
      return true;
    },
  });

/**
 * Undo or redo, in the one history the text, its headers and its footnotes share. From a header or a note, a step
 * that changes only what's being edited there leaves the page where it is rather than going to the text's caret; one
 * that changes the text goes back to the text to show it, as Google Docs does, or it would be changed unseen.
 */
const history = (name: "undo" | "redo"): DocCommand => ({
  run: (editor, ui) => {
    if (ui.nestedEditor()) {
      const next: Transaction[] = [];
      const step = name === "undo" ? undoNoScroll : redoNoScroll;
      step(editor.state, (tr) => next.push(tr));
      if (!next[0]) return false;
      if (ui.nestedOnly(next[0])) {
        editor.view.dispatch(next[0]);
        return true;
      }
      ui.leaveNested();
    }
    return editor.chain()[name]().run();
  },
  isEnabled: (editor) => editor.can()[name](),
  inHeader: "document",
});

/** Insert > Special characters: the character at the caret, in the caret's formatting. */
const character = (id: SpecialCharacterId): DocCommand => ({
  run: (editor) =>
    editor
      .chain()
      .command(({ tr }) => {
        tr.insertText(SPECIAL_CHARACTERS[id]);
        return true;
      })
      .run(),
});

/** Insert > Date: today's date chip, the person's own today, as the @ menu's Today puts in. */
function insertToday(editor: Editor): boolean {
  const chip = chipAttrs({
    kind: "date",
    id: null,
    label: "",
    date: dayIn(ownTimeZone(), new Date()),
  });
  if (!chip) return false;
  const { from, to } = editor.state.selection;
  return insertChip(editor, { from, to }, chip);
}

/**
 * Insert > Smart chips: an @, which opens the chip menu (after a space where a word ends, as the
 * menu needs).
 */
function typeAt(editor: Editor): boolean {
  const { $from } = editor.state.selection;
  const before = $from.parent.textBetween(Math.max(0, $from.parentOffset - 1), $from.parentOffset);
  return editor
    .chain()
    .insertContent({ type: "text", text: /[\p{L}\p{N}_]/u.test(before) ? " @" : "@" })
    .run();
}

export const COMMANDS: Partial<Record<ShortcutId, DocCommand>> = {
  undo: history("undo"),
  redo: history("redo"),
  print: fileAction((ui) => ui.print(), true),
  paint_format: {
    run: (editor) =>
      isPainting(editor.state)
        ? editor.commands.stopPaintFormat()
        : editor.commands.startPaintFormat(false),
    isActive: (editor) => isPainting(editor.state),
  },
  "format.copy": {
    edits: false,
    run: (editor) => editor.commands.copyFormat(),
    // Formatting is copied and pasted in the body's text only, so it doesn't copy the body's from here.
    inHeader: { run: () => false, isEnabled: () => false },
  },
  "format.paste": {
    run: (editor, ui) => {
      if (!editor.chain().pasteFormat().run()) ui.notify("Copy some formatting first");
      return true;
    },
  },
  link: {
    run: (_editor, ui) => {
      ui.openLink();
      return true;
    },
    isActive: (editor) => isMarkOn(editor.state, "link"),
    menuCheck: false,
  },
  open_link: onEither({
    edits: false,
    run: (editor) => {
      const href = normalizeHref(currentLink(editor)?.href ?? "");
      if (!href) return false;
      window.open(href, "_blank", "noopener,noreferrer");
      return true;
    },
  }),
  save: {
    edits: false,
    run: (_editor, ui) => {
      ui.saveNow();
      return true;
    },
  },
  page_setup: {
    run: (_editor, ui) => {
      ui.openPageSetup();
      return true;
    },
  },
  // Finding and counting don't change the text: they work in a document that can't be edited. Find
  // and replace opens there too, its Replace buttons off with the reason.
  find: {
    edits: false,
    run: (_editor, ui) => {
      ui.openFind();
      return true;
    },
  },
  replace: {
    edits: false,
    run: (_editor, ui) => {
      ui.openReplace();
      return true;
    },
  },
  find_next: findAgain(1),
  find_previous: findAgain(-1),
  word_count: {
    edits: false,
    run: (_editor, ui) => {
      ui.openWordCount();
      return true;
    },
  },
  // Spell check turns the underlines on, if they're off, and walks them.
  spell_check: {
    run: (_editor, ui) => {
      if (!ui.isShown("spelling")) ui.show("spelling", true);
      ui.openSpellCheck();
      return true;
    },
    inHeader: "document",
  },
  show_spelling: view("spelling"),
  firm_dictionary: {
    edits: false,
    run: (_editor, ui) => {
      ui.openFirmDictionary();
      return true;
    },
  },

  bold: headerToggle("bold", (e) => e.chain().toggleBold().run()),
  italic: headerToggle("italic", (e) => e.chain().toggleItalic().run()),
  underline: headerToggle("underline", (e) => e.chain().toggleUnderline().run()),
  strikethrough: toggle("strike", (e) => e.chain().toggleStrike().run()),
  superscript: toggle("superscript", (e) => e.chain().toggleSuperscript().run()),
  subscript: toggle("subscript", (e) => e.chain().toggleSubscript().run()),
  "case.lower": letterCase("lower"),
  "case.upper": letterCase("upper"),
  "case.title": letterCase("title"),
  "font_size.decrease": fontStep(-1),
  "font_size.increase": fontStep(1),
  clear_formatting: { run: clearFormatting },

  "style.normal": style("normal"),
  "style.title": style("title"),
  "style.subtitle": style("subtitle"),
  "style.heading1": style("heading1"),
  "style.heading2": style("heading2"),
  "style.heading3": style("heading3"),
  "style_apply.normal": applyStyle("normal"),
  "style_apply.title": applyStyle("title"),
  "style_apply.subtitle": applyStyle("subtitle"),
  "style_apply.heading1": applyStyle("heading1"),
  "style_apply.heading2": applyStyle("heading2"),
  "style_apply.heading3": applyStyle("heading3"),
  "style_update.normal": updateStyle("normal"),
  "style_update.title": updateStyle("title"),
  "style_update.subtitle": updateStyle("subtitle"),
  "style_update.heading1": updateStyle("heading1"),
  "style_update.heading2": updateStyle("heading2"),
  "style_update.heading3": updateStyle("heading3"),
  // Saving the firm's defaults doesn't change this document: it works read-only too.
  "styles.save_firm_defaults": {
    edits: false,
    isShown: (ui) => ui.mayEditFirmStyles(),
    run: (editor, ui) => {
      if (!ui.mayEditFirmStyles()) return false;
      ui.saveFirmStyles(parseStyles(stylesOf(editor.state.doc)));
      return true;
    },
  },
  "styles.use_firm_defaults": replaceStyles(
    (ui) => ui.firmStyles(),
    "Firm's default styles applied",
    "This document already has the firm's default styles",
  ),
  "styles.reset": replaceStyles(
    () => null,
    "Styles reset",
    "This document already has Spector's own styles",
  ),
  "align.left": align("left"),
  "align.center": align("center"),
  "align.right": align("right"),
  "align.justify": align("justify"),
  "line_spacing.single": spacing("1"),
  "line_spacing.1_15": spacing("1.15"),
  "line_spacing.1_5": spacing("1.5"),
  "line_spacing.double": spacing("2"),
  "list.checklist": toggle("taskList", (e) => e.chain().toggleTaskList().run()),
  "list.bulleted": toggle("bulletList", (e) => e.chain().toggleBulletList().run()),
  "list.numbered": toggle("orderedList", (e) => e.chain().toggleOrderedList().run()),
  "list.check": { run: toggleChecked },
  "numbering.decimal": listScheme("decimal"),
  "numbering.legal": listScheme("legal"),
  "numbering.multilevel": listScheme("multilevel"),
  "numbering.outline": listScheme("outline"),
  "numbering.restart": { run: restartNumbering, isEnabled: inNumberedList },
  "numbering.continue": { run: continueNumbering, isEnabled: inNumberedList },
  "heading_numbering.none": headingNumbering(null),
  "heading_numbering.decimal": headingNumbering("decimal"),
  "heading_numbering.legal": headingNumbering("legal"),
  "heading_numbering.multilevel": headingNumbering("multilevel"),
  "heading_numbering.outline": headingNumbering("outline"),
  "table.insert_row_above": table((c) => c.addRowBefore()),
  "table.insert_row_below": table((c) => c.addRowAfter()),
  "table.insert_column_left": table((c) => c.addColumnBefore()),
  "table.insert_column_right": table((c) => c.addColumnAfter()),
  "table.delete_row": table((c) => c.deleteRow()),
  "table.delete_column": table((c) => c.deleteColumn()),
  "table.delete_table": table((c) => c.deleteTable()),
  "table.merge_cells": table(
    (c) => c.mergeCells(),
    (editor) => (selectsCells(editor) ? null : "Select the cells to merge"),
  ),
  "table.unmerge_cells": table(
    (c) => c.splitCell(),
    () => "Not a merged cell",
  ),
  "table.header_row": {
    ...table((c) => c.command(toggleHeaderRow())),
    isActive: hasHeaderRow,
  },
  "indent.increase": {
    run: (editor) => {
      const item = listItemAt(editor);
      return item ? editor.chain().sinkListItem(item).run() : editor.chain().indent().run();
    },
    isEnabled: (editor) => {
      const item = listItemAt(editor);
      return item ? editor.can().sinkListItem(item) : editor.can().indent();
    },
  },
  "indent.decrease": {
    run: (editor) => {
      const item = listItemAt(editor);
      return item ? editor.chain().liftListItem(item).run() : editor.chain().outdent().run();
    },
    isEnabled: (editor) => {
      const item = listItemAt(editor);
      return item ? editor.can().liftListItem(item) : editor.can().outdent();
    },
  },

  // File: the page does these (doc-editor.tsx). New document and Open don't touch this document.
  new_document: fileAction((ui) => ui.newDocument(), true),
  open: fileAction((ui) => ui.openDocument(), true),
  make_copy: fileAction((ui) => ui.makeCopy()),
  save_as_template: fileAction((ui) => ui.saveAsTemplate()),
  share: fileAction((ui) => ui.share()),
  // Download reads a document in the trash too: it can be read there.
  "download.docx": fileAction((ui) => ui.download("docx"), true),
  "download.pdf": fileAction((ui) => ui.download("pdf"), true),
  rename: fileAction((ui) => ui.rename()),
  move: fileAction((ui) => ui.move()),
  trash: fileAction((ui) => ui.trash()),

  // Edit.
  cut: clipboard("cut", (editor) => copySelection(editor, true), { isEnabled: hasSelection }),
  copy: clipboard("copy", (editor) => copySelection(editor, false), {
    edits: false,
    isEnabled: hasSelection,
  }),
  paste: clipboard("paste", pasteClipboard),
  paste_plain: clipboard("paste_plain", pastePlainClipboard),
  select_all: onEither({
    edits: false,
    browserKeys: true,
    run: (editor) => editor.commands.selectAll(),
  }),
  delete: onEither({
    run: (editor) => editor.chain().deleteSelection().run(),
    isEnabled: hasSelection,
  }),

  // View.
  show_ruler: view("ruler"),
  show_outline: view("outline"),
  show_word_count: view("wordCount"),
  full_screen: {
    edits: false,
    run: (_editor, ui) => {
      ui.show("fullScreen", true);
      return true;
    },
  },

  // Insert.
  table: {
    run: (_editor, ui) => {
      ui.openTable();
      return true;
    },
  },
  horizontal_line: { run: (editor) => editor.chain().setHorizontalRule().run() },
  header: headerFooter("header"),
  footer: headerFooter("footer"),
  "page_numbers.top": pageNumbers("top"),
  "page_numbers.top_from_2": pageNumbers("top_from_2"),
  "page_numbers.bottom": pageNumbers("bottom"),
  "page_numbers.bottom_from_2": pageNumbers("bottom_from_2"),
  // Page count goes in a header or footer, at its caret: the field is only allowed there.
  page_count: {
    run: () => false,
    isEnabled: () => false,
    whyDisabled: () => NOT_IN_HEADER,
    inHeader: {
      run: (header) => insertPageField(header, "pageCount"),
      // Not in a footnote, whose editor has no fields.
      isEnabled: (header) => Boolean(header.schema.nodes.pageCount),
    },
  },
  page_break: { run: (editor) => editor.chain().setPageBreak().run() },
  // On what's selected, or the word at the cursor; reading or editing, as anyone who can read it comments. Viewing
  // shows no comments, so it has none to add.
  comment: {
    edits: false,
    run: (_, ui) => {
      ui.addComment();
      return true;
    },
    isEnabled: (_, ui) => (ui?.canComment() ?? true) && ui?.mode() !== "viewing",
  },
  comment_history: {
    edits: false,
    run: (_, ui) => {
      ui.openComments();
      return true;
    },
  },
  // File > Version history: anyone who can read the document; naming, not while it's in the trash.
  version_history: fileAction((ui) => ui.openVersions(), true),
  name_version: fileAction((ui) => ui.nameVersion()),
  "mode.editing": mode("editing"),
  "mode.suggesting": mode("suggesting"),
  "mode.viewing": mode("viewing"),
  review_suggestions: {
    edits: false,
    run: (_, ui) => {
      ui.reviewSuggestions();
      return true;
    },
  },
  ask_spector: {
    edits: false,
    run: (_, ui) => {
      ui.toggleAssistant?.();
      return ui.toggleAssistant !== null;
    },
    isEnabled: (_, ui) => !ui?.inTrash(),
    isShown: (ui) => ui.toggleAssistant !== null,
  },
  "rewrite.words": rewrite(null),
  "rewrite.protective": rewrite("protective"),
  "rewrite.plainer": rewrite("plainer"),
  "rewrite.shorter": rewrite("shorter"),
  "rewrite.formal": rewrite("formal"),
  "rewrite.tighten": rewrite("tighten"),
  "rewrite.expand": rewrite("expand"),
  explain_selection: aboutSelection("explain"),
  ask_selection: aboutSelection("ask"),
  // After the caret or what's selected, never over it, the caret into the new note to type it.
  footnote: {
    run: (editor, ui) => {
      const at = insertFootnote(editor);
      return at !== null && ui.openNote(at);
    },
    // A note's text takes no suggestions yet (OPEN-ITEMS), so none is added while suggesting.
    isEnabled: (editor) => canInsertFootnote(editor.state) && !isSuggesting(editor.state),
    whyDisabled: (editor) => (isSuggesting(editor.state) ? "Not while suggesting" : "Not in code"),
  },
  "contents.page_numbers": contents("page_numbers"),
  "contents.links": contents("links"),
  "image.upload": insertImage,
  "image.alt_text": imageCommand((_editor, ui) => {
    ui.openImageAlt();
    return true;
  }),
  "image.size": imageCommand((_editor, ui) => {
    ui.openImageSize();
    return true;
  }),
  "image.original_size": imageCommand((editor) =>
    editor.chain().focus().setImageWidth("original").run(),
  ),
  insert_date: { run: insertToday },
  merge_field: {
    run: (_editor, ui) => {
      ui.openMergeField();
      return true;
    },
    // Where text goes: not in code.
    isEnabled: (editor) => editor.can().insertContent({ type: MERGE_FIELD, attrs: { key: "Client.Name" } }),
    whyDisabled: () => "Not in code",
  },
  help_me_write: {
    run: (_editor, ui) => {
      ui.helpMeWrite?.();
      return ui.helpMeWrite !== null;
    },
    isEnabled: (editor) => canInsertClause(editor.state),
    isShown: (ui) => ui.helpMeWrite !== null,
    inHeader: "off",
  },
  draft_with_ai: {
    run: (_editor, ui) => {
      ui.draftWithAi?.();
      return ui.draftWithAi !== null;
    },
    isShown: (ui) => ui.draftWithAi !== null,
    inHeader: "off",
  },
  fill_blanks: {
    run: (_editor, ui) => {
      ui.fillBlanks?.();
      return ui.fillBlanks !== null;
    },
    isShown: (ui) => ui.fillBlanks !== null,
    inHeader: "off",
  },
  // It makes another document, so one that can't be edited has it too, as Make a copy.
  translate_document: {
    ...fileAction((ui) => ui.translate?.()),
    isShown: (ui) => ui.translate !== null,
    inHeader: "off",
  },
  proofread: {
    run: (_editor, ui) => {
      ui.proofread?.();
      return ui.proofread !== null;
    },
    isShown: (ui) => ui.proofread !== null,
    inHeader: "off",
  },
  clause: {
    run: (_editor, ui) => {
      ui.openClauses();
      return true;
    },
    isEnabled: (editor) => canInsertClause(editor.state),
  },
  save_clause: {
    // The text stays as it is: someone who can only read it can still keep a passage for the firm.
    edits: false,
    run: (_editor, ui) => {
      ui.saveAsClause();
      return true;
    },
    // The document's selection, so not while a header is being edited.
    isEnabled: (editor, ui) => !editor.state.selection.empty && !ui?.nestedEditor(),
    whyDisabled: () => "Select some text first",
  },
  smart_chips: { run: typeAt },
  "special_characters.section": character("special_characters.section"),
  "special_characters.paragraph": character("special_characters.paragraph"),
  "special_characters.copyright": character("special_characters.copyright"),
  "special_characters.registered": character("special_characters.registered"),
  "special_characters.trademark": character("special_characters.trademark"),
  "special_characters.em_dash": character("special_characters.em_dash"),
  "special_characters.en_dash": character("special_characters.en_dash"),
  "special_characters.open_quote": character("special_characters.open_quote"),
  "special_characters.close_quote": character("special_characters.close_quote"),

  // Help.
  shortcuts: {
    edits: false,
    run: (_editor, ui) => {
      ui.openShortcuts();
      return true;
    },
  },
  menu_search: {
    edits: false,
    run: (_editor, ui) => {
      ui.openMenuSearch();
      return true;
    },
  },
};

export const hasCommand = (id: ShortcutId) => Boolean(COMMANDS[id]);

/** Whether the menus offer a command to this person (all but Save as the firm's default styles, for most). */
export function isShown(id: ShortcutId, ui: DocUi): boolean {
  return COMMANDS[id]?.isShown?.(ui) ?? true;
}

const NOT_IN_HEADER = "Only in a header or footer";
const IN_HEADER = "Not in a header or footer";

/**
 * How a command takes a header or footer being edited: on that editor ("header", with it), as ever
 * ("document"), or not at all ("off"). One that doesn't change text, and doesn't say, runs as ever.
 */
function headerMode(
  command: DocCommand,
  ui: DocUi | undefined,
): { kind: "document" } | { kind: "off" } | { kind: "header"; header: Editor } {
  const header = ui?.nestedEditor() ?? null;
  if (!header || header.isDestroyed || command.inHeader === "document") return { kind: "document" };
  if (command.inHeader && command.inHeader !== "off") return { kind: "header", header };
  return { kind: command.edits === false && !command.inHeader ? "document" : "off" };
}

/** Whether a command works in a header or footer too, or the same from one: the toolbar's controls that stay on. */
export function worksInHeader(id: string): boolean {
  const { inHeader } = COMMANDS[id as ShortcutId] ?? {};
  return Boolean(inHeader) && inHeader !== "off";
}

/**
 * Why a command that can't run now can't, for its menu item; null when it can, or when the reason is
 * the whole document's (it can't be edited), which the page already says.
 */
export function disabledReason(id: ShortcutId, editor: Editor | null, ui?: DocUi): string | null {
  const command = COMMANDS[id];
  if (!command || !editor || editor.isDestroyed) return null;
  if (command.edits !== false && !editor.isEditable) return null;
  if (isEnabled(id, editor, ui)) return null;
  if (headerMode(command, ui).kind === "off") return IN_HEADER;
  return command.whyDisabled?.(editor) ?? null;
}

/** Whether a command can run now: there is one, the document can be edited if it edits, and it has something to do. */
export function isEnabled(id: ShortcutId, editor: Editor | null, ui?: DocUi): boolean {
  const command = COMMANDS[id];
  if (!command || !editor || editor.isDestroyed) return false;
  if (command.edits !== false && !editor.isEditable) return false;
  const mode = headerMode(command, ui);
  if (mode.kind === "off") return false;
  if (mode.kind === "header" && typeof command.inHeader === "object")
    return command.inHeader.isEnabled?.(mode.header) ?? true;
  return command.isEnabled?.(editor, ui) ?? true;
}

/** Whether a toggle is on: for the selection, or for the page (View's). */
export function isActive(id: ShortcutId, editor: Editor | null, ui?: DocUi): boolean {
  const command = COMMANDS[id];
  if (!command?.isActive || !editor || editor.isDestroyed) return false;
  const mode = headerMode(command, ui);
  if (mode.kind === "off") return false;
  if (mode.kind === "header" && typeof command.inHeader === "object")
    return command.inHeader.isActive?.(mode.header) ?? false;
  return command.isActive(editor, ui);
}

/** A toggle's state, for a menu's check: those without one are plain items. */
/** Shown in a menu with a check when it's on (Bold, Show ruler). */
export const isToggle = (id: ShortcutId) =>
  Boolean(COMMANDS[id]?.isActive) && COMMANDS[id]?.menuCheck !== false;

/** Runs a command; false when there's none, it can't run now, or it had nothing to do. */
export function runCommand(id: ShortcutId, editor: Editor | null, ui: DocUi): boolean {
  const command = COMMANDS[id];
  if (!command || !editor || editor.isDestroyed) return false;
  if (command.edits !== false && !editor.isEditable) return false;
  const mode = headerMode(command, ui);
  if (mode.kind === "off") return false;
  if (mode.kind === "header" && typeof command.inHeader === "object")
    return command.inHeader.run(mode.header, ui);
  return command.run(editor, ui);
}

/**
 * Runs the command for a key press in a header or footer. One that changes the document stops there
 * whether or not it did: ⌘K doesn't open the app's search from it, and an undo with nothing left to
 * undo isn't left to the browser's own.
 */
export function runFromHeaderKeys(id: ShortcutId, editor: Editor | null, ui: DocUi): boolean {
  const command = COMMANDS[id];
  if (!command || command.browserKeys) return false;
  return runCommand(id, editor, ui) || command.edits !== false;
}

/** Runs the command for a key press: the browser's own keys (⌘C, ⌘V, ⌘A…) are left to it. */
export function runFromKeys(id: ShortcutId, editor: Editor | null, ui: DocUi): boolean {
  if (COMMANDS[id]?.browserKeys) return false;
  return runCommand(id, editor, ui);
}
