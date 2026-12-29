/*
 * Whether an amount that was typed is a charge, for certain (Invoicing, Slice 6e). A model says which words are an
 * amount and what it's for. Here code reads what stands around them in the words as typed, and the rule is one: only
 * where every word beside an amount is known to leave it as it is does it go on a bill. "Minus $300", "$150 each",
 * "about $400" and "a $5,000 retainer" each say something else, and so may a word nobody thought of. What governs it can
 * stand further back: "leave out the travel and the $400 filing fee". So it's read back to the nearest instruction,
 * past commas and "and". An amount that isn't certain stays off the draft, and the person is told which one and why.
 * One of the firm's own flat fees, asked for by name, goes by the same rule. `line` is what was typed, flattened.
 */

export interface Span {
  from: number;
  to: number;
}
/** Money that comes off, money to hold for the client, what isn't to be charged (again), or an amount code can't be sure of. */
export type NotACharge = "off" | "held" | "free" | "unsure";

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

/** Small words before a charge, stepped over to the word that governs it. */
const STEP = set("for to on in as is was be it us me him her them client clients firm one flat-fee fee fees cost costs charge amount price sum expense expenses make");
/** Where one thing asked for ends and the next begins. */
const JOINS = set("and also then but plus or with including");
/** What asks for an invoice, before the word itself: "make out an invoice for". */
const MAKES = set("send create make draft start prepare do generate open issue write give get out up new need want i we please can could you would hi hey ok okay so now go ahead like let's i'd we'd");
/** To put it on the bill, said as an instruction. "We charged", "billing" and "Hartwell bills" aren't one. */
const INSTRUCTS = set("bill charge invoice add include put");
const YES = "(?:(?:please|also|now|just|so|hi|hey|ok|okay|yes|kindly|instead|go ahead)\\s+)*";
const TOLD_TO = new RegExp(
  String.raw`^${YES}(?:(?:can|could|would|will)\s+you\s+|(?:i|we)(?:'d|\s+would)\s+like\s+(?:you\s+)?to\s+|(?:i\s+|we\s+)?(?:want|need|have|remember|make sure|be sure|don't forget|do not forget)\s+(?:you\s+)?to\s+|(?:i|we|you)\s+(?:should|must)\s+|let's\s+|(?:it's\s+)?time\s+to\s+)?${YES}$`,
);
/** Between an amount and what it's for. */
const LINKS = set("for of in to toward towards as is was be on due net payable bill add cost costs charge charges fee fees expense expenses amount price sum dollars dollar usd");
const AFTER = set("for in to toward towards and plus due net payable with on then also all altogether charge charges fee fees expense expenses cost costs but note leave skip no not don't except excluding please thanks dollars dollar usd");
/** "$400 for the filing in euros", or "in part", isn't $400. */
const IN_WHAT = /^\s+in\s+(?:part|credit|kind|error|advance|euros?|pounds|[a-z]{3}\b(?<=eur|gbp|cad|aud))/;
const AS_SAID = /^\s+as\s+(?:agreed|discussed|quoted|usual|promised)\b/;
/** When it was done, said after what it's for. */
const WHEN = set("yesterday today last this january february march april may june july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec");
const WE_DID = /^(?:that\s+)?(?:we|i)(?:'ve)?\s+(?:did|drafted|prepared|completed|finished|handled|wrote|reviewed|filed|sent|ran|made|held|took|performed)\b/u;
const OFF_BEFORE = set("- minus less deduct deducting subtract subtracting take taking knock knocking credit credits crediting refund refunds refunding reimburse reimbursing reimbursement discount rebate reduce reduced reducing waive waiving waived off");
/** "The credit agreement" is work. */
const WORK_AFTER = /^\s+(?:agreement|union|report|reports|line|facility|bureau|card|claim|dispute|note|notes|clause|application)\b/;
/** What keeps a thing off the bill, says it was billed, or says it's for somebody else to: it reaches everything after it, past commas and "and", until an instruction to bill. */
const OUT_BEFORE = set("leave leaving skip skipping omit omitting exclude excluding except without no not don't never won't can't cannot shouldn't wouldn't didn't isn't nothing neither nor remove removing drop dropping cancel hold holding stop stopping avoid avoiding instead rather forget ignore unless if until once whether billed bills billing charged charging invoiced invoicing added adds adding owe owes owed paid pays paying ask asks asked");
const OFF_AFTER = set("off credit credits discount discounts refund refunds rebate rebates back waived credited refunded");
/** A credit, a refund or a payment by itself is money off. A credit agreement, a letter of credit and a refund claim are work. */
const IS_OFF = /(?<!\bof\s)\b(?:credits?|refunds?|discounts?|rebates?|write[- ]?offs?|overpayments?|prepayments?)(?=\s*$|\s+(?:for|from|on|to|of|they|already)\b)|\balready paid\b|^(?:(?:that|which|what)\s+)?(?:they|he|she|the client)\b.*\bpaid\b|\b(?:their|his|her|last|earlier|previous)\s+(?:\p{L}+\s+)?payments?\b/u;
const THEY_PAID = /^\s*(?:(?:that|which)\s+)?(?:(?:the\s+)?(?!(?:we|i)\b)\p{L}+(?:'\p{L}+)?\s+){0,2}(?:already\s+)?paid\b/u;
/** Money for trust under its other names. */
const TRUST = String.raw`replenish\p{L}*|top(?:ping)?[- ]up|evergreen\s+(?:replenish\p{L}*|accounts?|balance|funds?|trust)|iolta|on account(?!\s+of)|in advance(?!\s+of)|up[- ]?front|(?:future|upcoming)\s+(?:\p{L}+\s+)?(?:work|fees?|services|costs|expenses)|unearned`;
const FOR_TRUST = new RegExp(String.raw`\b(?:${TRUST})\b|\b(?:trust|client|their)\s+account\s*$|\bevergreen\s*$|\breserves?\s*$|\b(?:security|further|additional|fee|cost)\s+deposits?\s*$|\b(?:bring|restore|refill|refresh|fill|build)\b.*\b(?:balance|trust|account|funds?|minimum)\b`, "u");
const TRUST_AFTER = new RegExp(String.raw`^[\s,(]*(?:(?:to|for|as|toward|towards|against|the|their|an?|paid|payable)\s+)*(?:${TRUST})\b`, "u");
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
const OFF_LATER = new RegExp(String.raw`^${SAID}(?:credited|refunded|reimbursed|(?:less|minus)\b(?!\s+(?:a\s+)?[\d.]+\s?(?:%|percent))(?:\s+\$?[\d,.]*\d)?|(?<=\ba\s)(?:credit|refund))`, "u");
/** And so is what says not to charge it, or that it was. "No charge for the travel" is about the travel. */
const IT = "(?:it|that|this|them|these|those)";
const BILLED = "(?:billed|invoiced|charged|collected)";
const FREE_LATER = new RegExp(
  String.raw`^${SAID}(?:(?:to\s+be\s+|being\s+|be\s+)?(?:waived|comped|written[- ]off)\b|prepaid\b|paid\b(?!\s+(?:by|within|on receipt|in \d))|(?:(?:already|previously)\s+(?:been\s+)?|been\s+)${BILLED}\b|${BILLED}\s+(?:(?:them|for|${IT})\s+)*(?:already|previously|before|earlier|last|in|on(?!\s+receipt))\b|${BILLED}(?=\s*(?:$|[.,;!?)]))|(?:no[- ]charge|not?\s+charged?|not\s+billable|non-?billable|unbillable|free(?:\s+of\s+charge)?|gratis|complimentary|on\s+the\s+house|on\s+us)\b(?!\s+(?:for|on|the)\s+(?!${IT}\b))|(?:write|writing)\s+${IT}\s+off\b|(?:write|writing)[- ]off(?:\s+${IT})?(?=\s*(?:$|[,.;:!?)]))|(?:comp|waive)\s+${IT}\b|(?:don't|do not|won't|not)\s+(?:charge|bill|invoice)\s+(?:(?:them|the client)\s+)?(?:for\s+)?${IT}\b)`,
  "u",
);
const UNSURE_LATER = new RegExp(String.raw`^${SAID}(?:each|every|apiece|hourly|per\b(?!\s+${AGREED})(?:\s+\p{L}+)?|or\s+(?:maybe\s+)?\$?\s?\d[\d,.]*|maybe|perhaps|possibly|estimated?|approximately|approx|roughly|about\s+\$?\d[\d,.]*(?![\d,.])(?!\s+\p{L})|give or take|twice|half|double|triple|x\s?\d+|\d+\s?x|times(?:\s+[\p{L}\d]+)?|(?:\d+|two|three|four|five|six|several|both|all)\s+of\s+(?:them|those|these)|(?:(?:on|at)\s+)?(?:our|my)\s+(?:cost|expense|treat|dime)|on\s+me|(?:still\s+)?(?:open|outstanding|unpaid|overdue|past due)|max|maximum|tops|minimum|at most|at least|tbd)\b`, "u");
/** Said anywhere after it: left out or paid after all, or changed. */
const AFTER_ALL = new RegExp(
  String.raw`\b(?:(?:should|must|can|will|may|is|are|was|were|has|have)(?:\s+not|n't)|(?:be|being|been|are|is|were|was|get|gets)\s+(?:left|waived|skipped|removed|dropped|written|credited|refunded|excluded|omitted|comped|covered|paid|reimbursed)(?!\s+(?:by|within|on receipt|in \d))|left\s+(?:out|off)|already\s+(?:(?:\p{L}+\s+)?(?:billed|paid|invoiced|charged)|on|in|been|included|covered)|(?:(?:on|in|for|until|to|with)\s+(?:(?:the|their|our|his|her|a)\s+)?next\b|(?<!\b(?:due|payable|by)\s+)next\s+(?:month|time|one|week|quarter))|(?:paid|billed|invoiced|charged)\b[^.;!?]*\balready|(?:skip|waive|omit|drop|remove|exclude|comp)\s+(?:it|that|this|them|these|those|both|either|all)\b|(?:leave|take)\s+(?:it|that|this|them|these|those|both|all)\s+(?:out|off)|(?:don't|do not|never)\s+(?:bill|charge|invoice|include|add)\s+(?:for\s+)?(?:it|that|this|these|those|both|either|them(?!\s+(?:for|\$)))\b|actually|no,? wait|wait,|scratch that|on second thought|i mean|make\s+(?:it|that)\s+\$?\d|on hold|hold\s+(?:it|that|off)|split\s+(?:with|between|it|that|evenly))`,
  "u",
);
/** What an amount grows by, or is split into. */
const CHANGES = /^[\s,(]*(?:(?:plus|and|with|\+)\s+(?:(?:a|another|the|sales)\s+)*(?:[\d.]+\s?(?:%|percent)(?!\s+(?:off|discount|courtesy))|tax(?:es)?|vat|interest|tip)|(?:in|over|across)\s+(?:\S+\s+)?(?:installments?|instalments?|payments|parts))(?!\p{L})/u;
/** What an invoice comes to is no line on it. */
const A_TOTAL = /^(?:(?:the|a|an|in|for|of|our|grand|overall|full|whole|total|sum|amount|all|altogether|balance|bill|invoice|it|that|this|them|everything|due)(?:\s+|$))+$/;
/** Part of an amount, or a few of it. */
const PORTION = /\b(?:half|quarter|third|part|portion|percent|double|twice|triple)\s+(?:of\s+)?(?:(?:the|a|an|our|that|this)\s+)?$/;
const RANGE = /^\s*(?:to|or)\s+\$?\s?\d/;
const BETWEEN_TWO = /\bbetween\s+\$?\s?[\d.,]+\p{L}*\s+and\s+$/u;

/** The other parts of the request. */
export interface Near {
  /** The client's and the matter's own names. */
  names: ReadonlySet<string>;
  /** The words that say what's billed, and its days. */
  about: ReadonlySet<string>;
  /** The words of everything else to bill. */
  items: ReadonlySet<string>;
  /** The words the other parts open with. */
  starts: ReadonlySet<string>;
  /** Where the days, the terms, the note and the discount stand. */
  skip: readonly Span[];
}
type Told = ({ not: NotACharge } & Span) | null;

/**
 * What governs a charge from before it. "Bill them $300" is one and "credit them $300" isn't, and in "leave out the
 * travel and the $400 filing fee" both are left out. So it's read back past names, commas and "and" to the nearest
 * word that decides: an instruction to bill, or one that takes away. With neither, all of it has to be known words.
 */
function toldBefore(line: string, start: number, { names, about, items, skip }: Near): Told {
  const say = (not: NotACharge, from: number): Told => ({ not, from, to: start });
  if (/[-–—]$/.test(line.slice(0, start))) return say("off", start - 1);
  if (PORTION.test(line.slice(0, start))) return say("unsure", PORTION.exec(line.slice(0, start))!.index);
  const sentence = line.slice(0, start).split(/[.;!?]\s/).at(-1)!;
  // "$2,500 for the motion, including $500 for the filing", and "($500 for the filing)", are $2,500.
  if (/\$\s?\d/.test(sentence) && /(?:\(|\b(?:including|with|of (?:that|this|which|it|them)|out of)\b)[\s,]*(?:(?:a|an|the|our)\s+)?$/.test(sentence)) return say("unsure", start);
  if (/[<>≤≥±]\s*$/.test(line.slice(0, start))) return say("unsure", start - 1);
  // "Everything but the $400 filing fee".
  const but = /\b(?:(?:all|everything|anything)\s+)?but\s+(?:(?:a|an|the|our|for)\s+)*$|\b(?:all|everything|anything)\s+but\b[^,;.]*$/.exec(line.slice(0, start));
  if (but) return say("unsure", but.index);
  let [at, apart, name, unknown, invoice] = [start, false, false, false, false];
  for (;;) {
    const s = line.slice(0, at).trimEnd();
    if (!s) return unknown ? say("unsure", start) : null;
    // The days, the terms, the note and the discount are their own parts.
    const part = skip.find((x) => x.to === s.length);
    if (part) {
      [at, apart, name] = [part.from, true, false];
      continue;
    }
    if (/[^\p{L}\p{N}'%$@#~/-]$/u.test(s) || /(?:^|\s)[-–—]$/.test(s)) {
      [at, apart, name] = [s.length - 1, true, false];
      continue;
    }
    const raw = /[\p{L}\p{N}'%$@#~/-]+$/u.exec(s)![0];
    const word = raw.replace(/'s$/, "");
    const next = line.slice(s.length);
    at = s.length - raw.length;
    // "Credit the credit union $300": the second is its name, and the first isn't.
    const isName = names.has(word) && (name || !(OFF_BEFORE.has(word) || OUT_BEFORE.has(word)));
    name = isName;
    if (isName) continue;
    if (OFF_BEFORE.has(word) && !WORK_AFTER.test(next)) return say("off", at);
    // "What hasn't been billed yet" is the work.
    if (word === "billed" && NOT_YET.test(line.slice(0, s.length))) {
      [at, unknown] = [NOT_YET.exec(line.slice(0, s.length))!.index, true];
      continue;
    }
    const clause = line.slice(0, at).split(/[,;:.!?()]|\b(?:and|but|then)\b/).at(-1)!;
    const opens = at - clause.trimStart().length;
    if (OUT_BEFORE.has(word)) return say("unsure", /^(?:bill|charg|invoic|add)/.test(word) ? opens : at);
    if (INSTRUCTS.has(word)) {
      const last = words(clause).at(-1)?.replace(/'s$/, "");
      // "An invoice for Bellhaven", "a charge of $400": the thing, and not to do it.
      if (["bill", "charge", "invoice"].includes(word) && last && (SMALL.has(last) || last === "new" || names.has(last))) {
        invoice ||= word !== "charge";
        continue;
      }
      const lead = clause.replace(/[\p{L}\p{N}']+/gu, (w) => (names.has(w.replace(/'s$/, "")) || /^(?:for|the|on)$/.test(w) ? "" : w)).trim();
      return TOLD_TO.test(lead && `${lead} `.replace(/\s+/g, " ")) && !/\b(?:if|unless|until|once|whether)\b/.test(sentence) ? null : say("unsure", opens);
    }
    if (JOINS.has(word)) {
      apart = true;
      continue;
    }
    if (SMALL.has(word) || STEP.has(word) || about.has(word) || (invoice && MAKES.has(word))) continue;
    if (!apart) return say("unsure", ["to", "than"].includes(word) ? at - (/\p{L}+\s+$/u.exec(line.slice(0, at))?.[0].length ?? 0) : at);
    unknown ||= !items.has(word);
  }
}
/** What takes away or says no, and that nothing took up: it's always told. */
const SAYS_NO = /(?<![\p{L}'])(?:no|not|never|don't|dont|do not|less|nothing|except|exclude|excluding|leave|leaving|omit|skip|waive|minus|subtract|without|take|(?:\$\s?)?\d[\d.,]*\s?%?\s+off)(?![\p{L}'])/gu;
/**
 * The stretches that say no to something, and that nothing on the draft comes from. `quiet` is where the choices and the
 * discount stand: "leave out the travel" is one of those. `kind` is whether the time or the expenses were left out.
 */
export function noes(line: string, taken: (at: number) => boolean, quiet: readonly Span[], kind: boolean): Span[] {
  const out: Span[] = [];
  for (const m of line.matchAll(SAYS_NO)) {
    const from = m.index;
    if (out.some((x) => from < x.to) || (taken(from) && !/\s+off$/.test(m[0])) || quiet.some((q) => from >= q.from && from < q.to)) continue;
    const rest = /^(?:(?!\s+(?:and|but|then)\b)[^,;:.!?()]|[.,](?=\d))*/.exec(line.slice(from))![0].trimEnd();
    const to = from + rest.length;
    if (quiet.some((q) => q.from >= from && q.from <= to) || /^(?:(?:don't|do not) forget|not\s+(?:yet\s+)?(?:been\s+)?billed)\b/.test(rest)) continue;
    if (kind && /^(?:[\p{L}']+\s+)*?(?:no|not|nothing|without|except|excluding|exclude|leave|leaving|omit|skip)\s+(?:out\s+)?(?:(?:the|any|his|her|our)\s+)*(?:else|more|time|hours?|fees?|expenses?|costs?|disbursements?)$/u.test(rest)) continue;
    out.push({ from, to });
  }
  return out;
}
/** Whether some words tell to bill, to leave out or to take off. */
export const saysMore = (part: string): boolean => words(part).some((w) => OFF_BEFORE.has(w) || OUT_BEFORE.has(w) || INSTRUCTS.has(w));
const NOT_YET = /\b(?:(?:not|hasn't|haven't|isn't|wasn't)\s+(?:yet\s+)?(?:been\s+)?)billed$/;

/** "Can you bill them $300 for the scan?" asks for it. "Bill them $300 for the scan?" isn't sure of it. */
const ASKS = /^(?:(?:please|hi|hey|ok|okay|so|and|also)[,\s]+)*(?:can|could|would|will)\s+you\b/;
const asked = (line: string, at: number): boolean => /^\s*\)?\s*\?/.test(line.slice(at)) && !ASKS.test(line.slice(0, at).split(/[.;!?]\s+/).at(-1)!);

/** What stands after one. */
function toldAfter(line: string, end: number): Told {
  const tail = line.slice(end);
  const say = (not: NotACharge, length: number): Told => ({ not, from: end, to: end + length });
  if (asked(line, end)) return say("unsure", tail.indexOf("?") + 1);
  const changes = CHANGES.exec(tail);
  if (changes) return say("unsure", changes[0].length);
  const later = /^\s*(?:[,:(]|[-–—](?=\s))\s*/.exec(tail)?.[0];
  // "And write it off" is about it with no comma as well.
  const on = later ?? /^\s*/.exec(tail)![0];
  for (const [not, how] of [["off", OFF_LATER], ["free", FREE_LATER], ["unsure", UNSURE_LATER]] as const) {
    const it = later === undefined && not !== "free" ? null : how.exec(tail.slice(on.length));
    if (it) return say(not, on.length + it[0].length);
  }
  const after = AFTER_ALL.exec(tail);
  if (after) return say("unsure", after.index + after[0].length);
  return null;
}

/** The word right after one, where there's no comma. */
function toldNext(line: string, end: number, { starts }: Near): Told {
  const tail = line.slice(end);
  const say = (not: NotACharge, length: number): Told => ({ not, from: end, to: end + length });
  const next = wordAfter(line, end);
  // What's in brackets was read as what's after a comma is.
  if (!next || starts.has(next.word) || /^\s*\(/.test(tail)) return null;
  const paid = THEY_PAID.exec(tail);
  if (paid) return say("off", paid[0].length);
  if (OFF_AFTER.has(next.word)) return say("off", next.to - end);
  if (AS_SAID.test(tail)) return null;
  if (IN_WHAT.test(tail)) return say("unsure", IN_WHAT.exec(tail)![0].length);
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
  return known && !/[.;&+$%?]/.test(s) ? null : { not: "unsure", ...at };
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
      const [hold, holds] = [HELD_BEFORE.exec(line.slice(0, all.from)), HELD_AFTER.exec(line.slice(all.to)) ?? TRUST_AFTER.exec(line.slice(all.to))];
      const told: Told[] = [
        hold ? { not: "held", from: hold.index, to: all.to } : null,
        holds ? { not: "held", from: all.from, to: all.to + holds[0].length } : null,
        isHeld(what.text) || HELD_AFTER.test(tail) || TRUST_AFTER.test(tail) || HELD_BEFORE.test(head) ? { not: "held", ...all } : null,
        IS_OFF.test(what.text) ? { not: "off", ...all } : null,
        toldBefore(line, all.from, near),
        inside ? toldBetween(line, w.from, a.from, { ...near, about: new Set([...near.about, ...words(what.text)]) }) : toldBetween(line, Math.min(a.to, w.to), Math.max(a.from, w.from), near),
        toldAfter(line, all.to),
        toldNext(line, all.to, near),
        // Beside the amount itself: "$300 off the travel", "$150 each for three".
        w.from >= a.to && THEY_PAID.test(tail) ? { not: "off", ...all } : null,
        BETWEEN_TWO.test(head) ? { not: "unsure", from: BETWEEN_TWO.exec(head)!.index, to: all.to } : null,
        PORTION.test(head) || RANGE.test(tail) || EACH_AFTER.test(tail) || EACH.test(what.text) || A_TOTAL.test(what.text) ? { not: "unsure", ...all } : null,
      ];
      const why = (["held", "off", "free", "unsure"] as const).map((not) => told.filter((t) => t?.not === not)).find((t) => t.length);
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

/** How many of it. "Two demand letters" are two fees, and which two amounts isn't said. */
const SOME = set("two three four five six seven eight nine ten eleven twelve dozen couple several few both many multiple half quarter third part portion partial double twice triple remaining rest balance");
/** "The demand letter at our usual flat fee". */
const AT_THE_FEE = /^\s+(?:at|for|as)\s+(?:(?:our|the|a|an|my|usual|standard|normal|regular|firm's|flat|fixed)\s+)*(?:flat[- ]fee|fee|rate|price)\b/;
/** A price typed for it that the model left out. */
const ITS_PRICE = /^\s*(?:[,:(–—-]|but\b)\s*(?:(?:but|at|for|is|of|a|an|flat|only|just)\s+)*\$?\s?\d[\d,.]*(?:\s?k\b)?(?![\d,.%])(?:\s+(?:flat|even|total|instead|this time))?\s*(?:$|[,.;)])/;

/**
 * Why one of the firm's own flat fees, asked for with no amount, isn't to be billed at its price. Its words stand in
 * for the amount, and have to stand wherever they were typed. `name` is the fee's own.
 */
export function whyNotTheFee(line: string, what: { text: string; at: readonly Span[] }, name: string, near: Near): ({ not: NotACharge } & Span) | null {
  const [said, its] = [words(what.text), new Set(words(name))];
  const several = said.some((w) => !its.has(w) && (SOME.has(w) || /^\d+$/.test(w) || (w.endsWith("s") && its.has(w.slice(0, -1)))));
  let first: Told = null;
  for (const at of what.at) {
    const to = at.to + (AT_THE_FEE.exec(line.slice(at.to))?.[0].length ?? 0);
    const price = ITS_PRICE.exec(line.slice(to));
    const why = whyNotACharge(line, [{ from: at.from, to }], { text: what.text, at: [{ from: at.from, to }] }, near) ?? (several || price ? { not: "unsure" as const, from: at.from, to: price ? to + price[0].trimEnd().length : to } : null);
    if (why && (!first || first.not === "unsure")) first = why;
  }
  return first;
}

/** What's said to be for money to hold, or money off, and gives no amount. */
export const isHeld = (what: string): boolean => IS_HELD.test(what) || FOR_TRUST.test(what);
export const isOff = (what: string): boolean => IS_OFF.test(what);

const DISCOUNT_BEFORE = set("with take give apply and plus minus less knock offer include add but then also deduct subtract by it them him her courtesy professional");
/** To give one, said as an instruction. */
const GIVES = set("take give apply knock offer include add deduct subtract");
/** Between a discount and what it's off. */
const OFF_WHAT = new Set([...SMALL, ...set("off discount courtesy professional reduction credit on from this whole entire their his her")]);
const ALL_OF_IT = set("invoice bill total everything all it that balance amount and plus due net payable as with but note leave skip no not don't please thanks for then also");
/** What makes a figure a discount: "plus 10%" is none. */
const COMES_OFF = /\b(?:off|discount(?:ed)?|less|minus|reduc\p{L}+|courtesy|deduct|subtract|knock|rebate)\b/u;

/**
 * Whether a discount is on the whole invoice, for certain: "20% off the deposition" isn't, nor is "less the $300 they
 * already paid" or "don't give 10% off". `work` is the words of what may be billed.
 */
export function wholeDiscount(line: string, at: readonly Span[], near: { starts: ReadonlySet<string>; ends: ReadonlySet<string> }, work: ReadonlySet<string>): boolean {
  return at.some((d) => {
    const [prev, next] = [wordBefore(line, d.from), wordAfter(line, d.to, OFF_WHAT)];
    const said = line.slice(prev && DISCOUNT_BEFORE.has(prev.word) ? prev.from : d.from, d.to + (/^\s+(?:(?:a|an|the|courtesy|professional)\s+)*(?:off|discount|reduction)\b/.exec(line.slice(d.to))?.[0].length ?? 0));
    if (!COMES_OFF.test(said) || asked(line, d.to) || AFTER_ALL.test(line.slice(d.to))) return false;
    // Back to the comma: an instruction to give it, and nothing that says not to.
    const clause = line.slice(0, d.from).split(/[,;:.!?()]/).at(-1)!;
    const all = [...clause.matchAll(/[\p{L}\p{N}'%$-]+/gu)];
    for (const w of all.toReversed()) {
      if (OUT_BEFORE.has(w[0])) return false;
      if (GIVES.has(w[0])) {
        if (!TOLD_TO.test(clause.slice(0, w.index).split(/\b(?:and|but|then)\b/).at(-1)!.trimStart())) return false;
        break;
      }
    }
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
