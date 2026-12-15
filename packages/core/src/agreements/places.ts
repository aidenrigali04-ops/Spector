/* Where each field sits in an agreement, in its own words: what a signer's list of steps says beside each one. */
import { walk, type PMDoc, type PMNode } from "./markup";
import type { VariableValues } from "./variables";

/** Where the signature block is, after the agreement's last words. */
export const AT_THE_END = "At the end";

/** Text this short between fields is a label ("Client", "By:"), not something the agreement says. */
const LABEL_LENGTH = 40;

const isBold = (n: PMNode) => (n.marks ?? []).some((m) => m.type === "bold");

/** What a block reads as, its fields left out, and its bold text too when asked (a bold line alone is a label). */
function wordsOf(block: PMNode, values: VariableValues, { bold = true } = {}): string {
  let out = "";
  for (const n of walk(block)) {
    if (n.type === "agreementField") continue;
    if (n.type === "text" && (bold || !isBold(n))) out += n.text ?? "";
    else if (n.type === "agreementVariable") out += values[String(n.attrs?.key ?? "")] ?? "";
    else if (n.type === "hardBreak") out += " ";
  }
  return out.replace(/\s+/g, " ").trim();
}

/** A paragraph that opens with its own heading in bold ("2. Fees. Our hourly rate is …"), as many letters are set. */
function boldLead(block: PMNode): string | null {
  if (block.type !== "paragraph") return null;
  let lead = "";
  let after = false;
  for (const n of block.content ?? []) {
    if (n.type === "text" && isBold(n) && !after) lead += n.text ?? "";
    else if (lead && n.type === "text" && (n.text ?? "").trim()) {
      after = true;
      break;
    } else if (!lead) return null;
  }
  const words = lead.replace(/\s+/g, " ").trim().replace(/[.:]$/, "");
  return after && words && words.length <= 80 ? words : null;
}

/**
 * Each field's place, by its id: the heading it comes under, or "At the end" for the signature block (the fields
 * after the agreement's last words, whatever labels stand between them). Null before any heading: there's nothing
 * to call it, and a list says nothing rather than guess.
 */
export function fieldPlaces(doc: PMDoc, values: VariableValues = {}): Record<string, string | null> {
  const blocks = doc.content;
  let lastWords = -1;
  blocks.forEach((b, i) => {
    if (b.type === "heading" || wordsOf(b, values, { bold: false }).length > LABEL_LENGTH) lastWords = i;
  });

  const out: Record<string, string | null> = {};
  let section: string | null = null;
  blocks.forEach((b, i) => {
    // The first heading is the agreement's title: everything comes under it.
    if (b.type === "heading" && i > 0) section = wordsOf(b, values) || section;
    else section = boldLead(b) ?? section;
    for (const n of walk(b)) {
      if (n.type !== "agreementField" || typeof n.attrs?.id !== "string") continue;
      out[n.attrs.id] = lastWords >= 0 && i > lastWords ? AT_THE_END : section;
    }
  });
  return out;
}
