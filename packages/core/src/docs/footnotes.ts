import type { DocJSON } from "./build";

/*
 * Footnotes (Task 17). A note is a node in the text where its reference stands, holding the note's own text: one
 * run of lines in bold, italic, underline and links. Its number is never stored: it's the note's place among the
 * document's notes, from 1, in the order the text is read, a table's row by row and cell by cell.
 *
 * Its text is searched with the document's (bodyText, text.ts), on a line of its own, and is left out of the words
 * of the text around it: the outline, previews, find and the word count.
 */

/** The node's name in a document's content. */
export const FOOTNOTE = "footnote";

/** How to read a document's nodes: its JSON, or the editor's own. */
export interface FootnoteTree<Node, At> {
  type: (node: Node) => string | undefined;
  children: (node: Node, at: At, visit: (child: Node, at: At) => void) => void;
}

/** Every note under `root`, in order, with its number and where it is. */
export function numberFootnotes<Node, At>(
  root: Node,
  at: At,
  tree: FootnoteTree<Node, At>,
): { number: number; node: Node; at: At }[] {
  const found: { number: number; node: Node; at: At }[] = [];
  const visit = (node: Node, where: At) => {
    if (tree.type(node) === FOOTNOTE) found.push({ number: found.length + 1, node, at: where });
    else tree.children(node, where, visit);
  };
  visit(root, at);
  return found;
}

const JSON_TREE: FootnoteTree<DocJSON, null> = {
  type: (node) => node.type,
  children: (node, _at, visit) => node.content?.forEach((child) => visit(child, null)),
};

/** A document's notes, in order, with their numbers. */
export const footnotesOf = (content: DocJSON): { number: number; node: DocJSON }[] =>
  numberFootnotes(content, null, JSON_TREE).map(({ number, node }) => ({ number, node }));

/** A note's own text, its line breaks kept. */
export const footnoteText = (note: DocJSON): string =>
  (note.content ?? []).map((n) => (n.type === "hardBreak" ? "\n" : (n.text ?? ""))).join("");
