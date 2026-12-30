/*
 * A question about the firm's billing, asked in the chat (Invoicing, Slice 6g): "How much does Bellhaven owe?". Which
 * questions code can answer is decided here, from the words alone. Every question is matched whole: a word this doesn't
 * know, before, between or after, and it isn't one, so "Why does Bellhaven owe that much?" goes on to the chat as
 * before. What stands where a name goes is only a guess until a client or a matter by that name is found.
 */

/** The days asked about, both counted in. `label` ends a sentence: "in December 2026". */
export interface AskedPeriod {
  from: string;
  to: string;
  label: string;
}
/** Whom it's about: the words where a name goes, the words after "on" or "for" beside them, or the chat's own client or matter. */
export type AskedOf = { name: string; on: string | null } | "own_client" | "own_matter";

export type BillingAsk =
  /** What a client or a matter owes, whether it's behind, and which invoices are open. */
  | { kind: "owed"; of: AskedOf }
  /** Across the firm: everything open, or only what's past due, told by client ("who owes us?") or by invoice. */
  | { kind: "owing"; pastDue: boolean; by: "client" | "invoice" }
  | { kind: "unbilled"; of: AskedOf | null }
  /** Money that came in. `period` null: from the start. */
  | { kind: "received"; of: AskedOf | null; period: AskedPeriod | null }
  | { kind: "last_payment"; of: AskedOf }
  | { kind: "invoice"; number: string }
  | { kind: "budget"; of: AskedOf }
  /** `of` null: every request that's open. */
  | { kind: "retainer"; of: AskedOf | null }
  | { kind: "approval" };

export const BILLING_ASK_MAX = 200;

const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "this month", "last quarter", "today": its days, up to today. Null for anything else. */
export function askedPeriod(words: string, today: string): AskedPeriod | null {
  const [y, m, d] = today.split("-").map(Number) as [number, number, number];
  if (words === "today") return { from: today, to: today, label: "today" };
  if (words === "yesterday") {
    const day = iso(y, m - 1, d - 1);
    return { from: day, to: day, label: "yesterday" };
  }
  const said = /^(?:so far )?(this|last) (month|quarter|year)(?: so far)?$/.exec(words) ?? (/^(?:year to date|ytd)$/.test(words) ? ["", "this", "year"] : null);
  if (!said) return null;
  const last = said[1] === "last";
  const to = (end: string) => (last ? end : today);
  if (said[2] === "year") return { from: iso(last ? y - 1 : y, 0, 1), to: to(iso(y, 0, 0)), label: last ? `in ${y - 1}` : `so far in ${y}` };
  if (said[2] === "month") {
    const from = iso(y, m - 1 - (last ? 1 : 0), 1);
    const name = `${MONTHS[Number(from.slice(5, 7)) - 1]} ${from.slice(0, 4)}`;
    return { from, to: to(iso(y, m - 1, 0)), label: last ? `in ${name}` : `so far in ${name}` };
  }
  const quarter = Math.floor((m - 1) / 3) - (last ? 1 : 0);
  const from = iso(y, quarter * 3, 1);
  const name = `the ${["first", "second", "third", "fourth"][Math.floor((Number(from.slice(5, 7)) - 1) / 3)]} quarter of ${from.slice(0, 4)}`;
  return { from, to: to(iso(y, quarter * 3 + 3, 0)), label: last ? `in ${name}` : `so far in ${name}` };
}

/* ───────────────────────────── the words ───────────────────────────── */

/** A name, or what stands for one. It never runs past the words around it. */
const X = "(?<x>\\S+(?: \\S+){0,7}?)";
/** "on the lease matter", beside a client. */
const ON = "(?: (?:on|for|in) (?<on>\\S+(?: \\S+){0,7}?))?";
const FIRM = "(?:us|the firm|our firm)";
const LATE = "(?:past due|past-due|overdue|late|behind)";
const OPEN = "(?:open|unpaid|outstanding|not paid|still unpaid|still open)";
const BILLS = "(?:invoices|bills)";
const DRAFTS = "(?:draft invoices|invoices|bills)";
const NOT_BILLED = "(?:unbilled|not billed|not been billed|not yet billed|not yet been billed|still unbilled|waiting to be billed)";
const STILL = "(?: (?:still|currently))?";
const ALL = "(?: in total| altogether| in all)?";
const NOW = "(?: (?:right now|now|today|currently|at the moment|as of today|at this point|still|so far|yet))?";
const WORK = "(?:time|work|hours|time and expenses|expenses and time|fees)";
const PERIOD = "(?<period>(?:so far )?(?:this|last) (?:month|quarter|year)(?: so far)?|today|yesterday|year to date|ytd)";
/** An invoice's own number, with the firm's letters: "2026-0001" is a matter's. */
const NUMBER = "(?<number>[a-z0-9]{1,6}-\\d{4}-\\d{2,7})";
const BALANCE = "(?:(?:current|outstanding|open|unpaid|total) )?(?:balance|balance due|amount due|amount owed)";
const THEIR = "(?:their|its|his|her|the)";

