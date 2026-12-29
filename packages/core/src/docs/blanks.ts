import type { RecordLink } from "../ai-records";
import type { DocJSON } from "./build";
import { FOOTNOTE, footnoteText } from "./footnotes";
import { marked, sizeOf, standsFor, suggested, textBlocks } from "./lines";
import { MERGE_FIELD, MERGE_FIELDS, mergeFieldLabel, mergeFieldText } from "./merge-fields";
import { numberDocument } from "./numbering";
import { passagesOf } from "./passages";
import { inlineText } from "./text";
import { NEEDED } from "./write";

/*
 * Smart fill (Slice 8): the blanks a document has left, and what the firm's records have for them. A blank is a merge
 * field nothing filled, "[NEEDED: ...]", a placeholder in brackets ("[Date]", "[INSERT ADDRESS]") or a line to write on
 * ("$______"). One for somebody to sign, initial or date by hand is theirs, and is never filled. Agreements' blanks are
 * filled by the same rule (packages/brain/src/features/blanks.ts), and found here too: a variable with no value is one,
 * and a signer's field never is (agreements/blanks.ts).
 */

/** An agreement's own, each carrying what it reads as (agreements/readable.ts): a variable reads as its name while it's empty. */
const VARIABLE = "agreementVariable";
const SIGNERS_FIELD = "agreementField";

export interface BlankPlace {
  /** Its paragraph's place among the document's text blocks, and where in it: a character is one position. */
  block: number;
  start: number;
  size: number;
  /** How it reads: "[Hourly rate]", "_____". */
  shows: string;
  /** The words on each side of it in its paragraph. */
  before: string;
  after: string;
  /** The heading it's under, with its number. */
  under?: string;
  /** In a table, what its row and its column are: "Partner, Hourly rate". */
  row?: string;
}

export interface DocBlank {
  /** What it asks for, in its own words: "Hourly rate". Empty for a line: only the words around it say. */
  asks: string;
  /** A merge field's key, or an agreement's variable's. */
  key?: string;
  /** An agreement's variable for the day it's signed, or the like: the firm fills it by hand, and nothing is looked up for it. */
  byHand?: true;
  /** Everywhere the same thing is asked for: one answer fills them all. */
  places: BlankPlace[];
}

export type BlankSkipped = "suggested" | "footnotes" | "quoted";
export interface DocBlanks {
  blanks: DocBlank[];
  /** How many are for whoever signs. */
  signing: number;
  /** Where there are blanks that weren't gone through. */
  skipped: BlankSkipped[];
}

/** About how many blanks one Smart fill takes to the records (a paragraph is never cut in two), and the most values shown for one. */
export const BLANKS_MAX = 60;
export const BLANK_VALUES_MAX = 4;
/** The most letters one value has. */
export const BLANK_VALUE_CHARS = 300;
/** Letters kept on each side of a blank. */
export const BLANK_AROUND = 90;

export interface BlankValue {
  text: string;
  /** Where it's kept; null when it's the firm's own, or today's date. */
  from: RecordLink | null;
  /** Other records that say the same. */
  also: RecordLink[];
  /** What to know before it's used: "Disputed". */
  look?: string;
}
export interface FilledBlank extends DocBlank {
  /** One is the answer. More, and the records don't agree: the person picks. None: nothing on file says. */
  values: BlankValue[];
}

export type DocFill =
  | { status: "filled"; blanks: FilledBlank[]; signing: number; skipped: BlankSkipped[]; /** Blanks past the most it goes through, and the text block to go on from. */ more: number; next?: number; /** Why the records weren't gone through for those with no value. */ unread?: string }
  /** No blank in it but those for whoever signs. */
  | { status: "no_blanks"; signing: number; skipped: BlankSkipped[] }
  | { status: "refused" };

const flat = (s: string) => s.replace(/\s+/g, " ").trim();

/* ───────────────────────────── what's for whoever signs ───────────────────────────── */

