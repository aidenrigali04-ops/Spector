import { STAND_IN } from "@spector/core/docs";
import type { Editor } from "@tiptap/core";
import Mention from "@tiptap/extension-mention";
import { closeHistory } from "@tiptap/pm/history";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { NodeSelection, Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import type { SuggestionMatch, SuggestionOptions, Trigger } from "@tiptap/suggestion";
import {
  chipAttrs,
  chipQueryAt,
  dateLabel,
  LONGEST_QUERY,
  type ChipAttrs,
  type ChipKind,
} from "../chips";
import { textOf } from "./footnote";

/*
 * Smart chips in the text (Task 12): Tiptap's MIT Mention node, as `mention`, an inline atom that is one
 * place in the document, so find never matches across one and Replace never removes one (text-index.ts
 * writes it as one stand-in character). It keeps `{ kind, id, label, date }` and nothing else. Typing @
 * opens the menu (chip-menu.tsx) by main's mention field's rules; a pick puts the chip in with a space
 * after it, as Google Docs does. A click on a chip (which leaves the caret beside it), or Enter with
 * it selected (an arrow key onto it selects it), opens what it names. Backspace after a chip removes it whole.
 * Read-only text has no caret to move onto a chip, so there each chip takes the keyboard itself, as a
 * button does: Tab to it, Enter opens it.
 *
 * In the editor a chip is drawn as main's chip (components/ui/chip.tsx: the pill's hairline, surface and
 * muted icon) at the text's own height; copied, it's a plain span that a Docs document reads back as the
 * same chip, and its label as text anywhere else.
 */

/** What the editor's page does for chips. */
export interface ChipHooks {
  /** Opens what a chip names: `pos` is where the chip is in the document. */
  onOpen: (chip: ChipAttrs, pos: number, editor: Editor) => void;
  /** The menu's records for what's typed after the @ (dates are the menu's own). */
  items: NonNullable<SuggestionOptions<ChipPick>["items"]>;
  /** Draws the menu (chip-menu.tsx). */
  render: NonNullable<SuggestionOptions<ChipPick>["render"]>;
}

/** One of the menu's options: the chip it puts in, a line about it, and for Date… that its date picker opens. */
export interface ChipPick {
  key: string;
  detail: string | null;
  kind: ChipKind;
  id: string | null;
  label: string;
  date: string | null;
  pick?: boolean;
}

/* lucide's user, building-2, briefcase, file-text and calendar (ISC), as lucide-react draws them in the menu. */
const ICONS: Record<ChipKind, [string, Record<string, string>][]> = {
  person: [
    ["path", { d: "M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" }],
    ["circle", { cx: "12", cy: "7", r: "4" }],
  ],
  client: [
    ["path", { d: "M10 12h4" }],
    ["path", { d: "M10 8h4" }],
    ["path", { d: "M14 21v-3a2 2 0 0 0-4 0v3" }],
    ["path", { d: "M6 10H4a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-2" }],
    ["path", { d: "M6 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16" }],
  ],
  matter: [
    ["path", { d: "M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" }],
    ["rect", { width: "20", height: "14", x: "2", y: "6", rx: "2" }],
  ],
  document: [
    [
      "path",
      {
        d: "M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z",
      },
    ],
    ["path", { d: "M14 2v5a1 1 0 0 0 1 1h5" }],
    ["path", { d: "M10 9H8" }],
    ["path", { d: "M16 13H8" }],
    ["path", { d: "M16 17H8" }],
  ],
  date: [
    ["path", { d: "M8 2v3" }],
    ["path", { d: "M16 2v3" }],
    ["rect", { x: "3", y: "3", width: "18", height: "18", rx: "2" }],
    ["path", { d: "M3 9h18" }],
  ],
};

/**
 * Main's chip (ui/chip.tsx's PILL_BASE with its border, surface and ink), sized to the line it sits in:
 * the app's sans at a little under the text's size, so a chip never changes a line's height.
 */
const CHIP_CLASS = [
  "inline-flex max-w-full cursor-pointer items-center gap-1 rounded-full border border-line bg-surface px-2",
  "align-baseline font-sans text-[0.875em] leading-[1.45] text-ink transition-colors select-none hover:bg-surface-strong",
  "[&.ProseMirror-selectednode]:outline-2 [&.ProseMirror-selectednode]:outline-offset-1 [&.ProseMirror-selectednode]:outline-cta",
  "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-cta",
].join(" ");

const CHIP_SELECTOR = 'span[data-type="mention"]';

/**
 * In read-only text each chip that opens something is a button the keyboard reaches; in text being
 * edited, part of the text. A date chip (its picker needs editable text) or one without a record opens
 * nothing there, so it stays plain text rather than a button that does nothing.
 */
function chipsTakeKeys(view: EditorView, readOnly: boolean) {
  for (const chip of view.dom.querySelectorAll<HTMLElement>(CHIP_SELECTOR)) {
    if (readOnly && chip.dataset.kind !== "date" && chip.dataset.id) {
      chip.tabIndex = 0;
      chip.setAttribute("role", "button");
    } else {
      chip.removeAttribute("tabindex");
      chip.removeAttribute("role");
    }
  }
}

const SVG = "http://www.w3.org/2000/svg";

/** The chip as the editor draws it: its icon and its label. */
function chipDom(node: ProseMirrorNode): HTMLElement {
  const kind = node.attrs.kind as ChipKind;
  const dom = document.createElement("span");
  dom.className = CHIP_CLASS;
  dom.dataset.type = "mention";
  dom.dataset.kind = kind;
  if (node.attrs.id) dom.dataset.id = String(node.attrs.id);
  if (node.attrs.date) dom.dataset.date = String(node.attrs.date);
  dom.title = String(node.attrs.label);
  const icon = document.createElementNS(SVG, "svg");
  for (const [name, value] of Object.entries({
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": "2",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true",
    class: "size-[1em] shrink-0 text-muted",
  }))
    icon.setAttribute(name, value);
  for (const [tag, attrs] of ICONS[kind] ?? []) {
    const part = document.createElementNS(SVG, tag);
    for (const [name, value] of Object.entries(attrs)) part.setAttribute(name, value);
    icon.appendChild(part);
  }
  const label = document.createElement("span");
  label.className = "truncate";
  label.textContent = String(node.attrs.label);
  dom.append(icon, label);
  return dom;
}

/**
 * Where the menu's @ is, by main's mention field's rules: the caret's line up to the caret, a chip in it one
 * character and a line break a line break (a footnote a character for each of its places), read back far enough to
 * see the character before the @.
 */
export function findChipQuery({ $position }: Trigger): SuggestionMatch {
  const end = $position.parentOffset;
  const start = Math.max(0, end - (LONGEST_QUERY + 2));
  const text = textOf($position.parent, start, end, "\n", (leaf) =>
    leaf.type.name === "hardBreak" ? "\n" : STAND_IN.repeat(leaf.nodeSize),
  );
  const found = chipQueryAt(text);
  if (!found) return null;
  const from = $position.pos - (text.length - found.at);
  return { range: { from, to: $position.pos }, query: found.query, text: text.slice(found.at) };
}

/** A chip's attributes from a pasted or stored element; null when it isn't one. */
function chipOf(element: HTMLElement): ChipAttrs | null {
  return chipAttrs({
    kind: element.getAttribute("data-kind"),
    id: element.getAttribute("data-id"),
    label: element.getAttribute("data-label") ?? element.textContent,
    date: element.getAttribute("data-date"),
  });
}

/** The chip at `pos`, or null. */
function chipAt(editor: Editor, pos: number): ProseMirrorNode | null {
  const node = editor.state.doc.nodeAt(pos);
  return node?.type.name === "mention" ? node : null;
}

/** Puts a chip in for what was typed from the @, with a space after it (or the one already there). */
export function insertChip(
  editor: Editor,
  range: { from: number; to: number },
  chip: ChipAttrs,
): boolean {
  const to =
    editor.state.doc.textBetween(
      range.to,
      Math.min(range.to + 1, editor.state.doc.content.size),
    ) === " "
      ? range.to + 1
      : range.to;
  return (
    editor
      .chain()
      .focus(undefined, { scrollIntoView: false })
      // Its own undo step: Undo gives back what was typed after the @.
      .command(({ tr }) => {
        closeHistory(tr);
        return true;
      })
      .insertContentAt({ from: range.from, to }, [
        { type: "mention", attrs: chip },
        { type: "text", text: " " },
      ])
      .run()
  );
}

/**
 * Changes a date chip's date, as one undo step of its own, and leaves the caret after it (so typing next
 * never replaces it). False when there's no date chip there.
 */
export function setChipDate(editor: Editor, pos: number, date: string): boolean {
  const node = chipAt(editor, pos);
  const label = dateLabel(date);
  if (!node || node.attrs.kind !== "date" || !label || !editor.isEditable) return false;
  if (node.attrs.date === date) return true;
  const tr = editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, date, label });
  tr.setSelection(TextSelection.create(tr.doc, pos + node.nodeSize));
  editor.view.dispatch(closeHistory(tr));
  editor.view.dispatch(closeHistory(editor.state.tr));
  return true;
}