type Kind = BillingAsk["kind"];
/**
 * Every one says it's about the firm's billing: an invoice, a bill, unbilled work, a retainer, a budget, a balance, what
 * someone owes, or money paid to "us". "What's overdue?" may be about tasks, and "Has Bellhaven paid?" about a claim.
 */
const READS: readonly [Kind | "past_due", readonly string[]][] = [
  ["invoice", [
    `(?:has|was|is) (?:invoice )?${NUMBER}(?: been)? (?:paid|sent|open|settled|${LATE}|outstanding|void)(?: in full)?(?: yet)?`,
    `what is (?:the )?(?:status|balance) (?:of|on) (?:invoice )?${NUMBER}`,
    `(?:how much|what) is (?:still )?(?:due|left|owed|open|outstanding|unpaid)(?: to pay)? on (?:invoice )?${NUMBER}`,
    `when is (?:invoice )?${NUMBER} due`,
    `when was (?:invoice )?${NUMBER} (?:paid|sent|issued)`,
    `(?:status of )?(?:invoice )?${NUMBER}(?: status)?`,
  ]],
  ["approval", [
    `(?:what|which) ${DRAFTS} are (?:waiting for|waiting on|awaiting) (?:me|my approval|approval)`,
    `(?:what|which) ${DRAFTS} (?:need|await) (?:my )?approval`,
    `(?:what|which) ${DRAFTS} do i (?:have|need) to approve`,
    `(?:do i have|are there) (?:any )?${DRAFTS} (?:to approve|waiting for my approval|waiting for approval)`,
    `${DRAFTS} (?:waiting for|awaiting) (?:my )?approval`,
  ]],
  ["retainer", [
    `(?:has|did) ${X} (?:paid|pay) (?:${THEIR} )?retainer${ON}${NOW}`,
    `(?:is|has) ${X}'s retainer (?:been )?paid${NOW}`,
    `(?:is|has) the retainer (?:for|on|from) ${X} (?:been )?paid${NOW}`,
    `(?:what|which) retainers? (?:requests )?(?:are|is) (?:${OPEN}|waiting|${LATE})${NOW}`,
    `(?:what|which) (?:${OPEN}|${LATE}) retainers?(?: requests?)? (?:are there|do we have)`,
    `(?:list )?(?:${OPEN}|${LATE}) retainers?(?: requests)?`,
  ]],
  ["budget", [
    `how much (?:of )?(?:the )?(?:fee )?budget (?:is|do we have) left (?:on|for|in) ${X}${NOW}`,
    `how much of ${X}'s (?:fee )?budget (?:is|do we have) left${NOW}`,
    `(?:how much|what) is left (?:of|in) ${X}'s (?:fee )?budget${NOW}`,
    `(?:how much|what) is left (?:of|in) the (?:fee )?budget (?:on|for|of) ${X}${NOW}`,
    `what is (?:the )?(?:fee )?budget (?:on|for|of) ${X}`,
    `what is ${X}'s (?:fee )?budget`,
    `is ${X}${STILL} (?:over|under|within|on) (?:the |its )?(?:fee )?budget${NOW}`,
  ]],
  ["unbilled", [
    `how much unbilled ${WORK} (?:is there|do we have|have we got|is)(?: (?:on|for) ${X})?${NOW}`,
    `how much ${WORK} (?:is|has) ${NOT_BILLED}(?: (?:on|for) ${X})?${NOW}`,
    `how much is ${NOT_BILLED}(?: (?:on|for) ${X})?${NOW}`,
    `how much (?:have we|has the firm) not (?:yet )?billed(?: (?:on|for) ${X})?${NOW}`,
    `(?:what|which) (?:${WORK} )?(?:is|has) ${NOT_BILLED}(?: (?:on|for) ${X})?${NOW}`,
    `what is (?:the |our )?unbilled (?:${WORK}|total|balance)(?: (?:on|for) ${X})?${NOW}`,
    `(?:what is )?${X}'s unbilled (?:${WORK}|total|balance)${NOW}`,
    `unbilled ${WORK}(?: (?:on|for) ${X})?${NOW}`,
    `(?:is there|do we have) (?:any )?unbilled ${WORK}(?: (?:on|for) ${X})?${NOW}`,
  ]],
  ["last_payment", [
    `when did ${X} last pay (?:us|the firm|(?:an|${THEIR}) (?:invoice|bill|invoices|bills))`,
    `when was ${X}'s (?:last|latest|most recent) payment to (?:us|the firm)`,
    `when was the (?:last|latest|most recent) payment (?:from|by) ${X} to (?:us|the firm)`,
  ]],
  ["received", [
    `(?:how much (?:money )?|what )(?:did we|have we|has the firm|did the firm) (?:collect|collected|bring in|brought in|take in|taken in)(?: from ${X})?(?: (?:in total|${PERIOD}))?`,
    `how much (?:did we|have we|has the firm|did the firm) (?:been paid|get paid)(?: by ${X})?(?: (?:in total|${PERIOD}))?`,
    `how much (?:has|did) ${X} (?:paid|pay) (?:us|the firm)(?: (?:in total|so far|to date|${PERIOD}))?`,
    `(?:has|did) ${X} (?:paid|pay) (?:us|the firm)(?: anything)? ${PERIOD}`,
  ]],
  ["past_due", [
    `(?:what|which) ${BILLS} are ${LATE}${NOW}`,
    `(?:who|which clients) (?:is|are) ${LATE} on (?:their|our) (?:${BILLS}|payments to us)${NOW}`,
    `how much (?:money )?is ${LATE} on our ${BILLS}${NOW}`,
    `(?:list |what are )?(?:all )?(?:the |our )?${LATE} ${BILLS}`,
    `(?:are there|do we have) (?:any )?${LATE} ${BILLS}${NOW}`,
  ]],
  ["owing", [
    `(?:what|which) ${BILLS} are ${OPEN}${NOW}`,
    `who (?:still |currently )?owes ${FIRM}(?: (?:money|the most|the most money|anything))?${NOW}`,
    `which clients (?:still |currently )?owe ${FIRM}(?: (?:money|the most|the most money|anything))?${NOW}`,
    `(?:who|which clients) (?:has|have) not paid (?:${FIRM}|(?:their|our) ${BILLS})${NOW}`,
    `(?:how much (?:money )?|what )(?:are we|is the firm)${STILL} owed${ALL}${NOW}`,
    `(?:how much (?:money )?|what )is (?:still )?owed to (?:us|the firm)${ALL}${NOW}`,
    `how much do (?:our|the) clients${STILL} owe(?: ${FIRM})?${ALL}${NOW}`,
    `how much is ${OPEN} on our ${BILLS}${NOW}`,
    `(?:list |what are )?(?:all )?(?:the |our )?${OPEN} ${BILLS}`,
  ]],
  ["owed", [
    `(?:how much (?:money )?|what )(?:does|do) ${X}${STILL} owe(?: ${FIRM})?${ON}${ALL}${NOW}`,
    `(?:how much (?:money )?|what )${X}${STILL} owes?(?: ${FIRM})?${ON}${ALL}${NOW}`,
    `(?:does|do) ${X}${STILL} owe ${FIRM}(?: anything| any money| money)?${ON}${NOW}`,
    `what is ${X}'s ${BALANCE}${NOW}`,
    `what is the ${BALANCE} (?:for|of|on|with|from) ${X}${NOW}`,
    `how much is (?:still )?(?:due|owed|outstanding|unpaid) to (?:us|the firm) (?:from|by) ${X}${NOW}`,
    `is ${X}${STILL} (?:paid up|up to date|current|${LATE}) (?:on (?:${THEIR} )?(?:bills?|invoices?)|with us)${NOW}`,
    `(?:has|did) ${X} (?:paid|pay) (?:us|the firm|(?:${THEIR} |all (?:${THEIR} )?)?(?:bills?|invoices?))(?: in full)?${NOW}`,
    `(?:list |what are |which are )?(?:all )?(?:of )?${X}'s (?:${OPEN}|${LATE}) ${BILLS}`,
    `(?:what|which) (?:${OPEN}|${LATE}) ${BILLS} (?:does|do) ${X} have`,
    `(?:what|which) ${BILLS} (?:are|is) (?:${OPEN}|${LATE}) (?:for|on|from|with) ${X}`,
    `(?:list )?(?:${OPEN}|${LATE}) ${BILLS} (?:for|on|from|with) ${X}`,
  ]],
];
const PATTERNS = READS.map(([kind, all]) => [kind, all.map((p) => new RegExp(`^(?:${p})$`, "u"))] as const);

