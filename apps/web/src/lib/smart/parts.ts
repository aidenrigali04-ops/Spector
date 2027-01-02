import { bodyText, standingDocument, type DocJSON } from "@spector/core/docs";
import type { DocumentPart } from "./load";
import { PART_TITLE_MAX } from "./sent";

/**
 * A document's text block by block, and each heading's part: from it to the next heading of its level or above. The
 * text is the document as it stands: words a waiting suggestion would put in aren't read as the document's (seen
 * live, 2027-01-01: an answer called a suggested "five years" beside the standing "three years" a drafting defect).
 */
export function readParts(content: DocJSON): { text: string; parts: DocumentPart[] } {
  let text = "";
  const heads: { title: string; level: number; from: number }[] = [];
  for (const block of standingDocument(content).content ?? []) {
    const said = bodyText({ type: "doc", content: [block] });
    if (!said.trim()) continue;
    if (text) text += "\n";
    if (block.type === "heading") heads.push({ title: said.replace(/\s+/g, " ").trim(), level: Number(block.attrs?.level) || 1, from: text.length });
    text += said;
  }
  const parts = heads.map((h, i) => ({ ...h, to: heads.slice(i + 1).find((next) => next.level <= h.level)?.from ?? text.length }));
  // Two parts of one name can't be told apart by it: the first is kept.
  return { text, parts: parts.filter((p, i) => p.title.length <= PART_TITLE_MAX && parts.findIndex((other) => other.title === p.title) === i).map((p) => ({ ...p, to: Math.max(p.from, p.to) })) };
}
