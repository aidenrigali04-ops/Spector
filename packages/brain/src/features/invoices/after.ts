import type { Span } from "./certain";

/*
 * What may follow an amount, or a discount, and leave it as it is (Invoicing, Slice 6e). What stands before one is read in
 * certain.ts. What follows is read a clause at a time, past commas and full stops, up to the next part of the request,
 * and the rule is the same: only what's listed leaves it alone. "That's on us", "or so" and "some of it" are made of the
 * smallest words there are, so what's listed is whole clauses and never words. Anything else keeps the amount off.
 */

/** The parts of a request, each written over with a character of its own, so that a clause can be read around them. */
const AS = { name: "\uE000", days: "\uE001", due: "\uE002", memo: "\uE003", discount: "\uE004", choice: "\uE005", charge: "\uE006", named: "\uE007" } as const;
/** `named` is something to bill that was given no amount. */
export type PartKind = keyof typeof AS;
export type Part = Span & { as: PartKind };
/** The line with its parts written over. It's as long as it was. */
export function marked(line: string, parts: readonly Part[]): string {
  const out = line.split("");
  for (const { as, from, to } of parts) out.fill(AS[as], from, to);
  return out.join("");
}
const STOPS = new RegExp(`[${AS.choice}${AS.charge}${AS.named}]`);
const PARTS = new RegExp(`[${AS.days}-${AS.named}]`);
/** Any part, the client's and the matter's names too. */
export const MARKS = new RegExp(`[${AS.name}-${AS.named}]+`, "g");

const NOT_IN_A_WORD = `[\\p{L}\\p{N}'${AS.name}-${AS.named}-]`;
/** Where one thing said ends and the next begins. "2,500", "Dec. 4" and "note: Thank you" go on. */
const BOUNDARY = new RegExp(
  `[;!?()&+=]|[,.](?!\\d)(?<!\\b(?:jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\\.(?=\\s\\d))|:(?!\\s*"?${AS.memo})|(?<=^|\\s)[-–—](?=\\s|$)|(?<!${NOT_IN_A_WORD})(?:and|but|plus|then|also|(?<!\\bor\\s)so(?!\\s+much\\b))(?!${NOT_IN_A_WORD})`,
  "gu",
);
/** The clauses of a line from `start` on. */
export function clauses(line: string, start = 0): Span[] {
  const out: Span[] = [];
  let from = start;
  for (const m of line.slice(start).matchAll(BOUNDARY)) {
    out.push({ from, to: start + m.index });
    from = start + m.index + m[0].length;
  }
  return [...out, { from, to: line.length }];
}

/* ───────────────────────────── the clauses that change nothing ───────────────────────────── */

const [N, D, T, M, O] = [`${AS.name}+(?:'s)?(?:\\s+${AS.name}+(?:'s)?)*`, `${AS.days}+`, `${AS.due}+`, `${AS.memo}+`, `${AS.discount}+`];
const WHOM = `(?:them|him|her|the\\s+clients?|(?:the\\s+)?${N})`;
const MONTH = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?";
const WEEKDAY = "(?:sun|mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?)(?:day)?";
const DAY = `(?:${MONTH}(?:\\s+\\d{1,2}(?:st|nd|rd|th)?)?(?:,?\\s+\\d{4})?|\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH}|\\d{1,2}/\\d{1,2}(?:/\\d{2,4})?|${WEEKDAY}|today|yesterday|(?:this|last)\\s+(?:week|month|quarter|year|night|morning|afternoon|${WEEKDAY}|${MONTH})|${D})`;
/** When it was done. */
const WHEN = `(?:(?:on|in|from|during|dated|of)\\s+)?(?:(?:early|late|mid)[- ])?${DAY}(?:\\s*(?:to|through|thru|[-–])\\s*(?:${DAY}|\\d{1,2}))?`;
/** Where it was agreed. */
export const AGREED = String.raw`(?:(?:our|the|your|my|their|this)\s+)?(?:\p{L}+\s+)?(?:agreement|engagement|letter|contract|terms)\b`;
const BILL = "(?:invoice|bill|draft)";
const OPENING = "(?:(?:please|pls|kindly|now|ok|okay|yes|can\\s+you|could\\s+you|would\\s+you|will\\s+you)\\s+)*";
/** A word for whoever it's sent to. "Send it to them for free" isn't one. */
const SOMEONE = "(?!(?:for|free|at|no|not|if|once|but|unless|when|until|after|before|only|with|without|as|on|off|in|or|instead)\\b)\\p{L}+";

