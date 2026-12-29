import type { PassageLink } from "../docs/passages";
import { formatMoney, type LineKind } from "./money";
import { lineWords } from "./prebill";

/*
 * A draft beside what the signed agreement says in words (M5, Slice 6b). A model finds the terms and copies them; what
 * they come to, and whether the draft follows them, is worked out here from those copies. A term this can't work out
 * is one to read, with the lines it may bear on, and never a fault. Its fee table is compared in prebill.ts.
 */

export const TERM_KINDS = ["rate", "cap", "flat_fee", "expense_limit", "not_billed", "consent", "increment", "frequency"] as const;
export type TermKind = (typeof TERM_KINDS)[number];

/** A term found in an agreement: every word of it is the agreement's own, already found where it's said to be. */
export interface FoundTerm {
  kind: TermKind;
  agreementId: string;
  /** The clause it's in. */
  from: PassageLink;
  /** The clause's words that say it. */
  words: string;
  /** The figure, whole: "$450 per hour", "six (6) minutes", "monthly". Empty when it has none. */
  value: string;
  /** Whose rate it is, as the agreement says it: a name or a role. Empty when it's everyone's, or isn't a rate. Null when it's somebody's and the copy doesn't say whose. */
  who: string | null;
  /** A rate for all of someone's time, a cap on all the matter's fees, a flat fee for all its work, a limit on any expense by itself. */
  whole: boolean;
  /** The draft's lines it may bear on, counted from 1. */
  lines: readonly number[];
}

export interface TermsLine {
  kind: LineKind;
  entryDate: string | null;
  timekeeperId: string | null;
  timekeeperName: string | null;
  /** What they are at the firm: "attorney", "paralegal". Null when they've left. */
  timekeeperRole: string | null;
  description: string;
  minutes: number | null;
  rateCents: number;
  amountCents: number;
  noCharge: boolean;
}

export interface TermsDraft {
  /** Billing's today, on the firm's clock. */
  today: string;
  /** The invoice's own increment, in minutes. */
  increment: number;
  lines: readonly TermsLine[];
  /** Fees on the matter's invoices, this draft included: never more than they come to. */
  feesCents: number;
  /** Flat fees on them, this draft included. */
  flatCents: number;
  /** The signed agreements that were read, the newest first. */
  agreements: readonly { id: string; title: string; onMatter: boolean }[];
}

export interface AgreedTerm {
  kind: TermKind;
  agreementId: string;
  from: PassageLink;
  words: string;
  lines: number[];
  /** In code's words: what the draft has, and what was agreed. */
  text: string;
}

export type TermsCheck =
  | {
      status: "compared";
      /** The draft isn't what was agreed. */
      differ: AgreedTerm[];
      /** For a person to read: code can't tell. */
      read: AgreedTerm[];
      agree: AgreedTerm[];
      /** Terms found that bear on nothing in this draft. */
      other: number;
      /** What the model gave that isn't in the agreement as it said, and was left out. */
      dropped: number;
    }
  /** The agreement has no term on what may be billed. */
  | { status: "none" }
  /** It was said to have some, and none of them is in it as said. */
  | { status: "unbacked" }
  /** No signed agreement has text to read. */
  | { status: "empty" }
  | { status: "too_long" }
  | { status: "refused" };

/** An agreement the check read, or left out for its length. */
export interface TermsSource {
  id: string;
  title: string;
}

/** What the check answers: how the draft compares, and with which agreements. */
export interface TermsAnswer {
  check: TermsCheck;
  read: TermsSource[];
  left: TermsSource[];
}

const MONEY = /^(?:US|USD\s?)?\$\s?(\d{1,3}(?:,\d{3})+|\d+)(\.\d{2})?(?:\s*(?:USD|(?:U\.?S\.?\s+)?dollars))?(?:\s*(?:per|an?|each|every|\/)\s*(\p{L}+)|\s+(hourly))?$/iu;

/** "Four hundred fifty dollars ($450) per hour", from its words or from the bracket: the figure, and what comes after it. */
const WRITTEN = /^(?:[\p{L}\s-]+\s(?:and\s+\d{1,2}\/100\s+)?dollars?\s*)?\(\s*(\$[^()]*)\)?/iu;

/** An amount of money and what it's charged by, when that's all the words say. A range, "$2 million" and "CA$" aren't. */
export function moneyIn(value: string): { cents: number; every: string | null } | null {
  const m = MONEY.exec(value.trim().replace(/[.,;]$/, "").replace(WRITTEN, "$1").replace(/^(\$[\d,.]+)\)/, "$1"));
  if (!m) return null;
  const cents = Number(m[1]!.replaceAll(",", "")) * 100 + Number((m[2] ?? ".00").slice(1));
  return Number.isSafeInteger(cents) ? { cents, every: m[4] ? "hour" : (m[3]?.toLowerCase().replace(/^hr$/, "hour") ?? null) } : null;
}

