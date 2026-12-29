import {
  brokenReferences,
  fixIn,
  GAPS_MAX,
  numberedSections,
  type BrokenReference,
  type DraftGaps,
  type Gap,
  type GapWay,
  type MissingSection,
  type PMDoc,
  type VariableValues,
} from "@spector/core/agreements";
import { asItStands, definersOf, insteadOf, placesOf, quotesTerm, type DocPassage, type PassageLink, type ProofPiece, type WrittenBlock } from "@spector/core/docs";
import { z } from "zod";
import { escapeAttr, escapeText } from "../../citecheck/prompts/escape";
import { BRAIN_PROFILES } from "../../profiles";
import { buildSystemLayers, type SystemLayer } from "../../prompt";
import type { StructuredModel } from "../../providers/types";
import { writtenNumbers } from "../docs/numbers";
import { docGiven, orRefused, THE_DOCUMENT, type DocReadInput } from "../docs/read";
import { whatIsPaired } from "../docs/record-check";
import { sameValue, wholeIn } from "../docs/same-value";

/**
 * What to put right in a draft agreement before it goes out (AI in Agreements, part 4). Code finds the references that
 * lead nowhere, the figures that differ from the words beside them, and the template's sections with nothing like them
 * here. The model is given those, and says which section a reference was meant for and which sections really are
 * missing; it also names the terms nothing defines, and copies out what two places say of the same thing. Whether two
 * copies differ, and whether a term is defined, is for code to say. The words of every change come from the agreement or
 * its template, and never from the model.
 */

/** Bump on any change to the text below, and add a line to ../VERSIONS.md. */
export const AGREEMENT_IMPROVE_PROMPT_VERSION = "2026-12-29.1";

const TAGS = ["document", "p", "ins", "del", "note", "references", "reference", "sections", "section", "template"] as const;
const KINDS = ["amount", "date", "time"] as const;
/** The most of each that's listed, and of a template's section that's shown. */
const [PAIRS_MAX, TERMS_MAX, SECTION_SHOWN] = [40, 60, 1_500];

const PLAYBOOK = `# Role: Agreement checker (prompt v${AGREEMENT_IMPROVE_PROMPT_VERSION})
A lawyer is about to send an agreement and wants its loose ends found: terms nobody defined, amounts and dates that disagree with each other, references that lead nowhere, and sections of the firm's template that were left out. You only point at things and copy them. The lawyer decides what changes.

${THE_DOCUMENT}
- The document is the agreement. In it, a name alone in square brackets, like [Hourly rate], stands for a value that is not filled in yet, and one like [Initials, for the client to fill in] for a field a signer fills in. Neither is a finding.
- <references>, where there is one, lists what the agreement points to that it does not have. Each <reference n="..." to="..." in="..."> is one: to is what the text says, in is the n of each passage that says it.
- <sections>, where there is one, lists the agreement's numbered sections: number and title.
- <template>, where there is one, holds sections of the firm's template that seem to be missing from the agreement. Each <section n="..." title="..."> is one.

## Terms
- terms lists every term the agreement defines, exactly as written, without its quotation marks.
- loose lists words the agreement uses the way it uses a defined term, capitalized in the middle of sentences and standing for one particular thing, that no passage defines. meant is the defined term it seems to stand for, exactly as written ("Tenant", for a stray "Lessee"), or an empty string when there is none.
- Not loose: names of people, companies, places, courts, laws and products; titles and headings; days and months; "Section", "Exhibit" and the like; "Agreement" for the agreement itself; a word capitalized only because it begins a sentence.

## Values that should match
- pairs lists each amount, date or time that the agreement states in two places, about the very same thing: the same payment for the same period, the same deadline, the same rate. Copy both. Whether they differ is worked out afterwards from your copies, so never leave a pair out because they are the same, or because they differ.
- Two things are not one because they are alike: a deposit and what it is topped up to, a notice period for one party and for the other, a rate for one person and for another, a cap and an estimate. A figure for one case and another for an exception to it are two things. When you are not sure that both are the very same thing, leave it out.
- kind is amount for money, a percentage, a quantity or a length of time ("thirty (30) days"); date for a calendar day; time for a time of day.
- words is copied exactly from passage, letter for letter: the shortest run of words that holds that one value. says is copied the same way from the passage whose n is other.
- about says what both are, in at most eight words that start with "The", "When" or "What", with no figure, date or name in them: "The monthly fee", "When the work ends".
- At most ${PAIRS_MAX} pairs.

## References
- refs has one entry for each reference you are given, by its n.
- elsewhere is true when the text means another document, a law or a court's rules, and not this agreement.
- section is the number, exactly as <sections> has it, of the section it must have been meant for: the one that says what the sentence says of it ("terminated under Section 9", where 7 is Termination). It is an empty string when that is not plain. Never guess.

## Missing sections
- missing lists the n of each template section whose subject the agreement does not deal with anywhere, under any title. Leave out one that the agreement covers in other words, and one that plainly does not belong in this agreement.

- Leave a list empty when there is nothing for it. That is a good answer. Never invent an entry to fill it.
- Never say that the agreement is complete, enforceable or safe to sign.
- Do not name or describe any AI system.`;

