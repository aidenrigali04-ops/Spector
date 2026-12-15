/*
 * Where people sign: the signature lines at the end of an agreement (and of an exhibit, or of the cover page before
 * its terms), with everything that goes with them: whose they are, names, titles, dates and addresses, and the words
 * that lead into them. It's taken whole: no section reaches into it, and nothing is put down in the middle of it. A
 * section that is signed on its own ("Arbitration", in a fee agreement) keeps that signature.
 */
import { fieldsIn, type FieldKind } from "./fields";
import { unnumbered, type Head } from "./headings";
import { walk, type PMNode } from "./markup";
import { LABEL_LENGTH, plainWordsOf, spaced, wordsOf } from "./places";

export interface SignatureBlock {
  from: number;
  to: number;
}

/** What leads into the signatures: "IN WITNESS WHEREOF, the parties…", "Please sign below to confirm these terms.", "Agreed and accepted.", "Yours sincerely,". */
const LEADS_IN = [
  /^in witness whereof\b/i,
  /^(signed|agreed|accepted|acknowledged|executed)\b/i,
  /^by signing (below|here|this)\b/i,
  /^(please|kindly|to (accept|agree|confirm)|if (you agree|you accept|this|these))\b[^.]*\b(sign|countersign|signing)\b/i,
  /\b(sign|signs|signed|signing|signatures?|executed?)\b[^.]*\b(below|here)\b/i,
  /\b(have|has|hereby) (duly )?(signed|executed)\b[^.]*\bthis (agreement|letter|amendment|waiver|document)\b/i,
  /[,:]$/,
];
/** Longer than this it's a paragraph of the agreement's, whatever it says of signing. */
const LEAD_IN_LENGTH = 240;
/** A heading over the signatures and nothing else. */
const SIGNING_TITLE = /^(signatures?|signature (page|block|lines?)s?|signed( by)?|signatories|execution( page)?|agreed|agreed (to )?and accepted|accepted and agreed|acknowledged and agreed|in witness whereof)$/i;
const PARTY = "client|clients|firm|law firm|attorney|lawyer|counsel|company|party|parties|tenant|landlord|lessor|lessee|buyer|seller|vendor|supplier|customer|employer|employee|contractor|consultant|guarantor|trustee|spouse|witness|witnesses|notary|borrower|lender|licensor|licensee";
const PARTY_TITLE = new RegExp(`^(for |by |the )*(${PARTY})( (one|two|[a-z0-9]))?$`, "i");
const ENTITY = /\b(inc|llc|l\.l\.c|llp|l\.l\.p|pllc|p\.c|corp|ltd|n\.a|co)\b\.?|,\s+an?\s+[^.]{0,60}\b(corporation|company|partnership|association|trust|nonprofit|individual)\b/i;
const ENTITY_END = /\b(inc|llc|l\.l\.c|llp|l\.l\.p|pllc|p\.c|corp|corporation|ltd|n\.a)\.?$/i;
const ADDRESS = /\b[A-Z]{2}\s+\d{5}(-\d{4})?$|^\d+\s+\S+.*\b(street|st|avenue|ave|road|rd|lane|ln|drive|dr|boulevard|blvd|way|place|suite|floor|plaza|square)\b/i;
const LINE_NAME = /^(by|its|name|title|date|dated|print(ed)? name|email|e-mail|address|phone|telephone|attn|attention)\b/i;
/** An attachment, whatever size its heading is. */
export const EXHIBIT = /^(exhibit|schedule|annex|appendix|attachment|addendum|rider)\b/i;

/** What a signer answers in the text itself: it belongs with the words above it, not with the signature below. */
const ANSWERS: FieldKind[] = ["initials", "checkbox", "text", "dropdown"];
const SIGNER_FIELDS: FieldKind[] = ["signature", "name", "date", "email"];
const PARTY_VARIABLE = /^(client|firm|contact|lawyer|party\w*|agreement)\./i;

const kindsIn = (block: PMNode): FieldKind[] => fieldsIn({ type: "doc", content: [block] }).map((f) => f.kind);
const answers = (block: PMNode) => kindsIn(block).some((k) => ANSWERS.includes(k));
const variablesOf = (block: PMNode) => [...walk(block)].flatMap((n) => (n.type === "agreementVariable" ? [String(n.attrs?.key ?? "")] : []));

/** A sentence however short ("Invoices are due monthly."), not a name that ends in a full stop ("Acme Inc."). */
const isSentence = (text: string) =>
  /[.;?!]$/.test(text) && !ENTITY.test(text) && text.split(" ").slice(1).some((w) => /^[a-z]/.test(w) && !/^(and|of|the|for|de|von|van)$/.test(w));
const leadsIn = (text: string) => text.length <= LEAD_IN_LENGTH && LEADS_IN.some((r) => r.test(text));

/** Something the agreement says, for certain: a sentence, or a list. */
const isClause = (block: PMNode) => {
  if (block.type === "heading") return false;
  if (block.type !== "paragraph") return true;
  const text = plainWordsOf(block);
  return isSentence(text) && !leadsIn(text);
};

