/*
 * Where people sign: the signature lines at the end of an agreement (and of an exhibit, or of the cover page before
 * its terms), with everything that goes with them: whose they are, names, titles, dates and addresses, and the words
 * that lead into them. It's taken whole: no section reaches into it, and nothing is put down in the middle of it.
 *
 * What stands directly under a section's own heading is the section's, whatever it looks like, and so is any sentence
 * that isn't about signing alone: losing a line of a section is worse than leaving a signature's label with it. A
 * section that is signed on its own ("Arbitration", in a fee agreement its signers sign again) keeps that signature.
 */
import { fieldsIn, type FieldKind } from "./fields";
import { unnumbered, type Head } from "./headings";
import { walk, type PMNode } from "./markup";
import { isBold, isSentence, LABEL_LENGTH, plainWordsOf, spaced } from "./places";

export interface SignatureBlock {
  from: number;
  to: number;
}

const SIGNED = "signed|agreed|accepted|acknowledged|executed";
/** What a section asks them to agree to by signing: that sentence is the section's, wherever it stands. */
const OWN_MATTER = "(?![^.]*\\b(arbitrat\\w*|mediat\\w*|waiv\\w*|jury|disputes?|conflicts?|represent(ing|ation)|fees?|pay|authori[sz]\\w*|permission|disclos\\w*)\\b)";
/** What leads into the signatures, sentence by sentence: each of them is about signing this, and nothing else. */
const LEADS_IN = [
  /^(please|kindly)\s+(sign|countersign|initial)(,|\s+(and|below|here|where|this|both|your|one|a copy|the (enclosed|attached|extra|copy|letter|agreement|space|line)|under your name|[^.]*\b(below|this (page|letter|agreement)|space provided|if you agree|to (confirm|show)|our copy))\b)/i,
  /^(please|kindly)\s+(read|review)\b[^.]*\band\s+(then\s+)?(sign|countersign|initial)\b/i,
  /^(please|kindly)\s+(confirm|indicate|show|signify|acknowledge|accept)\b[^.]*\b(by|and)\s+(\w+\s+)?(sign|signing|countersign|countersigning|executing)\b/i,
  /^(to|if)\b[^.]*(,\s*(please\s+|kindly\s+)?|\bplease\s+)(sign|countersign)\b/i,
  new RegExp(`^(${SIGNED})(\\s*(,|and|&)\\s*(${SIGNED}))*(\\s+(to|by|on|as of|this|and delivered|for)\\b[^.]*)?[.:,]?$`, "i"),
  /^(the |each |both )?(parties|party|undersigned|of us|we)\b[^.]*\b(have|has|are|hereby|now)\b[^.]{0,20}\b(sign|signed|signing|execute|executed)\s+((below|here)\b|this\s+\w+(\s*[.:]?$|\s+(effective\s+)?(as of|on)\b|\b[^.]*\b(below|above|dates?|day)\b))/i,
  /^(i|we|you|the undersigned|the (parties|clients?)|each party|both parties)\b[^.]*\b(have|has) (\w+ )?read\b[^.]*\b(this (agreement|letter|contract|document|amendment)|these terms|the (foregoing|above|agreement|letter|terms))\b[^.]*\b(agrees?|accepts?|understands?|consents?)\b/i,
  new RegExp(`^by signing (below|here)\\b${OWN_MATTER}`, "i"),
  new RegExp(`^by signing\\b${OWN_MATTER}[^.,]*,[^.]*\\b(agrees?|accepts?|confirms?|acknowledges?|consents?|engages?|hires?|retains?)\\b[^.]*\\b(its|these|the|this|the foregoing) (terms|agreement|letter|contract|above|foregoing)\\b`, "i"),
  /^signatures? (appears?|are|is|follows?)\b/i,
  /^(the|my|our|your) signatures? below\b/i,
];
/** A heading over the signatures and nothing else. */
const SIGNING_TITLE = /^(signatures?|signature (page|block|lines?)s?|signed( by)?|signatories|execution( page)?|agreed|agreed (to )?and accepted|accepted and agreed|acknowledged and agreed|in witness whereof)$/i;
/** One that may be, or may head a section about accepting something. */
const ACCEPTING_TITLE = /^(acceptance|accepted|acknowledge?ment|acknowledged|agreement|approval)( (and|&) (acceptance|acknowledge?ment|agreement|approval))?$/i;
const PARTY = "client|clients|firm|law firm|attorney|lawyer|counsel|company|party|parties|tenant|landlord|lessor|lessee|buyer|seller|vendor|supplier|customer|employer|employee|contractor|consultant|guarantor|trustee|spouse|witness|witnesses|notary|borrower|lender|licensor|licensee";
const PARTY_TITLE = new RegExp(`^(for |by |the )*(${PARTY})( (one|two|[a-z0-9]))?$`, "i");
const ENTITY_END = /\b(inc|llc|l\.l\.c|llp|l\.l\.p|pllc|p\.c|corp|corporation|ltd|n\.a)\.?$/i;
/** Set in bold over a signature, whose it is: "Accepted by: Jane Roe", "Parent or guardian: …". */
const SIGNER_LABEL = /^(agreed|accepted|signed)$|^(signed|accepted|agreed|acknowledged|executed)\b.* by$|^(signed (by|for|on behalf of)|on behalf of)\b|\b(signatory|representative|signature|guardian|responsible party|client name|name of client)$/i;
/** "ACME HOLDINGS, LLC, a Delaware limited liability company". */
const ENTITY_LINE = /,\s+an?\s+(?:[\w.]+\s+){0,5}(corporation|company|partnership|association|trust|organization|individual)\.?$/i;
const VERB = /\b(is|are|was|were|will|shall|may|must|has|have|agrees?|represents?)\b/i;
const ADDRESS = /\b[A-Z]{2}\s+\d{5}(-\d{4})?$|^\d+\s+\S+.*\b(street|st|avenue|ave|road|rd|lane|ln|drive|dr|boulevard|blvd|way|place|suite|floor|plaza|square)\b|\b(suite|floor)\s+\d+$/i;
/** What a signature line is for: "By:", "Title: Managing Director", "Name" before a field; never "By written agreement…". */
const LINE_NAME = /^(by|its|name|title|position|capacity|role|company|date|dated|date signed|print(ed)? name|email|e-mail|address|phone|telephone|signature|attn|attention)\s*(:|$|_)/i;
/** An attachment, whatever size its heading is. */
export const EXHIBIT = /^(exhibit|schedule|annex|appendix|attachment|addendum|rider)\b/i;

