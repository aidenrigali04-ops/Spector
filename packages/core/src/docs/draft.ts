import type { RecordLink } from "../ai-records";
import type { DocJSON } from "./build";
import { mergeFieldLabel, mergeFieldsIn } from "./merge-fields";
import { passagesOf } from "./passages";
import { TEXT_BLOCK_TYPES } from "./text";
import { NEEDED, writtenContent, type WrittenBlock } from "./write";

/*
 * Draft with AI (Slice 8, Task 40): a whole document from a person's own words and what's on file. First an outline
 * they edit, then its sections one at a time, each put in as it's written. What Spector wrote is marked paragraph by
 * paragraph (`drafted`) until someone changes it or keeps it, so nobody takes a paragraph for read that wasn't.
 */

/** The most sections a draft has, and the longest name of one and the longest line on what it covers. */
export const DRAFT_SECTIONS_MAX = 20;
export const DRAFT_NAME_MAX = 120;
export const DRAFT_COVERS_MAX = 600;
/** A document's own title is no longer than this. */
export const DRAFT_TITLE_MAX = 200;
/** The most that's said of what's not on file. */
export const DRAFT_MISSING_MAX = 12;

export interface DraftSection {
  /** What the outline calls it, and its heading when it has one. */
  name: string;
  /** What it says, in a line or two. */
  covers: string;
  /** Whether its name stands over it in the document: a contract's sections, and not a letter's opening. */
  titled: boolean;
  /** The clause from the library that goes in here word for word, with nothing written for it. */
  clause?: DraftClause;
}

export interface DraftClause {
  id: string;
  title: string;
}

export interface DraftOutline {
  title: string;
  /** Its sections are numbered, as a contract's are. */
  numbered: boolean;
  sections: DraftSection[];
}

export type DocOutlining =
  | {
      status: "outlined";
      /** What the file is called: a letter has no title of its own. */
      called: string;
      outline: DraftOutline;
      /** What the document needs and nothing on file gives ("the closing date"): to say now, or be left blank. */
      missing: string[];
      /** What's on file that it was planned from. */
      records: RecordLink[];
      /** The template for this very kind of document, to start from instead. */
      template?: { id: string; name: string };
    }
  /** It couldn't, in its own words. */
  | { status: "declined"; why: string }
  | { status: "unusable" }
  | { status: "refused" };

/** The paragraph attribute that says Spector wrote it and nobody has read it yet: what in it to check, or an empty list. */
export const DRAFTED = "drafted";

/** What there is to check in a paragraph Spector wrote; null for one that's a person's own. */
export function draftedOf(value: unknown): string[] | null {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : null;
}

/** The paragraph attribute beside it that says which draft it's from, so that one can be taken out without another. */
export const DRAFT_ID = "draftId";

/** What's said of a drafted paragraph: which draft it's from, and what to check in its own words. */
export interface DraftMark {
  id: string;
  unsure?: (text: string) => string[];
}

const wordsIn = (node: DocJSON): string => (node.content ?? []).map((c) => c.text ?? "").join("");

/** Marks every text block of `node`. */
const marked = (node: DocJSON, mark: DraftMark): DocJSON =>
  TEXT_BLOCK_TYPES.has(node.type ?? "")
    ? { ...node, attrs: { ...node.attrs, [DRAFTED]: mark.unsure?.(wordsIn(node)) ?? [], [DRAFT_ID]: mark.id } }
    : { ...node, ...(node.content ? { content: node.content.map((c) => marked(c, mark)) } : {}) };

/** Takes the marks off: what's saved for other documents (a clause) is nobody's draft. */
export function withoutDrafted(node: DocJSON): DocJSON {
  const { [DRAFTED]: checks, [DRAFT_ID]: id, ...attrs } = node.attrs ?? {};
  return {
    ...node,
    ...(checks === undefined && id === undefined ? {} : { attrs }),
    ...(node.content ? { content: node.content.map(withoutDrafted) } : {}),
  };
}

