import { sectionToAdd, type Gap } from "@spector/core/agreements";
import type { Editor } from "@tiptap/core";
import type { Node as PMModelNode } from "@tiptap/pm/model";
import type { Transaction } from "@tiptap/pm/state";
import { docOf, PLACED, putIn, withFreshFieldIds, type Placed } from "./rearrange";
import type { Reads } from "./reword-at";

/**
 * Puts the template's own section into a draft (AI in Agreements, part 4), where it goes and with its fields as new
 * ones: the lawyer's edit, as a clause from the library is. Its blocks as they went in, to take out again, and what its
 * words point to that may be another section here; null, and nothing changed, when it can't.
 */
export function addSection(editor: Editor, section: NonNullable<Gap["section"]>, { values }: Reads): { blocks: PMModelNode[]; check: string[] } | null {
  if (editor.isDestroyed || !editor.isEditable) return null;
  const { spot, nodes, check } = sectionToAdd(docOf(editor), section, values);
  let at: Placed | null = null;
  // It may take the place of an empty line, and be set as the letter sets its own: where it is, is for the change to say.
  const placed = ({ transaction }: { transaction: Transaction }) => {
    at ??= (transaction.getMeta(PLACED) as Placed | undefined) ?? null;
  };
  editor.on("transaction", placed);
  try {
    putIn(editor, withFreshFieldIds({ type: "doc", content: nodes }), spot, section.title);
  } finally {
    editor.off("transaction", placed);
  }
  const { from, to } = (at as Placed | null) ?? { from: 0, to: 0 };
  return to > from ? { blocks: Array.from({ length: to - from }, (_, i) => editor.state.doc.child(from + i)), check } : null;
}