const STEPS: readonly [RegExp, number][] = [
  [/\b(?:one[- ]tenths?|tenths?|1\/10(?:th)?|0?\.10?)\b.*\bhours?\b/i, 6],
  [/\b(?:one[- ]quarters?|quarters?|1\/4|0?\.25)\b.*\bhours?\b/i, 15],
  [/\b(?:one[- ]half|half|1\/2|0?\.50?)\b.*\bhours?\b/i, 30],
  [/\b(?:six|6)\b.*\bminutes?\b/i, 6],
  [/\b(?:ten|10)\b.*\bminutes?\b/i, 10],
  [/\b(?:fifteen|15)\b.*\bminutes?\b/i, 15],
  [/\b(?:thirty|30)\b.*\bminutes?\b/i, 30],
];
/** The minutes in a billing increment as an agreement writes it: "six (6) minutes", "one-tenth of an hour". Null when it says two, or none this knows. */
export function incrementIn(words: string): number | null {
  const said = new Set(STEPS.flatMap(([says, minutes]) => (says.test(words.replace(/(^|[^\d])(\.\d)/g, "$10$2")) ? [minutes] : [])));
  return said.size === 1 ? [...said][0]! : null;
}

const LIST = new Intl.ListFormat("en-US", { type: "conjunction" });
const DAY = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const day = (d: string) => DAY.format(new Date(`${d}T00:00:00Z`));
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
const s = (lines: readonly number[]) => (lines.length === 1 ? "s" : "");

type Line = TermsLine & { n: number };
/** The lines at an agreed rate, and those at another, by what they bill. */
interface Beside {
  off: Map<number, { lines: Line[]; agreed: number[] }>;
  at: Line[];
}