/** What's for whoever signs, by what a blank asks for or by the words right before a line. */
const SIGNS = /\b(?:signatures?|signatory|signer|signed|signing|signs?|executed|execution|initials?|initialed|notary|notari[sz]ed|sworn|witness(?:ed)?|attest(?:ed)?|seal|consents?|access code)\b/i;
/** A label on a line that's signed, whatever is beside it: "By:", "Signature ____". */
const SIGNED_LABEL = /^(?:by|its|x|\/?s\/|sign here|signature|signed(?: by)?|initials?|print(?:ed)? name|date signed|date of (?:signing|execution)|authorized (?:signature|signatory|representative)|witness|attest|notary(?: public)?)$/i;
/** And one that is where people sign, or by a line to write on. */
const SIGNER_LABEL = /^(?:name|title|dated?|print)$/i;
const ROLE =
  "landlord|tenant|lessor|lessee|owner|buyer|seller|purchaser|vendor|borrower|lender|debtor|creditor|guarantor|client|attorney|lawyer|counsel|company|corporation|firm|contractor|subcontractor|consultant|employee|employer|licensor|licensee|franchisor|franchisee|assignor|assignee|grantor|grantee|trustee|trustor|settlor|beneficiary|executor|plaintiff|defendant|petitioner|respondent|principal|agent|broker|partner|member|manager|director|officer|president|secretary|treasurer|shareholder|investor|husband|wife|spouse|parent|guardian|representative|party";
/** Whoever is to sign, and nothing else: "TENANT:", "For the Company:". */
const WHO = new RegExp(`^(?:for |on behalf of )?(?:the )?(?:authorized )?(?:co-?)?(?:${ROLE})(?:\\(s\\)|s)?(?: (?:\\d|one|two|[ab]))?$`, "i");
/** "this ____ day of ______, 20__": the day it's signed. */
const THE_DAY = /_\s*day\s+of\b|(?:_|\])\s*day\s+of\s+_/i;
const THIS = /\bthis\s*$/i;
/** A line that says when it's signed, and "signed on" anywhere right before a blank. */
const DATED = /^\W*(?:dated|executed|signed|given under|sworn)\b/i;
const SIGNED_ON = /\b(?:executed|signed|sworn|subscribed|acknowledged)\b[^.;:]{0,30}$/i;
/** A notary's words: every blank among them is the notary's. */
const NOTARY = /\b(?:before me|personally appeared|personally known to me|(?:subscribed|sworn)(?: and (?:subscribed|sworn))? (?:to|before)|acknowledged before|notary public|commission expires|witness my hand)\b/i;
/** Where people sign begins here, and goes on for as long as its lines are short. */
const SIGNING = /\b(?:in witness whereof|(?:agreed|accepted|acknowledged)(?: to)? (?:and|&) (?:agreed|accepted|acknowledged))\b|^\s*signatures?(?: page| block)?\s*$/i;

/** A signer's field typed out as it reads: "[Text, for Jordan Pike to fill in]". */
const SIGNERS_OWN = /, for \S.* to fill in$/;

