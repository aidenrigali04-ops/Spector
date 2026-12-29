import { findPassage, readsAs, rewriteParts, type DocJSON, type Kept, type PassageLink, type RewrittenPiece } from "@spector/core/docs";
import { agreementPassages, FEE_TABLE, feeLinesIn, numberedSections, readableBody, stillSays, type GapWay, type PMDoc, type PMNode, type VariableValues } from "@spector/core/agreements";
import type { Editor } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { scrollWithin } from "@/lib/scroll-within";
import { goToSpot } from "../docs/go-to-passage";
import { marksFor, type Spot } from "../docs/rewrite-selection";
import { textIndex } from "../docs/text-index";

/*
 * A reword put into a draft agreement (AI in Agreements, part 1). A document takes one as a suggestion; an agreement has
 * none, so once the lawyer uses it, it's their edit: the same transaction typing makes, saved by the same save, with the
 * same checks (a draft only, never over a newer save, an approval affected as by any edit). One undo takes it back.
 */

/** What the text's variables and signers' fields read as: the agreement's values, and who signs as each party. */
export interface Reads {
  values: VariableValues;
  roles: Readonly<Record<string, string>>;
}

const docOf = (node: ProseMirrorNode): PMDoc => ({ type: "doc", content: [node.toJSON() as PMNode] });

/** What it was made from, as the draft has it now: each character's place, and the end after the last. Null when it isn't one stretch of a paragraph any more. */
function readAt(doc: ProseMirrorNode, { from, to }: Spot, kept: readonly Kept[], { values, roles }: Reads): { text: string; at: number[] } | null {
  if (from >= to || to > doc.content.size) return null;
  const $from = doc.resolve(from);
  const parent = $from.parent;
  if (!parent.isTextblock || to > $from.end()) return null;
  let text = "";
  const at: number[] = [];
  let k = 0;
  let whole = true;
  parent.forEach((child, offset) => {
    const start = $from.start() + offset;
    const [a, b] = [Math.max(from, start), Math.min(to, start + child.nodeSize)];
    if (a >= b) return;
    if (child.isText) {
      for (let i = a; i < b; i++) at.push(i);
      text += child.text!.slice(a - start, b - start);
      return;
    }
    // A value, a signer's field or a line break: it stays where it is, and is never written over. Another in its place isn't what was read.
    const thing = kept[k++];
    if (!thing || a !== start || b !== start + child.nodeSize || readsAs(readableBody(docOf(child), values, roles).content[0] as DocJSON) !== thing.reads) whole = false;
    at.push(a);
    text += thing?.mark ?? " ";
  });
  return whole && k === kept.length ? { text, at: [...at, to] } : null;
}

/** Puts a reword in as an edit of the lawyer's own: only the words that change. False, and nothing changed, when the text isn't what was reworded any more. */
export function putInReword(editor: Editor, pieces: readonly RewrittenPiece[], spots: readonly Spot[], reads: Reads): boolean {
  if (editor.isDestroyed || !editor.isEditable || pieces.length !== spots.length) return false;
  const { doc, schema, tr } = editor.state;
  const places = pieces.map((piece, i) => readAt(doc, spots[i]!, piece.kept, reads));
  if (places.some((place, i) => place?.text !== pieces[i]!.before)) return false;
  // From the end back, so the places before a change stay where they were.
  for (let p = pieces.length - 1; p >= 0; p--) {
    const { before, after } = pieces[p]!;
    if (before === after) continue;
    const { at } = places[p]!;
    const parts = rewriteParts(before, after);
    let i = before.length;
    for (let k = parts.length - 1; k >= 0; k--) {
      const part = parts[k]!;
      if (part.kind === "added") {
        const replaced = parts[k - 1]?.kind === "removed" ? parts[k - 1]!.text.length : 0;
        tr.insert(at[i]!, schema.text(part.text, marksFor(doc, at[i - replaced]!, at[i]!, spots[p]!.from)));
        continue;
      }
      if (part.kind === "removed") tr.delete(at[i - part.text.length]!, at[i]!);
      i -= part.text.length;
    }
  }
  if (!tr.docChanged) return false;
  // One undo takes it back, and nothing typed just before.
  editor.view.dispatch(closeHistory(tr));
  return true;
}

/** Where the paragraph of each passage Spector read starts in the text now. One whose words have changed, or that a fee table says, has none. */
export function startsOfRead(editor: Editor, links: readonly PassageLink[], { values, roles }: Reads): Map<PassageLink, number> {
  const { passages, fees } = agreementPassages(editor.getJSON() as PMDoc, values, roles);
  const { blocks } = textIndex(editor.state.doc);
  return new Map(
    links.flatMap((link) => {
      const found = findPassage(passages.slice(0, fees), link);
      const block = found && blocks[found.index];
      return block ? [[link, block.pos] as const] : [];
    }),
  );
}

/**
 * Whether what a change is copied from is still there: the words, in the paragraph or the fee table that had them, or the
 * section under its number. `start`: where the paragraph starts now; `reads`: what the variables and fields read as now.
 */
export function stillThere(editor: Editor, rests: NonNullable<GapWay["rests"]>, place: PassageLink | undefined, start: number | undefined, { values, roles }: Reads): boolean {
  const { doc } = editor.state;
  if ("section" in rests) return numberedSections(doc.toJSON() as PMDoc, values).some(({ number, title }) => number === rests.section.number && title === rests.section.title);
  if (!place) return true;
  const says = (text: string) => stillSays(text, place.text, rests.words);
  if (start === undefined) return feeLinesIn(doc.toJSON() as PMDoc, values).some(says);
  const { parent } = doc.resolve(start);
  return parent.isTextblock && agreementPassages(docOf(parent), values, roles).passages.some((p) => says(p.text));
}

/** Shows a passage a reword rests on: its words selected, or the fee table that says it. False when it isn't there any more. */
export function goToRead(editor: Editor, link: PassageLink, { values, roles }: Reads): boolean {
  if (editor.isDestroyed) return false;
  const { doc } = editor.state;
  // As the server read it: a value where the text has a variable.
  const { passages, fees } = agreementPassages(editor.getJSON() as PMDoc, values, roles);
  const found = findPassage(passages, link);
  if (!found) return false;
  const line = passages.indexOf(found) - fees;
  if (line < 0) {
    const block = textIndex(doc).blocks[found.index];
    if (block) goToSpot(editor, { from: block.pos, to: block.pos + block.end - block.start });
    return Boolean(block);
  }
  let table = -1;
  let lines = 0;
  doc.descendants((node, pos) => {
    if (table >= 0 || node.type.name !== FEE_TABLE) return table < 0;
    lines += feeLinesIn(docOf(node), values).length;
    if (line < lines) table = pos;
    return false;
  });
  const drawn = table < 0 ? null : editor.view.nodeDOM(table);
  if (!(drawn instanceof HTMLElement)) return false;
  // On its Edit fees button: with the table selected, a key typed would take its place.
  drawn.querySelector("button")?.focus({ preventScroll: true });
  scrollWithin(drawn, { block: "center" });
  return true;
}
