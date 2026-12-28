import type { DocJSON } from "./build";

/*
 * A replacement written into a document as a suggestion (chat actions, slice 2): the old words stay, marked as a
 * deletion, and the new ones go in after them, marked as an insertion, exactly as Suggesting mode leaves them
 * (suggestions.ts). Nothing is changed outright: whoever can edit accepts or rejects it in the document.
 */

/** Who a suggestion is by, as its marks carry it: its id, the author's id and name. */
export interface SuggestionAuthor {
  id: string;
  by: string;
  name: string | null;
}

const SUGGESTED = new Set(["insertion", "deletion"]);
const isText = (n: DocJSON): n is DocJSON & { text: string } => n.type === "text" && typeof n.text === "string";
const suggested = (n: DocJSON) => n.marks?.some((m) => SUGGESTED.has(m.type)) ?? false;

/** The runs of text in a row inside one block: each with its nodes' places and the text they make together. */
function runs(block: DocJSON): { from: number; to: number; text: string }[] {
  const out: { from: number; to: number; text: string }[] = [];
  const kids = block.content ?? [];
  let start = -1;
  let text = "";
  const close = (at: number) => {
    if (start >= 0) out.push({ from: start, to: at, text });
    start = -1;
    text = "";
  };
  kids.forEach((kid, i) => {
    // Words already struck out by a suggestion aren't the document's words any more; they end a run.
    if (isText(kid) && !kid.marks?.some((m) => m.type === "deletion")) {
      if (start < 0) start = i;
      text += kid.text;
    } else close(i);
  });
  close(kids.length);
  return out;
}

function count(text: string, find: string): number {
  let n = 0;
  for (let at = text.indexOf(find); at >= 0; at = text.indexOf(find, at + find.length)) n++;
  return n;
}

/** How many times `find` is in the document's text, each inside one run of text (never across a line or an image). */
export function timesInDocument(doc: DocJSON, find: string): number {
  if (!find) return 0;
  let n = 0;
  const walk = (node: DocJSON) => {
    for (const run of runs(node)) n += count(run.text, find);
    for (const kid of node.content ?? []) if (!isText(kid)) walk(kid);
  };
  walk(doc);
  return n;
}

/**
 * The document with `find` replaced by `replace` as one suggestion, or null when it can't be: the words aren't
 * there exactly once, they are the same, or they touch text that is already a suggestion. The document given is
 * left as it was.
 */
export function suggestReplace(doc: DocJSON, find: string, replace: string, author: SuggestionAuthor): DocJSON | null {
  if (!find || find === replace || timesInDocument(doc, find) !== 1) return null;
  const copy = structuredClone(doc);
  const attrs = { id: author.id, by: author.by, name: author.name };
  let done = false;
  let refused = false;
  const walk = (node: DocJSON) => {
    if (done || refused) return;
    for (const run of runs(node)) {
      const at = run.text.indexOf(find);
      if (at < 0) continue;
      const kids = node.content!;
      const before = kids.slice(0, run.from);
      const after = kids.slice(run.to);
      const middle: DocJSON[] = [];
      let seen = 0;
      let inserted = false;
      const end = at + find.length;
      for (const kid of kids.slice(run.from, run.to) as (DocJSON & { text: string })[]) {
        const from = seen;
        const to = seen + kid.text.length;
        seen = to;
        const cutFrom = Math.max(from, at);
        const cutTo = Math.min(to, end);
        if (cutFrom >= cutTo) {
          middle.push(kid);
          continue;
        }
        if (suggested(kid)) {
          refused = true;
          return;
        }
        const marks = kid.marks ?? [];
        const piece = (text: string, extra?: { type: string; attrs: Record<string, unknown> }): DocJSON => {
          const all = extra ? [...marks, extra] : marks;
          return { ...kid, text, ...(all.length > 0 ? { marks: all } : {}) };
        };
        if (cutFrom > from) middle.push(piece(kid.text.slice(0, cutFrom - from)));
        middle.push(piece(kid.text.slice(cutFrom - from, cutTo - from), { type: "deletion", attrs }));
        if (cutTo === end && replace && !inserted) {
          middle.push(piece(replace, { type: "insertion", attrs }));
          inserted = true;
        }
        if (cutTo < to) middle.push(piece(kid.text.slice(cutTo - from)));
      }
      node.content = [...before, ...middle, ...after];
      done = true;
      return;
    }
    for (const kid of node.content ?? []) if (!isText(kid)) walk(kid);
  };
  walk(copy);
  return done && !refused ? copy : null;
}
