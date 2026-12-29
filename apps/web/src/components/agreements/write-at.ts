import { headingLevelAt, writtenNodes, type PMDoc } from "@spector/core/agreements";
import type { DocWriting, WrittenBlock } from "@spector/core/docs";
import type { Editor } from "@tiptap/core";
import type { WriteInto } from "../docs/help-me-write";
import { blockAt } from "../docs/write-at";
import { docOf, newSpot, posOf, putIn, withFreshFieldIds } from "./rearrange";

/*
 * A clause Spector found or wrote, put into a draft agreement (AI in Agreements, part 2), where one picked from the
 * library goes: after the paragraph the caret was in, or after its section when the clause has a heading of its own, and
 * never among the signatures. Once the lawyer uses it, it's their edit, like a clause they picked: one undo takes it back.
 */

type Written = Pick<Extract<DocWriting, { status: "written" }>, "blocks" | "kept" | "live">;

/** The number an item of a list will have: they count from the first of each run. */
function labels(blocks: readonly WrittenBlock[]): (string | null)[] {
  let n = 0;
  return blocks.map(({ kind }) => {
    if (kind === "numbered") return `${(n += 1)}.`;
    // Bullets go under the item before them, and the count goes on after.
    if (kind !== "bullet") n = 0;
    return null;
  });
}

export const IN_AN_AGREEMENT: WriteInto = {
  after: (editor, at) => {
    const spot = newSpot(editor, [], at);
    return spot === 0 ? null : blockAt(editor.state.doc, posOf(editor.state.doc, spot) - 1);
  },
  labels: (_editor, _at, blocks) => labels(blocks),
  putIn: (editor: Editor, { blocks, kept, live }: Written, at) => {
    if (editor.isDestroyed || !editor.isEditable || !blocks.length) return false;
    // The library's own text, its values and its fields to fill in with it. Spector's has the values alone.
    const nodes = kept ? withFreshFieldIds(kept.content as PMDoc) : writtenNodes(blocks, headingLevelAt(docOf(editor), newSpot(editor, [], at)), live);
    putIn(editor, nodes, newSpot(editor, nodes, at), kept?.title ?? blocks.find((b) => b.kind === "heading")?.text ?? "New text");
    return true;
  },
};
