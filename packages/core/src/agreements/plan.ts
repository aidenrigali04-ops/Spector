import { WRITE_REQUEST_MAX } from "../docs/write";
import { headsOf } from "./headings";
import type { PMDoc } from "./markup";
import { sectionsNamed, sectionsOf } from "./sections";
import { signatureBlocks } from "./signature-block";
import { agreementText, variableInfo, variablesIn, type VariableValues } from "./variables";

/*
 * An agreement from a lawyer's own words (AI in Agreements, part 6). Spector says which of the firm's templates is the
 * closest and what the lawyer asked for that it doesn't say, or says otherwise. The template goes in word for word, by
 * the same action as one picked by hand; each of the rest is a row, written only when somebody presses it, and read
 * before it goes in. What was asked for is kept in the lawyer's own words, found in the request by code, so that none of
 * it can go missing without a word and no figure is anyone's but theirs.
 */

/** The most rows one plan has, and the longest name of one and the longest line on what a suggested one says. */
export const PLAN_PARTS_MAX = 24;
export const PLAN_NAME_MAX = 80;
export const PLAN_COVERS_MAX = 400;

export interface PlanPart {
  /** `there`: the template says it already. `change`: it says otherwise. `add`: it says nothing of it. */
  kind: "there" | "change" | "add";
  name: string;
  /** What the lawyer asked for, in their words. Empty for one Spector suggests, where there's no template. */
  words: string[];
  /** What a suggested one says, in a line; empty for one they asked for. */
  covers: string;
  /** The template's section that says it, or that a new one goes after: its title, "" for what comes before the first, null for none. */
  section: string | null;
}

/** A blank of the template that the request answers, as the lawyer typed it. */
export interface PlanValue {
  key: string;
  label: string;
  value: string;
}

export interface AgreementPlan {
  /** The closest of the templates; null when none is for this kind of agreement, or they'd rather not use one. */
  template: { id: string; name: string } | null;
  /** Only part of the template was read, since it's too long: what isn't found in it may be in the rest. */
  partly: boolean;
  /** What it's called when it has no template to be called after. */
  called: string;
  parts: PlanPart[];
  values: PlanValue[];
  /** What they said of who signs, in their words: that's set on the agreement itself, and never by Spector. */
  signing: string[];
  /** What they asked for that nothing above has. */
  unplaced: string[];
}

export type AgreementPlanning =
  | { status: "planned"; plan: AgreementPlan }
  /** It couldn't, in its own words. */
  | { status: "declined"; why: string }
  | { status: "unusable" }
  | { status: "refused" };

/** What a part is written or changed by: the lawyer's own words under its name, or what Spector suggested it says. */
export const askedFor = ({ name, words, covers }: Pick<PlanPart, "name" | "words" | "covers">): string => {
  const says = words.length ? words.join("; ") : covers;
  if (!says) return name;
  // The name says nothing their words don't begin with, and what's asked for is never cut to make room for it.
  const named = `${name}: ${says}`;
  return says.toLowerCase().startsWith(name.toLowerCase()) || named.length > WRITE_REQUEST_MAX ? says.slice(0, WRITE_REQUEST_MAX) : named;
};

/* ───────────────────────────── a template, to plan from ───────────────────────────── */

export interface TemplatePart {
  /** The section's title, "" for what comes before the first. */
  title: string;
  /** Its own text, without that of the smaller sections in it, which come after it. */
  text: string;
}

/** The blocks of a section, without those of the smaller ones in it. `bare`: its first is its heading and nothing more. */
interface Own {
  title: string;
  from: number;
  to: number;
  bare: boolean;
}

/** The blocks of each section, its own and no other's, up to the signatures: what comes before the first is one too, but for the title. */
function ownBlocks(doc: PMDoc, values: VariableValues): Own[] {
  const sections = sectionsOf(doc, values);
  const heads = headsOf(doc.content, values);
  const signed = signatureBlocks(doc.content, heads);
  const end = (from: number, to: number) => Math.min(to, ...signed.filter((s) => s.from >= from).map((s) => s.from));
  const first = sections[0]?.from ?? doc.content.length;
  const start = doc.content[0]?.type === "heading" && first > 0 ? 1 : 0;
  return [
    ...(first > start ? [{ title: "", from: start, to: end(start, first), bare: false }] : []),
    ...sections.map((s, i) => ({ title: s.title, from: s.from, to: Math.min(s.to, sections[i + 1]?.from ?? s.to), bare: heads[s.from]?.bare ?? true })),
  ].filter((s) => s.to > s.from);
}

