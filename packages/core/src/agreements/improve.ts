/*
 * What to put right in a draft agreement before it goes out (AI in Agreements, part 4): references that lead nowhere,
 * terms nobody defined, amounts and dates that disagree, and sections its template has that it doesn't. What can be read
 * from the text is read here, by code: which numbers it points to and whether they're there, and which of the template's
 * sections have nothing like them in it. A model says the rest (packages/brain/src/features/agreements/improve.ts), and
 * every change offered is made of words that are already in the agreement, or is the template's own section.
 */
import type { DocFix, DocJSON, DocPassage, PassageLink, ProofPiece, WrittenBlock } from "../docs";
import { proofAround, proofPart } from "../docs/proofread";
import { headsOf, numberOf, textOf, unnumbered } from "./headings";
import type { PMDoc, PMNode } from "./markup";
import { isSentence, spaced, wordsOf } from "./places";
import { MENTION, sectionsNamed, sectionsOf, textEnd, type Section } from "./sections";
import type { VariableValues } from "./variables";

export type GapKind = "reference" | "value" | "term" | "missing";

/** One way to put it right, as changes to the text's own words. */
export interface GapWay {
  /** What it does: "Use “$5,000”", "Point to Section 7". */
  label: string;
  fixes: DocFix[];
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
  /** `template`: what it was compared with; null when it wasn't made from one, or that one is gone. */
  | { status: "checked"; gaps: Gap[]; template: string | null }
  | { status: "empty" }
  | { status: "too_long" }
  | { status: "refused" };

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

const LOOSE = new Set("improve improvements loose undefined inconsistent inconsistencies mismatched broken references reference crossreferences crossreference".split(" "));
const AROUND_LOOSE = new Set(
  "a against agreement all and any anything are amounts can check clauses clause compare contract could cross dates do draft end ends find fix for from have i improve in is it its me my of on or our please sections section see something spector template terms term text that the there this to up us what whether with would you your".split(" "),
);
/** Whether a request is for this check and nothing else: "improve it", "check the cross-references", "any undefined terms?" */
export function asksToImprove(request: string): boolean {
  const words = request.toLowerCase().replace(/cross[- ]ref/g, "crossref").match(/[\p{L}\p{N}'’]+/gu) ?? [];
  return words.some((w) => LOOSE.has(w)) && words.every((w) => LOOSE.has(w) || AROUND_LOOSE.has(w));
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
    const elsewhere = (from: number, to: number) => {
      const after = text.slice(to);
      if (OURS.test(after)) return false;
      return changes || /^\p{L}/u.test(after) || THEIRS.test(after) || LAW.test(text.slice(0, from));
    };
    for (const m of text.matchAll(MENTION)) {
      if (elsewhere(m.index, m.index + m[0].length)) continue;
      for (const n of m[0].matchAll(/\d+(?:\.\d+)*/g)) {
        if (isThere(n[0], numbers)) continue;
        const from = m.index + n.index;
        add(`${CALLED.find(([is]) => is.test(m[0]))![1]} ${n[0]}`, true, { piece, from, to: from + n[0].length });
      }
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
  /** The template's sections before it and after it that it may go beside, the nearest first. */
  after: string[];
  before: string[];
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
    out.push({
      title: unnumbered(s.title),
      content: { type: "doc", content: template.content.slice(s.from, s.to) },
      after: [...beside(all.slice(0, i)).toReversed().slice(0, BESIDE), ...(over ? [over.title] : [])],
      before: beside(all.slice(i + 1)).slice(0, BESIDE),
    });
  });
  return out;
}

/** A block that opens with a number, with another there, or with none. */
function withNumber(block: PMNode, at: number, length: number, instead: string): PMNode {
  const [first, ...rest] = block.content!;
  const text = first!.text!;
  return { ...block, content: [{ ...first!, text: text.slice(0, at) + instead + text.slice(at + length) }, ...rest] };
}

/**
 * Where the template's section goes in this agreement, and its blocks as they go in. After the one it follows in the
 * template; but where the sections are numbered it's the next number, after the last of them, so that no other section's
 * number changes and nothing that points to one is wrong.
 */
export function sectionToAdd(doc: PMDoc, { content, after, before }: Pick<MissingSection, "content" | "after" | "before">, values: VariableValues = {}): { spot: number; nodes: PMNode[] } {
  const find = (titles: readonly string[]) => titles.flatMap((t) => sectionsNamed(doc, t, values).slice(0, 1))[0];
  const [prior, next] = [find(after), find(before)];
  const nodes = content.content;
  const head = headsOf([{ type: "heading" }, ...nodes])[1];
  const own = head?.num ?? null;
  const heads = headsOf(doc.content, values);
  const beside = prior ?? next;
  // The sections beside it: as big as the one it goes next to, in the same one.
  const all = sectionsOf(doc, values);
  const over = beside && all.findLast((o) => o.level < beside.level && o.from < beside.from && beside.from < o.to);
  // Not an exhibit, which comes after the signatures and has a letter of its own.
  const end = textEnd(doc);
  const family = beside ? all.filter((s) => s.level === beside.level && s.from < end && (!over || (s.from >= over.from && s.to <= over.to))) : [];
  const last = family.at(-1);
  const num = last && heads[last.from]!.num;
  const counted = num && family.length > 1 && family.every((s) => heads[s.from]!.num?.style === num.style) ? num : null;
  const plain = own ? withNumber(nodes[0]!, 0, textOf(nodes[0]!).length - textOf(nodes[0]!).replace(/^\s*(?:§\s*|section\s+|article\s+|paragraph\s+|clause\s+)?[\d.]+[.):]?\s*/i, "").length, "") : nodes[0]!;
  if (!counted || plain.content?.[0]?.type !== "text") return { spot: prior?.to ?? next?.from ?? end, nodes: counted ? nodes : [plain, ...nodes.slice(1)] };
  const path = [...counted.path.slice(0, -1), counted.path.at(-1)! + 1];
  const opens = textOf(doc.content[last!.from]!);
  const lead = opens.slice(0, counted.at) + path.join(".") + (/^[.):]?\s*/.exec(opens.slice(counted.at + counted.length))?.[0] ?? " ");
  // What's numbered under it goes with it: "8.1" where the template has "5.1".
  const inner = nodes.slice(1).map((b) => {
    const n = own && numberOf(b, b.type === "heading");
    return n && n.path.length > own.path.length && own.path.every((p, i) => n.path[i] === p) ? withNumber(b, n.at, n.length, [...path, ...n.path.slice(own.path.length)].join(".")) : b;
  });
  return { spot: last!.to, nodes: [withNumber(plain, 0, 0, lead), ...inner] };
}
