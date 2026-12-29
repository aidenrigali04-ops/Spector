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
}

/** The longest request, and the longest thing said about a draft ("shorter, and add a late charge"). */
export const WRITE_REQUEST_MAX = 2_000;
/** The most blocks one request writes, and the most of a draft, in characters, that is sent back to be changed. */
export const WRITE_BLOCKS_MAX = 40;
export const WRITE_DRAFT_MAX = 16_000;
/** The most clients, matters and documents one request brings in. */
export const WRITE_PICKS_MAX = 5;

/** Something the person brought in with @: what's on file about it is read too, as they may see it. */
export interface WritePick {
  kind: "client" | "matter" | "document";
  id: string;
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
      /** Numbers, quoted words and citations that aren't in the request or in what it names: to check before using. */
      unsure: string[];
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

/** The new text as the document's own blocks: items side by side are one list. */
export function writtenContent(blocks: readonly WrittenBlock[], { level, scheme }: WrittenPlace): DocJSON[] {
  const out: DocJSON[] = [];
  let listOf: WrittenKind | null = null;
  for (const { kind, text } of blocks) {
    const words: DocJSON[] = text ? [{ type: "text", text }] : [];
    const paragraph: DocJSON = { type: "paragraph", ...(words.length ? { content: words } : {}) };
    if (kind === "paragraph" || kind === "heading") {
      listOf = null;
      out.push(kind === "heading" ? { type: "heading", attrs: { level }, content: words } : paragraph);
      continue;
    }
    const item: DocJSON = { type: "listItem", content: [paragraph] };
    if (listOf === kind) out.at(-1)!.content!.push(item);
    else out.push(kind === "bullet" ? { type: "bulletList", content: [item] } : { type: "orderedList", ...(scheme ? { attrs: { scheme } } : {}), content: [item] });
    listOf = kind;
  }
  return out;
}

/** The new text as plain lines, to copy or to send back to be changed. */
export const writtenText = (blocks: readonly WrittenBlock[]): string => blocks.map((b) => b.text).join("\n");