const labelled = (words: string) => flat(words).replace(/^[\s,;.)]+/, "").replace(/\s*:$/, "");
const wordsIn = (s: string) => (s.match(/[\p{L}\p{N}]+/gu) ?? []).length;
/** A line with its blanks taken out. */
const without = (line: string) => flat(line.replace(/_{2,}/g, " ").replace(/\[[^\]]*\]/g, " "));
/** The label a line starts with, when it's one that's signed. */
const signedLine = (line: string) => SIGNED_LABEL.test(labelled(/^[^:_[]*/.exec(line)?.[0] ?? "")) && /[:_[]/.test(line);
const SHORT_LINE = 10;

/** For each paragraph, whether it's where people sign: from a line that's signed to the next one of any length. */
function signingAmong(paragraphs: readonly { text: string; heading: boolean; row: string; signed: boolean }[]): boolean[] {
  let here = false;
  return paragraphs.map(({ text, heading, row, signed }) => {
    const lines = text.split("\n");
    if (signed || SIGNING.test(text) || lines.some(signedLine) || (row ? SIGNED_LABEL.test(labelled(row)) : lines.some((l) => /^\s*_{8,}\s*$/.test(l)))) here = true;
    else if (heading || lines.some((l) => wordsIn(without(l)) > SHORT_LINE)) here = false;
    return here;
  });
}

/** A blank and its line, as the rules below read it: merge fields by their names, and what's before it with other blanks as lines. */
interface Beside {
  asks: string;
  /** A merge field, or words in brackets: it says what it asks for. */
  named: boolean;
  before: string;
  after: string;
  /** Its paragraph is where people sign. */
  signing: boolean;
  /** What its row in a table is, when nothing else is in the cell. */
  row: string;
}

/** Whether it's for somebody to sign, initial, date or write by hand. A line is, unless what's by it says otherwise. */
function isSigners({ asks, named, before, after, signing, row }: Beside): boolean {
  if (named && (SIGNS.test(asks) || SIGNERS_OWN.test(asks))) return true;
  const line = before.slice(before.lastIndexOf("\n") + 1) + "____" + after.split("\n")[0]!;
  const left = before.slice(before.lastIndexOf("\n") + 1);
  const right = after.split("\n")[0]!;
  if (NOTARY.test(`${before} ${after}`) || THE_DAY.test(`${left.slice(-24)}____${right.slice(0, 12)}`) || (!named && THIS.test(left))) return true;
  if (signedLine(line) || SIGNED_ON.test(left) || (DATED.test(line) && wordsIn(without(line)) <= SHORT_LINE)) return true;
  // What's between it and the blank before it on the line, or the row it's in.
  const own = labelled(left.split(/_{2,}|\[[^\]]*\]|\t|\s{3,}/).at(-1)!);
  const label = own || (without(line) ? "" : labelled(row));
  if (SIGNED_LABEL.test(label)) return true;
  if (signing && (SIGNER_LABEL.test(label) || (named && !label && SIGNER_LABEL.test(asks)))) return true;
  if (named) return false;
  if (SIGNS.test(label.split(" ").slice(-5).join(" ")) || /^\s*\(?\s*(?:initials?|signature|sign)\b/i.test(right)) return true;
  if (/[$€£]\s*$/.test(left) || UNIT_AFTER.test(right)) return false;
  if (signing || SIGNER_LABEL.test(label) || WHO.test(label)) return true;
  // A sentence, or a label that says what's wanted.
  if (wordsIn(without(line)) > 5) return false;
  return !label || /\bby$/i.test(label);
}

/* ───────────────────────────── the blanks ───────────────────────────── */

/** Bracketed words that aren't a blank: an editor's note, a page's direction, an exhibit's name, words to keep or take out. */
const NOT_BLANK =
  /^(?:sic|emphasis|citations?|internal|quotations?|footnotes?|cleaned up|reserved|intentionally|deliberately|remainder|rest of|signature pages?|signatures? (?:on|follow|appear)|end of|continued|exhibit|schedule|annex|appendix|attachment|section|article|page|see|omitted|redacted|original|translation|draft|confidential|privileged|if|optional|options?|alternatives?|notes?|not used|table of contents|choose|select|delete|check|include|use|\d+(?:st|nd|rd|th)?)\b/i;
/** One of two to keep: "[Landlord/Tenant]", "[his or her]". */
const CHOICE = /^\S+(?: \S+)?\s?(?:\/|\bor\b)\s?\S+(?: \S+)?$/i;
const ASKS = /^(?:(?:the|an?|your|our) )?(?:insert|enter|add|fill in|specify|describe|state|list|tbd|to be|date|name|amount|number|address|city|county|email|phone|title|rate|price|term|period|days?|months?|years?|●|•|\$)/i;

/** What a placeholder in brackets asks for; null when the brackets aren't one. */
function bracketAsks(inside: string, before: string, after: string): string | null {
  const words = flat(inside);
  // "[T]he", "agree[s]": letters a quotation changes.
  if (/[\p{L}\p{N}]$/u.test(before) || /^[\p{L}\p{N}]/u.test(after)) return null;
  // A quotation it's inside of; 5" is five inches.
  if ((before.replace(/\d"/g, "").match(/["“”]/g) ?? []).length % 2) return null;
  if (/^[●•_\s.…$%]*$/.test(words)) return /[●•_…]/.test(words) ? "" : null;
  if (words.length < 3 || NOT_BLANK.test(words) || CHOICE.test(words) || !(ASKS.test(words) || /^\p{Lu}/u.test(words))) return null;
  // A sentence in brackets is a note to the reader, or words to keep or take out.
  if (/[.;?!]\s|[.;?!]$/.test(words) || words.split(" ").length > 8) return null;
  return words.replace(/^(?:insert|enter|add|fill in|specify|state)\s+(?:the\s+|an?\s+)?/i, "").replace(/^●\s*/, "");
}

/** The last is a line to write on, with what divides it: "___-__-____", "(___) ___-____". */
const FOUND = /\[(?:AUTHORITY )?NEEDED:\s*([^\]]*)\]|\[([^[\]]{0,80})\]|(?:\(_{2,}\)\s?)?_{2,}(?:\s?[-–./]\s?_{2,})+|_{3,}(?:\s?_{3,})*/g;
/** A box to tick, or the dots of a table of contents. */
const TICKED = /^\s*(?:yes|no|n\/a|true|false)\b/i;
const LEADER = /[\p{L})]\s*_+\s*\d{1,3}\s*$/u;