const RawImprovement = z.object({
  terms: z.array(z.string()).max(400),
  loose: z.array(z.object({ term: z.string(), meant: z.string() })).max(200),
  pairs: z.array(z.object({ kind: z.enum(KINDS), about: z.string(), passage: z.number(), words: z.string(), other: z.number(), says: z.string() })).max(PAIRS_MAX * 2),
  refs: z.array(z.object({ n: z.number(), elsewhere: z.boolean(), section: z.string() })).max(200),
  missing: z.array(z.number()).max(100),
});
export type RawImprovement = z.infer<typeof RawImprovement>;

export const agreementImproveSystemLayers = (): SystemLayer[] => buildSystemLayers({ rolePlaybook: PLAYBOOK, evidence: "chat", spectorModel: "auto", mode: "work", jurisdiction: null });

export interface AgreementImproveInput extends DocReadInput {
  /** The agreement as it's saved, and its values. */
  doc: PMDoc;
  values: VariableValues;
  /** Its paragraphs as they can be changed: a value and a signer's field are kept in them, and never touched. */
  pieces: readonly ProofPiece[];
  /** Names on file for it: none of them is a term. */
  names: readonly string[];
  /** The template it was made from, and what that has that this seems not to; null when there's none to compare it with. */
  template: { name: string; missing: readonly (MissingSection & { lines: WrittenBlock[] })[] } | null;
}

