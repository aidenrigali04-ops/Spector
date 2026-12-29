import type { RecordLink } from "../ai-records";
import type { DocJSON } from "./build";
import type { PassageLink } from "./passages";

/*
 * Help me write (Slice 8, Task 39): new text for one place in a document, asked for in a person's own words. The server
 * makes it (packages/brain/src/features/docs/write.ts) as blocks with no formatting of their own, the person reads it
 * first, and the editor puts it in after the block they were in, as their suggestion.
 */

export const WRITTEN_KINDS = ["paragraph", "heading", "bullet", "numbered"] as const;
export type WrittenKind = (typeof WRITTEN_KINDS)[number];

/** One block of new text. Its number or bullet is the list's to draw, never written in it. */
export interface WrittenBlock {
  kind: WrittenKind;
  text: string;
  /** What in it nothing backs, when that's kept for each block (a draft's sections). */
  unsure?: string[];
}

/** The longest request, and the longest thing said about a draft ("shorter, and add a late charge"). */
export const WRITE_REQUEST_MAX = 2_000;
/** The most blocks one request writes, and the most of a draft, in characters, that is sent back to be changed. */
export const WRITE_BLOCKS_MAX = 40;
export const WRITE_DRAFT_MAX = 16_000;
/** The most clients, matters and documents one request brings in. */
export const WRITE_PICKS_MAX = 5;
/** The most changes to one draft that are remembered, the latest ones: what was asked for in them is still asked for. */
export const WRITE_CHANGES_MAX = 20;

/** Something the person brought in with @: what's on file about it is read too, as they may see it. */
export interface WritePick {
  kind: "client" | "matter" | "document";
  id: string;
}

/** A clause of the firm's library, or one of the starters that came with it. */
export interface LibraryClause {
  id: string;
  title: string;
  starter: boolean;
}

export type DocWriting =
  | {
      status: "written";
      blocks: WrittenBlock[];
      /** The document's own passages, and the firm's records, that its facts came from. */
      from: PassageLink[];
      records: RecordLink[];
      /** What it left blank, as each blank says it ("the late charge's rate"). */
      needed: string[];
      /** Days, numbers, quoted words and citations that aren't in what was asked for or in what it names: to check before using. */
      unsure: string[];
      /** Of a drafted section: the same, in the document's title and in the section's name, which are the plan's words. */
      named?: { title: string[]; section: string[] };
      /** It's this clause word for word, and this is what goes in; `blocks` are its lines, to read. `unsure` is then what was asked for and it doesn't say. */
      kept?: LibraryClause & { content: DocJSON };
      /** It started from this clause, with what had to differ changed. */
      basedOn?: LibraryClause;
      /** What that clause has and this doesn't, since only a person places it: a signer's field, a fee table. */
      leftOut?: string[];
      /** Words in an agreement's new text that are one of its variables, and go in as that. */
      live?: { reads: string; key: string }[];
      /** There was more than `WRITE_BLOCKS_MAX` blocks, and this is the first of them. */
      cut?: true;
    }
  /** It couldn't, in its own words ("Select the paragraph you want changed."). */
  | { status: "declined"; why: string }
  /** What came back had nothing in it to use. */
  | { status: "unusable" }
  /** The document is too long to read at once. */
  | { status: "too_long" }
  | { status: "refused" };

/** A blank for something nobody gave: `[NEEDED: the closing date]`, `[AUTHORITY NEEDED: the notice rule]`. */
export const NEEDED = /\[(?:AUTHORITY )?NEEDED:\s*([^\]]*)\]/g;

/** What each blank in `text` asks for, once each, in order. */
export const neededIn = (text: string): string[] => [...new Set([...text.matchAll(NEEDED)].map((m) => m[1]!.trim()).filter(Boolean))];

/** Where the new text goes, as the editor sees it: the level its headings take, and the numbering its items join. */
export interface WrittenPlace {
  level: number;
  scheme: string | null;
}

/** Puts a block after `into`'s last: items side by side are one list, and bullets go under the clause before them. */
function put(into: DocJSON[], { kind, text }: WrittenBlock, scheme: string | null) {
  const paragraph: DocJSON = { type: "paragraph", ...(text ? { content: [{ type: "text", text }] } : {}) };
  if (kind === "paragraph" || kind === "heading") return void into.push(paragraph);
  const last = into.at(-1);
  if (kind === "bullet" && last?.type === "orderedList") return put(last.content!.at(-1)!.content!, { kind, text }, scheme);
  const item: DocJSON = { type: "listItem", content: [paragraph] };
  const type = kind === "bullet" ? "bulletList" : "orderedList";
  if (last?.type === type) last.content!.push(item);
  else into.push({ type, ...(type === "orderedList" && scheme ? { attrs: { scheme } } : {}), content: [item] });
}

/** The new text as the document's own blocks. */
export function writtenContent(blocks: readonly WrittenBlock[], { level, scheme }: WrittenPlace): DocJSON[] {
  const out: DocJSON[] = [];
  for (const block of blocks) {
    if (block.kind === "heading") out.push({ type: "heading", attrs: { level }, content: block.text ? [{ type: "text", text: block.text }] : [] });
    else put(out, block, scheme);
  }
  return out;
}

/**
 * The new text as clauses, for the middle of a numbered list: each heading is one, with what's under it inside it, or
 * without headings each numbered block is.
 */
export function writtenClauses(blocks: readonly WrittenBlock[], { scheme }: WrittenPlace): DocJSON[] {
  const clause: WrittenKind = blocks.some((b) => b.kind === "heading") ? "heading" : "numbered";
  const items: DocJSON[] = [];
  for (const block of blocks) {
    const into = items.at(-1)?.content;
    if (into && block.kind !== clause) put(into, block, scheme);
    else {
      const content: DocJSON[] = [];
      put(content, { kind: "paragraph", text: block.text }, scheme);
      items.push({ type: "listItem", content });
    }
  }
  return items;
}

/** The new text as plain lines, to copy or to send back to be changed. */
export const writtenText = (blocks: readonly WrittenBlock[]): string => blocks.map((b) => b.text).join("\n");