const SHORT: readonly [RegExp, string][] = [
  [/\b(what|who|which|how|when|that|there|it)'s\b/g, "$1 is"],
  [/\b(has|have|is|are|was|did|does|do)n't\b/g, "$1 not"],
  [/\b(we|they|you|i)'ve\b/g, "$1 have"],
  [/\b(?:amount|money) (?:that is )?owed to us\b/g, "amount owed"],
];
/** What a question opens and closes with, and that asks nothing. */
const OPENS = /^(?:(?:hi|hey|hello|ok|okay|so|and|also|please|spector|quick question|(?:can|could|would) you (?:please )?(?:tell|show|give) me|(?:please )?(?:tell|show|give) me|do (?:you|we) know|let me know|check|i (?:want|need|would like) to (?:know|see))[,:]?\s+)+/;
const CLOSES = /(?:,?\s+(?:please|thanks|thank you|spector))+$/;

/** The chat's own. "They" isn't here: in a dispute it's as often the other side. */
const OWN: ReadonlyMap<string, AskedOf> = new Map([
  ...["the client", "this client", "our client", "my client", "that client"].map((w) => [w, "own_client"] as const),
  ...["the matter", "this matter", "the case", "this case", "that matter", "that case"].map((w) => [w, "own_matter"] as const),
]);
/** "On their invoices" is about no matter. */
const THEIR_BILLS = /^(?:their|its|his|her|the|our) (?:open |unpaid )?(?:invoices?|bills?|account|fees)$/;
/** A question's own words, taken for the start or the end of a name: "how much do we owe", "does Bellhaven not owe". */
const NOT_IN_A_NAME = /^(?:do|does|did|is|are|has|have|was|will|would|should|could|can|must|if|when|that|not|never)\b|\b(?:not|never|really|actually|and|or|to|by|if|when|that)$/;
/** Nobody in particular. */
const NOT_A_NAME = /^(?:we|i|you|us|me|he|she|it|they|them|him|her|this|that|these|those|who|what|which|anyone|anybody|someone|somebody|everyone|everybody|nobody|no one|any client|every client|each client|clients?|our clients|the firm|our firm|and|or|not|no|all|there)$/;

function named(x: string | undefined, on: string | undefined): AskedOf | null {
  if (x === undefined) return null;
  if (on !== undefined && THEIR_BILLS.test(on)) on = undefined;
  if ([x, on].some((w) => w !== undefined && (NOT_A_NAME.test(w) || NOT_IN_A_NAME.test(w)))) return null;
  // "How much does the client owe on the lease matter?" is about the lease matter.
  const own = OWN.get(x);
  if (own) return on === undefined ? own : (OWN.get(on) ?? { name: on, on: null });
  return { name: x, on: on === undefined || OWN.has(on) ? null : on };
}

/** The words as they're matched: one case, straight quotes, short forms written out, and no greeting or full stop. */
export function askWords(text: string): string {
  let s = text.normalize("NFKC").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').toLowerCase().replace(/\s+/g, " ").trim();
  s = s.replace(/[\s?.!]+$/, "");
  for (const [short, long] of SHORT) s = s.replace(short, long);
  return s.replace(OPENS, "").replace(CLOSES, "").replace(/[\s?.!,]+$/, "");
}

/** What a question asks about billing, or null when it isn't one code knows all of. `today` is the firm's. */
export function billingAsk(text: string, today: string): BillingAsk | null {
  if (text.length > BILLING_ASK_MAX || /[\n;:"“”]/.test(text.trim())) return null;
  const s = askWords(text);
  if (s === "") return null;
  const by = /\b(?:who|clients)\b/.test(s) ? "client" : "invoice";
  for (const [kind, patterns] of PATTERNS) {
    for (const pattern of patterns) {
      const found = pattern.exec(s);
      if (!found) continue;
      const g = found.groups;
      const of = named(g?.x, g?.on);
      if (g?.x !== undefined && of === null) continue;
      const period = g?.period === undefined ? null : askedPeriod(g.period, today);
      switch (kind) {
        case "invoice":
          return { kind, number: g!.number!.toUpperCase() };
        case "approval":
          return { kind };
        case "past_due":
          return { kind: "owing", pastDue: true, by };
        case "owing":
          return { kind, pastDue: false, by };
        case "received":
          // Across the firm, "how much did we collect" is about this month, and the answer says so.
          return { kind, of, period: period ?? (of === null ? askedPeriod("this month", today) : null) };
        case "unbilled":
        case "retainer":
          return { kind, of };
        default:
          if (of === null) continue;
          return { kind, of };
      }
    }
  }
  return null;
}