/** Words that ask for a different thing in each place they're in: each party has a name, and each payment a date. */
const PLAIN_ASKS = new Set(
  "a address amount and city code company country county date day days deadline description dollars due email end entity fax fee first full in last legal location mailing middle month months name no number of party percent percentage period person phone place price quantity rate start state street sum telephone term the time title type value year years zip".split(" "),
);
const saysWhich = (asks: string) => (asks.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).some((w) => !PLAIN_ASKS.has(w));
/** The most places one answer goes in: each is shown to whoever gives it. */
const PLACES_MAX = 6;

/** A field that's signed: the lines around it are where people sign. Initials may stand by any clause, and say nothing of the next one. */
const isSigned = (n: DocJSON) => n.type === SIGNERS_FIELD && n.attrs?.kind === "signature";
/** What a node with a value of its own reads as; null for anything else. */
const says = (n: DocJSON): string | null => (n.type === MERGE_FIELD ? mergeFieldText(String(n.attrs?.key ?? "")) : n.type === VARIABLE || n.type === SIGNERS_FIELD ? inlineText(n) : null);

/** What each cell of the document's tables says of the blanks in its row: the cell before it, and its column's heading. */
function rowsOf(content: DocJSON): Map<number, string> {
  const passages = passagesOf(content);
  const cells = new Map<string, string>();
  for (const { cell, text } of passages) if (cell) cells.set(`${cell.table}:${cell.row}:${cell.column}`, flat(`${cells.get(`${cell.table}:${cell.row}:${cell.column}`) ?? ""} ${without(text)}`));
  return new Map(
    passages.flatMap(({ index, cell }) => {
      if (!cell) return [];
      let left = "";
      for (let c = cell.column - 1; c > 0 && !left; c--) left = cells.get(`${cell.table}:${cell.row}:${c}`) ?? "";
      const head = cell.row > 1 ? (cells.get(`${cell.table}:1:${cell.column}`) ?? "") : "";
      const row = [left, head].filter((w) => /\p{L}/u.test(w)).map((w) => w.slice(0, BLANK_AROUND)).join(", ");
      return row ? [[index, row] as const] : [];
    }),
  );
}

/**
 * The blanks a document has, in its order, those that ask for the same thing in the same words together. What's only
 * suggested, in a footnote, or in a quotation or code isn't gone through.
 */
