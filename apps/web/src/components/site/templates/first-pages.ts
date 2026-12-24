import { captionFacts } from "./caption";
import { sheetOf, type Template } from "./catalog";
import { plain, resolve, type DocumentKind, type Line, type Run, type Values } from "./format";

/** The top of a template's first page, for drawing it small. */
export interface First {
  kind: DocumentKind;
  lines: Line[];
  facts?: Record<string, Run[]>;
}

/** How many letters fill the page that stands open in the book, on a tall screen. */
export const FULL = 2100;

/** Enough words to fill a page drawn small, blank unless it's given answers. */
export function firstPage(t: Template, size = 1300, answers: Values = {}): First {
  const s = sheetOf(t);
  const lines: Line[] = [];
  let n = 0;
  for (const l of resolve(s, answers).flatMap((p) => p.lines)) {
    // The name stands over it already.
    if (l.k === "title") continue;
    const line = { ...l };
    // Which choices put it there matters only beside the questions.
    delete line.by;
    lines.push(line);
    n += Math.max(plain(l.runs).length, l.cells ? 90 : l.k === "caption" ? 320 : 60);
    if (n > size) break;
  }
  const facts = captionFacts(s.fields, answers);
  return { kind: t.kind, lines, ...(Object.keys(facts).length ? { facts } : {}) };
}