const flat = (s: string) => s.replace(/\s+/g, " ").trim();
const bare = (s: string) => flat(s).replace(/^["“'‘]+|[,.;:]*["”'’]+[,.;:]*$/g, "");
const link = ({ index, label, text }: DocPassage): PassageLink => ({ index, label, text });

/* ───────────────────────────── values ───────────────────────────── */

const ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const TENS = "twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
/** A whole number in words, as the text has the one it takes the place of: "sixty", "Sixty", "SIXTY". Null past a million. */
function inWords(n: number, like: string): string | null {
  if (!Number.isInteger(n) || n < 0 || n >= 1e6) return null;
  const under = (k: number): string =>
    k < 20 ? ONES[k]! : k < 100 ? TENS[Math.floor(k / 10) - 2]! + (k % 10 ? `-${ONES[k % 10]}` : "") : `${ONES[Math.floor(k / 100)]} hundred${k % 100 ? ` ${under(k % 100)}` : ""}`;
  const said = n < 1000 ? under(n) : `${under(Math.floor(n / 1000))} thousand${n % 1000 ? ` ${under(n % 1000)}` : ""}`;
  if (like === like.toUpperCase()) return said.toUpperCase();
  if (/\s\p{Lu}/u.test(like)) return said.replace(/(?<!\p{L})\p{L}/gu, (l) => l.toUpperCase());
  return /^\p{Lu}/u.test(like) ? said[0]!.toUpperCase() + said.slice(1) : said;
}

/** "Thirty (60) days": a number in words and the figure in brackets after it, which are meant to be one. */
function wordsAndFigures(piece: ProofPiece, passage: DocPassage | undefined): Gap[] {
  const { text } = piece;
  const numbers = writtenNumbers(text);
  return numbers.flatMap((figure, i): Gap[] => {
    const words = numbers[i - 1];
    if (!words?.words || figure.words || Math.trunc(words.value) === Math.trunc(figure.value)) return [];
    const [from, at] = [words.end - words.written.length, figure.end - figure.written.length];
    const close = /^\s*(?:%|percent)?\s*\)/i.exec(text.slice(figure.end));
    if (!close || !/^\s*(?:dollars?|percent|per\s?cent)?\s*\(\s*[$€£]?\s*$/i.test(text.slice(words.end, at))) return [];
    const digits = words.value.toLocaleString("en-US");
    const spelled = inWords(figure.value, words.written);
    const ways: GapWay[] = [{ label: `Use “${words.written}”`, fixes: [fixIn(piece, at, figure.end, digits)] }];
    if (spelled) ways.push({ label: `Use “${figure.written}”`, fixes: [fixIn(piece, from, words.end, spelled)] });
    return [{ kind: "value", says: `“${flat(text.slice(from, figure.end + close[0].length))}” is two different numbers.`, places: passage ? [link(passage)] : [], ways }];
  });
}

/** What it's charged by, at the end of a value: "per month". */
const RATE = /\s+(?:per|an?|each|every)\s+(?:\p{L}+\s+)?\p{L}+$/u;
/** `words` with the value `says` has, and the rest of it as it was: "$14,800 per month" is "$14,000 per month". Null when code can't tell that it's right. */
function withValue(words: string, says: string, kind: (typeof KINDS)[number]): string | null {
  const [a, b] = [writtenNumbers(words), writtenNumbers(says)];
  const tries = [says];
  if (kind === "amount") {
    const rate = RATE.exec(words)?.[0] ?? "";
    if (rate && !RATE.test(says)) tries.unshift(says + rate);
    if (a.length === 1 && b.length === 1) tries.unshift(words.slice(0, a[0]!.end - a[0]!.written.length) + b[0]!.written + words.slice(a[0]!.end));
  }
  return tries.find((now) => now !== words && sameValue(kind, now, says) === true) ?? null;
}

/** The change of a value in its paragraph, where its words are plain text there, and there once. */
function change(pieces: ReadonlyMap<number, ProofPiece>, passage: DocPassage, words: string, says: string, kind: (typeof KINDS)[number]): GapWay | null {
  const piece = pieces.get(passage.index);
  const at = piece?.text.indexOf(words) ?? -1;
  const now = at < 0 || piece!.text.indexOf(words, at + 1) >= 0 ? null : withValue(words, says, kind);
  return now === null ? null : { label: `Use “${says}”`, fixes: [fixIn(piece!, at, at + words.length, now)] };
}

function valuesThatDiffer(raw: RawImprovement["pairs"], passages: readonly DocPassage[], pieces: ReadonlyMap<number, ProofPiece>): Gap[] {
  const byIndex = new Map(passages.map((p) => [p.index, p]));
  const seen = new Set<string>();
  return raw.flatMap((pair): Gap[] => {
    const [a, b] = [byIndex.get(pair.passage), byIndex.get(pair.other)];
    const copied = [pair.words, pair.says].map((s) => flat(s.replace(/<\/?(?:ins|del|note)>/g, "")));
    if (!a || !b || !copied[0] || !copied[1]) return [];
    const [words, says] = [wholeIn(flat(asItStands(a)), copied[0], pair.kind), wholeIn(flat(asItStands(b)), copied[1], pair.kind)];
    if (!words || !says || sameValue(pair.kind, words, says) !== false) return [];
    const key = [`${a.index} ${words}`, `${b.index} ${says}`].sort().join("\n");
    if (seen.has(key)) return [];
    seen.add(key);
    const ways = [change(pieces, a, words, says, pair.kind), change(pieces, b, says, words, pair.kind)].filter((w) => w !== null);
    const about = whatIsPaired(pair.about, pair.kind, [a, b], passages);
    return [{ kind: "value", says: `${about} isn't the same in two places: “${words}” and “${says}”.`, places: a === b ? [link(a)] : [link(a), link(b)], ways }];
  });
}

/* ───────────────────────────── terms ───────────────────────────── */

function termsNotDefined(raw: RawImprovement, { passages, names, pieces }: Pick<AgreementImproveInput, "passages" | "names" | "pieces">): Gap[] {
  const defined = [...new Set(raw.terms.map(bare).filter(Boolean))].filter((t) => definersOf(t, passages).length > 0);
  const loose = raw.loose.map(({ term, meant }) => ({ term: bare(term), meant: bare(meant) }));
  const all = [...defined, ...loose.map((l) => l.term)];
  const seen = new Set<string>(defined);
  const onFile = names.map((n) => flat(n).toLowerCase());
  const text = passages.filter((p) => p.kind !== "heading");
  return loose.slice(0, TERMS_MAX).flatMap(({ term, meant }): Gap[] => {
    // In quotation marks somewhere, or in brackets as "(the Client)", it may be defined in a way code doesn't know.
    if (!/^\p{Lu}/u.test(term) || seen.has(term) || quotesTerm(term, passages) || definersOf(term, passages).length) return [];
    if (passages.some((p) => new RegExp(`\\((?:\\p{Ll}+,?\\s+){0,4}${term.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&")}\\)`, "u").test(asItStands(p)))) return [];
    if (onFile.some((n) => n.includes(term.toLowerCase()))) return [];
    const used = placesOf(term, text, all);
    if (!used.length) return [];
    seen.add(term);
    const instead = meant !== term && defined.includes(meant) ? meant : null;
    const fixes = instead ? pieces.map((piece) => insteadOf(term, instead, piece.text, all)?.map((at) => fixIn(piece, at.from, at.to, at.now)) ?? null) : [];
    const whole = fixes.length > 0 && fixes.every((f) => f !== null) ? fixes.flatMap((f) => f!) : [];
    return [
      {
        kind: "term",
        says: `“${term}” isn't defined.${instead ? ` It may be “${instead}”.` : ""}`,
        places: used.slice(0, 6),
        ways: whole.length ? [{ label: `Use “${instead}”`, fixes: whole }] : [],
        define: term,
      },
    ];
  });
}

/* ───────────────────────────── references ───────────────────────────── */

function referencesToFix(raw: RawImprovement["refs"], broken: readonly BrokenReference[], sections: readonly { number: string; title: string }[], passages: readonly DocPassage[]): Gap[] {
  return broken.flatMap((ref, i): Gap[] => {
    const said = raw.find((r) => r.n === i + 1);
    if (said?.elsewhere) return [];
    const section = ref.numbered ? sections.find((s) => s.number === said?.section.trim()) : undefined;
    const places = [...new Set(ref.at.map((a) => a.piece.index))].flatMap((index) => passages.filter((p) => p.index === index).map(link));
    return [
      {
        kind: "reference",
        says: `It points to ${ref.to}, and there's no ${ref.to} in it.`,
        places,
        ways: section ? [{ label: `Point to ${section.number}, “${section.title}”`, fixes: ref.at.map((a) => fixIn(a.piece, a.from, a.to, section.number)) }] : [],
      },
    ];
  });
}

/* ───────────────────────────── the call ───────────────────────────── */

/** What holds up of what came back, with what code found by itself, in the text's order. */
export function checkImprovement(raw: RawImprovement, input: AgreementImproveInput): Extract<DraftGaps, { status: "checked" }> {
  const { passages, pieces, doc, values, title, template } = input;
  const byIndex = new Map(pieces.map((p) => [p.index, p]));
  const inText = [
    ...pieces.flatMap((p) => wordsAndFigures(p, passages.find((q) => q.index === p.index))),
    ...valuesThatDiffer(raw.pairs, passages, byIndex),
    ...termsNotDefined(raw, input),
    ...referencesToFix(raw.refs, brokenReferences(title, doc, passages, pieces), numberedSections(doc, values), passages),
  ].toSorted((a, b) => (a.places[0]?.index ?? 0) - (b.places[0]?.index ?? 0));
  const wanted = new Set(raw.missing);
  const missing = (template?.missing ?? []).flatMap((section, i): Gap[] =>
    wanted.has(i + 1) ? [{ kind: "missing", says: `The template has “${section.title}”, and this agreement doesn't.`, places: [], ways: [], section }] : [],
  );
  return { status: "checked", gaps: [...inText, ...missing].slice(0, GAPS_MAX), template: template?.name ?? null };
}

/** What code found, for the model to say the rest of. */
function given({ title, doc, values, passages, pieces, template }: AgreementImproveInput): string {
  const broken = brokenReferences(title, doc, passages, pieces);
  const sections = broken.some((b) => b.numbered) ? numberedSections(doc, values) : [];
  const text = (s: string) => escapeText(s, TAGS);
  return [
    ...(broken.length ? ["<references>", ...broken.map((b, i) => `<reference n="${i + 1}" to="${escapeAttr(b.to)}" in="${[...new Set(b.at.map((a) => a.piece.index))].join(",")}"/>`), "</references>"] : []),
    ...(sections.length ? ["<sections>", ...sections.map((s) => `${s.number} ${text(s.title)}`), "</sections>"] : []),
    ...(template?.missing.length
      ? ["<template>", ...template.missing.map((s, i) => `<section n="${i + 1}" title="${escapeAttr(s.title)}">${text(s.lines.map((l) => l.text).join("\n").slice(0, SECTION_SHOWN))}</section>`), "</template>"]
      : []),
    "\nFind the agreement's loose ends.",
  ].join("\n");
}

/** Finds what to put right in a draft. Throws a `BrainError` when the call fails. */
export async function improveAgreement(input: AgreementImproveInput, model: StructuredModel): Promise<DraftGaps> {
  const document = docGiven(input, TAGS);
  if ("stop" in document) return { status: document.stop.status === "too_long" ? "too_long" : "empty" };
  try {
    const { data } = await model.generate({
      binding: BRAIN_PROFILES.lyxe.composer,
      system: agreementImproveSystemLayers(),
      user: [document.block, { type: "text", text: given(input) }],
      schema: RawImprovement,
      maxTokens: BRAIN_PROFILES.lyxe.composerMaxTokens,
      ...(input.signal ? { signal: input.signal } : {}),
      context: { ...input.context, purpose: "agreements_improve" },
    });
    return checkImprovement(data, input);
  } catch (err) {
    return orRefused(err);
  }
}