const THANKS = `(?:many\\s+)?(?:thanks|thank\\s+you|thx|cheers)(?:\\s+(?:so|very)\\s+much)?|please|pls|hi|hello|hey|ok|okay|yes|too|as\\s+well`;
const AS_AGREED = `as\\s+(?:(?:we|i|they)\\s+)?(?:(?:had\\s+)?(?:agreed|discussed|quoted|promised)|usual)(?:\\s+(?:with|to)\\s+${WHOM})?|(?:per|under)\\s+${AGREED}|agreed|(?:(?:which|as)\\s+)?(?:they|he|she|the\\s+client)(?:'ve|'s|\\s+have|\\s+has)?\\s+(?:already\\s+)?(?:approved|agreed\\s+to)(?:\\s+(?:it|that|this))?`;
/** The same amount, said again. */
const THE_SAME = "(?:(?:a|at|our|the|usual|standard|one|single)\\s+)*(?:flat|fixed|lump)(?:[- ](?:fee|sum|rate|price|amount))?|(?:in\\s+)?(?:total|full)|all[- ]in|all\\s+together|altogether|even|dollars?|usd";
const DONE = `(?:(?:that|which)\\s+)?(?:we|i)(?:'ve|\\s+have)?\\s+(?:already\\s+)?(?:(?:did|drafted|prepared|completed|finished|handled|wrote|reviewed|filed|sent|ran|made|performed|attended)(?:\\s+(?:it|that|this))?|took|held)(?:\\s+for\\s+${WHOM})?(?:\\s+${WHEN})?|(?:done|completed|finished|drafted|prepared|reviewed|filed)(?:\\s+${WHEN})?`;
const TERMS = `(?:(?:make\\s+it|it's|is|with|on|at|terms|payment|payable|due|to\\s+be\\s+paid|of|are)\\s+)*${T}(?:\\s+terms)?|(?:to\\s+be\\s+paid|payable|due|payment\\s+due)\\s+(?:in\\s+full|(?:up)?on\\s+receipt|immediately|(?:by|on|before)\\s+${DAY}|within\\s+\\p{L}+\\s+days|(?:with)?in\\s+\\d+\\s+days|next\\s+(?:week|month)|net\\s?\\d+)|paid\\s+(?:by\\s+${DAY}|within\\s+\\d+\\s+days|on\\s+receipt)|net\\s?\\d+(?:\\s+days)?|(?:up)?on\\s+receipt`;
const SENT = `${OPENING}(?:e-?mail|mail|send|forward|cc)\\s+(?:it|this|that|${WHOM}|me|us|the\\s+${BILL}|a\\s+(?:copy|draft))(?:\\s+(?:over|a\\s+copy|the\\s+${BILL}|it))?(?:\\s+to\\s+(?:(?:the|their|our)\\s+)?(?:${WHOM}|me|us|${SOMEONE}(?:\\s+${SOMEONE}){0,2}))?(?:\\s+(?:${WHEN}|first|asap|when\\s+(?:it's\\s+|you're\\s+)?(?:ready|done)|for\\s+(?:review|approval)))?|${OPENING}(?:call|tell|show|remind)\\s+me(?:\\s+(?:it|the\\s+${BILL}))?(?:\\s+(?:first|after|${WHEN}))?|${OPENING}let\\s+me\\s+know(?:\\s+when\\s+it's\\s+(?:ready|done))?`;
const PUT = `${OPENING}(?:bill|invoice|charge|add|put|include)\\s+(?:${WHOM}\\s+(?:for\\s+)?)?(?:it|that|this)(?:\\s+(?:on|to|in|onto)\\s+(?:(?:the|their|this|a|an|his|her|our|new|same|one|${N})\\s+)*${BILL}|\\s+to\\s+${WHOM})?`;
/** Whose it is, and which matter's. */
const WHOSE = `(?:for|to)\\s+${WHOM}|(?:in|on|under|for|to|onto)\\s+(?:(?:the|this|their|his|her|a|an|one|same|new|${N})\\s+)+(?:matter|case|${BILL})|(?:in|under)\\s+(?:the\\s+)?${N}|${N}`;
const NOTE = `(?:(?:include|with|put|write|leave)\\s+)?(?:(?:a|the|this)\\s+)?(?:note|memo|message)?(?:\\s*(?:saying|that\\s+says|to\\s+say|says|reading|(?:to|for)\\s+${WHOM}|on\\s+it))*\\s*:?\\s*"?${M}"?|(?:say|saying|write)\\s*:?\\s*"?${M}"?`;
const DISCOUNT = `(?:(?:with|less|minus|take|taking|give|giving|apply|applying|knock|knocking|deduct|offer|include|for|of|a|an|the|our|usual|courtesy|professional|${WHOM})\\s+)*${O}`;
/** Each clause after an amount may be one of these. */
const ANY = [THANKS, AS_AGREED, THE_SAME, WHEN, DONE, TERMS, SENT, PUT, WHOSE, NOTE, DISCOUNT];