/** A template's sections with what each says, its variables as their names in brackets. */
export function templateParts(doc: PMDoc): TemplatePart[] {
  const names = Object.fromEntries(variablesIn(doc).map((key) => [key, `[${variableInfo(key).label}]`]));
  const says = (from: number, to: number) => agreementText({ ...doc, content: doc.content.slice(from, to) }, names).trim();
  return ownBlocks(doc, {})
    // One that opens in bold says more in the same paragraph.
    .map(({ title, from, to, bare }) => ({ title, text: says(bare ? from + 1 : from, to) }))
    .filter((p) => p.title || p.text);
}

/** The blanks of a template that its record doesn't fill: what the request may answer. */
export const blanksToAnswer = (doc: PMDoc): { key: string; label: string }[] =>
  variablesIn(doc).flatMap((key) => {
    const { source, label } = variableInfo(key);
    return source === "manual" ? [{ key, label }] : [];
  });

/**
 * Where a part's section is in the draft now, as its blocks, smaller sections and all; null when no section, or more than
 * one, is called that. `says` is the part of it that's its own and was read for the plan: not its heading, nor what the
 * smaller ones say.
 */
export function planSection(doc: PMDoc, title: string, values: VariableValues = {}): { from: number; to: number; says: { from: number; to: number } } | null {
  const own = ownBlocks(doc, values);
  const named = title === "" ? own.filter((s) => s.title === "") : sectionsNamed(doc, title, values);
  const [place] = named;
  if (!place || named.length > 1) return null;
  const mine = own.find((s) => s.from === place.from) ?? { ...place, bare: true };
  return { from: place.from, to: place.to, says: { from: mine.bare ? mine.from + 1 : mine.from, to: mine.to } };
}

/* ───────────────────────────── the request, in their words ───────────────────────────── */

export interface Span {
  from: number;
  to: number;
}

const STRAIGHT: Record<string, string> = { "‘": "'", "’": "'", "“": '"', "”": '"', "–": "-", "—": "-", "‑": "-" };
/** The text as it's looked through: one space for any, plain quotes, no capitals. `at` is where each character is. */
function plainOf(text: string): { said: string; at: number[] } {
  let said = "";
  const at: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    const space = /\s/.test(c);
    if (space && (said === "" || said.endsWith(" "))) continue;
    // One character for each, so its place is known: a capital that lowers to two stays as it is.
    const low = c.toLowerCase();
    said += space ? " " : (STRAIGHT[c] ?? (low.length === 1 ? low : c));
    at.push(i);
  }
  return { said, at };
}

const WORD = /[\p{L}\p{N}]/u;

