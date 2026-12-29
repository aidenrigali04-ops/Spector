/*
 * What to put right in a draft agreement before it goes out (AI in Agreements, part 4): references that lead nowhere,
 * terms nobody defined, amounts and dates that disagree, and sections its template has that it doesn't. What can be read
 * from the text is read here, by code: which numbers it points to and whether they're there, and which of the template's
 * sections have nothing like them in it. A model says the rest (packages/brain/src/features/agreements/improve.ts), and
 * every change offered is made of words that are already in the agreement, or is the template's own section.
 */
import type { DocFix, DocJSON, DocPassage, PassageLink, ProofPiece, WrittenBlock } from "../docs";
import { proofAround, proofPart } from "../docs/proofread";
import { headsOf, numberOf, textOf, unnumbered, type Num } from "./headings";
import type { PMDoc, PMNode } from "./markup";
import { isSentence, spaced, wordsOf } from "./places";
import { MENTION, sectionsNamed, sectionsOf, textEnd, type Section } from "./sections";
import { EXHIBIT } from "./signature-block";
import type { VariableValues } from "./variables";

export type GapKind = "reference" | "value" | "term" | "missing";

/** One way to put it right, as changes to the text's own words. */
export interface GapWay {
  /** What it does: "Use “$5,000”", "Point to Section 7". */
  label: string;
  fixes: DocFix[];
  /** What it's copied from, which has to be there still for it to be right: words in one of the finding's places, or the section a reference is to. */
  rests?: { place: number; words: string } | { section: { number: string; title: string } };
}

export interface Gap {
  kind: GapKind;
  /** What's wrong, in a sentence. */
  says: string;
  /** Where it is, to look at. */
  places: PassageLink[];
  /** None when it takes a person's own words. */
  ways: GapWay[];
  /** A term nothing defines, to ask for a definition of. */
  define?: string;
  /** The template's section, to put in as it is. */
  section?: MissingSection & { lines: WrittenBlock[] };
}

export type DraftGaps =
  /**
   * `template`: what it was compared with; null when it wasn't made from one, or that one is gone. `skipped`: the titles
   * of its sections that Spector didn't compare, for the person to look at.
   */
  | { status: "checked"; gaps: Gap[]; template: string | null; skipped?: string[] }
  | { status: "empty" }
  | { status: "too_long" }
  | { status: "refused" };

const flat = (s: string) => s.replace(/\s+/g, " ").trim();
/**
 * Whether a paragraph that read `was` still has `words` in it, where it had them: with what's on each side of them, so
 * that "$4,500" isn't what "$4,500 million" says. The rest of it may have changed.
 */
export function stillSays(now: string, was: string, words: string): boolean {
  const [text, before, said] = [flat(now), flat(was), flat(words)];
  const whole = new RegExp(`(?<![\\p{L}\\p{N}]|\\p{N}[.,])${said.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&")}(?![\\p{L}\\p{N}]|[.,]\\p{N})`, "gu");
  return [...before.matchAll(whole)].some(({ index }) => text.includes(`${/\S*\s?$/.exec(before.slice(0, index))![0]}${said}${/^\S*\s?\S*/.exec(before.slice(index + said.length))![0]}`));
}

/** The most one check lists. */
export const GAPS_MAX = 60;

/** Every paragraph that can be changed, however long the agreement is. */
export function allPieces(content: DocJSON): ProofPiece[] {
  const pieces: ProofPiece[] = [];
  for (let from: number | null = 0; from !== null; ) {
    const part = proofPart(content, from);
    pieces.push(...part.pieces);
    from = part.next;
  }
  return pieces;
}