const ROLES: readonly [RegExp, readonly string[]][] = [
  [/^paralegals?$/i, ["paralegal"]],
  [/^(?:attorneys?|lawyers?)$/i, ["owner", "attorney"]],
];
/** Words around a role that say no more than the role does. */
const AROUND = /\b(?:the|our|all|each|any|every|firm(?:['’]?s)?|for|of|its|time|rates?|work)\b|[^\p{L}\s]/giu;
const A_ROLE = /\b(?:paralegals?|attorneys?|lawyers?|associates?|partners?|principals?|counsel|assistants?|clerks?|staff|members?)\b/i;

const EVERYONE = /^(?:everyone|timekeepers?)?$/i;

const TITLES = new Set(["mr", "mrs", "ms", "mx", "miss", "dr", "attorney", "lawyer", "paralegal", "partner", "associate", "counsel", "esq", "esquire"]);
const SUFFIXES = new Set(["jr", "sr", "ii", "iii", "iv"]);
/** A name's words in order, without a title, and the "Jr." after it. */
function nameOf(text: string): { words: string[]; suffix: string | null } {
  const all = (text.toLowerCase().normalize("NFKC").replace(/['’]s\b/gu, "").match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => !TITLES.has(w));
  return { words: all.filter((w) => !SUFFIXES.has(w)), suffix: all.find((w) => SUFFIXES.has(w)) ?? null };
}
/** One is the other's initial, or they're the same. */
const fits = (a: string, b: string) => a === b || (a.length === 1 && b.startsWith(a)) || (b.length === 1 && a.startsWith(b));

/**
 * Whether the agreement's words are this person's name: all of it, or their last name with nothing before it but a title
 * ("Ms. Okafor"), an initial ("D. Okafor") or their own first name. "Ben Okafor" is someone else.
 */
function isNamed(who: string, name: string): boolean {
  const [said, own] = [nameOf(who), nameOf(name)];
  if (!said.words.length || !own.words.length || (said.suffix && own.suffix && said.suffix !== own.suffix)) return false;
  if (own.words.length > 1 && own.words.every((w) => said.words.includes(w))) return true;
  const first = own.words.slice(0, -1);
  return said.words.at(-1) === own.words.at(-1) && said.words.slice(0, -1).every((w) => first.some((f) => fits(w, f)));
}

/**
 * The time lines a rate is for, and how closely it's theirs: 0 the person's own, by name; 1 what they are; 2 everyone's.
 * "unclear" when this can't tell whose it is: two people with that name, or "senior associates", which the firm has no
 * word for. "someone_else" when it names a person who isn't on the draft.
 */
type Reach = { lines: Line[]; rank: 0 | 1 | 2 } | "unclear" | "someone_else";
function reachOf(t: FoundTerm, time: readonly Line[]): Reach {
  if (t.who === null) return "unclear";
  // The role may be in the clause and not in the words copied from it.
  if (!t.who.trim()) return A_ROLE.test(t.words) || A_ROLE.test(t.from.text) ? "unclear" : { lines: [...time], rank: 2 };
  const who = t.who;
  const people = new Map(time.flatMap((l) => (l.timekeeperId && l.timekeeperName ? [[l.timekeeperId, l.timekeeperName] as const] : [])));
  const named = [...people].filter(([, name]) => isNamed(who, name));
  if (named.length) return named.length === 1 ? { lines: time.filter((l) => l.timekeeperId === named[0]![0]), rank: 0 } : "unclear";
  const plain = who.replace(AROUND, " ").trim();
  if (EVERYONE.test(plain)) return { lines: [...time], rank: 2 };
  const role = ROLES.find(([says]) => says.test(plain));
  if (role) return { lines: time.filter((l) => l.timekeeperRole && role[1].includes(l.timekeeperRole)), rank: 1 };
  return A_ROLE.test(who) ? "unclear" : "someone_else";
}

/** A limit on one kind of expense says nothing about the others. */
const ONE_KIND = /\b(?:travel(?:ing)?|mileage|meals?|lodging|hotels?|airfare|flights?|experts?|consultants?|cop(?:y|ies|ying)|print(?:ing)?|couriers?|postage|filing|transcripts?|reporters?|research|vendors?)\b/i;

/** What the draft is beside each term, from the agreement's own words. `dropped` is what was left out before this. */
export function compareTerms(found: readonly FoundTerm[], draft: TermsDraft, dropped = 0): TermsCheck {
  if (!found.length) return { status: dropped ? "unbacked" : "none" };
  const [differ, read, agree]: [AgreedTerm[], AgreedTerm[], AgreedTerm[]] = [[], [], []];
  let other = 0;
  const all: Line[] = draft.lines.map((l, i) => ({ ...l, n: i + 1 }));
  // What the client pays for: work at no charge is at nobody's rate.
  const charged = all.filter((l) => !l.noCharge && l.kind !== "adjustment");
  const time = charged.filter((l) => l.kind === "time");
  const flat = charged.filter((l) => l.kind === "flat_fee");
  const onMatter = new Map(draft.agreements.map((a) => [a.id, a.onMatter]));
  const order = new Map(draft.agreements.map((a, i) => [a.id, i]));
  const add = (to: AgreedTerm[], t: FoundTerm, lines: readonly number[], text: string) => {
    const same = to.some((x) => x.kind === t.kind && x.text === text && x.agreementId === t.agreementId && x.from.index === t.from.index);
    if (!same) to.push({ kind: t.kind, agreementId: t.agreementId, from: t.from, words: t.words, lines: [...lines], text });
  };
  /** The lines the model gave it, among those it could bear on. */
  const given = (t: FoundTerm, among: readonly Line[]) => among.filter((l) => t.lines.includes(l.n)).map((l) => l.n);
  const byNewest = [...found].sort((a, b) => (order.get(a.agreementId) ?? 99) - (order.get(b.agreementId) ?? 99) || a.from.index - b.from.index);

  /*
   * Rates. A newer agreement's come before an older's, and in one a person's own before their role's, and that before
   * everyone's. A line at another rate isn't what was agreed, unless a rate this can't settle may be the line's: then
   * it's one to compare, with that rate's clause.
   */
  const rates = byNewest
    .filter((t) => t.kind === "rate")
    .map((t) => {
      const money = moneyIn(t.value);
      const cents = money && (money.every === "hour" || (money.every === null && /\bhour(?:s|ly)?\b/i.test(t.words))) ? money.cents : null;
      const reach = reachOf(t, time);
      return { t, cents, reach, whose: cents !== null && t.whole && typeof reach === "object" ? reach : null, age: order.get(t.agreementId) ?? 99 };
    });
  type Rate = (typeof rates)[number];
  const beside = new Map<Rate, Beside>();
  /** Lines that may be at this rate, by what they bill and what was agreed otherwise. */
  const maybe = new Map<Rate, Map<string, { lines: Line[]; agreed: number[]; newer: boolean }>>();
  /** Whether a rate that can't be compared may be this line's: one for some of the work, in words, or for a role the firm has no word for. */
  const couldBe = (r: Rate, l: Line, rank: 0 | 1 | 2) => {
    if (r.whose || (r.cents !== null && r.cents !== l.rateCents)) return false;
    if (typeof r.reach === "object" && r.reach.lines.includes(l)) return true;
    // A person's own rate, by name, comes before another for all of somebody's time.
    return !(r.t.whole && rank === 0) && (r.reach === "unclear" || r.t.lines.includes(l.n));
  };
  for (const l of time) {
    const its = rates.filter((r) => r.whose?.lines.includes(l));
    const first = its.toSorted((a, b) => a.age - b.age || a.whose!.rank - b.whose!.rank)[0];
    if (!first) continue;
    const theirs = its.filter((r) => r.age === first.age && r.whose!.rank === first.whose!.rank);
    const alike = theirs.find((r) => r.cents === l.rateCents);
    if (!alike) {
      const { rank } = first.whose!;
      const close = rates.filter((r) => r.age === first.age && couldBe(r, l, rank));
      // An older agreement's rate for this person by name, when the newer has only their role's or everyone's.
      const kept = rank > 0 ? its.find((r) => r.age > first.age && r.whose!.rank === 0 && r.cents === l.rateCents) : undefined;
      const may = close.find((r) => r.cents !== null) ?? kept ?? close[0];
      if (may) {
        const agreed = [...new Set(theirs.map((r) => r.cents!))].sort((a, b) => a - b);
        const all = maybe.get(may) ?? new Map<string, { lines: Line[]; agreed: number[]; newer: boolean }>();
        maybe.set(may, all);
        const key = `${l.rateCents}/${agreed.join()}`;
        all.set(key, { lines: [...(all.get(key)?.lines ?? []), l], agreed, newer: may === kept });
        continue;
      }
    }
    const kept = beside.get(alike ?? first) ?? ({ off: new Map(), at: [] } as Beside);
    beside.set(alike ?? first, kept);
    if (alike) kept.at.push(l);
    else kept.off.set(l.rateCents, { lines: [...(kept.off.get(l.rateCents)?.lines ?? []), l], agreed: theirs.map((r) => r.cents!) });
  }
  /** "Lines 1 and 3 bill Dana Okafor at $650.00 an hour." */
  const billing = (lines: readonly Line[]) => `${lineWords(lines.map((l) => l.n))} bill${s(lines.map((l) => l.n))} ${LIST.format([...new Set(lines.map((l) => l.timekeeperName ?? "a timekeeper"))])} at ${formatMoney(lines[0]!.rateCents)} an hour.`;
  for (const r of rates) {
    const may = [...(maybe.get(r)?.values() ?? [])];
    for (const { lines, agreed, newer } of may) {
      add(read, r.t, lines.map((l) => l.n), `${billing(lines)} The ${newer ? "newer " : ""}agreement has ${LIST.format(agreed.map(formatMoney))}, but this may be the rate for ${lines.length === 1 ? "it" : "them"}.`);
    }
    const got = beside.get(r);
    if (!got) {
      const told = new Set(may.flatMap((m) => m.lines.map((l) => l.n)));
      const lines = r.whose ? [] : given(r.t, time).filter((n) => !told.has(n));
      if (lines.length) add(read, r.t, lines, `Compare the rate on ${lineWords(lines).toLowerCase()} with this one.`);
      else if (!may.length) other++;
      continue;
    }
    for (const off of got.off.values()) {
      const agreed = [...new Set(off.agreed)].sort((a, b) => a - b).map(formatMoney);
      add(differ, r.t, off.lines.map((l) => l.n), `${billing(off.lines)} The agreement has ${LIST.format(agreed)}.`);
    }
    if (got.at.length) {
      const lines = got.at.map((l) => l.n);
      add(agree, r.t, lines, `${lineWords(lines)} bill${s(lines)} the agreed ${formatMoney(r.cents!)} an hour.`);
    }
  }

  // Which agreement each other kind was compared with: an older one's is no longer what was agreed.
  const seen = new Map<TermKind, string>();
  for (const t of byNewest.filter((x) => x.kind !== "rate")) {
    if (seen.has(t.kind) && seen.get(t.kind) !== t.agreementId) {
      other++;
      continue;
    }
    const money = moneyIn(t.value);
    const plain = money && money.every === null ? money.cents : null;
    // A client's own agreement covers its other matters too, so what it comes to can't be held against this one.
    const comparable = plain !== null && t.whole && onMatter.get(t.agreementId) === true && !seen.has(t.kind);

    if (t.kind === "cap") {
      if (!time.length && !flat.length) other++;
      else if (comparable && !/\b(?:expenses?|costs?|disbursements?)\b/i.test(t.words)) {
        seen.set(t.kind, t.agreementId);
        const fees = `Fees on this matter's invoices come to ${formatMoney(draft.feesCents)} with this draft`;
        if (draft.feesCents > plain!) add(differ, t, [], `${fees}. The agreement caps them at ${formatMoney(plain!)}.`);
        else add(agree, t, [], `${fees}, within the agreed cap of ${formatMoney(plain!)}.`);
      } else add(read, t, given(t, [...time, ...flat]), "The agreement has a cap this can't compare. Read it beside the draft.");
      continue;
    }
    if (t.kind === "flat_fee") {
      const hours = given(t, time);
      if (flat.length && comparable) {
        seen.set(t.kind, t.agreementId);
        const lines = flat.map((l) => l.n);
        // After a discount, all the fees may come to less than its flat fees did before it.
        const billed = Math.min(draft.flatCents, draft.feesCents);
        const fees = `Flat fees on this matter come to ${formatMoney(billed)} with this draft`;
        if (billed > plain!) add(differ, t, lines, `${fees}. The agreement has ${formatMoney(plain!)}.`);
        else add(agree, t, lines, `${fees}, within the agreed ${formatMoney(plain!)}.`);
      } else if (flat.length) add(read, t, given(t, flat), "The agreement has a flat fee this can't compare. Read it beside the draft.");
      if (hours.length) add(read, t, hours, `${lineWords(hours)} bill${s(hours)} by the hour. Check that the agreed flat fee doesn't cover ${hours.length === 1 ? "it" : "them"}.`);
      if (!flat.length && !hours.length) other++;
      continue;
    }
    if (t.kind === "expense_limit") {
      const expenses = charged.filter((l) => l.kind === "expense");
      if (!expenses.length) other++;
      else if (plain !== null && t.whole && !seen.has(t.kind) && !ONE_KIND.test(t.words)) {
        seen.set(t.kind, t.agreementId);
        const over = expenses.filter((l) => l.amountCents > plain);
        if (over.length) add(differ, t, over.map((l) => l.n), `${lineWords(over.map((l) => l.n))} ${over.length === 1 ? "is an expense" : "are expenses"} of ${LIST.format(over.map((l) => formatMoney(l.amountCents)))}. The agreement's limit for one is ${formatMoney(plain)}.`);
        else add(agree, t, expenses.map((l) => l.n), `No expense here is over the agreed ${formatMoney(plain)}.`);
      } else add(read, t, given(t, expenses), "The agreement limits expenses in a way this can't compare. Read it beside the draft.");
      continue;
    }
    if (t.kind === "not_billed" || t.kind === "consent") {
      const lines = given(t, charged);
      if (!lines.length) other++;
      else if (t.kind === "not_billed") add(read, t, lines, `${lineWords(lines)} may be work the agreement says isn't billed.`);
      else add(read, t, lines, `${lineWords(lines)} may need the client's yes first.`);
      continue;
    }
    if (t.kind === "increment") {
      const step = incrementIn(t.value || t.words);
      if (!time.length || seen.has(t.kind)) other++;
      else if (step === null) add(read, t, [], `This draft bills time in steps of ${draft.increment} minutes. Compare that with the agreement.`);
      else {
        seen.set(t.kind, t.agreementId);
        if (step === draft.increment) add(agree, t, [], `Time is billed in the agreed steps of ${step} minutes.`);
        else add(differ, t, [], `This draft bills time in steps of ${draft.increment} minutes. The agreement has ${step}.`);
      }
      continue;
    }
    // How often to bill: twice as long as agreed is worth a look, and is nobody's fault here.
    const every = /\bmonth(?:ly)?\b/i.test(t.value) ? 31 : /\bquarter(?:ly)?\b/i.test(t.value) ? 92 : null;
    const late = every && !/\d|\b(?:two|three|six|other|bi)/i.test(t.value) ? charged.filter((l) => l.entryDate && daysBetween(l.entryDate, draft.today) > every * 2) : [];
    if (!late.length) other++;
    else {
      const oldest = late.map((l) => l.entryDate!).sort()[0]!;
      add(read, t, late.map((l) => l.n), `The oldest work here is from ${day(oldest)}. The agreement has a bill every ${every === 31 ? "month" : "quarter"}.`);
    }
  }
  const byLine = (a: AgreedTerm, b: AgreedTerm) => (a.lines[0] ?? 0) - (b.lines[0] ?? 0);
  return { status: "compared", differ: differ.sort(byLine), read: read.sort(byLine), agree, other, dropped };
}
