import {
  contentsStyleOf,
  headingLevelOf,
  pageAt,
  TABLE_OF_CONTENTS,
  type ContentsStyle,
} from "@spector/core/docs";
import { canInsertNode, Extension, isNodeSelection, Node, type Editor } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import {
  NodeSelection,
  Plugin,
  PluginKey,
  TextSelection,
  type EditorState,
} from "@tiptap/pm/state";
import type { Decoration, EditorView, NodeView } from "@tiptap/pm/view";
import { scrollWithin } from "@/lib/scroll-within";
import { deskTop } from "../desk";
import { focusSelection } from "../focus-selection";
import { textOf } from "./footnote";
import { numberingKey } from "./numbering";
import { PAGE_BREAK_INSERTED } from "./page-break";
import { entryGapsOf, layOutAgain, pageLayoutKey, pageLayoutOf, type EntryGap } from "./page-layout";

/*
 * Insert > Table of contents (Task 17): a block atom, `tableOfContents`, that stores only its style. Its entries
 * are the document's Heading 1 to 3, each with its number when headings are numbered, indented by level, and
 * they follow the headings as they change, drawn again at most once a frame: no refresh to press. "With page
 * numbers" puts each heading's page after a dotted leader, from the paged layout (none in Pageless, nor for a
 * heading the first layout hasn't reached yet); "With blue links" shows them as links.
 *
 * An entry jumps to its heading on a click, or on Enter: a selected table of contents takes the keyboard into
 * its entries on Enter, the arrows move along them, and Escape goes back to it in the text. Being one node, one
 * Backspace removes it when it's selected. On the paged view it splits between entries, as a paragraph does
 * between lines (extensions/page-layout.ts draws the page's gap before the entry a page starts at). Copied, it's
 * an empty div that a Docs document reads back as one, drawn again from that document's headings.
 */

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    tableOfContents: {
      /** A table of contents at the selection, the caret on the line after it. */
      insertTableOfContents: (style: ContentsStyle) => ReturnType;
    };
  }
}

/** One heading in a table of contents. */
export interface ContentsEntry {
  /** The heading's position. */
  pos: number;
  level: 1 | 2 | 3;
  /** Its words, on one line. */
  text: string;
  /** Its number, when headings are numbered. */
  label?: string;
  /** Its page, from 1: none in Pageless, or before the first layout has reached it. */
  page?: number;
}

const leafText = (node: ProseMirrorNode) => node.type.spec.leafText?.(node) ?? "";

/**
 * The headings a table of contents lists, in order: Heading 1 to 3 with words (a footnote's left out), wherever
 * they are. `reached`: the layout has been to the document's end since it last started from nothing, so every
 * heading's page is known; until then, only those before the last page laid out get one.
 */
export function contentsOf(state: EditorState, reached = true): ContentsEntry[] {
  const labels = numberingKey.getState(state)?.decorations;
  const layout = pageLayoutKey.getState(state);
  const starts = layout?.geometry ? layout.pages.map((page) => page.pos) : [];
  const last = starts[starts.length - 1] ?? 0;
  const entries: ContentsEntry[] = [];
  state.doc.descendants((node, pos) => {
    if (node.type.name === "heading") {
      const text = textOf(node, 0, node.content.size, null, leafText).replace(/\s+/g, " ").trim();
      if (!text) return false;
      const entry: ContentsEntry = { pos, level: headingLevelOf(node.attrs.level), text };
      const label = labels?.find(pos + 1, pos + 1, (spec) => typeof spec.label === "string")[0]
        ?.spec.label as string | undefined;
      if (label) entry.label = label;
      if (starts.length && (reached || pos < last)) entry.page = pageAt(starts, pos);
      entries.push(entry);
      return false;
    }
    return !node.isTextblock && !node.isAtom;
  });
  return entries;
}

/** Whether a table of contents can go at the selection: in the body's own text, not a table, list or quote. */
export function canInsertContents(state: EditorState): boolean {
  const type = state.schema.nodes[TABLE_OF_CONTENTS];
  if (!type || !canInsertNode(state, type)) return false;
  const { selection } = state;
  if (isNodeSelection(selection)) return selection.$from.depth === 0;
  return selection.$from.depth === 1 && !selection.$from.parent.type.spec.code;
}

/** The caret to a heading, the heading at the top of the desk: as the outline jumps. */
function jumpTo(view: EditorView, pos: number) {
  if (view.isDestroyed) return;
  const { state } = view;
  if (state.doc.nodeAt(pos)?.type.name !== "heading") return;
  view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, pos + 1)));
  focusSelection(view);
  const heading = view.nodeDOM(pos);
  if (!(heading instanceof HTMLElement)) return;
  const desk = heading.closest<HTMLElement>("[data-doc-desk]");
  if (desk) desk.scrollTop += heading.getBoundingClientRect().top - deskTop(desk) - 16;
  else scrollWithin(heading, { block: "start" });
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
  ...children: (string | HTMLElement)[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
  el.append(...children);
  return el;
}

