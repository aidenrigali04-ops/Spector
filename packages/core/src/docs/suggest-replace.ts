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

/** One paragraph's part of an edit: the words to find in it, and what takes their place ("" to take them out). */
export interface EditLine {
  find: string;
  replace: string;
}

/**
 * An edit as its paragraphs: `find` with each paragraph's words on a line of its own, and `replace` with a line for
 * each (or empty, to take them all out). Lines that change nothing are left out. Null when the two don't pair up, or
 * nothing would change: an edit never adds a paragraph or takes one away.
 */
export function editLines(find: string, replace: string): EditLine[] | null {
  const finds = find.split("\n").filter((l) => l.trim() !== "");
  if (finds.length === 0) return null;
  if (finds.length === 1) return find === replace || replace.includes("\n") ? null : [{ find: finds[0]!, replace }];
  let puts = replace === "" ? finds.map(() => "") : replace.split("\n");
  if (puts.length !== finds.length) puts = puts.filter((l) => l.trim() !== "");
  if (puts.length !== finds.length) return null;
  if (new Set(finds).size !== finds.length) return null;
  const lines = finds.map((f, i) => ({ find: f, replace: puts[i]! })).filter((l) => l.find !== l.replace);
  return lines.length > 0 ? lines : null;
}

/** Whether the edit can be written into the document: it pairs up, and each paragraph's words are there exactly once. */
export function editFits(doc: DocJSON, find: string, replace: string, everywhere = false): boolean {
  if (everywhere) return placesInDocument(doc, find, replace) > 0;
  const lines = editLines(find, replace);
  return lines !== null && lines.every((l) => timesInDocument(doc, l.find) === 1);
}

const WORD = /[\p{L}\p{N}]/u;
/** Whether the words at `at` stand by themselves: "Client" is not found inside "Clients" or "subClient". */
function standsAlone(text: string, at: number, length: number): boolean {
  const ends = (edge: string, other: string) => !(WORD.test(edge) && WORD.test(other));
  const [first, last] = [text[at]!, text[at + length - 1]!];
  return ends(first, text[at - 1] ?? " ") && ends(last, text[at + length] ?? " ");
}

/** The most places one "everywhere" edit changes: more than this is a rewrite to make in the document itself. */
export const EVERYWHERE_MAX = 200;

/**
 * How many places an "everywhere" edit would change: each place `find` stands as whole words, in one run of text,
 * clear of every suggestion. 0 when it is not one line of words, changes nothing, or there are too many places.
 */
export function placesInDocument(doc: DocJSON, find: string, replace: string): number {
  if (!find.trim() || find.includes("\n") || replace.includes("\n") || find === replace) return 0;
  const copy = structuredClone(doc);
  let n = 0;
  while (n <= EVERYWHERE_MAX && mark(copy, find, replace, {}, true)) n++;
  return n > EVERYWHERE_MAX ? 0 : n;
}

/** Marks one paragraph's words in `copy`, in the first place they stand clear of every suggestion. False when there is none. */
function mark(copy: DocJSON, find: string, replace: string, attrs: Record<string, unknown>, whole = false): boolean {
  let done = false;
  const walk = (node: DocJSON) => {
    if (done) return;
    for (const run of runs(node)) {
      const kids = node.content!;
      const texts = kids.slice(run.from, run.to) as (DocJSON & { text: string })[];
      for (let at = run.text.indexOf(find); at >= 0 && !done; at = run.text.indexOf(find, at + 1)) {
        const end = at + find.length;
        if (whole && !standsAlone(run.text, at, find.length)) continue;
        const middle: DocJSON[] = [];
        let seen = 0;
        let inserted = false;
        let touched = false;
        for (const kid of texts) {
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
            touched = true;
            break;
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
        if (touched) continue;
        node.content = [...kids.slice(0, run.from), ...middle, ...kids.slice(run.to)];
        done = true;
      }
      if (done) return;
    }
    for (const kid of node.content ?? []) if (!isText(kid)) walk(kid);
  };
  walk(copy);
  return done;
}

/**
 * The document with `find` replaced by `replace` as one suggestion, or null when it can't be: the words aren't
 * there exactly once, they are the same, or they touch text that is already a suggestion. An edit of several
 * paragraphs (a line each, see `editLines`) is one suggestion over all of them, or nothing. The document given is
 * left as it was. `everywhere`: one line of words, replaced in each place they stand as whole words and clear of
 * suggestions (`placesInDocument`), all as the one suggestion.
 */
export function suggestReplace(doc: DocJSON, find: string, replace: string, author: SuggestionAuthor, everywhere = false): DocJSON | null {
  if (everywhere) {
    const places = placesInDocument(doc, find, replace);
    if (places === 0) return null;
    const all = structuredClone(doc);
    const marks = { id: author.id, by: author.by, name: author.name };
    for (let i = 0; i < places; i++) mark(all, find, replace, marks, true);
    return all;
  }
  const lines = editLines(find, replace);
  if (!lines || !lines.every((l) => timesInDocument(doc, l.find) === 1)) return null;
  const copy = structuredClone(doc);
  const attrs = { id: author.id, by: author.by, name: author.name };
  return lines.every((l) => mark(copy, l.find, l.replace, attrs)) ? copy : null;
}