/** The `mention` node with its menu, configured by the editor's page. */
export function DocChips(hooks: ChipHooks) {
  const open = (editor: Editor, node: ProseMirrorNode, pos: number) => {
    const chip = chipAttrs(node.attrs);
    if (!chip) return false;
    hooks.onOpen(chip, pos, editor);
    return true;
  };

  return Mention.extend({
    // An arrow key onto a chip selects it, so Enter can open it.
    selectable: true,

    addAttributes() {
      // Only these: the chip is { kind, id, label, date }, read back through chipAttrs.
      const read = (field: keyof ChipAttrs) => (element: HTMLElement) => chipOf(element)?.[field];
      return {
        kind: {
          default: "person",
          parseHTML: read("kind"),
          renderHTML: (a) => ({ "data-kind": a.kind }),
        },
        id: {
          default: null,
          parseHTML: read("id"),
          renderHTML: (a) => (a.id ? { "data-id": a.id } : {}),
        },
        label: {
          default: "",
          parseHTML: read("label"),
          renderHTML: (a) => ({ "data-label": a.label }),
        },
        date: {
          default: null,
          parseHTML: read("date"),
          renderHTML: (a) => (a.date ? { "data-date": a.date } : {}),
        },
      };
    },

    parseHTML() {
      // Anything that isn't a chip we'd make reads as its text.
      return [{ tag: 'span[data-type="mention"]', getAttrs: (el) => (chipOf(el) ? null : false) }];
    },

    addNodeView() {
      return ({ node }) => ({
        dom: chipDom(node),
        // Drawn again when it changes (a date chip's new date).
        update: (next) => next === node,
      });
    },

    addKeyboardShortcuts() {
      return {
        ...this.parent?.(),
        Enter: () => {
          const { selection } = this.editor.state;
          if (!(selection instanceof NodeSelection) || selection.node.type.name !== this.name)
            return false;
          return open(this.editor, selection.node, selection.from);
        },
      };
    },

    addProseMirrorPlugins() {
      return [
        ...(this.parent?.() ?? []),
        new Plugin({
          key: new PluginKey("docChipOpen"),
          // Keeps read-only text's chips reachable by Tab, as the text turns read-only or editable and as
          // its chips are drawn again.
          view: (view) => {
            let readOnly = !view.editable;
            chipsTakeKeys(view, readOnly);
            return {
              update: (next, prev) => {
                if (readOnly === !next.editable && (!readOnly || prev.doc === next.state.doc))
                  return;
                readOnly = !next.editable;
                chipsTakeKeys(next, readOnly);
              },
            };
          },
          props: {
            // A plain click opens it and leaves the caret beside it, on the side clicked, as Google Docs
            // does: typing next never replaces the chip. (ProseMirror selects a chip as the button goes
            // down and runs no click handler for a plain click, so the click is read here, on the chip
            // that's selected.) A shift-click extends the selection instead.
            handleDOMEvents: {
              // Enter or Space on a chip in read-only text, as on any button (ProseMirror runs no key
              // handlers while text can't be edited, but it does run these).
              keydown: (view, event) => {
                if (
                  view.editable ||
                  (event.key !== "Enter" && event.key !== " ") ||
                  event.shiftKey ||
                  event.metaKey ||
                  event.ctrlKey ||
                  event.altKey ||
                  !(event.target instanceof HTMLElement) ||
                  !event.target.matches(CHIP_SELECTOR) ||
                  !view.dom.contains(event.target)
                )
                  return false;
                const pos = view.posAtDOM(event.target, 0);
                const node = view.state.doc.nodeAt(pos);
                if (node?.type.name !== this.name) return false;
                event.preventDefault();
                return open(this.editor, node, pos);
              },
              click: (view, event) => {
                if (
                  event.button !== 0 ||
                  event.shiftKey ||
                  event.metaKey ||
                  event.ctrlKey ||
                  event.altKey
                )
                  return false;
                const { selection } = view.state;
                if (!(selection instanceof NodeSelection) || selection.node.type.name !== this.name)
                  return false;
                const dom = view.nodeDOM(selection.from);
                if (
                  !(dom instanceof Element) ||
                  !(event.target instanceof Node) ||
                  !dom.contains(event.target)
                )
                  return false;
                const box = dom.getBoundingClientRect();
                const after = event.clientX >= box.left + box.width / 2;
                const caret = after ? selection.to : selection.from;
                view.dispatch(
                  view.state.tr.setSelection(TextSelection.create(view.state.doc, caret)),
                );
                open(this.editor, selection.node, selection.from);
                return false;
              },
            },
          },
        }),
      ];
    },
  }).configure({
    deleteTriggerWithBackspace: true,
    renderText: ({ node }) => String(node.attrs.label ?? ""),
    renderHTML: ({ options, node }) => [
      "span",
      options.HTMLAttributes,
      String(node.attrs.label ?? ""),
    ],
    suggestion: {
      char: "@",
      // The dismissed menu stays shut until another @, though a name has spaces in it.
      allowSpaces: true,
      findSuggestionMatch: findChipQuery,
      debounce: 120,
      items: hooks.items,
      render: hooks.render,
      command: ({ editor, range, props }) => {
        const pick = props as ChipPick;
        const chip = chipAttrs({
          kind: pick.kind,
          id: pick.id,
          label: pick.label,
          date: pick.date,
        });
        if (!chip || !insertChip(editor, range, chip)) return;
        if (pick.pick) hooks.onOpen(chip, range.from, editor);
      },
    },
  });
}