/** Where the request has these words, as whole words: the first place that isn't in `taken`, or the first there is. Null when it doesn't. */
export function placeOfWords(request: string, words: string, taken: readonly Span[] = []): Span | null {
  const { said, at } = plainOf(request);
  const wanted = plainOf(words).said.replace(/^[\s.,;:!?"']+|[\s.,;:!?"']+$/g, "");
  if (!wanted) return null;
  let first: Span | null = null;
  for (let i = said.indexOf(wanted); i >= 0; i = said.indexOf(wanted, i + 1)) {
    const end = i + wanted.length;
    if ((WORD.test(said[i - 1] ?? "") && WORD.test(wanted[0]!)) || (WORD.test(said[end] ?? "") && WORD.test(wanted.at(-1)!))) continue;
    // "3" isn't in "$3,000", nor "5" in "1.5%".
    if ((/\d/.test(wanted[0]!) && /\d[.,]$/.test(said.slice(0, i))) || (/\d/.test(wanted.at(-1)!) && /^[.,]\d/.test(said.slice(end)))) continue;
    const span = { from: at[i]!, to: at[i + wanted.length - 1]! + 1 };
    if (!taken.some((t) => span.from < t.to && t.from < span.to)) return span;
    first ??= span;
  }
  return first;
}

/** The whole of a figure they typed: "$350" for "350", "40%" for "40", "$2 million" for "$2". Not what it's for each of, which the template says beside its blank. */
export function wholeFigure(request: string, { from, to }: Span): Span {
  const before = /\d/.test(request[from] ?? "") ? /[$€£¥]\s?$/.exec(request.slice(0, from)) : null;
  const after = /\d/.test(request[to - 1] ?? "") ? /^(?:\s?%|\s(?:hundred|thousand|million|billion|percent)(?![\p{L}\p{N}]))/iu.exec(request.slice(to)) : null;
  return { from: from - (before?.[0].length ?? 0), to: to + (after?.[0].length ?? 0) };
}

/** A place in the request, as one line. */
export const wordsAt = (request: string, { from, to }: Span): string => request.slice(from, to).replace(/\s+/g, " ").trim();

/** Words that ask for the agreement or hold a sentence together, and say nothing of what it is to say. */
const FILLER = new Set(
  (
    "a an the this that these those it its is are be been was were will would shall should must may might can could do does did has have had having of in on at by to for from as or and but so if then than too also plus with into about between our my we us i me you your he him his she her they them their client client's clients client’s firm firm's firm’s " +
    "please draft drafts write make create prepare need needs needed want wants like get give put use set up start new add include includes including say says state states saying covering cover covers agreement agreements contract contracts letter letters document one version standard usual normal simple short basic template templates called named same well just very kindly thanks thank hi hello spector let let's following everything else there here all that's that’s bill bills billed billing charge charges charged either each both any us side sides party parties"
  ).split(" "),
);
/** Where one thing asked for ends and the next begins. A comma or a period inside a figure is the figure's. */
const BREAKS = /[;:!?\n]+|[.,](?!\d)|(?<![\p{L}\p{N}])(?:and|but|plus|also|with|without|except)(?![\p{L}\p{N}])/giu;
/** Of those, the ones that belong to what comes after them: "without arbitration". */
const TURNS = /^(?:without|except)$/i;

/** The stretches of the request, each one thing said. */
export function clausesOf(request: string): Span[] {
  const out: Span[] = [];
  let from = 0;
  for (const m of request.matchAll(BREAKS)) {
    out.push({ from, to: m.index });
    from = TURNS.test(m[0]) ? m.index : m.index + m[0].length;
  }
  return [...out, { from, to: request.length }].filter((s) => request.slice(s.from, s.to).trim());
}

const WORDS = /[\p{L}\p{N}][\p{L}\p{N}'’]*/gu;
/** Whether a word says nothing of what the agreement is to say. */
export const isFiller = (word: string): boolean => FILLER.has(word);
/** The words of a text, each in lower case without a possessive, and where it is. */
export const wordPlaces = (text: string): (Said & Span)[] =>
  [...text.matchAll(WORDS)].map((m) => ({ word: plainWord(m[0]), capital: /^\p{Lu}/u.test(m[0]), from: m.index, to: m.index + m[0].length }));
interface Said {
  /** Lower case, and without a possessive. */
  word: string;
  capital: boolean;
}
const saidIn = (text: string): Said[] => (text.match(WORDS) ?? []).map((w) => ({ word: w.toLowerCase().replace(/['’]s?$/, ""), capital: /^\p{Lu}/u.test(w) }));

/**
 * Whether words say anything that isn't filler or a name already known. A name is known by two of its words together, or
 * by one with its capital: "Add indemnity" isn't the matter's name for having one of its words. `beside` are single words
 * that say no more than what's next to them does.
 */
function saysSomething(text: string, names: readonly Said[][], beside: ReadonlySet<string>): boolean {
  const words = saidIn(text);
  const known = words.map(() => false);
  for (const name of names)
    words.forEach((w, i) => {
      for (const [n, own] of name.entries()) {
        if (own.word !== w.word) continue;
        if (own.capital && w.capital) known[i] = true;
        const next = words[i + 1];
        if (next && name[n + 1]?.word === next.word) known[i] = known[i + 1] = true;
      }
    });
  return words.some(({ word }, i) => !known[i] && !beside.has(word) && (/\d/.test(word) || (word.length > 1 && !FILLER.has(word))));
}

/** A place the plan has another way than as a row. `beside`: words that say no more than it does, as a blank's own name beside its value. */
export type SaidPlace = Span & { beside?: readonly string[] };

/**
 * What the request says that nothing in the plan has. `parts` are the places of what its rows are for: what's left of
 * the same stretch goes with the nearest of them, which is then longer. `others` are places the plan has another way (what
 * kind of agreement it is, a value for a blank, who signs, what the template says already), which are never longer than
 * they were found. `names` say whose it is.
 */
export function leftUnsaid(request: string, parts: readonly Span[], others: readonly SaidPlace[], names: readonly string[] = []): { parts: Span[]; unplaced: string[] } {
  const known = names.map(saidIn);
  const grown = parts.map((p) => ({ ...p }));
  const unplaced: string[] = [];
  for (const clause of clausesOf(request)) {
    const here = (s: Span) => s.from < clause.to && clause.from < s.to;
    const beside = new Set(others.filter(here).flatMap((o) => (o.beside ?? []).flatMap((words) => saidIn(words).map((w) => w.word))));
    const gaps: Span[] = [];
    let at = clause.from;
    for (const s of [...parts, ...others].filter(here).toSorted((a, b) => a.from - b.from)) {
      if (s.from > at) gaps.push({ from: at, to: s.from });
      at = Math.max(at, s.to);
    }
    if (at < clause.to) gaps.push({ from: at, to: clause.to });
    for (const gap of gaps) {
      if (!saysSomething(request.slice(gap.from, gap.to), known, beside)) continue;
      const near = grown.filter((p) => p.to === gap.from || p.from === gap.to);
      const next = near.find((p) => p.to === gap.from) ?? near[0];
      if (next) {
        next.from = Math.min(next.from, gap.from);
        next.to = Math.max(next.to, gap.to);
      } else unplaced.push(wordsAt(request, gap));
    }
  }
  return { parts: grown, unplaced };
}

/* ───────────────────────────── a name or a place a section doesn't have ───────────────────────────── */

/** Typed without a capital they're places all the same, and at the start of a sentence they're no plain word. */
const STATE =
  /(?<![\p{L}\p{N}])(?:alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|district of columbia|florida|georgia|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new hampshire|new jersey|new mexico|new york|north carolina|north dakota|ohio|oklahoma|oregon|pennsylvania|puerto rico|rhode island|south carolina|south dakota|tennessee|texas|utah|vermont|virginia|washington|west virginia|wisconsin|wyoming)(?![\p{L}\p{N}])/giu;
/** Written with a capital in many agreements, and no one's name. Months are part of a date, which is compared as one. */
const TERMS = new Set(
  "attorney attorneys lawyer lawyers counsel company customer contractor consultant employee employer landlord tenant buyer seller vendor owner recipient discloser services work product products deliverables project party parties notice notices nda llc inc ip hr ceo fee fees cost costs expenses retainer invoice invoices payment payments term terms section exhibit schedule effective date confidential information january february march april may june july august september october november december".split(" "),
);
const plainWord = (w: string) => w.toLowerCase().replace(/['’]s?$/, "");
const singular = (w: string) => (w.length > 3 ? w.replace(/s$/, "") : w);

/**
 * The names and places in a stretch of the request that `text` doesn't have: a state, however it's typed, and a word with
 * a capital that isn't there for opening a sentence. `known` are names that say whose it is: a state in one of them is no
 * place where the whole name is said, and is one anywhere else.
 */
export function namesNotIn(request: string, { from, to }: Span, text: string, known: readonly string[] = []): string[] {
  const wordsIn = (texts: readonly string[]) => new Set(texts.flatMap((t) => (t.match(WORDS) ?? []).map((w) => singular(plainWord(w)))));
  const has = wordsIn([text]);
  const theirs = wordsIn(known);
  const lacks = (w: string) => !has.has(singular(plainWord(w)));
  const said = request.slice(from, to);
  const unnamed = known.reduce((s, name) => (name.trim() ? s.replace(new RegExp(name.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "giu"), (m) => " ".repeat(m.length)) : s), said);
  const states = [...unnamed.matchAll(STATE)].map((m) => m[0]).filter((name) => name.split(/\s+/).some(lacks));
  const words = [...said.matchAll(WORDS)];
  const capital = (w: string | undefined) => w !== undefined && /^\p{Lu}/u.test(w);
  const names = words.flatMap((m, i) => {
    const w = m[0];
    if (!capital(w) || w.length < 2 || FILLER.has(plainWord(w)) || TERMS.has(plainWord(w)) || theirs.has(singular(plainWord(w))) || !lacks(w)) return [];
    const opens = /(?:^|[.!?;:\n])[\s"“'‘(]*$/.test(request.slice(0, from + m.index));
    // "Multnomah County hears disputes" and "JAMS decides" open with a name; "Disputes go" doesn't.
    const next = words[i + 1];
    const named = /^\p{Lu}{2,}$/u.test(w) || (capital(next?.[0]) && /^\s+$/.test(said.slice(m.index + w.length, next!.index)));
    return opens && !named ? [] : [w];
  });
  return [...new Set([...states, ...names])];
}

/** A place by what it's called: "Multnomah County", "King's Court". */
const PLACE = /\p{Lu}[\p{L}'’]+(?=\s+(?:County|Parish|Borough|City|Court)(?!\p{L}))/gu;
/** As `namesNotIn`, of a title, where any word may have a capital: only a state, a county or a court, and a name in capitals. */
export function placesInTitle(title: string, text: string, known: readonly string[] = []): string[] {
  const has = new Set([text, ...known].flatMap((t) => saidIn(t).map((w) => w.word)));
  const names = [...[...title.matchAll(STATE)].map((m) => m[0]), ...(title.match(PLACE) ?? []), ...(title.match(/(?<!\p{L})\p{Lu}{2,}(?!\p{L})/gu) ?? [])];
  return names.filter((name) => name.split(/\s+/).some((w) => !has.has(plainWord(w)) && !TERMS.has(plainWord(w))));
}
