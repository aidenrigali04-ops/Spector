/* Where each field sits in an agreement, in its own words: what a signer's list of steps says beside each one. */
import { walk, type PMDoc, type PMNode } from "./markup";
import type { VariableValues } from "./variables";

/** Where the signature block is, after the agreement's last words. */
export const AT_THE_END = "At the end";

/** Text this short between fields is a label ("Client", "By:"), not something the agreement says. */
export const LABEL_LENGTH = 40;

export const isBold = (n: PMNode) => (n.marks ?? []).some((m) => m.type === "bold");

export const spaced = (text: string) => text.replace(/\s+/g, " ").trim();

/** A sentence however short ("Invoices are due monthly."), not a name that ends in a full stop ("Acme Inc."). */
export const isSentence = (text: string) =>
  /[.;?!]$/.test(text) && text.split(" ").slice(1).some((w) => /^[a-z]/.test(w) && !/^(and|of|the|for|de|von|van)$/.test(w));

/** What an inline piece reads as: its text, or the value a variable stands for. A field reads as nothing. */
const reads = (n: PMNode, values: VariableValues): string =>
  n.type === "text" ? (n.text ?? "") : n.type === "agreementVariable" ? (values[String(n.attrs?.key ?? "")] ?? "") : n.type === "hardBreak" ? " " : "";

/** What a block reads as, its fields left out. */
export const wordsOf = (block: PMNode, values: VariableValues) => spaced([...walk(block)].map((n) => reads(n, values)).join(""));

/**
 * What a block says in its own plain words: a line of bold, or of nothing but variables, is a label over a signature
 * however long the firm's name or address is.
 */
export const plainWordsOf = (block: PMNode) => spaced([...walk(block)].map((n) => (n.type === "text" && !isBold(n) ? (n.text ?? "") : "")).join(""));

/**
 * A paragraph that opens with its own heading in bold, as many letters are set: "2. Fees. Our hourly rate is …". A
 * numbered one always is. Without a number, only in an agreement with no headings of its own, closed with a full
 * stop before something begins ("Fees. Our hourly…", never "Acme Inc. (the Client) …") or a colon before a sentence
 * ("Fees: We bill monthly.", never "Re: Lease of 12 Main Street"); once one has (`begun`), before anything ("Term:
 * One year"). A variable there reads as a name would.
 */
function boldLead(block: PMNode, values: VariableValues, headed: boolean, begun = false): string | null {
  if (block.type !== "paragraph") return null;
  const inline = block.content ?? [];
  const isLead = (n: PMNode, i: number) => (n.type === "text" && isBold(n)) || (n.type === "agreementVariable" && i > 0);
  const end = inline.findIndex((n, i) => !isLead(n, i));
  if (end <= 0) return null;
  const lead = spaced(inline.slice(0, end).map((n) => reads(n, values)).join(""));
  const after = spaced(inline.slice(end).map((n) => (n.type === "agreementVariable" ? "Name" : reads(n, values))).join(""));
  if (!after || !lead || lead.length > 80) return null;
  // "**2. Fees.** Our…", never "**30 days** after…", nor "**Section 2** is deleted", which points at one.
  const opens = /^(§\s*|(?:section|article|paragraph|clause)\s+)?\d{1,2}(?:\.\d{1,2})*(?:([.):])\s*|\s+)\S*[A-Za-z]/i.exec(lead);
  const numbered = opens !== null && (/[.:]$/.test(lead) || ((opens[1] !== undefined || opens[2] !== undefined) && !/^[a-z]/.test(after)));
  const titled = !headed && /^[“"]?[A-Z$]/.test(after) && (lead.endsWith(".") || (lead.endsWith(":") && (begun || isSentence(after))));
  return numbered || titled ? lead.replace(/[.:]$/, "") : null;
}

/**
 * The heading in bold each block opens with, or null. A short label after a colon ("Term: One year") is one only in
 * an agreement set that way: never under "2. Fees.", nor in a list ("…as follows:", "Dana Reyes: $450 an hour").
 */
export function boldLeads(blocks: PMNode[], values: VariableValues, headed: boolean): (string | null)[] {
  let begun = false;
  let listing = false;
  return blocks.map((b) => {
    const sure = boldLead(b, values, headed);
    const maybe = sure ?? boldLead(b, values, headed, true);
    const lead = begun && !listing ? maybe : sure;
    begun ||= sure !== null && !/^(§|section\b|article\b|paragraph\b|clause\b|\d)/i.test(sure) && wordsOf(b, values).startsWith(`${sure}:`);
    // A value or a field after the colon is what it says, filled in or not.
    const last = [...walk(b)].findLast((n) => n.type !== "text" || (n.text ?? "").trim() !== "");
    listing = (last?.type === "text" && /:\s*$/.test(last.text ?? "")) || (listing && sure === null && maybe !== null);
    return lead;
  });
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
    if (b.type === "heading" || plainWordsOf(b).length > LABEL_LENGTH) lastWords = i;
  });
  const headed = blocks.some((b, i) => b.type === "heading" && i > 0);

  const out: Record<string, string | null> = {};
  const leads = boldLeads(blocks, values, headed);
  let section: string | null = null;
  blocks.forEach((b, i) => {
    // The first heading is the agreement's title: everything comes under it.
    if (b.type === "heading" && i > 0) section = wordsOf(b, values) || section;
    else section = leads[i] ?? section;
    for (const n of walk(b)) {
      if (n.type !== "agreementField" || typeof n.attrs?.id !== "string") continue;
      out[n.attrs.id] = lastWords >= 0 && i > lastWords ? AT_THE_END : section;
    }
  });
  return out;
}