const GAP = "data-page-gap";

/** Each editor's tables of contents, drawn again together. */
const drawn = new WeakMap<EditorView, Set<ContentsView>>();
/** Whether an editor's layout has reached the document's end since it last started from nothing. */
const reachedEnd = new WeakMap<EditorView, boolean>();

/** What a row shows: when it's the same, the row is left as it is. */
const rowKey = (entry: ContentsEntry, numbers: boolean) =>
  `${entry.level}|${entry.label ?? ""}|${entry.text}|${numbers ? (entry.page ?? "") : "-"}`;

class ContentsView implements NodeView {
  readonly dom: HTMLElement;
  private readonly list: HTMLElement;
  private readonly empty: HTMLElement;
  private rows: HTMLElement[] = [];
  private keys: string[] = [];
  private gaps: EntryGap[];
  /** The entries' words, levels and numbers as last drawn, with the style: what its height follows. */
  private shape: string | null = null;

  constructor(
    private node: ProseMirrorNode,
    private readonly view: EditorView,
    private readonly getPos: () => number | undefined,
    decorations: readonly Decoration[],
  ) {
    this.dom = element("div", {
      "data-toc": contentsStyleOf(node.attrs.style),
      role: "group",
      "aria-label": "Table of contents",
      contenteditable: "false",
    });
    this.list = element("div", { role: "list" });
    this.empty = element("p", { "data-toc-empty": "" }, "Headings you add will show here.");
    this.dom.append(this.list, this.empty);
    this.dom.addEventListener("mousedown", this.onPress);
    this.dom.addEventListener("click", this.onClick);
    this.dom.addEventListener("keydown", this.onKey);
    this.gaps = entryGapsOf(decorations);
    let views = drawn.get(view);
    if (!views) drawn.set(view, (views = new Set()));
    views.add(this);
    this.show(contentsOf(view.state, reachedEnd.get(view) ?? false), false);
  }

  /** Draws these entries, changing only rows that differ. `relayout`: the pages follow a change of height. */
  show(entries: readonly ContentsEntry[], relayout: boolean): void {
    const style = contentsStyleOf(this.node.attrs.style);
    const numbers = style === "page_numbers";
    this.dom.dataset.toc = style;
    // Styled by this, not by the style's name: Tailwind reads `_` in a selector as a space.
    this.dom.toggleAttribute("data-toc-numbers", numbers);
    entries.forEach((entry, i) => {
      const key = rowKey(entry, numbers);
      let row = this.rows[i];
      if (!row) {
        row = element("div", { role: "listitem", "data-toc-entry": "" });
        this.rows.push(row);
        this.list.append(row);
      } else if (this.keys[i] === key) return;
      this.keys[i] = key;
      fill(row, entry, i, numbers);
    });
    for (const row of this.rows.splice(entries.length)) row.remove();
    this.keys.length = entries.length;
    this.empty.hidden = entries.length > 0;
    this.placeGaps();
    // A leader is drawn only with a page: its coming can wrap a long heading onto another line.
    const shape = `${style}\n${entries
      .map((e) => `${e.level} ${e.label ?? ""} ${e.text}${numbers && e.page !== undefined ? " #" : ""}`)
      .join("\n")}`;
    const reshaped = this.shape !== null && shape !== this.shape;
    this.shape = shape;
    const pos = this.getPos();
    if (relayout && reshaped && pos !== undefined)
      layOutAgain(this.view, pos, pos + this.node.nodeSize);
  }

  /** The page gaps the layout put in it, each before the entry its page starts at. */
  private placeGaps() {
    const heights = new Map(this.gaps.map((gap) => [gap.entry, gap.height]));
    this.rows.forEach((row, i) => {
      const height = heights.get(i) ?? 0;
      let gap = row.firstElementChild?.hasAttribute(GAP) ? (row.firstElementChild as HTMLElement) : null;
      if (height <= 0) return void gap?.remove();
      if (!gap) {
        gap = element("div", { [GAP]: "", "aria-hidden": "true" });
        gap.style.cssText = "pointer-events:none;user-select:none";
        row.prepend(gap);
      }
      const px = `${height}px`;
      if (gap.style.height !== px) gap.style.height = px;
    });
  }

  private links(): HTMLElement[] {
    return [...this.dom.querySelectorAll<HTMLElement>("[data-toc-link]")];
  }