export function blanksIn(content: DocJSON): DocBlanks {
  const labels = new Map<DocJSON, string>();
  for (const n of numberDocument(content)) labels.set(n.at, n.label);
  const rows = rowsOf(content);
  const blocks = textBlocks(content);
  const signingAt = signingAmong(blocks.map(({ block }, i) => ({ row: rows.get(i) ?? "", text: (block.content ?? []).map((c) => (c.type === FOOTNOTE ? "" : inlineText(c))).join(""), heading: block.type === "heading", signed: (block.content ?? []).some(isSigned) })));
  const found: DocBlank[] = [];
  const skipped = new Set<BlankSkipped>();
  let signing = 0;
  let under: string | undefined;
  blocks.forEach(({ block, change, quoted }, index) => {
    const children = block.content ?? [];
    if (children.some((c) => c.type === FOOTNOTE && new RegExp(NEEDED.source).test(footnoteText(c)))) skipped.add("footnotes");
    if (block.type === "codeBlock") return;
    if (quoted) {
      if (children.some((c) => c.type === MERGE_FIELD || new RegExp(NEEDED.source).test(c.text ?? ""))) skipped.add("quoted");
      return;
    }
    // A character for each position. What's suggested is one no blank has, and a merge field reads by its name beside it.
    let line = "";
    let reads = "";
    const fields: { start: number; key: string; variable: boolean }[] = [];
    const read: { start: number; as: string }[] = [];
    for (const child of children) {
      const size = sizeOf(child);
      const kept = suggested(child) || change !== undefined || marked(child, "code");
      const [key, as] = [String(child.attrs?.key ?? ""), says(child)];
      if (as !== null && !kept) read.push({ start: line.length, as });
      if (as !== null && !kept && child.type !== SIGNERS_FIELD && as === mergeFieldText(key)) fields.push({ start: line.length, key, variable: child.type === VARIABLE });
      if (child.type === SIGNERS_FIELD) signing++;
      if (kept && (child.type === MERGE_FIELD || new RegExp(FOUND.source).test(child.text ?? "")) && !marked(child, "code")) skipped.add("suggested");
      line += typeof child.text === "string" && !kept ? child.text : standsFor(child, size);
      reads += as !== null ? as : typeof child.text === "string" ? (change === "added" || marked(child, "insertion") ? "" : child.text) : "";
    }
    if (block.type === "heading") under = flat([labels.get(block), reads].filter(Boolean).join(" ")) || under;
    const row = rows.get(index);
    const where = { block: index, ...(under && block.type !== "heading" ? { under } : {}), ...(row ? { row } : {}) };
    const add = (asks: string, place: Omit<BlankPlace, "block">, { key, variable = false, byHand = false }: { key?: string; variable?: boolean; byHand?: boolean } = {}) => {
      // A variable has one value wherever it is.
      const same = key || saysWhich(asks) ? found.find((b) => (variable || b.places.length < PLACES_MAX) && (key ? b.key === key : !b.key && b.asks.toLowerCase() === asks.toLowerCase())) : undefined;
      if (same) same.places.push({ ...where, ...place });
      else found.push({ asks, ...(key ? { key } : {}), places: [{ ...where, ...place }] });
      if (byHand) (same ?? found.at(-1)!).byHand = true;
    };
    /** The words on each side of a place, with its line's merge fields by their names, and its variables as they read. */
    const sides = (start: number, end: number) => {
      const named = (from: number, to: number) => {
        let [text, at] = ["", from];
        for (const n of read) if (n.start >= from && n.start < to) [text, at] = [text + line.slice(at, n.start) + n.as, n.start + 1];
        return text + line.slice(at, to);
      };
      return { before: named(0, start), after: named(end, line.length) };
    };
    const signs = (asks: string, named: boolean, around: { before: string; after: string }) => isSigners({ asks, named, ...around, signing: signingAt[index]!, row: row ?? "" });
    const near = ({ before, after }: { before: string; after: string }) => ({ before: before.slice(-BLANK_AROUND), after: after.slice(0, BLANK_AROUND) });
    const here: { start: number; put: () => void }[] = [];
    for (const { start, key, variable } of fields) {
      const around = sides(start, start + 1);
      const asks = mergeFieldLabel(key);
      const place = { start, size: 1, shows: mergeFieldText(key), ...near(around) };
      // No signer fills in a variable: the name printed under a signature is the firm's to give, and only the day they sign isn't.
      if (variable) here.push({ start, put: () => add(asks, place, { key, variable, byHand: SIGNS.test(`${key.replace(/\.|(?=[A-Z])/g, " ")} ${asks}`) || (/\bdate\b/i.test(asks) && signs(asks, true, around)) }) });
      else if (/sign|initial/i.test(key) || signs(asks, true, around)) signing++;
      else here.push({ start, put: () => add(asks, place, { key }) });
    }
    for (const m of line.matchAll(FOUND)) {
      const [start, end] = [m.index, m.index + m[0].length];
      const around = sides(start, end);
      const drawn = m[1] === undefined && m[2] === undefined;
      const asks = m[1] !== undefined ? flat(m[1]) || "What goes here" : m[2] !== undefined ? bracketAsks(m[2], line.slice(0, start), line.slice(end)) : "";
      if (asks === null || (drawn && (TICKED.test(around.after) || LEADER.test(line)))) continue;
      if (signs(asks, asks !== "", around)) signing++;
      else here.push({ start, put: () => add(asks, { start, size: m[0].length, shows: m[0], ...near(around) }) });
    }
    for (const one of here.sort((a, b) => a.start - b.start)) one.put();
  });
  return { blanks: found, signing, skipped: [...skipped] };
}

