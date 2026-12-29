import { findPassage, passagesOf, rewriteParts, type DocJSON, type Kept, type PassageLink, type RewrittenPiece } from "@spector/core/docs";
import { FEE_TABLE, readableBody, type PMDoc, type VariableValues } from "@spector/core/agreements";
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

/** What it was made from, as the draft has it now: each character's place, and the end after the last. Null when it isn't one stretch of a paragraph any more. */
function readAt(doc: ProseMirrorNode, { from, to }: Spot, kept: readonly Kept[]): { text: string; at: number[] } | null {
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
    // A value, a signer's field or a line break: it stays where it is, and is never written over.
    const thing = kept[k++];
    if (!thing || a !== start || b !== start + child.nodeSize) whole = false;
    at.push(a);
    text += thing?.mark ?? " ";
  });
  return whole && k === kept.length ? { text, at: [...at, to] } : null;
}

/** Puts a reword in as an edit of the lawyer's own: only the words that change. False, and nothing changed, when the text isn't what was reworded any more. */
export function putInReword(editor: Editor, pieces: readonly RewrittenPiece[], spots: readonly Spot[]): boolean {
  if (editor.isDestroyed || !editor.isEditable || pieces.length !== spots.length) return false;
  const { doc, schema, tr } = editor.state;
  const places = pieces.map((piece, i) => readAt(doc, spots[i]!, piece.kept));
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

/** Shows a passage a reword rests on: its words selected, or the fee table when it's that. False when it isn't there any more. */
export function goToRead(editor: Editor, link: PassageLink, values: VariableValues, roles: Readonly<Record<string, string>>): boolean {
  if (editor.isDestroyed) return false;
  const { doc } = editor.state;
  const { blocks } = textIndex(doc);
  // As the server read it: a value where the text has a variable.
  const passages = passagesOf(readableBody(editor.getJSON() as PMDoc, values, roles) as DocJSON);
  const block = blocks[findPassage(passages, link)?.index ?? -1];
  if (block) {
    goToSpot(editor, { from: block.pos, to: block.pos + block.end - block.start });
    return true;
  }
  if (link.index < passages.length) return false;
  let table = -1;
  doc.forEach((node, pos) => {
    if (table < 0 && node.type.name === FEE_TABLE) table = pos;
  });
  if (table < 0) return false;
  const drawn = editor.view.nodeDOM(table);
  if (!(drawn instanceof HTMLElement)) return false;
  // On its Edit fees button: with the table selected, a key typed would take its place.
  drawn.querySelector("button")?.focus({ preventScroll: true });
  scrollWithin(drawn, { block: "center" });
  return true;
}