/** What a signer answers in the text itself: it belongs with the words above it, not with the signature below. */
const ANSWERS: FieldKind[] = ["initials", "checkbox", "text", "dropdown"];
const SIGNER_FIELDS: FieldKind[] = ["signature", "name", "date", "email"];
const PARTY_VARIABLE = /^(client|firm|contact|lawyer|counterparty|party\w*|agreement)\./i;

/**
 * What a line near a signature is. `says`: the agreement's own words. `answer`: something to fill in that goes with
 * them. `leads`: words into the signatures. `names`: whose signature it is, set apart in bold or filled in. `line`: a
 * date, a title, "By:". `bare`: a short line that may be a name, or may be all its section says ("New York").
 */
type Line = "says" | "answer" | "leads" | "names" | "line" | "bare" | "blank";

/** Its text in full, a variable read as a name. */
const fullText = (block: PMNode) => spaced([...walk(block)].map((n) => (n.type === "text" ? (n.text ?? "") : n.type === "agreementVariable" ? "Name" : n.type === "hardBreak" ? " " : "")).join(""));

const isEntity = (text: string) => ENTITY_LINE.test(text) && !VERB.test(text);

const leadsIn = (text: string) =>
  /^in witness whereof\b/i.test(text) ||
  (text.length <= LABEL_LENGTH && text.endsWith(",")) ||
  (text !== "" && text.split(/(?<=[.!?])\s+(?=[“"]?[A-Z])/).every((sentence) => LEADS_IN.some((r) => r.test(sentence))));

/** The agreement's own words for certain, even among the signatures: a sentence, or a list. */
function isSaid(block: PMNode): boolean {
  if (block.type === "heading") return false;
  if (block.type !== "paragraph") return true;
  const text = fullText(block);
  return plainWordsOf(block) !== "" && isSentence(text) && !isEntity(text) && !leadsIn(text);
}

function lineOf(block: PMNode): Line {
  if (block.type !== "paragraph" || isSaid(block)) return "says";
  const plain = plainWordsOf(block);
  const fields = fieldsIn({ type: "doc", content: [block] });
  if (fields.some((f) => ANSWERS.includes(f.kind))) {
    // "Title: [[text]]" is a line of the signature's; a blank in the agreement's words is the agreement's.
    const titled = plain === "" ? fields.every((f) => f.kind === "text" && LINE_NAME.test(f.label ?? "-")) : LINE_NAME.test(plain);
    return titled && fields.every((f) => f.kind === "text" || SIGNER_FIELDS.includes(f.kind)) ? "line" : "answer";
  }
  const text = fullText(block);
  if (leadsIn(text)) return "leads";
  const bold = spaced((block.content ?? []).map((n) => (n.type === "text" && isBold(n) ? (n.text ?? "") : "")).join("")).replace(/:$/, "");
  if (plain === "") {
    if (bold) return "names";
    const keys = [...walk(block)].flatMap((n) => (n.type === "agreementVariable" ? [String(n.attrs?.key ?? "")] : []));
    if (keys.length > 0) return keys.every((k) => PARTY_VARIABLE.test(k)) ? "names" : "says";
    return fields.length > 0 ? "line" : "blank";
  }
  if (LINE_NAME.test(text) || fields.length > 0) return "line";
  if (bold && (PARTY_TITLE.test(bold) || ENTITY_END.test(bold))) return "names";
  return plain.length <= LABEL_LENGTH || isEntity(text) || ADDRESS.test(text) ? "bare" : "says";
}

interface Group {
  first: number;
  last: number;
  roles: Set<string>;
}

/** The agreement's signature blocks, in order. */
export function signatureBlocks(blocks: PMNode[], all: (Head | null)[]): SignatureBlock[] {
  // "**Acme Inc.** New York" labels a signature: its bold opens no section.
  const heads = all.map((h, i) => (h && !h.bare && !h.num && !isSaid(blocks[i]!) && (PARTY_TITLE.test(h.title) || LINE_NAME.test(`${h.title}:`) || ENTITY_END.test(h.title) || SIGNER_LABEL.test(h.title)) ? null : h));
  const top = blocks[0]?.type === "heading" ? 1 : 0;
  const title = (i: number) => unnumbered(heads[i]!.title).replace(/[.:]$/, "");
  const signing = (i: number) => SIGNING_TITLE.test(title(i));
  const exhibit = (i: number) => EXHIBIT.test(title(i));

  // Signatures one under the other are one block. Words between them stay in it when it's someone else who signs
  // under them ("The undersigned guarantees…"); who signs again, or under a heading of its own, signs something else.
  const groups: Group[] = [];
  blocks.forEach((b, i) => {
    if (i < top || heads[i] || b.type !== "paragraph" || isSaid(b)) return;
    const roles = fieldsIn({ type: "doc", content: [b] }).flatMap((f) => (f.kind === "signature" ? [f.role] : []));
    if (roles.length === 0) return;
    const group = groups.at(-1);
    const again = group ? roles.some((r) => group.roles.has(r)) : false;
    const between = group ? blocks.map((_, k) => k).slice(group.last + 1, i) : [];
    const headed = between.filter((k) => heads[k]);
    const apart = headed.some((k) => exhibit(k) || (!signing(k) && (heads[k]!.num !== null || again))) || (between.some((k) => isSaid(blocks[k]!)) && (again || headed.length > 0));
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
    while (to < blocks.length && !heads[to] && !isSaid(blocks[to]!) && lineOf(blocks[to]!) !== "answer") to += 1;
    if (ofASection(group, groups.slice(g + 1), to)) return;
    out.push({ from: startOf(group, Math.max(top, out.at(-1)?.to ?? 0)), to });
  });
  return out;

  /** Whether it signs the section it's in rather than the agreement: the agreement goes on, and they sign it again. */
  function ofASection(group: Group, later: Group[], to: number): boolean {
    const over = heads.findLastIndex((h, i) => i < group.first && h !== null);
    const after = heads.findIndex((h, i) => i >= to && h !== null);
    if (over < 0 || signing(over) || (after >= 0 && exhibit(after))) return false;
    // A cover page, with the terms after it under a bigger heading than any of its own.
    if (after >= 0 && heads.every((h, i) => !h || i >= after || h.level > heads[after]!.level)) return false;
    const signsAgain = [...group.roles].every((r) => later.some((l) => l.roles.has(r)));
    // Nobody signs after it: with a name over it or a date under it, it's the agreement's; alone under a section, the section's.
    const labels: Line[] = ["names", "line", "leads"];
    const labelled = group.first < group.last || [...blocks.slice(over + 1, group.first), ...blocks.slice(group.last + 1, to)].some((b) => labels.includes(lineOf(b)));
    // "3. Arbitration", signed and dated, with "4. Ending" after it, is the section's too.
    const inTurn = after >= 0 && heads[over]!.num !== null && heads[after]!.num?.style === heads[over]!.num!.style;
    return signsAgain || (later.length === 0 && after >= 0 && (!labelled || inTurn));
  }

  /** "I have read this agreement and I accept its terms.", under "Acceptance". */
  function accepts(heading: number): boolean {
    return ACCEPTING_TITLE.test(title(heading)) && !heads[heading]!.num && /^(i|we|you|by signing|the undersigned)\b/i.test(fullText(blocks[heading + 1]!));
  }

  /** Where the lines over the first signature begin, going up from it. */
  function startOf(group: Group, floor: number): number {
    const signature = group.first;
    const over = heads.findLastIndex((h, i) => i >= floor && i < signature && h !== null);
    const base = over < 0 ? floor : over + 1;
    const line = (i: number) => lineOf(blocks[i]!);
    const opensList = (i: number) => fullText(blocks[i]!).endsWith(":") && (line(i) === "says" || line(i) === "bare");
    /** Where the short lines that end at `i` begin, when they're under a line that ends in a colon. */
    const listFrom = (i: number): number | null => {
      let k = i;
      while (k - 1 >= base && line(k - 1) === "bare" && !opensList(k - 1)) k -= 1;
      if (k - 1 >= base) return opensList(k - 1) ? k : null;
      // "**2. Notices.** Notices go to:": the colon is in its heading's own line.
      return over >= 0 && !heads[over]!.bare && fullText(blocks[over]!).endsWith(":") ? k : null;
    };

    if (over >= 0 && heads[over]!.bare) {
      const named = title(over);
      const said = blocks.slice(base, signature).some(isSaid);
      const party = named === "" || PARTY_TITLE.test(named) || ENTITY_END.test(named) || group.roles.has(named.toLowerCase().replace(/ /g, "_"));
      const alike = heads.some((h, k) => k > signature && k < group.last && h?.level === heads[over]!.level);
      if (signing(over) || accepts(over) || (!heads[over]!.num && !said && (party || alike))) return climb(over, floor);
    }

    let start = signature;
    let named = false;
    let led = false;
    for (let i = signature - 1; i >= base; i -= 1) {
      const is = line(i);
      if (is === "says" || is === "answer") break;
      // Over "IN WITNESS WHEREOF…" or a name in bold, a short line is the section's.
      if (led && is !== "leads" && is !== "blank") break;
      if (is === "bare") {
        if (named) break;
        const list = listFrom(i);
        if (list !== null) {
          // Under "Notices go to:" they're what it lists, but for a name right over the signature.
          if (i > list && !ADDRESS.test(fullText(blocks[i]!))) start = i;
          break;
        }
      }
      if (is === "names") named = true;
      if (is === "leads") led = true;
      start = i;
    }
    if (over < 0 || !heads[over]!.bare) return start;

    // Up to a section's heading: what's first under it is what the section says.
    let first = base;
    while (first < signature && line(first) === "blank") first += 1;
    if (start > first) return start;
    const names = blocks.slice(first + 1, signature).some((b) => lineOf(b) === "names");
    const filled = first < signature && line(first) === "names" && !(blocks[first]!.content ?? []).some((n) => n.type === "text" && isBold(n));
    if (first === signature || line(first) === "line" || (line(first) === "names" && !(filled && names))) return heads[over]!.num ? base : climb(over, floor);
    const signers = (i: number) => line(i) !== "bare";
    let from = signature;
    while (from - 1 > first && signers(from - 1)) from -= 1;
    return from - 1 > first ? from - 1 : from;
  }

  /** A heading over signatures, with what leads into it: the bigger "Signatures" it's under, or "IN WITNESS WHEREOF…". */
  function climb(heading: number, floor: number): number {
    const over = heads.findLastIndex((h, i) => i >= floor && i < heading && h !== null);
    if (over >= 0 && (signing(over) || accepts(over))) return over;
    let start = heading;
    while (start - 1 > Math.max(over, floor - 1) + (over >= 0 && heads[over]!.bare ? 1 : 0) && ["leads", "blank"].includes(lineOf(blocks[start - 1]!))) start -= 1;
    return start;
  }
}