/** How the parts of a drafted document look: numbered sections count 1., and their clauses 1.1, as a contract's do. */
export const DRAFT_SCHEME = "legal";

/** The first lines of a drafted document: its title. `unsure` is what in it nothing gives. */
export const draftTitle = (title: string, id: string, unsure: readonly string[] = []): DocJSON[] => [
  marked({ type: "paragraph", attrs: { namedStyle: "title" }, content: [{ type: "text", text: title }] }, { id, unsure: () => [...unsure] }),
];

/** A section as the document's own blocks: its heading, then what was written, every paragraph marked. */
export function draftedSection({ name, titled }: DraftSection, blocks: readonly WrittenBlock[], { numbered, id, unsure = [] }: { numbered: boolean; id: string; unsure?: readonly string[] }): DocJSON[] {
  const level = numbered ? 1 : 2;
  const checks = new Map<string, string[]>();
  for (const b of blocks) if (b.unsure?.length) checks.set(b.text, [...new Set([...(checks.get(b.text) ?? []), ...b.unsure])]);
  const body = writtenContent(blocks, { level: titled ? Math.min(level + 1, 3) : level, scheme: numbered ? DRAFT_SCHEME : null });
  const heading: DocJSON[] = titled && name.trim() ? [{ type: "heading", attrs: { level }, content: [{ type: "text", text: name.trim() }] }] : [];
  return [...heading.map((h) => marked(h, { id, unsure: () => [...unsure] })), ...body.map((b) => marked(b, { id, unsure: (text) => checks.get(text) ?? [] }))];
}

const TOP_LISTS = new Set(["orderedList", "bulletList", "taskList"]);

/** A number someone typed: "4.", "4.1", "(a)", "Section 4:". */
const TYPED = /^\s*(?:(?:section|article)\s+[\divxlc]+(?:\.\d+)*[.):]?|\d{1,2}(?:\.\d{1,2})+[.)]?|\(?(?:\d{1,2}|[a-z]|[ivxlc]+)[.)])\s+(?=\S)/i;

/** A heading without the number typed in front of it, where the document draws one there. */
function untyped(heading: DocJSON): DocJSON {
  const [start, ...rest] = heading.content ?? [];
  const typed = TYPED.exec(start?.text ?? "")?.[0].length;
  if (!start || !typed) return heading;
  const left = start.text!.slice(typed);
  return { ...heading, content: [...(left ? [{ ...start, text: left }] : []), ...rest] };
}

/**
 * A clause's paragraphs as the numbered clauses of the heading they're under: 1.1, 1.2. A list after one goes under
 * it, and one with none before it is numbered itself. Under no heading (a letter's opening, a signature block), and
 * where the paragraphs have numbers typed in them already, nothing is numbered. No word changes.
 */
function numberedClause(blocks: readonly DocJSON[], headed: boolean): DocJSON[] {
  const out: DocJSON[] = [];
  const typed = blocks.some((b) => b.type === "paragraph" && TYPED.test(wordsIn(b)));
  let items: DocJSON[] | null = null;
  let under = headed;
  for (const block of blocks) {
    if (block.type === "heading") under = true;
    if (typed || !under) out.push(block);
    else if (block.type === "paragraph" && block.content?.length) {
      const item: DocJSON = { type: "listItem", content: [block] };
      if (items) items.push(item);
      else out.push({ type: "orderedList", attrs: { scheme: DRAFT_SCHEME }, content: (items = [item]) });
    } else if (items && TOP_LISTS.has(block.type ?? "")) items.at(-1)!.content!.push(block);
    else {
      items = null;
      out.push(block.type === "orderedList" ? { ...block, attrs: { ...block.attrs, scheme: DRAFT_SCHEME } } : block);
    }
  }
  return out;
}

