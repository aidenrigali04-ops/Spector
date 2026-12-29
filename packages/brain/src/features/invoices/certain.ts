/*
 * Whether an amount that was typed is a charge, for certain (Invoicing, Slice 6e). A model says which words are an
 * amount and what it's for. Here code reads what stands around them in the words as typed, and the rule is one: only
 * where every word beside an amount is known to leave it as it is does it go on a bill. "Minus $300", "$150 each",
 * "about $400" and "a $5,000 retainer" each say something else, and so may a word nobody thought of. The amount then
 * stays off the draft, and the person is told which one and why. `line` is always what was typed, flattened.
 */

export interface Span {
  from: number;
  to: number;
}
/** Money that comes off, money to hold for the client, or an amount code can't be sure of. */
export type NotACharge = "off" | "held" | "unsure";

const set = (words: string) => new Set(words.split(" "));
/** Small words that say nothing of whether it's a charge. */
const SMALL = set("a an the another our my your flat fixed of exactly only just usual standard agreed full total additional extra further separate");

interface Beside extends Span {
  word: string;
  /** The small words that were passed on the way. */
  past: string;
}
/** The word that something follows, past the small ones. Null at the start and after a comma or the like. */
function wordBefore(line: string, end: number, small = SMALL): Beside | null {
  // "-$300": a dash that touches it isn't one between two parts.
  if (/[-–—]$/.test(line.slice(0, end))) return { word: "-", from: end - 1, to: end, past: "" };
  let at = end;
  for (;;) {
    const s = line.slice(0, at).trimEnd();
    if (/(?:^|\s)approx\.$/.test(s)) return { word: "approx.", from: s.length - 7, to: s.length, past: "" };
    if (!s || /[,;:.!?(+&=]$/.test(s) || /(?:^|\s)[-–—]$/.test(s)) return null;
    const word = /[\p{L}\p{N}'%$@#~/-]+$/u.exec(s)?.[0] ?? s.at(-1)!;
    const from = s.length - word.length;
    if (!small.has(word)) return { word: word.replace(/'s$/, ""), from, to: s.length, past: line.slice(s.length, end) };
    at = from;
  }
}
/** The word that follows something, past the small ones. Null at the end and before a comma or the like. */
function wordAfter(line: string, start: number, small = SMALL): Beside | null {
  let at = start;
  for (;;) {
    // What's between brackets is about it as well: "$150 (each)".
    const gap = /^\s*(?:\(\s*)?/.exec(line.slice(at))![0].length;
    const s = line.slice(at + gap);
    if (!s || /^[,;:.!?)+&=]/.test(s) || /^[-–—](?:\s|$)/.test(s)) return null;
    const word = /^[\p{L}\p{N}'%$@/-]+/u.exec(s)?.[0] ?? s[0]!;
    const [from, to] = [at + gap, at + gap + word.length];
    if (!small.has(word)) return { word: word.replace(/'s$/, ""), from, to, past: line.slice(start, from) };
    at = to;
  }
}
const words = (s: string) => s.match(/[\p{L}\p{N}'%$-]+/gu) ?? [];
/** The words that parts of a request open with, and end on, the small ones aside: beside an amount, they're another part. */
export function edges(parts: readonly string[]): { starts: Set<string>; ends: Set<string> } {
  const said = parts.map((p) => words(p).filter((w) => !SMALL.has(w)).map((w) => w.replace(/'s$/, "")));
  return { starts: new Set(said.flatMap((p) => p[0] ?? [])), ends: new Set(said.flatMap((p) => p.at(-1) ?? [])) };
}

/** Before a charge: what may be stepped over to the word that decides, and the ones that make it a charge. */
const STEP = set("for to on in as is was be it us me him her them client clients fee fees cost costs amount price sum expense expenses charge");
const ADDS = set("bill bills billed billing charge charges charged charging invoice invoicing add adding include including plus with and also then put make");
/** Between an amount and what it's for. */
const LINKS = set("for of in to toward towards as is was be on due net payable billed charged cost costs charge charges fee fees expense expenses amount price sum dollars dollar usd");
const AFTER = set("for in to toward towards as is was and plus due net payable with on then also even more all inclusive altogether charge charges fee fees expense expenses cost costs but note leave skip no not don't except excluding please thanks dollars dollar usd");
/** When it was done, said after what it's for. */
const WHEN = set("yesterday today last this january february march april may june july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec");
const WE_DID = /^(?:that\s+)?(?:we|i)(?:'ve)?\s+(?:did|drafted|prepared|completed|finished|handled|wrote|reviewed|filed|sent|ran|made|held|took|performed)\b/u;
const OFF_BEFORE = set("- minus less deduct deducting subtract subtracting take taking knock knocking credit credits crediting refund refunds refunding reimburse reimbursing reimbursement discount rebate reduce reduced reducing waive waiving waived off");
const OFF_AFTER = set("off credit credits discount discounts refund refunds rebate rebates back waived credited refunded");
/** A credit, a refund or a payment by itself is money off. A credit agreement, a letter of credit and a refund claim are work. */
const IS_OFF = /(?<!\bof\s)\b(?:credits?|refunds?|discounts?|rebates?|write[- ]?offs?|overpayments?|prepayments?)(?=\s*$|\s+(?:for|from|on|to|of|they|already)\b)|\balready paid\b|^(?:(?:that|which|what)\s+)?(?:they|he|she|the client)\b.*\bpaid\b|\b(?:their|his|her|last|earlier|previous)\s+(?:\p{L}+\s+)?payments?\b/u;
const THEY_PAID = /^\s*(?:(?:that|which)\s+)?(?:(?:the\s+)?(?!(?:we|i)\b)\p{L}+(?:'\p{L}+)?\s+){0,2}(?:already\s+)?paid\b/u;
/** Money that's the client's until it's earned. A retainer agreement, or a dispute over a deposit, is work. */
const IS_HELD = /\bretainers?\b(?!\s+(?:agreement|letter|terms))|\b(?:trust|escrow|advance|initial)\s+deposits?\s*$|^(?:(?:a|an|the|their|our|another|new)\s+)*(?:deposits?|advances?|escrow|trust(?:\s+(?:account|funds?|money|balance))?)\s*$|\b(?:into|in|to)\s+(?:the\s+|their\s+)?(?:trust|escrow)(?:\s+account)?\s*$/;
const HELD_AFTER = /^[\s,(]*(?:(?:as|a|an|the|their|initial|new|additional|further|evergreen|security|trust|advance|refundable|fee)\s+)*(?:retainers?|deposits?|advances?)\b(?!\s+(?:agreement|letter|terms|dispute|claim))|^[\s,(]*(?:to|in|into)\s+(?:be\s+)?(?:hold|held|trust|escrow|the trust|their trust)\b/;
const HELD_BEFORE = /\b(?:retainers?|deposits?|advances?|trust)\s*:?\s+(?:(?:of|for|is|at|with|by)\s+)?(?:(?:a|an|another|the)\s+)?$/;
/** A price for one of several. "Per our agreement" is where it was agreed. */
const AGREED = String.raw`(?:(?:our|the|your|my|their|this)\s+)?(?:\p{L}+\s+)?(?:agreement|engagement|letter|contract|terms)\b`;
const EACH = new RegExp(String.raw`\b(?:each|every|apiece|hourly)\b|\bper\b(?!\s+${AGREED})`, "u");
const EACH_AFTER = new RegExp(String.raw`^[\s,(]*(?:for\s+)?(?:each|every|apiece|a piece|hourly|per\b(?!\s+${AGREED}))`, "u");
const PER_WHAT_WAS_AGREED = new RegExp(String.raw`^\s+${AGREED}`, "u");
/** Said after a comma, it's still about the amount: "$400 for the filing, already paid". */
const SAID = String.raw`(?:(?:as|which|that|is|was|it|it's|they|we|has|have|had|been|but|and|already|a|the|at|will|just)\s+)*`;
const OFF_LATER = new RegExp(String.raw`^${SAID}(?:credited|refunded|waived|prepaid|reimbursed|(?:less|minus)\b(?!\s+(?:a\s+)?[\d.]+\s?(?:%|percent))(?:\s+\$?[\d,.]*\d)?|paid\b(?!\s+(?:by|within|on receipt|in \d))|(?<=\ba\s)(?:credit|refund))`, "u");
const UNSURE_LATER = new RegExp(String.raw`^${SAID}(?:each|every|apiece|hourly|per\b(?!\s+${AGREED})(?:\s+\p{L}+)?|or\s+(?:maybe\s+)?\$?\s?\d[\d,.]*|maybe|perhaps|possibly|estimated?|approximately|approx|roughly|about\s+\$?\d[\d,.]*|give or take|max|maximum|tops|minimum|at most|at least|tbd)\b`, "u");
/** What an amount grows by, or is split into. */
const CHANGES = /^[\s,(]*(?:(?:plus|and|with|\+)\s+(?:(?:a|another|the|sales)\s+)*(?:[\d.]+\s?(?:%|percent)(?!\s+(?:off|discount|courtesy))|tax(?:es)?|vat|interest|tip)|(?:in|over|across)\s+(?:\S+\s+)?(?:installments?|instalments?|payments|parts))(?!\p{L})/u;
/** Part of an amount, or a few of it. */
const PORTION = /\b(?:half|quarter|third|part|portion|percent|double|twice|triple)\s+(?:of\s+)?(?:(?:the|a|an|our|that|this)\s+)?$/;
const RANGE = /^\s*(?:to|or)\s+\$?\s?\d/;
const BETWEEN_TWO = /\bbetween\s+\$?\s?[\d.,]+\p{L}*\s+and\s+$/u;

/** The other parts of the request, by their words. */
export interface Near {
  /** The client's and the matter's own names. */
  names: ReadonlySet<string>;
  /** The words that say what's billed, and its days. */
  about: ReadonlySet<string>;
  starts: ReadonlySet<string>;
  ends: ReadonlySet<string>;
}
type Told = ({ not: NotACharge } & Span) | null;

/** What stands before a charge. "Bill them $300" is one and "credit them $300" isn't: small words and names are stepped over to the word that decides. */
function toldBefore(line: string, start: number, { names, about, ends }: Near): Told {
  const say = (not: NotACharge, from: number): Told => ({ not, from, to: start });
  if (/[-–—]$/.test(line.slice(0, start))) return say("off", start - 1);
  if (PORTION.test(line.slice(0, start))) return say("unsure", PORTION.exec(line.slice(0, start))!.index);
  let [at, apart, name] = [start, false, false];
  for (;;) {
    const s = line.slice(0, at).trimEnd();
    if (!s || /[;.!?&+]$/.test(s)) return null;
    if (/[,:(=)]$/.test(s) || /(?:^|\s)[-–—]$/.test(s)) {
      [at, apart, name] = [s.length - 1, true, false];
      continue;
    }
    const raw = /[\p{L}\p{N}'%$@#~/-]+$/u.exec(s)?.[0] ?? s.at(-1)!;
    const word = raw.replace(/'s$/, "");
    at = s.length - raw.length;
    // "Credit the credit union $300": the second is its name, and the first isn't.
    const isName = names.has(word) && (name || !OFF_BEFORE.has(word));
    if (!isName && OFF_BEFORE.has(word)) return say("off", at);
    name = isName;
    if (isName || SMALL.has(word) || STEP.has(word) || about.has(word)) continue;
    if (ADDS.has(word)) return /\b(?:not|don't|never|won't|cannot|can't|without)\s+(?:\p{L}+\s+)?$/u.test(line.slice(0, at)) ? say("unsure", at) : null;
    return apart || ends.has(word) ? null : say("unsure", ["to", "than"].includes(word) ? at - (/\p{L}+\s+$/u.exec(line.slice(0, at))?.[0].length ?? 0) : at);
  }
}

/** What stands after one. */
function toldAfter(line: string, end: number, { starts }: Near): Told {
  const tail = line.slice(end);
  const say = (not: NotACharge, length: number): Told => ({ not, from: end, to: end + length });
  const changes = CHANGES.exec(tail);
  if (changes) return say("unsure", changes[0].length);
  const later = /^\s*(?:[,:(]|[-–—](?=\s))\s*/.exec(tail)?.[0];
  if (later !== undefined) {
    for (const [not, how] of [["off", OFF_LATER], ["unsure", UNSURE_LATER]] as const) {
      const it = how.exec(tail.slice(later.length));
      if (it) return say(not, later.length + it[0].length);
    }
    return null;
  }
  const next = wordAfter(line, end);
  if (!next || starts.has(next.word)) return null;
  const paid = THEY_PAID.exec(tail);
  if (paid) return say("off", paid[0].length);
  if (OFF_AFTER.has(next.word)) return say("off", next.to - end);
  if (AFTER.has(next.word) || WHEN.has(next.word) || WE_DID.test(line.slice(next.from)) || (next.word === "per" && PER_WHAT_WAS_AGREED.test(line.slice(next.to)))) return null;
  return say("unsure", next.to - end + (next.word === "per" ? (/^\s+\p{L}+/u.exec(line.slice(next.to))?.[0].length ?? 0) : 0));
}

/** What stands between an amount and what it's for. "$250 for the motion and $90 for the scan": which is whose isn't the model's to say. */
function toldBetween(line: string, from: number, to: number, { names, about }: Near): Told {
  if (from >= to) return null;
  // A dash between two parts is no minus.
  const s = line.slice(from, to).replace(/(?<=^|\s)[-–—](?=\s|$)/g, " ");
  const [its, at] = [words(s).map((w) => w.replace(/'s$/, "")), { from, to }];
  if (its.some((w) => OFF_BEFORE.has(w) && !names.has(w))) return { not: "off", ...at };
  const agreed = new RegExp(String.raw`\bper\s+${AGREED}`, "gu");
  const known = words(s.replace(agreed, " ")).map((w) => w.replace(/'s$/, "")).every((w) => SMALL.has(w) || LINKS.has(w) || WHEN.has(w) || names.has(w) || about.has(w) || (w === "at" && /\bat\s+(?:(?:a|an|our|the)\s+)*(?:flat|fixed|total)\b/.test(s)));
  return known && !/[.;&+$%]/.test(s) ? null : { not: "unsure", ...at };
}

/**
 * Why an amount isn't a charge, and the stretch of what was typed that says so, with what it's for. Null when it
 * stands: at one of its places every word before it, after it, and between it and what it's for is known to leave it
 * as it is. `what` is what it's said to be for.
 */
export function whyNotACharge(line: string, amounts: readonly Span[], what: { text: string; at: readonly Span[] }, near: Near): ({ not: NotACharge } & Span) | null {
  let first: Told = null;
  for (const a of amounts) {
    for (const w of what.at.toSorted((x, y) => Math.abs(x.from - a.from) - Math.abs(y.from - a.from))) {
      const all = { from: Math.min(a.from, w.from), to: Math.max(a.to, w.to) };
      const [head, tail] = [line.slice(0, a.from), line.slice(a.to)];
      const inside = w.from < a.to && a.from < w.to;
      const [hold, holds] = [HELD_BEFORE.exec(line.slice(0, all.from)), HELD_AFTER.exec(line.slice(all.to))];
      const told: Told[] = [
        hold ? { not: "held", from: hold.index, to: all.to } : null,
        holds ? { not: "held", from: all.from, to: all.to + holds[0].length } : null,
        IS_HELD.test(what.text) || HELD_AFTER.test(tail) || HELD_BEFORE.test(head) ? { not: "held", ...all } : null,
        IS_OFF.test(what.text) ? { not: "off", ...all } : null,
        toldBefore(line, all.from, near),
        inside ? toldBetween(line, w.from, a.from, { ...near, about: new Set([...near.about, ...words(what.text)]) }) : toldBetween(line, Math.min(a.to, w.to), Math.max(a.from, w.from), near),
        toldAfter(line, all.to, near),
        // Beside the amount itself: "$300 off the travel", "$150 each for three".
        w.from >= a.to && THEY_PAID.test(tail) ? { not: "off", ...all } : null,
        BETWEEN_TWO.test(head) ? { not: "unsure", from: BETWEEN_TWO.exec(head)!.index, to: all.to } : null,
        PORTION.test(head) || RANGE.test(tail) || EACH_AFTER.test(tail) || EACH.test(what.text) ? { not: "unsure", ...all } : null,
      ];
      const why = (["held", "off", "unsure"] as const).map((not) => told.filter((t) => t?.not === not)).find((t) => t.length);
      if (!why) return null;
      const said = why.reduce<Span>((x, t) => ({ from: Math.min(x.from, t!.from), to: Math.max(x.to, t!.to) }), all);
      if (line[said.to] === ")" && line.slice(said.from, said.to).includes("(")) said.to++;
      const it = { not: why[0]!.not, ...said };
      // Money off, or to hold, is what it is wherever else the amount stands.
      if (it.not !== "unsure" && (!first || first.not === "unsure")) first = it;
      first ??= it;
    }
  }
  return first ?? (amounts[0] ? { not: "unsure", ...amounts[0] } : null);
}

/** What's said to be for money to hold, or money off, and gives no amount. */
export const isHeld = (what: string): boolean => IS_HELD.test(what);
export const isOff = (what: string): boolean => IS_OFF.test(what);

const DISCOUNT_BEFORE = set("with take taking give giving apply applying and plus minus less knock knocking offer offering include including add for but then also deduct subtract by it them him her courtesy professional");
/** Between a discount and what it's off. */
const OFF_WHAT = new Set([...SMALL, ...set("off discount courtesy professional reduction credit on from this whole entire their his her")]);
const ALL_OF_IT = set("invoice bill total everything all it that balance amount and plus due net payable as with but note leave skip no not don't please thanks for then also");

/** Whether a discount is on the whole invoice, for certain: "20% off the deposition" isn't, nor is "less the $300 they already paid". `work` is the words of what may be billed. */
export function wholeDiscount(line: string, at: readonly Span[], near: { starts: ReadonlySet<string>; ends: ReadonlySet<string> }, work: ReadonlySet<string>): boolean {
  return at.some((d) => {
    const [prev, next] = [wordBefore(line, d.from), wordAfter(line, d.to, OFF_WHAT)];
    // "10% off for the deposition" is off that. "For the delay" is why.
    const why = next?.word === "for" ? words(line.slice(next.to).split(/[,;.]/)[0]!).filter((w) => w.length > 3) : [];
    return (!prev || DISCOUNT_BEFORE.has(prev.word) || near.ends.has(prev.word)) && (!next || ALL_OF_IT.has(next.word) || near.starts.has(next.word)) && !why.some((w) => work.has(w));
  });
}

/** "Due December 31" is when it's to be paid, whichever part a model calls it. */
const DUE = /\b(?:due|payable|pay(?:able|ment)?|paid)(?:\s+(?:is|be|in full|due|it|this))*(?:\s+(?:on|by|before|no later than|not later than))?\s*$/;
/** And "through January 4" is which days' work. */
const WORKED = /\b(?:through|thru|since|from)\s*$/;
export const standsAsDays = (line: string, at: readonly Span[]): boolean => at.some((d) => !DUE.test(line.slice(0, d.from)) && !/^(?:due|payable|payment|pay)\b/.test(line.slice(d.from, d.to)));
export const standsAsDue = (line: string, at: readonly Span[]): boolean => at.some((d) => !WORKED.test(line.slice(0, d.from)) && !/^(?:through|thru|since|from)\b/.test(line.slice(d.from, d.to)));