const AGREEMENT = "(?:it|this|(?:this|the|my|our)\\s+(?:draft\\s+)?(?:agreement|contract|draft|letter))";
const MIXED = "(?:inconsistent|mismatched|conflicting)";
const VALUES = "(?:amounts?|dates?|numbers?|figures?|terms?|values?)";
/** What this check finds, by the names people have for it. */
const END = `(?:loose\\s+ends?|undefined\\s+terms?|(?:(?:broken|bad|dead|wrong)\\s+)?cross[- ]?references?|(?:broken|dead)\\s+references?|inconsistenc(?:y|ies)|${MIXED}\\s+${VALUES}(?:\\s+(?:and|or)\\s+${VALUES})*)`;
const KINDLY = "(?:(?:please|(?:can|could|would|will)\\s+you)\\s+)*";
const ASKS = [
  `improve\\s+${AGREEMENT}`,
  `compare\\s+${AGREEMENT}\\s+(?:with|to|against)\\s+(?:its|the|our)\\s+template`,
  `(?:(?:find|check|list|show|fix|look|what\\s+are|are\\s+there|is\\s+there|do\\s+we\\s+have|does\\s+${AGREEMENT}\\s+have)\\s+)?(?:(?:for|at|me|us|the|its|all|any)\\s+)*${END}(?:(?:\\s*,\\s*(?:and\\s+)?|\\s+(?:and|or)\\s+)(?:(?:the|its|all|any)\\s+)*${END})*(?:\\s+(?:in|of)\\s+(?:here|${AGREEMENT}))?`,
].map((ask) => new RegExp(`^${KINDLY}${ask}(?:\\s+(?:please|for\\s+me))?$`));
/**
 * Whether a request is for this check and nothing else: "improve it", "check the cross-references", "any undefined
 * terms?" A question about what it says, or a request for one clause of it, is the chat's.
 */
export function asksToImprove(request: string): boolean {
  const said = spaced(request.toLowerCase().replace(/[.?!]+\s*$/, "").replace(/,(?=\s*please)/g, ""));
  return ASKS.some((ask) => ask.test(said));
}

/** A change to these words of a paragraph. */
export const fixIn = (piece: ProofPiece, from: number, to: number, now: string): DocFix => ({
  index: piece.index,
  start: piece.at[from]!,
  end: piece.at[to - 1]! + 1,
  was: piece.text.slice(from, to),
  now,
  ...proofAround(piece, from, to),
});

/* ───────────────────────────── references ───────────────────────────── */

export interface BrokenReference {
  /** What isn't there: "Section 9", "Exhibit B". */
  to: string;
  /** Where the text points to it: the paragraph, and its number or letter there. */
  at: { piece: ProofPiece; from: number; to: number }[];
  /** It's a section's number, and another could stand there. */
  numbered: boolean;
}