  /** The keyboard to the first entry: false when there's none. */
  enter(): boolean {
    const first = this.links()[0];
    if (!first) return false;
    first.focus({ preventScroll: true });
    scrollWithin(first, { block: "nearest" });
    return true;
  }

  private jump(index: number) {
    // The headings as they are now: the entries can be a frame behind them.
    const entry = contentsOf(this.view.state)[index];
    if (entry) jumpTo(this.view, entry.pos);
  }

  /** A press beside the entries' links selects the table of contents, as a click on a page break does. */
  private readonly onPress = (event: MouseEvent) => {
    if (event.button !== 0) return;
    if ((event.target as Element | null)?.closest?.("[data-toc-link]")) return;
    event.preventDefault();
    const pos = this.getPos();
    if (pos === undefined || this.view.isDestroyed) return;
    const { state } = this.view;
    this.view.dispatch(state.tr.setSelection(NodeSelection.create(state.doc, pos)));
    this.view.focus();
  };

  private readonly onClick = (event: MouseEvent) => {
    const link = (event.target as Element | null)?.closest?.<HTMLElement>("[data-toc-link]");
    if (!link || !this.dom.contains(link)) return;
    event.preventDefault();
    this.jump(Number(link.dataset.index));
  };

  private readonly onKey = (event: KeyboardEvent) => {
    const links = this.links();
    const at = links.indexOf(event.target as HTMLElement);
    if (at < 0) return;
    let to: number;
    switch (event.key) {
      case "ArrowDown":
        to = Math.min(links.length - 1, at + 1);
        break;
      case "ArrowUp":
        to = Math.max(0, at - 1);
        break;
      case "Home":
        to = 0;
        break;
      case "End":
        to = links.length - 1;
        break;
      case "Enter":
      case " ":
        event.preventDefault();
        this.jump(at);
        return;
      case "Escape": {
        event.preventDefault();
        // Back to the text, the table of contents selected.
        const pos = this.getPos();
        if (pos === undefined || this.view.isDestroyed) return;
        const { state } = this.view;
        this.view.dispatch(state.tr.setSelection(NodeSelection.create(state.doc, pos)));
        this.view.focus();
        return;
      }
      default:
        return;
    }
    event.preventDefault();
    links[to]!.focus({ preventScroll: true });
    scrollWithin(links[to], { block: "nearest" });
  };

  update(node: ProseMirrorNode, decorations: readonly Decoration[]): boolean {
    if (node.type !== this.node.type) return false;
    const restyled = node.attrs.style !== this.node.attrs.style;
    this.node = node;
    this.gaps = entryGapsOf(decorations);
    // Its own change is laid out already: the document changed where it is.
    if (restyled) this.show(contentsOf(this.view.state, reachedEnd.get(this.view) ?? false), false);
    else this.placeGaps();
    return true;
  }

  /** Its own events: presses and clicks in it, and keys while an entry has the keyboard. */
  stopEvent(event: Event): boolean {
    const target = event.target as Element | null;
    if (!target?.closest) return false;
    if (event.type.startsWith("key")) return target !== this.dom && this.dom.contains(target);
    if (event.type === "mousedown" || event.type === "click") return true;
    return Boolean(target.closest("[data-toc-link]"));
  }

  ignoreMutation(): boolean {
    return true;
  }

  destroy(): void {
    drawn.get(this.view)?.delete(this);
    this.dom.removeEventListener("mousedown", this.onPress);
    this.dom.removeEventListener("click", this.onClick);
    this.dom.removeEventListener("keydown", this.onKey);
  }
}

/**
 * A row's line: the heading's number and words as the link, then the leader and its page for "With page numbers".
 * A click beside the link selects the table of contents.
 */
function fill(row: HTMLElement, entry: ContentsEntry, index: number, numbers: boolean) {
  row.dataset.level = String(entry.level);
  const text = element("span", { "data-toc-text": "" });
  if (entry.label) text.append(element("span", { "data-toc-label": "" }, entry.label), " ");
  text.append(entry.text);
  const link = element(
    "a",
    { href: "#", "data-toc-link": "", "data-index": String(index), tabindex: "-1", draggable: "false" },
    text,
  );
  const line = element("div", { "data-toc-line": "" }, link);
  if (numbers) {
    // No leader to nowhere: in Pageless, or before the layout reaches the heading, there's no page to lead to.
    const page = element("span", { "data-toc-page": "" });
    if (entry.page !== undefined) {
      page.append(element("span", { class: "sr-only" }, ", page "), String(entry.page));
      line.append(element("span", { "data-toc-leader": "", "aria-hidden": "true" }));
    }
    line.append(page);
  }
  const gap = row.firstElementChild?.hasAttribute(GAP) ? row.firstElementChild : null;
  row.replaceChildren(...(gap ? [gap] : []), line);
}

