"use client";

import { documentLanguage, type DocJSON } from "@spector/core/docs";
import Highlight from "@tiptap/extension-highlight";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import Subscript from "@tiptap/extension-subscript";
import Superscript from "@tiptap/extension-superscript";
import TextAlign from "@tiptap/extension-text-align";
import { Color, FontFamily, FontSize, TextStyle } from "@tiptap/extension-text-style";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import type { EditorState } from "@tiptap/pm/state";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import { clsx } from "clsx";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import { ChipDatePicker } from "./chip-date";
import { ChipMenu, ChipMenuStore } from "./chip-menu";
import { runFromKeys, type DocMode, type DocUi } from "./commands";
import { DocumentAttributes } from "./extensions/document";
import { Drafted } from "./extensions/drafted";
import { FindHighlight } from "./extensions/find-highlight";
import { Image, ImageUploads } from "./extensions/image";
import { MergeField } from "./extensions/merge-field";
import { bodyKit, Footnote, MarksOutsideNotes, textOf } from "./extensions/footnote";
import { Indent, setIndentTextWidth } from "./extensions/indent";
import { LastEscape } from "./extensions/last-escape";
import { LineSpacingExtension } from "./extensions/line-spacing";
import { DocChips } from "./extensions/mention";
import { NamedStyle } from "./extensions/named-style";
import { NumberedList, Numbering } from "./extensions/numbering";
import { ContentsKeys, TableOfContents } from "./extensions/contents";
import { PageBreak } from "./extensions/page-break";
import { PageLayout, pageLayoutKey } from "./extensions/page-layout";
import { isPainting, PaintFormat } from "./extensions/paint-format";
import { PastePlain } from "./extensions/paste-plain";
import { DocShortcuts } from "./extensions/shortcuts";
import { Spelling } from "./extensions/spelling";
import { Comments } from "./extensions/comments";
import { holdsSuggestions, setSuggesting, Suggesting, SuggestionMarks } from "./extensions/suggestions";
import { styleVariables, stylesOf } from "./extensions/styles";
import { Tables } from "./extensions/table";
import { detectPlatform } from "./platform";
import { RULER_HEIGHT } from "./ruler-track";

/*
 * The text of a document: Tiptap 3 with StarterKit (headings, lists, bold, italic, underline,
 * links, undo and the rest) and the MIT extensions behind Google Docs' toolbar: text style (font,
 * size, color), highlight, alignment, checklists, superscript and subscript, plus three of our own
 * (indent, line spacing, Title and Subtitle), paint format, find's highlights, spelling's underlines, smart chips (@, with
 * its menu and a date chip's picker), page breaks, paste without formatting, legal numbering
 * (numbered lists by scheme and numbered headings, their labels computed, with the document's own
 * settings on its top node), paragraph styles drawn from CSS variables, tables, footnotes, images, and the paged view's
 * real pages (their gaps drawn as decorations). Keys come from the one shortcut table. This is the
 * only module that
 * makes an editor, and the editor loads it on its route alone (see doc-editor.tsx), so no other
 * page carries Tiptap.
 */

export const BLOCKS = ["paragraph", "heading"];

/** What the text is made of, apart from what each editor sets for itself (its indents, its chips, its keys). */
export const DOC_EXTENSIONS = [
  bodyKit({
    heading: { levels: [1, 2, 3] },
    // A click in the text puts the caret there, as in Google Docs; links open from their own menu (Slice 2).
    link: { openOnClick: false, autolink: true, defaultProtocol: "https" },
    // Numbered lists number by scheme, their labels computed (extensions/numbering.ts).
    orderedList: false,
  }),
  Footnote,
  MarksOutsideNotes,
  NumberedList,
  Numbering,
  DocumentAttributes,
  TextStyle,
  FontFamily,
  FontSize,
  Color,
  Highlight.configure({ multicolor: true }),
  TextAlign.configure({ types: BLOCKS, alignments: ["left", "center", "right", "justify"] }),
  TaskList.extend(holdsSuggestions),
  TaskItem.extend(holdsSuggestions).configure({
    nested: true,
    // Tiptap's own view of an item leaves its data-type off; the page's checklist styles find items by it.
    HTMLAttributes: { "data-type": "taskItem" },
    // Each box is named by its item, so a screen reader says what's being checked.
    a11y: { checkboxLabel: (node) => textOf(node, 0, node.content.size) || "Empty checklist item" },
  }),
  Subscript,
  Superscript,
  LineSpacingExtension.configure({ types: BLOCKS }),
  NamedStyle,
  PaintFormat,
  FindHighlight,
  PageBreak,
  TableOfContents,
  ContentsKeys,
  Image,
  MergeField,
  ...Tables,
  // Suggesting mode's marks (extensions/suggestions.ts): on text, and on a whole paragraph.
  ...SuggestionMarks,
  // What Spector wrote and nobody has read yet (extensions/drafted.ts).
  Drafted,
  PageLayout,
];

