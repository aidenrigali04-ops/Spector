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
  return says ? `${name}: ${says}` : name;
};

/* ───────────────────────────── a template, to plan from ───────────────────────────── */

export interface TemplatePart {
  /** The section's title, "" for what comes before the first. */
  title: string;
  /** Its own text, without that of the smaller sections in it, which come after it. */
  text: string;
}

/** The blocks of each section, its own and no other's, up to the signatures: what comes before the first is one too, but for the title. */
function ownBlocks(doc: PMDoc, values: VariableValues): { title: string; from: number; to: number }[] {
  const sections = sectionsOf(doc, values);
  const signed = signatureBlocks(doc.content, headsOf(doc.content, values));
  const end = (from: number, to: number) => Math.min(to, ...signed.filter((s) => s.from >= from).map((s) => s.from));
  const first = sections[0]?.from ?? doc.content.length;
  const start = doc.content[0]?.type === "heading" && first > 0 ? 1 : 0;
  return [
    ...(first > start ? [{ title: "", from: start, to: end(start, first) }] : []),
    ...sections.map((s, i) => ({ title: s.title, from: s.from, to: Math.min(s.to, sections[i + 1]?.from ?? s.to) })),
  ].filter((s) => s.to > s.from);
}

/** A template's sections with what each says, its variables as their names in brackets. */
export function templateParts(doc: PMDoc): TemplatePart[] {
  const names = Object.fromEntries(variablesIn(doc).map((key) => [key, `[${variableInfo(key).label}]`]));
  const says = (from: number, to: number) => agreementText({ ...doc, content: doc.content.slice(from, to) }, names).trim();
  return ownBlocks(doc, {})
    .map(({ title, from, to }) => ({ title, text: says(title ? from + 1 : from, to) }))
    .filter((p) => p.title || p.text);
}

/** The blanks of a template that its record doesn't fill: what the request may answer. */
export const blanksToAnswer = (doc: PMDoc): { key: string; label: string }[] =>
  variablesIn(doc).flatMap((key) => {
    const { source, label } = variableInfo(key);
    return source === "manual" ? [{ key, label }] : [];
  });

/** Where a part's section is in the draft now, as its blocks; null when no section, or more than one, is called that. */
export function planSection(doc: PMDoc, title: string, values: VariableValues = {}): { from: number; to: number } | null {
  if (title === "") return ownBlocks(doc, values).find((s) => s.title === "") ?? null;
  const named = sectionsNamed(doc, title, values);
  return named.length === 1 ? { from: named[0]!.from, to: named[0]!.to } : null;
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

const EDGE = /[\s.,;:!?"“”'‘’]/;
const WORD = /[\p{L}\p{N}]/u;

/** Where the request has these words, as whole words: the first place that isn't in `taken`, or the first there is. Null when it doesn't. */
export function placeOfWords(request: string, words: string, taken: readonly Span[] = []): Span | null {
  const { said, at } = plainOf(request);
  const wanted = plainOf(words).said.replace(/^[\s.,;:!?"']+|[\s.,;:!?"']+$/g, "");
  if (!wanted) return null;
  let first: Span | null = null;
  for (let i = said.indexOf(wanted); i >= 0; i = said.indexOf(wanted, i + 1)) {
    if ((WORD.test(said[i - 1] ?? "") && WORD.test(wanted[0]!)) || (WORD.test(said[i + wanted.length] ?? "") && WORD.test(wanted.at(-1)!))) continue;
    const span = { from: at[i]!, to: at[i + wanted.length - 1]! + 1 };
    if (!taken.some((t) => span.from < t.to && t.from < span.to)) return span;
    first ??= span;
  }
  return first;
}

/** The whole of what was typed around a figure: "$350" for "350", "40%" for "40". */
export function wholeWords(request: string, { from, to }: Span): Span {
  let [a, b] = [from, to];
  while (a > 0 && !/[\s(]/.test(request[a - 1]!)) a--;
  while (b < request.length && !/[\s)]/.test(request[b]!)) b++;
  while (a < b && EDGE.test(request[a]!)) a++;
  while (b > a && EDGE.test(request[b - 1]!)) b--;
  return { from: a, to: b };
}

/** A place in the request, as one line. */
export const wordsAt = (request: string, { from, to }: Span): string => request.slice(from, to).replace(/\s+/g, " ").trim();

/** Words that ask for the agreement or hold a sentence together, and say nothing of what it is to say. */
const FILLER = new Set(
  (
    "a an the this that these those it its is are be been was were will would shall should must may might can could do does did has have had having of in on at by to for from as or and but so if then than too also plus with into about between our my we us i me you your he him his she her they them their client client's clients client’s firm firm's firm’s " +
    "please draft drafts write make create prepare need needs needed want wants like get give put use set up start new add include includes including say says state states saying covering cover covers agreement agreements contract contracts letter letters document one version standard usual normal simple short basic template templates called named same well just very kindly thanks thank hi hello spector let let's following everything else there here all that's that’s bill bills billed billing charge charges charged"
  ).split(" "),
);
/** Where one thing asked for ends and the next begins. A comma or a period inside a figure is the figure's. */
const BREAKS = /[;:!?\n]+|[.,](?!\d)|(?<![\p{L}\p{N}])(?:and|but|plus|also|with|without|except)(?![\p{L}\p{N}])/giu;
/** Of those, the ones that belong to what comes after them: "without arbitration". */
const TURNS = /^(?:without|except)$/i;

/** The stretches of the request, each one thing said. */
function clausesOf(request: string): Span[] {
  const out: Span[] = [];
  let from = 0;
  for (const m of request.matchAll(BREAKS)) {
    out.push({ from, to: m.index });
    from = TURNS.test(m[0]) ? m.index : m.index + m[0].length;
  }
  return [...out, { from, to: request.length }].filter((s) => request.slice(s.from, s.to).trim());
}

/** Whether words say anything that isn't filler or a name already known. */
function saysSomething(text: string, known: ReadonlySet<string>): boolean {
  const words = text.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}'’]*/gu) ?? [];
  return words.some((w) => /\d/.test(w) || (w.length > 1 && !FILLER.has(w) && !known.has(w)));
}
const wordsIn = (names: readonly string[]) => new Set(names.flatMap((n) => n.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}'’]*/gu) ?? []).flatMap((w) => [w, `${w}'s`, `${w}’s`]));

/**
 * What the request says that nothing in the plan has. `parts` are the places of what its rows are for: what's left of
 * the same stretch goes with the nearest of them, which is then longer. `others` are places the plan has another way (what
 * kind of agreement it is, a value for a blank, who signs). `known` are names that say whose it is.
 */
export function leftUnsaid(request: string, parts: readonly Span[], others: readonly Span[], known: readonly string[] = []): { parts: Span[]; unplaced: string[] } {
  const names = wordsIn(known);
  const grown = parts.map((p) => ({ ...p }));
  const unplaced: string[] = [];
  for (const clause of clausesOf(request)) {
    const here = [...parts, ...others].filter((s) => s.from < clause.to && clause.from < s.to).toSorted((a, b) => a.from - b.from);
    const gaps: Span[] = [];
    let at = clause.from;
    for (const s of here) {
      if (s.from > at) gaps.push({ from: at, to: s.from });
      at = Math.max(at, s.to);
    }
    if (at < clause.to) gaps.push({ from: at, to: clause.to });
    for (const gap of gaps) {
      const said = request.slice(gap.from, gap.to);
      if (!saysSomething(said, names)) continue;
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
