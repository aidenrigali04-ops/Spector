import type { DocJSON } from "./build";
import { FOOTNOTE } from "./footnotes";
import { marked, readsAs, sizeOf, suggested, textBlocks } from "./lines";
import { hasWords, KEPT, keptMark, type Kept } from "./rewrite";
import { inlineText } from "./text";

/*
 * Proofread (Slice 8, Task 43): spelling, grammar and slips in a whole document, each with the words it would change
 * and what they'd be. The server reads the saved document a part at a time, a model finds the slips, and code keeps
 * only those that leave names, numbers, citations, defined terms and quoted words alone
 * (packages/brain/src/features/docs/proofread.ts). The person fixes them one at a time, or together.
 */

/** The most text one part takes, in characters. A longer document is checked a part at a time. */
export const PROOF_MAX = 30_000;
/** The most fixes one part gives. */
export const PROOF_FIXES_MAX = 80;
/** Kept things in one part: each has a character of its own. */
const KEPT_IN_PART = 1_000;

/** One paragraph to check. What isn't plain text in it, or is only suggested, is one character of `text` (`Kept`). */
export interface ProofPiece {
  /** Its block's place among the document's text blocks. */
  index: number;
  text: string;
  kept: Kept[];
  /** Where each character of `text` is in the block's line, and where the line ends after the last. */
  at: number[];
}

/** What a part went without, to be said. */
export type ProofSkipped = "quoted" | "suggested" | "footnotes" | "fees";

export interface ProofPart {
  pieces: ProofPiece[];
  /** The block the next part starts from; null when this one goes to the end. */
  next: number | null;
  skipped: ProofSkipped[];
}

/** Why a fix is looked at by itself, and not made with the others. */
export type ProofLook =
  /** It could change what the document says: "may" for "shall", a "not" put in. */
  | "meaning"
  /** It's a word with a capital: it may be a name or a defined term, spelled that way on purpose. */
  | "name";

export interface DocFix {
  /** Where it is: the block, and from where to where in its line. */
  index: number;
  start: number;
  end: number;
  /** The words there, and what they'd be. */
  was: string;
  now: string;
  /** The words around them. */
  before: string;
  after: string;
  look?: ProofLook;
}

export type DocProof =
  | { status: "checked"; fixes: DocFix[]; next: number | null; skipped: ProofSkipped[] }
  | { status: "empty" }
  | { status: "refused" };

/** The document's paragraphs to check, from the block `from`, as many as one part takes. */
export function proofPart(content: DocJSON, from = 0): ProofPart {
  const blocks = textBlocks(content);
  const pieces: ProofPiece[] = [];
  const skipped = new Set<ProofSkipped>();
  let [length, n] = [0, 0];
  for (let index = Math.max(0, from); index < blocks.length; index++) {
    const { block, change, quoted } = blocks[index]!;
    if (block.type === "codeBlock" || !hasWords(inlineText(block))) continue;
    if (change || quoted) {
      skipped.add(quoted ? "quoted" : "suggested");
      continue;
    }
    const piece: ProofPiece = { index, text: "", kept: [], at: [] };
    const children = block.content ?? [];
    // Its own characters would be read as something kept.
    if (children.some((c) => (c.text ?? "").search(KEPT) >= 0)) continue;
    const things = children.filter((c) => typeof c.text !== "string" || suggested(c) || marked(c, "code")).length;
    if (things > KEPT_IN_PART) continue;
    if (pieces.length && (length + inlineText(block).length > PROOF_MAX || n + things > KEPT_IN_PART)) return { pieces, next: index, skipped: [...skipped] };
    let at = 0;
    for (const child of children) {
      const size = sizeOf(child);
      if (typeof child.text === "string" && !suggested(child) && !marked(child, "code")) {
        for (let i = 0; i < size; i++) piece.at.push(at + i);
        piece.text += child.text;
      } else {
        if (suggested(child)) skipped.add("suggested");
        if (child.type === FOOTNOTE) skipped.add("footnotes");
        const mark = keptMark(n++);
        // What's suggested out isn't there to be read with the rest.
        piece.kept.push({ mark, reads: marked(child, "deletion") ? "" : (child.text ?? readsAs(child)) });
        piece.at.push(at);
        piece.text += mark;
      }
      at += size;
    }
    piece.at.push(at);
    length += piece.text.length;
    if (hasWords(piece.text)) pieces.push(piece);
  }
  return { pieces, next: null, skipped: [...skipped] };
}

const AROUND = 48;
/** The words around a place in a paragraph, as they read: a chip by its name, and nothing where some are suggested out. */
export function proofAround({ text, kept }: ProofPiece, from: number, to: number): Pick<DocFix, "before" | "after"> {
  const reads = (s: string) => s.replace(KEPT, (mark) => kept.find((k) => k.mark === mark)?.reads ?? "");
  return { before: reads(text.slice(Math.max(0, from - AROUND), from)), after: reads(text.slice(to, to + AROUND)) };
}

/** Words that name what a proofread looks for, and the words a request for one is made of besides. */
const SLIPS = new Set("proofread proofreading spelling misspelling misspellings misspelled typo typos grammar grammatical punctuation".split(" "));
const AROUND_SLIPS = new Set(
  "a all and any agreement are can change check clean contract correct could do document doc draft entire error errors every find fix fixing for give go have help here i in is issue issues it its just let letter look make me memo mistake mistakes my need of on or over please problem problems run spector text the there this through to up want whole will with word words would you".split(" "),
);
/** Whether a request is for the whole document to be proofread, and for nothing else: "fix the typos", "can you proofread this?" */
export function asksToProofread(request: string): boolean {
  const words = request.toLowerCase().replace(/proof[- ]read/g, "proofread").match(/[\p{L}\p{N}'’]+/gu) ?? [];
  return words.some((w) => SLIPS.has(w)) && words.every((w) => SLIPS.has(w) || AROUND_SLIPS.has(w));
}