/** A line that says whose signature it is: a name in bold, "By:", "Acme Inc.", a date to fill in. */
function namesSigner(block: PMNode): boolean {
  if (block.type !== "paragraph" || answers(block)) return false;
  const plain = plainWordsOf(block);
  const keys = variablesOf(block);
  if (kindsIn(block).some((k) => SIGNER_FIELDS.includes(k)) || leadsIn(plain) || LINE_NAME.test(plain)) return true;
  if (plain === "") return keys.every((k) => PARTY_VARIABLE.test(k));
  return !isSentence(plain) && (ENTITY.test(plain) || PARTY_TITLE.test(plain));
}

/** A line that can stand among the signatures, rather than something the agreement says. */
function isLabel(block: PMNode): boolean {
  if (block.type !== "paragraph" || answers(block)) return false;
  if (namesSigner(block)) return true;
  const text = plainWordsOf(block);
  return text !== "" && !isSentence(text) && (text.length <= LABEL_LENGTH || ADDRESS.test(text));
}

/** The agreement's signature blocks, in order. */
export function signatureBlocks(blocks: PMNode[], all: (Head | null)[]): SignatureBlock[] {
  // "**Client:** Jane Roe" labels a signature: its bold opens no section.
  const heads = all.map((h, i) => (h && !h.bare && !h.num && !isClause(blocks[i]!) && (PARTY_TITLE.test(h.title) || LINE_NAME.test(h.title) || ENTITY_END.test(h.title)) ? null : h));
  const first = blocks[0]?.type === "heading" ? 1 : 0;
  const title = (i: number) => unnumbered(heads[i]!.title).replace(/[.:]$/, "");
  const signers = blocks.map((b, i) => (i >= first && !heads[i] && b.type === "paragraph" && !isClause(b) && kindsIn(b).includes("signature") ? fieldsIn({ type: "doc", content: [b] }).filter((f) => f.kind === "signature").map((f) => f.role) : null));

  // Signatures with nothing said between them are one block: each party's, one under the other.
  const groups: { first: number; last: number; roles: Set<string> }[] = [];
  signers.forEach((roles, i) => {
    if (!roles) return;
    const group = groups.at(-1);
    const between = group ? blocks.slice(group.last + 1, i).map((_, k) => group.last + 1 + k) : [];
    const apart = between.some((k) => isClause(blocks[k]!) || (heads[k] && (EXHIBIT.test(title(k)) || (!SIGNING_TITLE.test(title(k)) && (heads[k]!.num !== null || roles.some((r) => group!.roles.has(r)))))));
    if (!group || apart) groups.push({ first: i, last: i, roles: new Set(roles) });
    else {
      group.last = i;
      for (const r of roles) group.roles.add(r);
    }
  });

  const out: SignatureBlock[] = [];
  groups.forEach((group, g) => {
    // Its last lines: a date, a title, an address.
    let to = group.last + 1;
    while (to < blocks.length && !heads[to] && !isClause(blocks[to]!) && !answers(blocks[to]!)) to += 1;
    // A section's own, when the agreement goes on after it with another section like it.
    const after = heads.findIndex((h, i) => i >= to && h !== null);
    const over = heads.findLastIndex((h, i) => i < group.first && h !== null);
    const ends = after < 0 || EXHIBIT.test(title(after)) || over < 0 || SIGNING_TITLE.test(title(over)) || heads[after]!.level < heads[over]!.level;
    if (!ends || (after < 0 && g < groups.length - 1)) return;
    const from = startOf(group.first, Math.max(first, out.at(-1)?.to ?? 0), group);
    out.push({ from, to });
  });
  return out;

  /** Where the lines over the first signature begin, going up from it. */
  function startOf(signature: number, floor: number, group: { last: number; roles: Set<string> }): number {
    let start = signature;
    for (let i = signature - 1; i >= floor; i -= 1) {
      const head = heads[i];
      if (!head) {
        if (!isLabel(blocks[i]!)) break;
        start = i;
        continue;
      }
      // "**2. Fees.** Our rate is…" says something itself.
      if (!head.bare) break;
      const named = title(i);
      const party = named === "" || PARTY_TITLE.test(named) || ENTITY_END.test(named) || group.roles.has(named.toLowerCase().replace(/ /g, "_"));
      const alike = heads.some((h, k) => k > signature && k < group.last && h?.level === head.level);
      if (SIGNING_TITLE.test(named) || (!head.num && (party || alike))) {
        start = i;
        continue;
      }
      // A section's heading: the short lines under it are what it says ("Governing law", "New York"), but for those naming who signs.
      let own = signature;
      while (own - 1 > i && namesSigner(blocks[own - 1]!)) own -= 1;
      if (own === i + 1) return head.num ? own : i;
      return own === signature && signature - i > 2 ? signature - 1 : own;
    }
    // Under "Signatures" everything is theirs, whatever it says first.
    const over = heads.findLastIndex((h, i) => i >= floor && i < start && h !== null);
    return over >= 0 && SIGNING_TITLE.test(title(over)) ? over : start;
  }
}