/** After a reference: what says it's this agreement's own, and what says it's another document's. */
const PARTS = "^(?:\\s?\\([a-z0-9]{1,4}\\))*,?\\s+";
const OURS = new RegExp(`${PARTS}(?:(?:of|in|under|to)\\s+this\\b|hereof\\b|herein\\b|hereto\\b|above\\b|below\\b|(?:of|in|under)\\s+the\\s+agreement\\b(?!\\s+(?:dated|between|with|of|for)\\b))`, "i");
const THEIRS = new RegExp(`${PARTS}(?:of\\s|(?:in|under)\\s+(?:(?:the|that|such|any)\\s+)?\\p{Lu})`, "u");
/** Before it: "Civil Code § 17", "the Act, Section 4". */
const LAW = /(?:\b(?:Codes?|Acts?|Rules?|Regulations?|Regs?\.|Statutes?|Stat\.|Laws?|Constitution|Ordinance|Lease|Guidelines?|Polic(?:y|ies)|Plan|Order|(?:Title|Chapter|Part)\s+\w+)(?:['’]s)?|C\.?\s?F\.?\s?R\.?|U\.?\s?S\.?\s?C\.?(?:\s?A\.?)?)[,.]?\s*$/;
/** One that changes another agreement points to that one's sections. */
const CHANGES = /\b(?:amend(?:ment|ed)?|addendum|modification|supplement|extension|renewal|rider)\b/i;
const EXHIBITS = /\b(Exhibit|Schedule|Appendix|Attachment|Annex)\s+([A-Z]{1,2}|\d{1,2})(?![\p{L}\p{N}]|-\d)/gu;
const CALLED = [[/^(?:sub-?)?para/i, "Paragraph"], [/^art/i, "Article"], [/^(?:sub-?)?clause/i, "Clause"], [/^/, "Section"]] as const;

/** Whether a reference that ends at `to` is to another document, or a law. */
function pointsElsewhere(text: string, from: number, to: number): boolean {
  const after = text.slice(to);
  return !OURS.test(after) && (/^\p{L}/u.test(after) || THEIRS.test(after) || LAW.test(text.slice(0, from)));
}

/** "Sections 5, 7": more than one is named. After "Section 5," the sentence goes on. */
const SEVERAL = /^(?:(?:sub-?)?(?:sections|paragraphs|clauses)|articles|secs|paras|arts|§§)/i;
/** A number that counts something, or is a day: "30 days", "30-day", "15 (fifteen) percent", "30 June". */
const COUNTED = /^[\s-]*(?:\([^)]{1,20}\)\s*)?(?:%|(?:(?:business|working|calendar|court|full|consecutive|more)[\s-]+)?(?:minutes?|hours?|days?|weeks?|months?|quarters?|years?|percent|per\s?cent|dollars?|euros?|pounds?|cents?)\b)/i;
const MONTH = /^\s+(?:Jan|Feb|Mar|Apr|May|June?|July?|Aug|Sept?|Oct|Nov|Dec)(?:[a-z]*\b)/;
/** The numbers a mention points to, each with where it is: "Section 5, 30 days' notice" points to one. */
function numbersIn(text: string, m: RegExpMatchArray): { number: string; from: number; to: number }[] {
  const all = [...m[0].matchAll(/\d+(?:\.\d+)*/g)].map((n) => ({ number: n[0], from: m.index! + n.index, to: m.index! + n.index + n[0].length }));
  const stop = all.findIndex((n, i) => i > 0 && (COUNTED.test(text.slice(n.to)) || MONTH.test(text.slice(n.to)) || (!SEVERAL.test(m[0]) && /^\s*,\s*$/.test(text.slice(all[i - 1]!.to, n.from)))));
  return stop < 0 ? all : all.slice(0, stop);
}
const calledBy = (mention: string) => CALLED.find(([is]) => is.test(mention))![1];

/** The numbers its sections, paragraphs and list items carry: "3", "4.2". */
function numbersOf(doc: PMDoc, passages: readonly DocPassage[]): Set<string> {
  const heads = headsOf(doc.content);
  const own = doc.content.flatMap((b, i) => (heads[i] ? heads[i]!.num : numberOf(b, false))?.path.join(".") ?? []);
  const opens = (text: string) => /^\s*(?:(?:§|section|article|paragraph|clause|part)\s*)?(\d{1,2}(?:\.\d{1,2})*)(?=[.):]|\s*$)/i.exec(text)?.[1] ?? [];
  return new Set([...own, ...passages.flatMap((p) => [opens(p.text), p.label ? opens(p.label) : []].flat())]);
}

/** Whether the text has what `number` points to, or can't be said not to: "3.2" where Section 3 numbers nothing under it. */
function isThere(number: string, numbers: ReadonlySet<string>): boolean {
  if (numbers.has(number)) return true;
  const under = (over: string) => [...numbers].some((n) => n.startsWith(`${over}.`));
  if (under(number)) return true;
  const over = number.split(".").slice(0, -1).join(".");
  return over !== "" && numbers.has(over) && !under(over);
}

/** The references that lead nowhere, each once with every place that has it, in the text's order. */
export function brokenReferences(title: string, doc: PMDoc, passages: readonly DocPassage[], pieces: readonly ProofPiece[]): BrokenReference[] {
  const numbers = numbersOf(doc, passages);
  const exhibits = passages.flatMap((p) => {
    const named = /^\W*(exhibit|schedule|appendix|attachment|annex)\s+([a-z]{1,2}|\d{1,2})(?![\p{L}\p{N}])\s*(.?)/iu.exec(p.text);
    return named && (p.kind === "heading" || /[:.–—-]/.test(named[3]!) || !named[3] || (p.text.length <= 80 && !isSentence(p.text))) ? [`${named[1]} ${named[2]}`.toLowerCase()] : [];
  });
  // By its own heading: its name in the list says what it's about too ("Engagement letter · Lease renewal").
  const heading = doc.content[0]?.type === "heading" ? textOf(doc.content[0]) : "";
  const changes = CHANGES.test(heading || title);
  const found = new Map<string, BrokenReference>();
  const add = (to: string, numbered: boolean, place: BrokenReference["at"][number]) => {
    const key = numbered ? to.replace(/^\D+/, "") : to;
    const known = found.get(key);
    if (known) known.at.push(place);
    else found.set(key, { to, at: [place], numbered });
  };
  for (const piece of pieces) {
    const { text } = piece;
    const elsewhere = (from: number, to: number) => (changes && !OURS.test(text.slice(to))) || pointsElsewhere(text, from, to);
    for (const m of text.matchAll(MENTION)) {
      const named = numbersIn(text, m);
      if (elsewhere(m.index, named.at(-1)!.to)) continue;
      for (const { number, from, to } of named) if (!isThere(number, numbers)) add(`${calledBy(m[0])} ${number}`, true, { piece, from, to });
    }
    for (const m of text.matchAll(EXHIBITS)) {
      const name = `${m[1]} ${m[2]}`;
      if (exhibits.includes(name.toLowerCase()) || elsewhere(m.index, m.index + m[0].length)) continue;
      add(name, false, { piece, from: m.index, to: m.index + m[0].length });
    }
  }
  return [...found.values()];
}

/** The sections a reference could be meant for, by number: "7" is "Termination". */
export function numberedSections(doc: PMDoc, values: VariableValues): { number: string; title: string }[] {
  const heads = headsOf(doc.content, values);
  return heads.flatMap((h) => (h?.num ? [{ number: h.num.path.join("."), title: unnumbered(h.title) }] : []));
}

/* ───────────────────────────── the template's sections ───────────────────────────── */

export interface MissingSection {
  title: string;
  /** Its blocks, as the template has them. */
  content: PMDoc;
  /** The template's sections before it and after it, in the same one, that it may go beside, the nearest first. */
  after: string[];
  before: string[];
  /** The section it's in there; null for one that's in none. */
  over: string | null;
  /** What the sections its words point to by number are called there. */
  points: Record<string, string>;
}

/** The least two texts share for one to say what the other does. */
const ALIKE = 0.5;
/** Or one to have the other in it. */
const HELD = 0.8;
/** How many of the sections beside it are named. */
const BESIDE = 8;

const wordSet = (text: string) => new Set((text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => w.length > 2));
const named = (title: string) => spaced(unnumbered(title)).toLowerCase().replace(/[^\p{L}\p{N} ]/gu, "").replace(/\band\b/g, "").replace(/\s+/g, " ").trim();

/**
 * The sections the template has that this agreement seems not to: none is called that, and none says much the same. A
 * section that's missing is one, whatever is in it. Its signatures aren't sections.
 */
export function sectionsMissing(doc: PMDoc, values: VariableValues, template: PMDoc): MissingSection[] {
  const own = sectionsOf(doc, values);
  const said = (d: PMDoc, s: Pick<Section, "from" | "to">) => wordSet(d.content.slice(s.from, s.to).map((b) => wordsOf(b, values)).join(" "));
  const texts = [...own.map((s) => said(doc, s)), ...doc.content.map((_, i) => said(doc, { from: i, to: i + 1 }))].filter((t) => t.size > 0);
  const titles = new Set(own.map((s) => named(s.title)));
  const says = (words: ReadonlySet<string>) =>
    texts.some((t) => {
      const shared = [...words].filter((w) => t.has(w)).length;
      return (2 * shared) / (words.size + t.size) >= ALIKE || shared / words.size >= HELD;
    });
  const all = sectionsOf(template, values);
  const called = new Map(numberedSections(template, values).map((s) => [s.number, s.title]));
  const out: MissingSection[] = [];
  let past = 0;
  all.forEach((s, i) => {
    if (s.from < past || !named(s.title) || titles.has(named(s.title))) return;
    past = s.to;
    const words = said(template, s);
    // A heading with nothing under it says nothing that could be missing.
    if (words.size <= wordSet(s.title).size || says(words)) return;
    // Within the section it's in, and beside those of its own size.
    const over = all.slice(0, i).findLast((o) => o.level < s.level && s.from < o.to);
    const beside = (among: Section[]) => among.filter((o) => o.level === s.level && (!over || (o.from >= over.from && o.to <= over.to))).map((o) => o.title);
    const content = template.content.slice(s.from, s.to);
    const pointed = content.flatMap((b) => [...textBlocks(b)]).flatMap((b) => [...textOf(b).matchAll(MENTION)].flatMap((m) => numbersIn(textOf(b), m))).map((n) => n.number);
    out.push({
      title: unnumbered(s.title),
      content: { type: "doc", content },
      after: beside(all.slice(0, i)).toReversed().slice(0, BESIDE),
      before: beside(all.slice(i + 1)).slice(0, BESIDE),
      over: over?.title ?? null,
      points: Object.fromEntries(pointed.flatMap((n) => (called.has(n) ? [[n, called.get(n)!]] : []))),
    });
  });
  return out;
}

/** The paragraphs and headings in a block, itself or a list's. */
function* textBlocks(block: PMNode): Generator<PMNode> {
  if (block.type === "paragraph" || block.type === "heading") yield block;
  else for (const child of block.content ?? []) yield* textBlocks(child);
}

/** A block without the first `gone` characters of its text, which opens with `lead` instead. */
function opened(block: PMNode, gone: number, lead: string): PMNode {
  const [first, ...rest] = block.content ?? [];
  if (first?.type !== "text") return lead ? { ...block, content: [{ type: "text", text: lead }, ...(block.content ?? [])] } : block;
  const text = lead + first.text!.slice(gone);
  // An empty piece of text is none.
  return { ...block, content: text ? [{ ...first, text }, ...rest] : rest };
}

/** The number a block opens with, all of it: "Section 5. ", "5.1 ". */
const OPENS = /^\s*(?:§\s*|section\s+|article\s+|paragraph\s+|clause\s+)?[\d.]+[.):]?\s*/i;
const opening = (block: PMNode) => (block.content?.[0]?.type === "text" ? (OPENS.exec(block.content[0].text!)?.[0].length ?? 0) : 0);
/** What its number is written in: "Section 5. " with an 8 is "Section 8. ". */
const written = (block: PMNode, num: Num, path: readonly number[]) => {
  const text = textOf(block);
  return text.slice(0, num.at) + path.join(".") + (/^[.):]?\s*/.exec(text.slice(num.at + num.length))![0] || " ");
};

