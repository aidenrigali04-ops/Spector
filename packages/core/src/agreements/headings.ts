/*
 * What opens a section: a heading, or a paragraph that begins with its own in bold ("**2. Fees.** Our…"), and the
 * number it carries. A number is a section's own only where nothing else can be meant: "Section 2 is deleted" and
 * "1.5 percent per month" are what the agreement says, and what it says is never renumbered.
 */
import type { PMNode } from "./markup";
import { boldLead, isBold, spaced, wordsOf } from "./places";
import type { VariableValues } from "./variables";

/** A number a block opens with: "2." is [2], "2.1" is [2, 1]. Where its digits are, in the block's first piece of text. */
export interface Num {
  path: number[];
  /** How it's written around the digits ("section|."), so "1." and "(Section) 1" are never one sequence. */
  style: string;
  at: number;
  length: number;
}

export interface Head {
  level: number;
  title: string;
  /** Only its heading: what it says is under it. One set in bold at the start of its paragraph says more there. */
  bare: boolean;
  num: Num | null;
}

const NUMBER = /^(\s*)(§\s*|section\s+|article\s+|paragraph\s+|clause\s+)?(\d{1,2}(?:\.\d{1,2})*)([.):]?)(?=\s|$)/i;

/** Its text, with one character standing for anything that isn't text. */
export const textOf = (block: PMNode) => (block.content ?? []).map((n) => (n.type === "text" ? (n.text ?? "") : "￼")).join("");

/** The number a block opens with, when it's its own. `heads`: it opens with a heading. */
export function numberOf(block: PMNode, heads: boolean): Num | null {
  if (block.type !== "heading" && block.type !== "paragraph") return null;
  const first = block.content?.[0];
  if (first?.type !== "text") return null;
  const text = textOf(block);
  const m = NUMBER.exec(text);
  const says = m ? text.slice(m[0].length).trim() : "";
  if (!m || !says) return null;
  const [, space, word, digits, stop] = m;
  const path = digits!.split(".").map(Number);
  const goesOn = !stop && /^[a-z]/.test(says);
  // "Section 2 …" in a paragraph points at Section 2, as "Section 2 is deleted" does even in a heading.
  if (word && (!heads || goesOn)) return null;
  // "30 days after…" and "1.5 percent…" are sentences; "2. The Firm…" and "2.1 The Firm…" are numbered.
  if (!word && !heads && (path.length === 1 ? !stop : goesOn)) return null;
  const at = space!.length + (word?.length ?? 0);
  if (at + digits!.length > (first.text ?? "").length) return null;
  return { path, style: `${(word ?? "").trim().toLowerCase()}|${stop}`, at, length: digits!.length };
}

/** A whole line of bold that opens with a number, as many letters set a heading: "**2. Fees**", never "**12 Main Street**". */
function boldLine(block: PMNode): string | null {
  const inline = block.content ?? [];
  if (block.type !== "paragraph" || inline.length === 0 || !inline.every((n) => n.type === "text" && isBold(n))) return null;
  const text = spaced(textOf(block));
  const num = text.length <= 80 ? numberOf(block, true) : null;
  return num && (num.path.length > 1 || num.style !== "|") ? text : null;
}

/** What each block opens, or null. The title, first on the page, opens nothing: everything comes under it. */
export function headsOf(blocks: PMNode[], values: VariableValues = {}): (Head | null)[] {
  const levels = blocks.map((b, i) => (b.type === "heading" && i > 0 ? Math.min(3, Math.max(1, Number(b.attrs?.level ?? 2))) : 0));
  const headings = levels.filter(Boolean).length;
  const firstHeading = levels.findIndex(Boolean);

  const bolds = (headed: boolean) => {
    let begun = false;
    return blocks.map((b) => {
      const lead = boldLead(b, values, headed, begun);
      const title = lead ?? boldLine(b);
      begun ||= title !== null;
      return title === null ? null : { title, bare: lead === null, num: numberOf(b, true) };
    });
  };
  // A letter whose sections open in bold keeps them when a heading is put among them.
  const opens = (leads: typeof all) => {
    const first = leads.findIndex((l) => l !== null);
    return first >= 0 && (headings === 0 || first < firstHeading);
  };
  const all = bolds(false);
  const plain = all.filter((l) => l && !l.num).length;
  const leads = headings === 0 || (opens(all) && plain >= 2 && plain >= headings) ? all : bolds(true);

  // They're sections like the headings, unless they're numbered afresh under them.
  const firsts = leads.flatMap((l) => (l?.num?.path.length === 1 ? [l.num.path[0]!] : []));
  const beside = opens(leads) && firsts.every((n, i) => i === 0 || n > firsts[i - 1]!);
  const top = headings > 0 ? Math.min(...levels.filter(Boolean)) : 2;
  return blocks.map((b, i) => {
    if (b.type === "heading") return i === 0 ? null : { level: levels[i]!, title: wordsOf(b, values), bare: true, num: numberOf(b, true) };
    const lead = leads[i];
    return lead ? { level: (beside ? top : 4) + (lead.num?.path.length ?? 1) - 1, ...lead } : null;
  });
}

/** A section's name without its number: "2. Fees" is "Fees". */
export const unnumbered = (title: string) => title.replace(/^(?:§\s*|section\s+|article\s+)?\d{1,2}(?:\.\d+)*[.):]?\s+/i, "");