/**
 * The page's type: each paragraph style drawn from the document's styles (extensions/styles.ts;
 * Spector's are serif at 12pt, as a legal document is set, with Google Docs' sizes: Title 26,
 * Subtitle 15, Heading 1 to 3 at 20, 16 and 14), lists indented from the margin, checklists with
 * their boxes, and tables the width of the text. No block has a top margin: a heading's space before
 * it, and a rule's, is padding, so a page's gap (extensions/page-layout.ts) adds exactly its height.
 */
export const TEXT = clsx(
  "min-h-[16rem] leading-[1.5] outline-none @min-[880px]/doc:min-h-[var(--page-text-h,864px)] focus-visible:outline-none",
  // Each style's font, size, weight, slant and colour come from the variables the page sets from the
  // document's styles (styleVariables): plain declarations, written out so Tailwind finds them.
  "[font-family:var(--doc-style-normal-font)] [font-size:var(--doc-style-normal-size)] [font-weight:var(--doc-style-normal-weight)] [font-style:var(--doc-style-normal-style)] [color:var(--doc-style-normal-color)]",
  "data-[painting=true]:cursor-copy",
  "[&>*:first-child]:mt-0 [&>:is(h1,h2,h3,hr):first-child]:pt-0 [&_p]:mb-3",
  "[&_p[data-named-style=title]]:mb-2 [&_p[data-named-style=title]]:leading-[1.15]",
  "[&_p[data-named-style=title]]:[font-family:var(--doc-style-title-font)] [&_p[data-named-style=title]]:[font-size:var(--doc-style-title-size)] [&_p[data-named-style=title]]:[font-weight:var(--doc-style-title-weight)] [&_p[data-named-style=title]]:[font-style:var(--doc-style-title-style)] [&_p[data-named-style=title]]:[color:var(--doc-style-title-color)]",
  "[&_p[data-named-style=subtitle]]:mb-4 [&_p[data-named-style=subtitle]]:leading-snug",
  "[&_p[data-named-style=subtitle]]:[font-family:var(--doc-style-subtitle-font)] [&_p[data-named-style=subtitle]]:[font-size:var(--doc-style-subtitle-size)] [&_p[data-named-style=subtitle]]:[font-weight:var(--doc-style-subtitle-weight)] [&_p[data-named-style=subtitle]]:[font-style:var(--doc-style-subtitle-style)] [&_p[data-named-style=subtitle]]:[color:var(--doc-style-subtitle-color)]",
  "[&_h1]:pt-3 [&_h1]:mb-3 [&_h1]:leading-tight",
  "[&_h1]:[font-family:var(--doc-style-h1-font)] [&_h1]:[font-size:var(--doc-style-h1-size)] [&_h1]:[font-weight:var(--doc-style-h1-weight)] [&_h1]:[font-style:var(--doc-style-h1-style)] [&_h1]:[color:var(--doc-style-h1-color)]",
  "[&_h2]:pt-2 [&_h2]:mb-2 [&_h2]:leading-snug",
  "[&_h2]:[font-family:var(--doc-style-h2-font)] [&_h2]:[font-size:var(--doc-style-h2-size)] [&_h2]:[font-weight:var(--doc-style-h2-weight)] [&_h2]:[font-style:var(--doc-style-h2-style)] [&_h2]:[color:var(--doc-style-h2-color)]",
  "[&_h3]:pt-1 [&_h3]:mb-2 [&_h3]:leading-snug",
  "[&_h3]:[font-family:var(--doc-style-h3-font)] [&_h3]:[font-size:var(--doc-style-h3-size)] [&_h3]:[font-weight:var(--doc-style-h3-weight)] [&_h3]:[font-style:var(--doc-style-h3-style)] [&_h3]:[color:var(--doc-style-h3-color)]",
  "[&_ol]:mb-3 [&_ol]:list-none [&_ol]:pl-8 [&_ul]:mb-3 [&_ul]:list-disc [&_ul]:pl-8 [&_ul_ul]:list-[circle] [&_li:not([data-type=taskItem])]:pl-1 [&_li>p]:mb-1",
  // A numbered item's label (extensions/numbering.ts) stands where its list's hidden marker would, on
  // its first line's baseline: a box of no width in front of the text, the label overflowing it to the
  // left, 0.25rem clear of the item as a marker is. A numbered heading's label leads it. Plain
  // declarations, not before: utilities: those add `content: var(--tw-content)` to every rule, which
  // made each restyle and layout of a 300-page document a third to a half slower.
  "[&_li>p[data-label]::before]:[content:attr(data-label)_'_'] [&_li>p[data-label]::before]:inline-flex [&_li>p[data-label]::before]:w-0 [&_li>p[data-label]::before]:justify-end [&_li>p[data-label]::before]:whitespace-pre [&_li>p[data-label]::before]:[font-variant-numeric:tabular-nums] [&_li>p[data-label]::before]:[translate:-0.25rem]",
  "[&_:is(h1,h2,h3)>[data-label]]:mr-[0.5em] [&_:is(h1,h2,h3)>[data-label]::before]:[content:attr(data-label)]",
  "[&_ul[data-type=taskList]]:list-none [&_ul[data-type=taskList]]:pl-0",
  "[&_li[data-type=taskItem]]:flex [&_li[data-type=taskItem]]:items-start [&_li[data-type=taskItem]]:gap-1 [&_li[data-type=taskItem]]:pl-0",
  "[&_li[data-type=taskItem]>div]:min-w-0 [&_li[data-type=taskItem]>div]:flex-1",
  // The box is the app's 16px checkbox, drawn on the item's label; the real checkbox lies over it,
  // see-through and 24px square, so it's an easy target (WCAG 2.5.8) and shows its focus ring.
  "[&_li[data-type=taskItem]>label]:relative [&_li[data-type=taskItem]>label]:flex [&_li[data-type=taskItem]>label]:size-6 [&_li[data-type=taskItem]>label]:shrink-0 [&_li[data-type=taskItem]>label]:items-center [&_li[data-type=taskItem]>label]:justify-center",
  "[&_li[data-type=taskItem]>label]:before:size-4 [&_li[data-type=taskItem]>label]:before:rounded-xs [&_li[data-type=taskItem]>label]:before:border [&_li[data-type=taskItem]>label]:before:border-line-strong [&_li[data-type=taskItem]>label]:before:bg-paper",
  "[&_li[data-type=taskItem]>label]:has-checked:before:border-cta [&_li[data-type=taskItem]>label]:has-checked:before:bg-cta",
  "[&_li[data-type=taskItem]>label]:after:pointer-events-none [&_li[data-type=taskItem]>label]:after:absolute [&_li[data-type=taskItem]>label]:after:top-[6px] [&_li[data-type=taskItem]>label]:after:left-[9.5px] [&_li[data-type=taskItem]>label]:after:h-[9px] [&_li[data-type=taskItem]>label]:after:w-[5px] [&_li[data-type=taskItem]>label]:after:rotate-45 [&_li[data-type=taskItem]>label]:after:border-r-2 [&_li[data-type=taskItem]>label]:after:border-b-2 [&_li[data-type=taskItem]>label]:after:border-white [&_li[data-type=taskItem]>label]:after:opacity-0 [&_li[data-type=taskItem]>label]:has-checked:after:opacity-100",
  "[&_li[data-type=taskItem]_input]:absolute [&_li[data-type=taskItem]_input]:inset-0 [&_li[data-type=taskItem]_input]:m-0 [&_li[data-type=taskItem]_input]:size-6 [&_li[data-type=taskItem]_input]:cursor-pointer [&_li[data-type=taskItem]_input]:appearance-none [&_li[data-type=taskItem]_input]:rounded-sm [&_li[data-type=taskItem]_input]:bg-transparent [&_li[data-type=taskItem]_input]:focus-visible:outline-2 [&_li[data-type=taskItem]_input]:focus-visible:outline-cta",
  "[&_li[data-checked=true]>div]:text-muted [&_li[data-checked=true]>div]:line-through",
  "[&_blockquote]:mb-3 [&_blockquote]:border-l-2 [&_blockquote]:border-line-strong [&_blockquote]:pl-4 [&_blockquote]:text-ink-2",
  "[&_code]:rounded-xs [&_code]:bg-surface [&_code]:px-1 [&_code]:font-mono [&_code]:text-[0.875em]",
  "[&_pre]:mb-3 [&_pre]:rounded-md [&_pre]:bg-surface [&_pre]:p-3 [&_pre]:text-sm [&_pre_code]:bg-transparent [&_pre_code]:p-0",
  // A rule's space above it is padding, its line the bottom border, so it has no top margin.
  "[&_a]:text-cta-ink [&_a]:underline [&_hr]:mb-6 [&_hr]:border-t-0 [&_hr]:border-b [&_hr]:pt-3 [&_hr]:border-line-strong",
  // Find's matches, as Google Docs tints them: each one pale yellow, the current one amber.
  "[&_[data-find]]:rounded-[2px] [&_[data-find=match]]:bg-[#fcefb4] [&_[data-find=current]]:bg-[#f7c64a]",
  // Misspellings, as Google Docs underlines them: a red wavy line under the word, drawn right through its
  // descenders; the one the Spell check card is on also tinted.
  "[&_[data-spell]]:underline [&_[data-spell]]:decoration-danger [&_[data-spell]]:decoration-wavy [&_[data-spell]]:[text-decoration-skip-ink:none] [&_[data-spell]]:underline-offset-[3px]",
  "[&_[data-spell-current]]:rounded-[2px] [&_[data-spell-current]]:bg-danger-soft",
  // The text comments are on, as Google Docs tints it: pale yellow with a line under it, the active thread's
  // (and a new comment's) amber.
  "[&_[data-comment=open]]:bg-[#fff3c4] [&_[data-comment=open]]:shadow-[inset_0_-2px_0_#f4c430] [&_[data-comment=active]]:bg-[#fcd663]",
  // What Spector wrote that nobody has read yet: a rule in the right margin beside each paragraph, amber where there's
  // something in it to check. Shadows, so nothing in the text moves and nothing is a layer of its own.
  "[&_[data-drafted]]:shadow-[10px_0_0_var(--paper),12px_0_0_var(--cta)] [&_[data-drafted]:not([data-drafted='[]'])]:shadow-[10px_0_0_var(--paper),12px_0_0_var(--warn-mark)]",
  // Suggestions in their author's color: what's added underlined, what's taken out struck through.
  "[&_ins[data-suggestion]]:text-(--suggestion) [&_ins[data-suggestion]]:underline [&_ins[data-suggestion]]:decoration-(--suggestion)",
  "[&_del[data-suggestion]]:text-(--suggestion) [&_del[data-suggestion]]:line-through [&_del[data-suggestion]]:decoration-(--suggestion)",
  // Viewing: the text as it would be with every suggestion accepted, and no comments.
  // A mark on a whole paragraph or table takes no box of its own, except to be hidden.
  "[&_[data-suggestion][data-inline=false]]:contents",
  "[&[data-mode=viewing]_del[data-suggestion]]:hidden! [&[data-mode=viewing]_ins[data-suggestion]]:text-inherit [&[data-mode=viewing]_ins[data-suggestion]]:no-underline",
  "[&[data-mode=viewing]_[data-comment]]:bg-transparent [&[data-mode=viewing]_[data-comment]]:shadow-none",
  // A page break: a dashed rule in Pageless (or a window too narrow for the whole page); on the
  // paged view nothing, the page ending there (extensions/page-layout.ts). Printed, the page breaks there.
  "[&_[data-page-break]]:my-6 [&_[data-page-break]]:h-0 [&_[data-page-break]]:border-t [&_[data-page-break]]:border-dashed [&_[data-page-break]]:border-line-ink",
  "[&[data-paged=true]_[data-page-break]]:my-0 [&[data-paged=true]_[data-page-break]]:border-0 [&_[data-page-break]+*]:mt-0",
  "[&_[data-page-break].ProseMirror-selectednode]:outline-2 [&_[data-page-break].ProseMirror-selectednode]:outline-offset-2 [&_[data-page-break].ProseMirror-selectednode]:outline-cta",
  "print:[&_[data-page-break]]:m-0! print:[&_[data-page-break]]:h-0! print:[&_[data-page-break]]:border-0 print:[&_[data-page-break]]:break-after-page",
  // A table of contents: an entry a line, indented by level; with page numbers, the words in ink, a dotted
  // leader and the page; with blue links, links.
  "[&_[data-toc]]:mb-3 [&_[data-toc]]:cursor-default [&_[data-toc-empty]]:mb-0! [&_[data-toc-empty]]:text-muted",
  "[&_[data-toc-entry][data-level='2']>[data-toc-line]]:pl-6 [&_[data-toc-entry][data-level='3']>[data-toc-line]]:pl-12",
  "[&_[data-toc-line]]:flex [&_[data-toc-line]]:items-baseline [&_[data-toc-line]]:py-0.5",
  "[&_[data-toc-link]]:min-w-0 [&_[data-toc-link]]:cursor-pointer [&_[data-toc-link]]:outline-none [&_[data-toc-link]]:focus-visible:rounded-xs [&_[data-toc-link]]:focus-visible:ring-2 [&_[data-toc-link]]:focus-visible:ring-cta [&_[data-toc-label]]:mr-[0.25em]",
  "[&_[data-toc-numbers]_[data-toc-link]]:text-inherit [&_[data-toc-numbers]_[data-toc-link]]:no-underline [&_[data-toc-numbers]_[data-toc-link]:hover_[data-toc-text]]:underline",
  "[&_[data-toc-leader]]:mx-1 [&_[data-toc-leader]]:min-w-4 [&_[data-toc-leader]]:flex-1 [&_[data-toc-leader]]:border-b [&_[data-toc-leader]]:border-dotted [&_[data-toc-leader]]:border-current",
  "[&_[data-toc-page]]:min-w-[3ch] [&_[data-toc-page]]:shrink-0 [&_[data-toc-page]]:text-right [&_[data-toc-page]]:[font-variant-numeric:tabular-nums]",
  // Selected, its rows are tinted as selected cells are, not outlined: an outline would cross the desk
  // between the pages a long one runs over.
  "[&_[data-toc].ProseMirror-selectednode_:is([data-toc-line],[data-toc-empty])]:bg-cta/15",
  // An image sits in its line, no wider than the text, in a box of its own size from the start (its view sets the
  // width and shape); selected, it's outlined, with a handle at each corner where it can be edited. One that
  // can't be read says so in its place; one on its way up is a grey placeholder.
  "[&_[data-image]]:relative [&_[data-image]]:inline-block [&_[data-image]]:max-w-full [&_[data-image]]:align-bottom [&_[data-image]]:leading-none",
  "[&_[data-image]>img]:block [&_[data-image]>img]:h-auto [&_[data-image]>img]:w-full",
  "[&_[data-image].ProseMirror-selectednode]:outline-2 [&_[data-image].ProseMirror-selectednode]:outline-offset-1 [&_[data-image].ProseMirror-selectednode]:outline-cta",
  "[&_[data-image-broken]]:hidden [&_[data-image][data-broken=true]>img]:hidden",
  "[&_[data-image][data-broken=true]]:min-h-16 [&_[data-image][data-broken=true]]:min-w-32 [&_[data-image][data-broken=true]]:bg-surface",
  "[&_[data-image][data-broken=true]>[data-image-broken]]:absolute [&_[data-image][data-broken=true]>[data-image-broken]]:inset-0 [&_[data-image][data-broken=true]>[data-image-broken]]:flex [&_[data-image][data-broken=true]>[data-image-broken]]:items-center [&_[data-image][data-broken=true]>[data-image-broken]]:justify-center [&_[data-image][data-broken=true]>[data-image-broken]]:font-sans [&_[data-image][data-broken=true]>[data-image-broken]]:text-sm [&_[data-image][data-broken=true]>[data-image-broken]]:text-muted",
  "[&_[data-image-uploading]]:inline-flex [&_[data-image-uploading]]:h-24 [&_[data-image-uploading]]:w-40 [&_[data-image-uploading]]:max-w-full [&_[data-image-uploading]]:items-center [&_[data-image-uploading]]:justify-center [&_[data-image-uploading]]:rounded-sm [&_[data-image-uploading]]:bg-surface [&_[data-image-uploading]]:align-bottom [&_[data-image-uploading]]:font-sans [&_[data-image-uploading]]:text-sm [&_[data-image-uploading]]:text-muted",
  // The pages' gaps and repeated header rows are the screen's: printed, the browser makes its own pages.
  "print:[&_[data-page-gap]]:hidden print:[&_[data-page-clone]]:hidden",
  // Tables: the width of the text (columns dragged wider than it run into the margin); each cell a
  // box with a thin border, a header row's cells shaded and set in bold.
  "[&_table]:mb-3 [&_table]:w-full! [&_table]:table-fixed [&_table]:border-collapse",
  // td and th apart, not :is(td,th), which the browser checks against every element of the text.
  "[&_td]:border [&_td]:border-line-ink [&_td]:px-2 [&_td]:py-1 [&_td]:align-top [&_td>*:last-child]:mb-0",
  "[&_th]:border [&_th]:border-line-ink [&_th]:px-2 [&_th]:py-1 [&_th]:align-top [&_th>*:last-child]:mb-0",
  "[&_th]:bg-surface [&_th]:text-left [&_th]:font-semibold",
  // A cell selection, and the border being dragged. Only those cells are positioned: a positioned
  // cell is a layer of its own for the browser, and a long agreement has hundreds of cells.
  "[&_.selectedCell]:relative [&_td:has(>.column-resize-handle)]:relative [&_th:has(>.column-resize-handle)]:relative",
  "[&_.selectedCell]:after:pointer-events-none [&_.selectedCell]:after:absolute [&_.selectedCell]:after:inset-0 [&_.selectedCell]:after:bg-cta/15 [&_.selectedCell]:after:content-['']",
  "[&_.column-resize-handle]:pointer-events-none [&_.column-resize-handle]:absolute [&_.column-resize-handle]:top-0 [&_.column-resize-handle]:-right-px [&_.column-resize-handle]:-bottom-px [&_.column-resize-handle]:w-0.5 [&_.column-resize-handle]:bg-cta",
  "[&.resize-cursor]:cursor-col-resize",
);