/** Whether two blocks are the same but for the number they open with, which changes with what's before them. */
export function sameButNumber(a: PMNode, b: PMNode): boolean {
  const plain = (block: PMNode) => JSON.stringify(numberOf(block, block.type === "heading") ? opened(block, opening(block), "") : block);
  return plain(a) === plain(b);
}

/** A block whose words, in a list or not, have been through `change`. */
const eachText = (block: PMNode, change: (b: PMNode) => PMNode): PMNode =>
  block.type === "paragraph" || block.type === "heading" ? change(block) : block.content ? { ...block, content: block.content.map((c) => eachText(c, change)) } : block;

export interface AddedSection {
  spot: number;
  nodes: PMNode[];
  /** What its words still point to by the template's numbers, for the writer to check: "Section 3 (“Fees” in the template)". */
  check: string[];
}

/**
 * Where the template's section goes in this agreement, and its blocks as they go in. After the one it follows in the
 * template; but where the sections are numbered it's the next number, after the last of them, so that no other section's
 * number changes and nothing that points to one is wrong. One that's part of a section stays inside it. An exhibit goes
 * with the exhibits, after the signatures, and keeps its letter. Its own numbers, and what its words say of them, go
 * with it, or go altogether where this agreement has none.
 */
export function sectionToAdd(doc: PMDoc, { title, content, after, before, over, points }: Omit<MissingSection, "lines">, values: VariableValues = {}): AddedSection {
  const nodes = content.content;
  const own = headsOf([{ type: "heading" }, ...nodes])[1]?.num ?? null;
  const heads = headsOf(doc.content, values);
  const all = sectionsOf(doc, values);
  const end = textEnd(doc);
  const exhibit = EXHIBIT.test(title);
  const outer = over === null || exhibit ? undefined : sectionsNamed(doc, over, values).find((s) => s.from < end);
  const within = (s: Section, o: Section | undefined) => !o || (s.from > o.from && s.to <= o.to);
  const fits = (s: Section) => (exhibit ? EXHIBIT.test(unnumbered(s.title)) : s.from < end && within(s, outer));
  const find = (titles: readonly string[]) => titles.flatMap((t) => sectionsNamed(doc, t, values).filter(fits).slice(0, 1))[0];
  const [prior, next] = [find(after), find(before)];
  const beside = prior ?? next;
  const inside = outer ?? (beside && all.findLast((o) => o.level < beside.level && o.from < beside.from && beside.from < o.to));

  // The sections it's one of: as big as the one it goes next to, in the same one.
  const among = exhibit || (over !== null && !inside && !beside) ? [] : all.filter((s) => s.from < end && within(s, inside));
  const level = beside?.level ?? Math.min(...among.map((s) => s.level));
  const family = among.filter((s) => s.level === level);
  const last = family.at(-1);
  const num = last && heads[last.from]!.num;
  const alike = num && (family.length > 1 || own) && family.every((s) => heads[s.from]!.num?.style === num.style && heads[s.from]!.num!.path.length === num.path.length);
  // The first of its section's parts has the section's number to go on from: "3.1", or "3.4" after paragraphs up to "3.3".
  const parent = !last && own && own.path.length > 1 && inside ? heads[inside.from]!.num : null;
  const above = alike ? num.path.slice(0, -1) : (parent?.path ?? null);
  const used = above && [...family.map((s) => heads[s.from]!.num), ...(above.length && inside ? doc.content.slice(inside.from, inside.to).map((b, i) => heads[inside.from + i]?.num ?? numberOf(b, false)) : [])];
  const path = above && [...above, Math.max(0, ...used!.flatMap((n) => (n && n.path.length === above.length + 1 && above.every((p, i) => n.path[i] === p) ? [n.path.at(-1)!] : []))) + 1];

  const lead = !path ? "" : alike ? written(doc.content[last!.from]!, num, path) : written(nodes[0]!, own!, path);
  const spot = exhibit ? (prior?.to ?? next?.from ?? doc.content.length) : path && last ? last.to : (prior?.to ?? next?.from ?? inside?.to ?? end);

  // What's numbered under it goes with it: "8.1" where the template has "5.1", and nothing where nothing is numbered.
  const under = (n: readonly number[] | undefined) => (own && n && n.length >= own.path.length && own.path.every((p, i) => n[i] === p) ? n.slice(own.path.length) : null);
  const [first, ...rest] = nodes;
  const set = [
    exhibit ? first! : opened(first!, own ? opening(first!) : 0, lead),
    ...rest.map((b) => {
      const n = exhibit ? null : numberOf(b, b.type === "heading");
      const more = under(n?.path);
      return !n || !more?.length ? b : opened(b, opening(b), path ? written(b, n, [...path, ...more]) : "");
    }),
  ];
  const here = new Map(numberedSections(doc, values).map((s) => [s.number, s.title]));
  const check = new Set<string>();
  const said = set.map((block, i) =>
    eachText(block, (b) => {
      const text = textOf(b);
      const opens = i === 0 || b === block ? numberOf(b, i === 0 || b.type === "heading") : null;
      const edits: { from: number; to: number; now: string }[] = [];
      for (const m of text.matchAll(MENTION)) {
        const numbers = numbersIn(text, m);
        if (pointsElsewhere(text, m.index, numbers.at(-1)!.to) || (opens && m.index <= opens.at && opens.at < m.index + m[0].length)) continue;
        for (const { number, from, to } of numbers) {
          const more = under(number.split(".").map(Number));
          if (more && path) edits.push({ from, to, now: [...path, ...more].join(".") });
          else if (more || !here.has(number) || named(here.get(number)!) !== named(points[number] ?? "")) check.add(`${calledBy(m[0])} ${number}${points[number] ? ` (“${points[number]}” in the template)` : ""}`);
        }
      }
      return edits.length ? rewritten(b, edits) : b;
    }),
  );
  return { spot, nodes: said, check: [...check] };
}

/** A block with these stretches of its text put another way. */
function rewritten(block: PMNode, edits: readonly { from: number; to: number; now: string }[]): PMNode {
  let at = 0;
  return {
    ...block,
    content: block.content!.map((n) => {
      const start = at;
      const text = n.type === "text" ? n.text! : null;
      at += text?.length ?? 1;
      if (text === null) return n;
      const mine = edits.filter((e) => e.from >= start && e.to <= start + text.length);
      return mine.length ? { ...n, text: mine.reduceRight((t, e) => t.slice(0, e.from - start) + e.now + t.slice(e.to - start), text) } : n;
    }),
  };
}