/* ───────────────────────────── a value where it goes in ───────────────────────────── */

const PERIODS = "minutes?|hours?|days?|weeks?|months?|quarters?|years?";
const DAYS_OF = "(?:business|calendar|court|working|banking|trading|consecutive)\\s+";
/** What comes right after a blank and says what the number is of. */
const UNIT_AFTER = new RegExp(`^(?:\\s*(?:%|percent|per ?cent|dollars?|(?:${DAYS_OF})?(?:${PERIODS}))|-(?:${PERIODS})|\\s*(?:per|an?|each|every|/)\\s*(?:${PERIODS})|\\.\\d{2})(?!\\p{L})`, "iu");
const RATE_AFTER = /^[\s,]*(?:per|an?|each|every|\/)\s*(minute|hour|day|week|month|quarter|year|annum)(?!\p{L})/iu;
const COUNTED_AFTER = new RegExp(`^\\s*(%|percent|per ?cent|dollars?|(?:${DAYS_OF})?(?:${PERIODS}))(?!\\p{L})`, "iu");
const RATED = /[\s,]*(?:(?:per|an?|each|every|\/)\s*(minute|hour|day|week|month|quarter|year|annum)|(?<=\s)(hourly|daily|weekly|monthly|quarterly|yearly|annually))$/iu;
const LY: Record<string, string> = { hourly: "hour", daily: "day", weekly: "week", monthly: "month", quarterly: "quarter", yearly: "year", annually: "year", annum: "year" };
const every = (word: string) => LY[word.toLowerCase()] ?? word.toLowerCase();
const COUNTED = new RegExp(`(?:\\s*(%)|[\\s-]+(percent|per ?cent|dollars?|(?:${DAYS_OF})?(?:${PERIODS})))$`, "iu");
/** A unit as one word for it: "%" is "percent", and "days" "day". */
const unitOf = (words: string) => flat(words).toLowerCase().replace(/^(?:%|per ?cent)$/, "percent").replace(/s$/, "");
/** A number by itself: "30", "33 1/3", "thirty", "thirty (30)". */
const NUMBER = /^(?:\d[\d,]*(?:\.\d+)?(?:\s+\d\/\d+|\s?[½⅓⅔¼¾⅛⅜⅝⅞])?|\p{L}+(?:[\s-]\p{L}+){0,6}(?:\s*\(\d[\d,.]*\))?)$/u;
/** Money as a record has it, in figures or in words with its figures after them. */
const MONEY = /^(?:[\p{L}\s,-]+\()?(?:US)?\$\s?(\d[\d,]*(?:\.\d+)?)\)?(?:\s*(?:USD|dollars))?$/iu;
const YEAR = /,?\s*(\d{4})$/;
const HALF = /\s*([ap])\.?\s?m\.?$/i;

/**
 * A value as it goes in at a place: without the sign, the unit or the year that's beside it already ("$____", "____
 * days", "____, 2027"). Null where the two don't go together ("$12,000 a year" in "$____ per month", "30 days" in "____
 * business days"): that's for a person to write.
 */