export interface DocBodyProps {
  /** What the editor starts from. It's read each time the editor is made: again after the page was hidden for Back. */
  content: () => DocJSON;
  editable: boolean;
  /** Waiting to hear who edits (the lease's first answer): the text reads meanwhile, said as aria-busy. */
  busy?: boolean;
  /** The editor, once there is one (and null once it's gone), so the page can focus it or replace its text. */
  onReady: (editor: Editor | null) => void;
  /** The text changed: the document as it is now. */
  onChange: (doc: ProseMirrorNode) => void;
  /**
   * What the editor's keys and chips may open around it (the link box, the preview). Read once: the
   * page keeps it the same.
   */
  ui: DocUi;
  /** How wide the text is, in inches (the page setup's): indents keep half an inch of line within it. */
  textWidth: number;
  /** View > Mode: Suggesting marks each edit; Viewing shows the text with every suggestion accepted. */
  mode?: DocMode;
  /** Whether something beside the text opens with it and has the keyboard, asked as the text would take it. */
  keyboardElsewhere?: () => boolean;
}

const languageAttribute = (doc: ProseMirrorNode): { lang?: string } => {
  const language = documentLanguage({ attrs: doc.attrs });
  return language ? { lang: language.id } : {};
};

function DocBody({
  content,
  editable,
  busy = false,
  onReady,
  onChange,
  ui,
  textWidth,
  mode = "editing",
  keyboardElsewhere,
}: DocBodyProps) {
  const editableNow = useRef(editable);
  const modeNow = useRef(mode);
  const busyNow = useRef(busy);
  // Made editable: the caret went to the start then (Tiptap's autofocus), or goes there the first time it can be.
  const focusedOnce = useRef(editable);
  // The @ menu, and the date chip whose picker is open (a new picker each time one opens).
  const [chipMenu] = useState(() => new ChipMenuStore());
  const [datePicker, setDatePicker] = useState<{ pos: number; key: number } | null>(null);
  const closeDatePicker = useCallback(() => setDatePicker(null), []);
  const [extensions] = useState(() => [
    ...DOC_EXTENSIONS,
    Indent.configure({ types: BLOCKS }),
    DocShortcuts.configure({
      platform: detectPlatform(),
      run: (id, editor) => runFromKeys(id, editor, ui),
    }),
    PastePlain.configure({
      platform: detectPlatform(),
      refused: () => ui.clipboardRefused("paste_plain", "keys"),
      textOnly: () => ui.phone(),
    }),
    // Misspellings underlined while Show spelling suggestions is on (extensions/spelling.ts).
    Spelling.configure({ host: () => ui.spelling() }),
    // The text comments are on, highlighted (extensions/comments.ts).
    Comments,
    // Suggesting mode: edits become suggestions, signed by whoever makes them (extensions/suggestions.ts).
    Suggesting.configure({ author: () => ui.author() }),
    // Escape the editor had no use for leaves full screen.
    LastEscape.configure({
      run: () => {
        if (!ui.isShown("fullScreen")) return false;
        ui.show("fullScreen", false);
        return true;
      },
    }),
    // Images pasted, dropped or picked go up through the page; another document's are made this one's.
    ImageUploads.configure({ host: ui.images }),
    DocChips({
      // A date chip changes its date where it is, in text that can be edited; the rest open in the
      // preview.
      onOpen: (chip, pos, editor) => {
        if (chip.kind !== "date") ui.openChip(chip);
        else if (editor.isEditable) setDatePicker((p) => ({ pos, key: (p?.key ?? 0) + 1 }));
      },
      items: chipMenu.items,
      render: chipMenu.render,
    }),
  ]);
  const [editorProps] = useState(() => ({
    // The ruler lies over the top of the desk: a line under it isn't in view.
    scrollThreshold: { top: RULER_HEIGHT, right: 0, bottom: 0, left: 0 },
    scrollMargin: { top: RULER_HEIGHT + 5, right: 5, bottom: 5, left: 5 },
    attributes: (state: EditorState) => ({
      "aria-label": "Document text",
      // What a screen reader reads it as, and which letters a browser draws.
      ...languageAttribute(state.doc),
      "aria-multiline": "true",
      "aria-readonly": String(!editableNow.current),
      "aria-busy": String(busyNow.current),
      // Read-only text still takes the keyboard, to select and copy it and to scroll the page.
      tabindex: "0",
      class: TEXT,
      // The document's paragraph styles, as the variables TEXT draws them from.
      style: styleVariables(stylesOf(state.doc)),
      "data-painting": String(isPainting(state)),
      "data-mode": modeNow.current,
      // Laid out on real pages: a page break ends its page rather than drawing a rule.
      "data-paged": String(Boolean(pageLayoutKey.getState(state)?.geometry)),
    }),
  }));

  // Null for a moment while the page is hidden for Back: Tiptap destroys the editor and makes it again.
  const editor: Editor | null = useEditor({
    extensions,
    // A getter, so an editor made again (Tiptap destroys it while the page is hidden for Back)
    // starts from the latest text rather than the text the page first opened with.
    get content() {
      return content();
    },
    editable,
    // Tiptap takes the keyboard a frame later, by when a panel that opens with the document may have it.
    autofocus: editable && !keyboardElsewhere?.() ? "start" : false,
    // The editor loads in the browser only, so it can render at once.
    immediatelyRender: true,
    shouldRerenderOnTransaction: false,
    editorProps,
    onUpdate: ({ editor }) => onChange(editor.state.doc),
  });

  useEffect(() => {
    onReady(editor);
    return () => onReady(null);
  }, [editor, onReady]);

  useEffect(() => {
    if (editor && !editor.isDestroyed) setIndentTextWidth(editor, textWidth);
  }, [editor, textWidth]);

  // Suggesting on or off with the mode; its attribute (Viewing's look) follows on a view update.
  useEffect(() => {
    modeNow.current = mode;
    if (!editor || editor.isDestroyed) return;
    setSuggesting(editor, mode === "suggesting");
    editor.view.updateState(editor.view.state);
  }, [editor, mode]);

  useEffect(() => {
    editableNow.current = editable;
    busyNow.current = busy;
    if (!editor || editor.isDestroyed) return;
    if (editor.isEditable !== editable) editor.setEditable(editable, false);
    // Its attributes (aria-busy) follow on the next view update: one now.
    else editor.view.updateState(editor.view.state);
    // Editable for the first time (the lease's first answer came): the caret goes to the start, as it
    // does on opening, unless the person is already somewhere else on the page.
    if (editable && !focusedOnce.current) {
      focusedOnce.current = true;
      const active = document.activeElement;
      if ((!active || active === document.body) && !keyboardElsewhere?.())
        editor.commands.focus("start", { scrollIntoView: false });
    }
  }, [editor, editable, busy, keyboardElsewhere]);

  return (
    <>
      <EditorContent editor={editor} data-doc-text="" />
      <ChipMenu store={chipMenu} editor={editor} />
      {editor && datePicker ? (
        <ChipDatePicker
          key={datePicker.key}
          editor={editor}
          pos={datePicker.pos}
          editable={editable}
          onClose={closeDatePicker}
        />
      ) : null}
    </>
  );
}

export default memo(DocBody);
