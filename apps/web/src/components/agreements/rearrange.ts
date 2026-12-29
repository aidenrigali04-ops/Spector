import {
  FEE_TABLE,
  FIELD_INFO,
  grabAt,
  inStyle,
  nextSpot,
  planMove,
  planRemove,
  sameButNumber,
  signingFrom,
  spotAfter,
  textEnd,
  unnumbered,
  type FieldKind,
  type Grab,
  type PMDoc,
  type PMNode,
  type Rearranged,
  type VariableValues,
} from "@spector/core/agreements";
import type { Editor } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import { Fragment, type Node as PMModelNode } from "@tiptap/pm/model";
import { NodeSelection, Selection, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";

/*
 * A draft's blocks moved, taken out and added in the editor: what may go where and what it does to the numbers is
 * core's (sections.ts); this puts it into one change, so one undo takes it back whole.
 */

/** The drag type a block or section of the text carries: which one is the editor's own to know. */
export const BLOCK_DRAG_TYPE = "application/x-spector-agreement-block";

/** The drag type a clause from the library carries: `{ title, content }` as JSON. */
export const CLAUSE_DRAG_TYPE = "application/x-spector-agreement-clause";

export const docOf = (editor: Editor) => editor.state.doc.toJSON() as PMDoc;

/** Where block `index` starts in the document (its end, for one past the last). */
export function posOf(doc: PMModelNode, index: number): number {
  let pos = 0;
  for (let i = 0; i < index; i += 1) pos += doc.child(i).nodeSize;
  return pos;
}

/** The block the caret is in, or a selected field's. */
export const caretBlock = (state: EditorState) => state.selection.$from.index(0);

export interface Done {
  /** The section or block as it was picked up, and where its first block is now. */
  grab: Grab;
  at: number;
  /** What points at a number that changed, and whether some numbering was left reading wrong: for the writer to check. */
  mentions: string[];
  uncounted: boolean;
}

/** What the text says of a number that changed, for the writer to check: up to three, then how many more. */
function mentionsText(mentions: string[]): string {
  const shown = mentions.slice(0, 3).map((m) => `“${m}”`);
  const more = mentions.length - shown.length;
  const all = more > 0 ? [...shown, `${more} more`] : shown;
  return all.length < 2 ? all.join("") : `${all.slice(0, -1).join(", ")} and ${all.at(-1)}`;
}

/** What to check after a move or a deletion, or null: what points at a number that changed, and numbers left as they were. */
export function checkText({ mentions, uncounted }: Pick<Done, "mentions" | "uncounted">): string | null {
  if (mentions.length === 0) return uncounted ? "Check the numbers: some couldn't be updated." : null;
  return `Check ${mentionsText(mentions)} in the text${uncounted ? ", and the numbers: some couldn't be updated." : `: ${mentions.length === 1 ? "it" : "they"} may mean another section now.`}`;
}

function renumber(tr: Transaction, plan: Rearranged) {
  for (const e of plan.edits) {
    const from = posOf(tr.doc, e.block) + 1 + e.at;
    tr.insertText(e.text, from, from + e.length);
  }
}

/** Puts what block `index` picks up down at `spot`; null when it can't go there. */
export function moveTo(editor: Editor, index: number, spot: number): Done | null {
  const json = docOf(editor);
  const grab = grabAt(json, index);
  const plan = grab && planMove(json, grab, spot);
  if (!grab || !plan) return null;
  const { state, view } = editor;
  const start = posOf(state.doc, grab.from);
  const end = posOf(state.doc, grab.to);
  const { anchor, head, from, to } = state.selection;
  const moved = state.doc.slice(start, end).content;

  const tr = closeHistory(state.tr);
  tr.delete(start, end);
  const at = tr.mapping.map(posOf(state.doc, spot));
  tr.insert(at, moved);
  // The caret goes with the words it was in.
  if (from >= start && to <= end) {
    const by = at - start;
    tr.setSelection(
      state.selection instanceof NodeSelection
        ? NodeSelection.create(tr.doc, from + by)
        : TextSelection.between(tr.doc.resolve(anchor + by), tr.doc.resolve(head + by)),
    );
  }
  renumber(tr, plan);
  view.dispatch(tr);
  return { grab, at: plan.order.indexOf(grab.from), mentions: plan.mentions, uncounted: plan.uncounted };
}

/** One step up or down: past the section (or block) next to it. */
export function nudge(editor: Editor, index: number, way: "up" | "down"): Done | null {
  const json = docOf(editor);
  const grab = grabAt(json, index);
  const spot = grab && nextSpot(json, grab, way);
  return spot === null ? null : moveTo(editor, index, spot);
}

/** Takes out what block `index` picks up. */
export function takeOut(editor: Editor, index: number): Done | null {
  const grab = grabAt(docOf(editor), index);
  return grab && cutOut(editor, grab);
}

function cutOut(editor: Editor, grab: Grab): Done {
  const plan = planRemove(docOf(editor), grab);
  const { state, view } = editor;
  const tr = closeHistory(state.tr);
  const start = posOf(state.doc, grab.from);
  const end = posOf(state.doc, grab.to);
  if (plan.order.length === 0) tr.replaceWith(start, end, state.schema.nodes.paragraph!.create());
  else tr.delete(start, end);
  renumber(tr, plan);
  view.dispatch(tr);
  return { grab, at: Math.min(grab.from, tr.doc.childCount - 1), mentions: plan.mentions, uncounted: plan.uncounted };
}

const isBlank = (n: PMModelNode | null | undefined) => n?.type.name === "paragraph" && n.content.size === 0;

/** On a change that put blocks in: which, and what they're called. The page shows where they went. */
export const PLACED = "agreementPlaced";
export interface Placed {
  from: number;
  to: number;
  title: string;
}

/** A clause's fields with new ids: each insertion is fields of its own. */
export function withFreshFieldIds(doc: PMDoc): PMNode[] {
  const fresh = (n: PMNode): PMNode => {
    const next: PMNode = { ...n };
    if (n.type === "agreementField") {
      const kind = String(n.attrs?.kind ?? "text");
      const role = String(n.attrs?.role ?? "client");
      next.attrs = { ...n.attrs, id: `${kind}-${role}-${Math.random().toString(36).slice(2, 8)}` };
    }
    if (n.content) next.content = n.content.map(fresh);
    return next;
  };
  return doc.content.map(fresh);
}

/** Puts blocks in at `spot`, set as the agreement sets its own, taking the place of an empty line next to it. The caret goes after them. */
export function putIn(editor: Editor, clause: PMNode[], spot: number, title: string): void {
  const nodes = inStyle(docOf(editor), clause);
  const { state, view } = editor;
  const { doc, schema } = state;
  const blank = isBlank(doc.maybeChild(spot)) ? spot : spot > 0 && isBlank(doc.maybeChild(spot - 1)) ? spot - 1 : null;
  const index = blank ?? spot;
  const from = posOf(doc, index);
  const to = blank === null ? from : from + doc.child(blank).nodeSize;
  const content = Fragment.fromArray(nodes.map((n) => schema.nodeFromJSON(n)));
  const tr = closeHistory(state.tr).replaceWith(from, to, content);
  const end = from + content.size;
  // A fee table has no text to put the caret in, and selected, the next thing typed or put in would take its place:
  // the caret goes to the text after it, with a line made for it at the very end.
  if (nodes.at(-1)?.type === FEE_TABLE) {
    if (!Selection.findFrom(tr.doc.resolve(end), 1, true)) tr.insert(end, schema.nodes.paragraph!.create());
    tr.setSelection(Selection.findFrom(tr.doc.resolve(end), 1, true)!);
  } else tr.setSelection(TextSelection.near(tr.doc.resolve(end), -1));
  tr.setMeta(PLACED, { from: index, to: index + nodes.length, title } satisfies Placed);
  view.dispatch(tr);
}

/** The same block, whatever number it opens with now. */
const alike = (a: PMModelNode, b: PMModelNode) => a.eq(b) || (a.type === b.type && sameButNumber(a.toJSON() as PMNode, b.toJSON() as PMNode));

/** Where these blocks stand in the text, one after another as they were put in; null once one of them was changed. */
export function standsAt(doc: PMModelNode, blocks: readonly PMModelNode[]): number | null {
  for (let i = 0; blocks.length > 0 && i + blocks.length <= doc.childCount; i += 1) if (blocks.every((b, k) => alike(b, doc.child(i + k)))) return i;
  return null;
}

/** Whether any of these blocks is still in the text, or one that opens as the first of them did. */
export function anyLeft(doc: PMModelNode, blocks: readonly PMModelNode[]): boolean {
  const said = blocks.filter((b) => b.content.size > 0);
  const opens = unnumbered(blocks[0]?.textContent ?? "");
  let left = false;
  doc.forEach((block) => (left ||= said.some((b) => alike(b, block)) || (opens !== "" && unnumbered(block.textContent) === opens)));
  return left;
}

/** Takes those blocks out again, and what was numbered on from them goes back; null when they aren't there as they were. */
export function takeBack(editor: Editor, blocks: readonly PMModelNode[]): Done | null {
  const at = editor.isEditable ? standsAt(editor.state.doc, blocks) : null;
  return at === null ? null : cutOut(editor, { from: at, to: at + blocks.length, section: null });
}

/** The caret hasn't been put anywhere: it's still at the very start, before the title. */
export const untouched = (state: EditorState) => state.selection.empty && state.selection.from <= 1 && state.doc.firstChild?.type.name === "heading";

/** The block a place is in. A block with no text of its own (a fee table) is selected whole, and the place at its end is just past it. */
function blockOf(doc: PMModelNode, place: number): number {
  const $place = doc.resolve(Math.min(place, doc.content.size));
  return Math.min(Math.max($place.index(0) - ($place.depth ? 0 : 1), 0), doc.childCount - 1);
}

/**
 * Where something new goes when it's picked from a list: the empty line the caret is on, or after the paragraph it's
 * in (after the section, for a clause with a heading of its own). With the caret nowhere yet it's after the
 * agreement's last words; with it among the signatures, before them. `place` is somewhere the caret was, and stands for it.
 */
export function newSpot(editor: Editor, nodes: PMNode[] = [], place?: number): number {
  const { state } = editor;
  const doc = docOf(editor);
  const at = place === undefined ? caretBlock(state) : blockOf(state.doc, place);
  if (place === undefined ? untouched(state) : place <= 1 && state.doc.firstChild?.type.name === "heading") return textEnd(doc);
  if (isBlank(state.doc.child(at))) return at;
  return signingFrom(doc, at) ?? spotAfter(doc, nodes, at);
}

/** Takes the text back to how it was `before`, through whatever has been typed and untyped since; false when it can't. */
export function undoTo(editor: Editor, before: PMModelNode): boolean {
  while (!editor.state.doc.eq(before)) if (!editor.commands.undo()) return false;
  return true;
}

/** What a block reads as on the page: an empty variable shows its name there. */
function reads(n: PMNode, values: VariableValues): string {
  if (n.type === "text") return n.text ?? "";
  if (n.type === "hardBreak") return " ";
  if (n.type === "agreementVariable") return values[String(n.attrs?.key ?? "")]?.trim() || String(n.attrs?.key ?? "");
  return (n.content ?? []).map((c) => reads(c, values)).join(n.type === "paragraph" || n.type === "heading" ? "" : " ");
}

/** What a grip, its menu and its drag call it: the section's name, or the first words of a block; null for an empty line. */
export function nameOf(doc: PMDoc, grab: Grab, values: VariableValues = {}): string | null {
  const first = doc.content[grab.from]!;
  if (grab.section && first.type !== "heading") return grab.section.title || null;
  if (first.type === FEE_TABLE) return "Fee table";
  const text = reads(first, values).replace(/\s+/g, " ").trim();
  if (text) return text.length > 40 ? `${text.slice(0, 40).trimEnd()}…` : text;
  const field = first.content?.find((n) => n.type === "agreementField");
  return field ? `${FIELD_INFO[field.attrs?.kind as FieldKind].label} field` : null;
}
