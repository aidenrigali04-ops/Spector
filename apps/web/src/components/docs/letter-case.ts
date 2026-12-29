import { allCapitals, changeCase, FOOTNOTE, type LetterCase } from "@spector/core/docs";
import type { Editor } from "@tiptap/core";
import { Fragment, type Mark, type Node as ProseMirrorNode } from "@tiptap/pm/model";
import type { EditorState } from "@tiptap/pm/state";
import { commentDraft, commentRanges } from "./extensions/comments";
import { outsideNotes } from "./extensions/footnote";
import { isSuggesting } from "./extensions/suggestions";

/*
 * Format > Text > Capitalization on what's selected: each stretch of text that changes is replaced by itself in the
 * other case, with the formatting it had, in one undo step. A footnote's text isn't part of the selection it's
 * referred to from, and words somebody suggested taking out are left as they were.
 *
 * A comment stays on its words only when none of the stretches replaced reaches past one of its ends, so the text is
 * taken in pieces that end where a comment begins or ends. (Undo joins the pieces that touch, so one that ends in the
 * middle of a word may lose that word's other letters there.) While suggesting it's the other way round: what touches
 * goes in as one replacement. The struck text stays in the document, and a second replacement ending where the first
 * began would take in what the first put there.
 */

interface Piece {
  text: string;
  from: number;
  marks: readonly Mark[];
  /** Text somebody suggested taking out: it's read past, and never changed. */
  gone: boolean;
}

/** Where a comment begins or ends, in order. */
function commentEnds(state: EditorState): number[] {
  const ranges = [...commentRanges(state).values(), commentDraft(state)];
  return ranges.flatMap((r) => (r ? [r.from, r.to] : [])).sort((a, b) => a - b);
}

const struck = (node: ProseMirrorNode) => node.marks.some((m) => m.type.name === "deletion");
/** A person, a client, a merge field: it's read as a word. */
const isChip = (node: ProseMirrorNode) => node.isInline && !node.isText && node.type.name !== "hardBreak" && node.type.name !== FOOTNOTE;

/** The character text at `offset` in its paragraph follows, struck text and footnotes aside; a letter after a chip. */
function characterBefore(parent: ProseMirrorNode, offset: number): string {
  let before = "";
  parent.forEach((child, at) => {
    if (at >= offset || struck(child) || child.type.name === FOOTNOTE) return;
    before = child.isText ? child.text!.slice(0, offset - at).slice(-1) : isChip(child) ? "x" : "";
  });
  return before;
}

/**
 * Whether the paragraph's text is typed in capitals, where a chip breaks it up: what's typed beside one can be a single
 * word that is only ever in capitals ("[Client name] LLC"). Undefined with no chip in it: each run says for itself.
 */
function shoutedAround(parent: ProseMirrorNode): boolean | undefined {
  let chip = false;
  let text = "";
  parent.forEach((child) => {
    if (isChip(child)) chip = true;
    text += child.isText && !struck(child) ? child.text : " ";
  });
  return chip ? allCapitals(text) && (text.match(/[\p{L}\p{N}]+/gu)?.length ?? 0) > 1 : undefined;
}

interface Run {
  before: string;
  shouted: boolean | undefined;
  pieces: Piece[];
}

/** The runs of text in the range, each unbroken by a chip, a line break or the end of its paragraph. */
function runsIn(
  doc: ProseMirrorNode,
  from: number,
  to: number,
  ends: readonly number[],
): Run[] {
  const runs: Run[] = [];
  let end = -1;
  outsideNotes(doc, from, to, (node, pos) => {
    if (!node.isText) return true;
    const start = Math.max(from, pos);
    const stop = Math.min(to, pos + node.nodeSize);
    if (stop <= start) return false;
    if (start !== end) {
      const { parent, parentOffset } = doc.resolve(start);
      runs.push({ before: characterBefore(parent, parentOffset), shouted: shoutedAround(parent), pieces: [] });
    }
    end = stop;
    const { pieces } = runs[runs.length - 1]!;
    const gone = struck(node);
    const cuts = [...new Set([start, ...ends.filter((e) => e > start && e < stop), stop])];
    for (const [i, cut] of cuts.slice(0, -1).entries())
      pieces.push({ text: node.text!.slice(cut - pos, cuts[i + 1]! - pos), from: cut, marks: node.marks, gone });
    return false;
  });
  return runs;
}

/** The part of a text that differs once changed, so what stays the same isn't touched. */
function difference(old: string, now: string): { at: number; old: string; now: string } {
  let at = 0;
  while (at < old.length && at < now.length && old[at] === now[at]) at++;
  let tail = 0;
  while (tail < old.length - at && tail < now.length - at && old[old.length - 1 - tail] === now[now.length - 1 - tail]) tail++;
  return { at, old: old.slice(at, old.length - tail), now: now.slice(at, now.length - tail) };
}

export function setLetterCase(editor: Editor, to: LetterCase): boolean {
  return editor
    .chain()
    .command(({ tr, state }) => {
      const changes: { from: number; to: number; with: ProseMirrorNode[] }[] = [];
      const ends = commentEnds(state);
      for (const { $from, $to } of state.selection.ranges)
        for (const { before, shouted, pieces } of runsIn(state.doc, $from.pos, $to.pos, ends)) {
          const kept = pieces.filter((p) => !p.gone);
          changeCase(kept.map((p) => p.text), to, before, shouted).forEach((now, i) => {
            const piece = kept[i]!;
            const change = difference(piece.text, now);
            if (change.old || change.now)
              changes.push({ from: piece.from + change.at, to: piece.from + change.at + change.old.length, with: [state.schema.text(change.now, piece.marks)] });
          });
        }
      changes.sort((a, b) => a.from - b.from);
      const apart: typeof changes = [];
      for (const change of changes) {
        const last = apart.at(-1);
        if (last && last.to === change.from && isSuggesting(state)) apart[apart.length - 1] = { from: last.from, to: change.to, with: [...last.with, ...change.with] };
        else apart.push(change);
      }
      // From the end back, so the places before a change stay where they were.
      for (const c of apart.reverse()) tr.replaceWith(c.from, c.to, Fragment.from(c.with));
      return true;
    })
    .run();
}