/**
 * A section that's a clause from the library, word for word, every paragraph marked: somebody has yet to read that it
 * fits. The heading it starts with is the section's; without one, the section's name is, when the outline gives it one,
 * and `unsure` is what in that nothing gives.
 */
export function clauseSection({ name, titled }: DraftSection, blocks: readonly DocJSON[], { numbered, id, unsure = [] }: { numbered: boolean; id: string; unsure?: readonly string[] }): DocJSON[] {
  const level = numbered ? 1 : 2;
  const levelOf = (b: DocJSON) => Number(b.attrs?.level) || 1;
  const own = blocks[0]?.type === "heading";
  const headed = own || (titled && Boolean(name.trim()));
  const top = own ? levelOf(blocks[0]!) : Math.min(...blocks.flatMap((b) => (b.type === "heading" ? [levelOf(b)] : [])), 3);
  const shift = level + (headed && !own ? 1 : 0) - top;
  const body = blocks.map((b) => (b.type === "heading" ? { ...(numbered ? untyped(b) : b), attrs: { ...b.attrs, level: Math.min(3, Math.max(1, levelOf(b) + shift)) } } : b));
  const heading: DocJSON[] = headed && !own ? [{ type: "heading", attrs: { level }, content: [{ type: "text", text: name.trim() }] }] : [];
  return [...heading.map((h) => marked(h, { id, unsure: () => [...unsure] })), ...(numbered ? numberedClause(body, headed) : body).map((b) => marked(b, { id }))];
}

export interface DraftedLeft {
  /** How many paragraphs Spector wrote are still to be read. */
  paragraphs: number;
  /** Of those, how many have something to check. */
  toCheck: number;
}

/** How much of a document Spector put there and nobody has kept or changed yet. An empty line isn't counted. */
export function draftedLeft(content: DocJSON): DraftedLeft {
  const left: DraftedLeft = { paragraphs: 0, toCheck: 0 };
  const visit = (node: DocJSON) => {
    const drafted = TEXT_BLOCK_TYPES.has(node.type ?? "") && node.content?.length ? draftedOf(node.attrs?.[DRAFTED]) : null;
    if (drafted) {
      left.paragraphs++;
      if (drafted.length) left.toCheck++;
    }
    node.content?.forEach(visit);
  };
  visit(content);
  return left;
}

export interface Unfinished extends DraftedLeft {
  /** What each blank still to fill asks for, in the document's order, then the merge fields nothing filled. The same blank twice is two to fill. */
  blanks: string[];
}

/** The document without what's only suggested in. */
const standing = (node: DocJSON): DocJSON =>
  node.content ? { ...node, content: node.content.filter((c) => !c.marks?.some((m) => m.type === "insertion")).map(standing) } : node;

/**
 * What's left to do in a document before it goes to anyone: paragraphs Spector wrote that nobody has read, and blanks
 * nobody has filled, footnotes' too. A blank that's only suggested isn't in what goes out. Null when nothing is left.
 */
export function unfinishedIn(content: DocJSON): Unfinished | null {
  const lines = passagesOf(content).flatMap(({ runs, notes }) => [runs, ...notes]);
  const blanks = lines.flatMap((runs) => [...runs.flatMap((r) => (r.change === "added" ? [] : [r.text])).join("").matchAll(NEEDED)].map((m) => m[1]!.trim()));
  blanks.push(...mergeFieldsIn(standing(content)).map(mergeFieldLabel));
  const left = draftedLeft(content);
  return left.paragraphs || blanks.length ? { ...left, blanks } : null;
}

/** What's still to check in what Spector wrote: no source for anything it writes next. */
export function draftedDoubts(content: DocJSON): string[] {
  const all = TEXT_BLOCK_TYPES.has(content.type ?? "") ? (draftedOf(content.attrs?.[DRAFTED]) ?? []) : [];
  return [...new Set([...all, ...(content.content ?? []).flatMap(draftedDoubts)])];
}