const THEIRS = `(?:(?:the|their|his|her|our|my|this|other|(?:the\\s+)?rest|of|${N}|${D}(?:'s)?)\\s+)*`;
const HOURS = "(?:time|hours|work|entries|everything)";
const OPEN = "(?:unbilled|outstanding|recorded|(?:not|isn't)\\s+(?:yet\\s+)?(?:been\\s+)?billed(?:\\s+yet)?)";
const STILL = `(?:\\s+(?:that's\\s+|that\\s+is\\s+|that\\s+|which\\s+is\\s+)?${OPEN})`;
/** The recorded work, asked for by itself. "$400 for the filing and the expenses" may be one amount for both. */
const ASKED_FOR = `${OPENING}(?:bill|charge|invoice|include|add)\\s+(?:${WHOM}\\s+)?(?:for\\s+)?(?:all\\s+)?${THEIRS}(?:${OPEN}\\s+)?(?:${HOURS}|expenses|costs|fees|rest)${STILL}?(?:\\s+${WHEN})?`;
const WORK = [
  `(?:for\\s+)?(?:all\\s+)?${THEIRS}${OPEN}\\s+(?:${HOURS}|expenses|costs|fees)(?:\\s+${WHEN})?`,
  `(?:for\\s+)?(?:all\\s+)?${THEIRS}${HOURS}(?:${STILL}(?:\\s+${WHEN})?|\\s+${WHEN})`,
  `(?:for\\s+)?all\\s+${THEIRS}${HOURS}`,
  `(?:for\\s+)?${THEIRS}${D}(?:'s)?\\s+(?:${HOURS}|expenses|costs)`,
  "(?:for\\s+)?everything\\s+else",
];
const NOTHING_ELSE = ["(?:nothing|no)\\s+(?:else|more)", "that's\\s+(?:it|all)", "that\\s+is\\s+(?:it|all)", "no\\s+(?:other\\s+)?(?:time|hours|work|expenses)"];

const whole = (forms: readonly string[]) => new RegExp(`^\\s*(?:${forms.join("|")})?\\s*$`, "u");
const [AT_FIRST, AFTERWARDS, WITH_A_DISCOUNT] = [whole([...ANY, `(?:charges?|fees?|costs?|expenses?)(?:\\s+(?:${WHEN}|${DONE}|${WHOSE}|${AS_AGREED}))?`]), whole([...ANY, ASKED_FOR, ...WORK, ...NOTHING_ELSE]), whole([THANKS, AS_AGREED, TERMS, SENT, PUT, WHOSE, NOTE, ASKED_FOR])];
/** Whether a clause is one of those that change nothing. */
export const changesNothing = (clause: string): boolean => AFTERWARDS.test(clause);

/* ───────────────────────────── up to the next part ───────────────────────────── */