/** Draws an editor's tables of contents again, once a frame, when its headings or its pages change. */
function contentsPlugin(editor: Editor) {
  return new Plugin({
    key: new PluginKey("spector:docs:contents"),
    view: (view) => {
      let frame = 0;
      const draw = () => {
        frame = 0;
        const views = drawn.get(view);
        if (view.isDestroyed || !views?.size) return;
        const entries = contentsOf(view.state, reachedEnd.get(view) ?? false);
        for (const contents of views) contents.show(entries, true);
      };
      const schedule = () => {
        if (!frame && drawn.get(view)?.size) frame = requestAnimationFrame(draw);
      };
      /** Whether the layout has been to the end: until it has, only pages it has reached are numbered. */
      const note = (state: EditorState): boolean => {
        const layout = pageLayoutKey.getState(state);
        const was = reachedEnd.get(view) ?? false;
        const now = layout?.geometry && layout.pages.length ? was || pageLayoutOf(state).done : false;
        reachedEnd.set(view, now);
        return now !== was;
      };
      const onDone = () => {
        if (note(view.state)) schedule();
      };
      editor.on("pagesDone", onDone);
      note(view.state);
      return {
        update(view, prev) {
          const reached = note(view.state);
          const layout = pageLayoutKey.getState(view.state);
          const before = pageLayoutKey.getState(prev);
          if (
            reached ||
            view.state.doc !== prev.doc ||
            layout?.pages !== before?.pages ||
            layout?.geometry !== before?.geometry
          )
            schedule();
        },
        destroy() {
          cancelAnimationFrame(frame);
          editor.off("pagesDone", onDone);
        },
      };
    },
  });
}

export const TableOfContents = Node.create({
  name: TABLE_OF_CONTENTS,
  group: "block",
  atom: true,
  selectable: true,
  draggable: false,

  addAttributes() {
    return {
      style: {
        default: "page_numbers",
        parseHTML: (el) => contentsStyleOf(el.getAttribute("data-toc")),
        renderHTML: (attrs) => ({ "data-toc": contentsStyleOf(attrs.style) }),
      },
    };
  },

  parseHTML() {
    return [{ tag: "div[data-toc]" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["div", HTMLAttributes];
  },

  renderText() {
    return "";
  },

  addNodeView() {
    return ({ node, view, getPos, decorations }) =>
      new ContentsView(node, view, getPos, decorations as readonly Decoration[]);
  },

  addProseMirrorPlugins() {
    return [contentsPlugin(this.editor)];
  },

  addCommands() {
    return {
      insertTableOfContents:
        (style) =>
        ({ chain, state }) => {
          if (!canInsertContents(state)) return false;
          const content = { type: this.name, attrs: { style: contentsStyleOf(style) } };
          const { selection } = state;
          const insert = chain();
          if (isNodeSelection(selection)) insert.insertContentAt(selection.$to.pos, content);
          else insert.insertContent(content);
          return (
            insert
              // The caret to the line after it, made when there's none, as after a page break.
              .command(({ tr, dispatch }) => {
                if (!dispatch) return true;
                const { $to } = tr.selection;
                if ($to.nodeAfter?.isTextblock)
                  tr.setSelection(TextSelection.create(tr.doc, $to.pos + 1));
                else if ($to.nodeAfter?.isBlock)
                  tr.setSelection(NodeSelection.create(tr.doc, $to.pos));
                else if ($to.nodeAfter) tr.setSelection(TextSelection.create(tr.doc, $to.pos));
                else {
                  tr.insert($to.end(), state.schema.nodes.paragraph!.create());
                  tr.setSelection(TextSelection.create(tr.doc, $to.end() + 1));
                }
                // The caret is followed once the pages are laid out, as after a page break: a long table of
                // contents pushes it pages down. Only the desk scrolls.
                tr.setMeta(PAGE_BREAK_INSERTED, true);
                return true;
              })
              .run()
          );
        },
    };
  },
});

/** Enter on a selected table of contents takes the keyboard into its entries. Before the text's own Enter. */
export const ContentsKeys = Extension.create({
  name: "contentsKeys",
  priority: 1000,

  addKeyboardShortcuts() {
    return {
      Enter: ({ editor }) => {
        const { selection } = editor.state;
        if (!isNodeSelection(selection) || selection.node.type.name !== TABLE_OF_CONTENTS)
          return false;
        const views = drawn.get(editor.view);
        for (const contents of views ?? [])
          if (contents.dom === editor.view.nodeDOM(selection.from)) return contents.enter();
        return false;
      },
    };
  },
});
