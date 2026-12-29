import type { PMDoc } from "@spector/core/agreements";

const emptyLast = (doc: PMDoc) => {
  const blocks = doc.content ?? [];
  let n = 0;
  while (n < blocks.length && blocks[blocks.length - 1 - n]!.type === "paragraph" && !blocks[blocks.length - 1 - n]!.content?.length) n++;
  return n;
};
/** What's written, without the empty lines at its end that the clause didn't have: the editor adds one after a list. */
export const written = (doc: PMDoc, was: PMDoc): PMDoc => {
  const extra = emptyLast(doc) - emptyLast(was);
  return extra > 0 ? { ...doc, content: doc.content!.slice(0, -extra) } : doc;
};