const bag = (words: string) => new RegExp(`^(?:\\s|${AS.name}|(?<!${NOT_IN_A_WORD})(?:${words.split(" ").join("|")})(?!${NOT_IN_A_WORD}))*$`, "u");
/** What leads up to another amount. Past a comma, that amount is read back over it (certain.ts). */
const TO_A_CHARGE = bag("a an the our another additional extra further separate flat");
const TO_A_NAMED = bag("a an the our another additional extra further separate flat for bill charge add include invoice please them him her");
/** "$400 for the filing, or $35 for the courier": one of the two. */
const OR_ELSE = /(?<![\p{L}'])(?:or|instead|rather|otherwise|alternatively|versus|vs)(?![\p{L}'])/u;
/** What leads up to a choice of the work: "but leave out", "and no charge for". */
export const TO_A_CHOICE = bag("leave leaving out skip skipping omit omitting exclude excluding except without no not don't dont do charge charging bill billing for the any all of just only please waive waiving drop remove off from include show can could you we they them him her everything nothing else to on at a an");
/** After a discount "only", "except" and "not" may be about the discount. */
const VERB = /(?<![\p{L}'])(?:leave|leaving|skip|skipping|omit|omitting|charge|charging|bill|billing|waive|waiving|drop|remove)(?![\p{L}'])/u;
/** Said after the last of several, it may be about each of them. */
const OF_THEM_ALL = /(?<![\p{L}'])(?:both|all|either|neither|these|those|them|they|everything|each|every|none|any|whole|entire|lot)(?![\p{L}'])/u;

/** `named` has the client's and the matter's names written over too. A name can be a small word ("Bill & Sons"), so a clause may be read either way. */
export interface Marked {
  plain: string;
  named: string;
}
/** Where a part's own words end: at the next part, with what leads up to that taken off. */
const LEADS_UP = /(?:[\s,;:.!?(&+=–—-]|(?<![\p{L}\p{N}'])(?:and|but|plus|then|also|so|with|less|minus|a|an|the|our)(?![\p{L}\p{N}']))+$/u;
export function ownWords(named: string, end: number): number {
  const next = named.slice(end).search(PARTS);
  // A clause that leads up to the next part is that part's.
  const its = next < 0 ? null : clauses(named, end).findLast((c) => c.from <= end + next)!;
  const own = named.slice(end, its === null ? undefined : its.from > end ? its.from : end + next);
  return end + own.replace(LEADS_UP, "").length;
}

/**
 * Reads on from the end of an amount, or of a discount, to the next thing to bill or choice of work. The days, the terms,
 * the note and the discount are read past, since what comes after one may be about the amount as well. Gives where the
 * first clause that isn't known to leave it alone ends, or null when there's none.
 */
export function changedBy({ plain, named }: Marked, end: number, what: "amount" | "discount" = "amount"): number | null {
  const all = clauses(named, end);
  const trimmed = ({ from, to }: Span) => from + named.slice(from, to).trimEnd().length;
  for (const [i, c] of all.entries()) {
    const said = named.slice(c.from, c.to);
    const stop = said.search(STOPS);
    if (stop < 0) {
      const known = i === 0 ? (what === "amount" ? AT_FIRST : OFF_THE_WHOLE) : what === "amount" ? AFTERWARDS : WITH_A_DISCOUNT;
      if (!known.test(said) && !known.test(plain.slice(c.from, c.to))) return trimmed(c);
      continue;
    }
    const lead = said.slice(0, stop);
    const kind = said[stop];
    const leads = kind === AS.charge ? (i > 0 && !OR_ELSE.test(lead)) || TO_A_CHARGE.test(lead) : kind === AS.named ? TO_A_NAMED.test(lead) : TO_A_CHOICE.test(lead) && (what === "amount" || VERB.test(lead));
    if (!leads) return trimmed({ from: c.from, to: c.from + stop });
    if (what === "discount") return null;
    const theirs = all.slice(i + 1).find((x) => {
      const more = named.slice(x.from, x.to);
      return !STOPS.test(more) && OF_THEM_ALL.test(more) && !AFTERWARDS.test(more) && !AFTERWARDS.test(plain.slice(x.from, x.to));
    });
    return theirs ? trimmed(theirs) : null;
  }
  return null;
}

/** What a discount on the whole invoice may be said to be off, and why it's given. "For early payment" is a condition. */
const WHY = "for\\s+(?:(?:the|their|our|a|an|any|all|this)\\s+)*(?:delays?|trouble|inconvenience|mix-?up|mistakes?|errors?|confusion|wait|patience|loyalty|goodwill)";
const OFF_THE_WHOLE = whole([
  `(?:(?:off|discount|courtesy|professional|reduction|on|from|to|of|the|this|their|his|her|our|a|an|whole|entire|full|total)\\s+)*(?:off|discount|courtesy|reduction|${BILL}|total|everything|balance|amount|it|all)(?:\\s+${WHY})?`,
  WHY,
  AS_AGREED,
  THANKS,
  TERMS,
  NOTE,
  `(?:for|to)\\s+${WHOM}`,
  D,
]);