export function valueAt(value: string, { before, after }: Pick<BlankPlace, "before" | "after">): string | null {
  let text = flat(value);
  // "____ (____) days": the number in words, and then in figures.
  if (/^\s*\(\s*(?:_{2,}|\[)/.test(after) || /(?:_{2,}|\])\s*\(\s*$/.test(before)) return null;
  // Letters or a sign run on from it: "____-year", "____th".
  const unit = /^-(\p{L}+)/u.exec(after)?.[1] ?? COUNTED_AFTER.exec(after)?.[1];
  if (/^[\p{L}\p{N}]/u.test(after) || (/^-\p{L}/u.test(after) && !new RegExp(`^(?:${PERIODS})$`, "i").test(unit!))) return null;

  // What it's charged or paid by, where either says.
  const cents = /^\.(\d{2})(?!\d)/.exec(after)?.[1];
  const per = RATE_AFTER.exec(cents ? after.slice(3) : after)?.[1];
  const rate = RATED.exec(text);
  const counted = !per && unit ? unitOf(unit) : null;
  if (per && rate) {
    if (every(per) !== every(rate[1] ?? rate[2]!)) return null;
    text = text.slice(0, rate.index);
  } else if (rate && (counted || cents)) return null;

  if (/[$€£]\s*$/.test(before)) {
    const kept = !per && rate ? text.slice(rate.index) : "";
    const figure = /\$\s*$/.test(before) && !/\p{L}\$\s*$/u.test(before) ? MONEY.exec(kept ? text.slice(0, rate!.index) : text)?.[1] : undefined;
    if (!figure || (counted && counted !== "dollar")) return null;
    if (cents === undefined) return figure + kept;
    return !figure.includes(".") ? figure : figure.endsWith(`.${cents}`) ? figure.slice(0, -3) : null;
  }
  if (counted === "dollar") {
    // "____ dollars": in words, or in figures without the sign.
    text = (MONEY.exec(text)?.[1] ?? text).replace(/\s+dollars?$/i, "");
    return NUMBER.test(text) ? text : null;
  }
  if (counted) {
    const own = COUNTED.exec(text);
    if (own && unitOf(own[1] ?? own[2]!) !== counted) return null;
    if (own) text = text.slice(0, own.index);
    return NUMBER.test(text) ? text : null;
  }
  const year = /^,?\s*(\d{4}|(?:19|20)_+)(?!\d)/.exec(after)?.[1];
  if (year) {
    const own = YEAR.exec(text);
    if (own && own[1] !== year) return null;
    if (own) text = text.slice(0, own.index);
  }
  const half = HALF.exec(text);
  const said = /^\s*([ap])\.?\s?m\b/i.exec(after)?.[1];
  if (half && /^\s*o.?clock\b/i.test(after)) return null;
  if (half && said) {
    if (half[1]!.toLowerCase() !== said.toLowerCase()) return null;
    text = text.slice(0, half.index);
  }
  // A full stop that's there already.
  return /^\s*\./.test(after) && !/\b(?:inc|ltd|co|corp|jr|sr|[ap]\.m)\.$/i.test(text) ? text.replace(/\.$/, "") : text;
}

/** A value as it goes in at every one of these places, for a blank with the same words at each (an agreement's variable). Null where they'd differ. */
export function valueEverywhere(value: string, places: readonly Pick<BlankPlace, "before" | "after">[]): string | null {
  const all = new Set(places.map((place) => valueAt(value, place)));
  return all.size === 1 ? [...all][0]! : null;
}

const FILLS = /^(?:(?:can|could|would) you |please |spector,? )*(?:smart fill|(?:fill|complete)(?: (?:in|out|up))?\b.*\b(?:blanks?|fields?|placeholders?|merge fields?|brackets?)\b.*)$/i;
/** Whether what's asked is to fill in the blanks, and nothing more. */
export const asksToFill = (request: string): boolean => {
  const asked = flat(request).replace(/[.!?]+$/, "");
  return asked.split(" ").length <= 14 && FILLS.test(asked) && !/\b(?:with|as|using) (?!(?:the |our |my )?(?:records?|clients?|matters?|files?|firm|what))/i.test(asked);
};

/**
 * The merge field that a blank is, or is called the same as ("[Client name]"), of those the client's, the matter's and
 * the firm's own pages fill: its value takes no model. "[Date]" isn't one: which day it means, only the text says.
 */
export function recordFieldOf({ key, asks }: Pick<DocBlank, "key" | "asks">): string | null {
  const field = key ? MERGE_FIELDS.find((f) => f.key === key) : MERGE_FIELDS.find((f) => f.key !== "Agreement.Date" && f.label.toLowerCase() === asks.toLowerCase());
  return field?.fromRecord ? field.key : null;
}

/** The most different words of a document's blanks that long records are read by. */
const AROUND_WORDS = 200;
/** What the blanks ask for, and the words around them: what a long agreement is read by, to fill them. */
export function aroundBlanks(blanks: readonly DocBlank[]): string {
  const words = new Set<string>();
  for (const { asks, places } of blanks)
    for (const word of [asks, ...places.slice(0, 3).flatMap(({ under = "", row = "", before, after }) => [under, row, `${before} ${after}`])].join(" ").match(/[\p{L}\d][\p{L}\d.,/-]*[\p{L}\d]/gu) ?? []) {
      if (words.size >= AROUND_WORDS) return [...words].join(" ");
      words.add(word.toLowerCase());
    }
  return [...words].join(" ");
}
