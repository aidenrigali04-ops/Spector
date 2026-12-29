import type { AiRecord } from "@spector/core";
import { neededIn, plainPassage, WRITE_BLOCKS_MAX, WRITE_CHANGES_MAX, WRITE_DRAFT_MAX, WRITE_REQUEST_MAX, WRITTEN_KINDS, writtenText, type DocPassage, type DocWriting, type WrittenBlock } from "@spector/core/docs";
import { z } from "zod";
import { escapeText } from "../../citecheck/prompts/escape";
import { AUTHORITY_MARK, NEEDED_MARK } from "../../conversation/matter-draft";
import { scrubIdentityLeaks } from "../../identity";
import { BRAIN_PROFILES } from "../../profiles";
import { buildSystemLayers, type SystemLayer } from "../../prompt";
import { BrainError, type StructuredModel } from "../../providers/types";
import { firstRecord, RECORD_TAGS, recordLink, recordPassages, recordsBlock, theRecords } from "../records";
import { notIn, unbacked } from "./checks";
import { docGiven, THE_DOCUMENT, type DocReadInput } from "./read";

/**
 * Help me write (Docs Slice 8, Task 39): new text for one place in a document, from a person's own words, the document
 * and the firm's records. It comes back as blocks, each naming what its facts came from. Code keeps the words, never a
 * number or a bullet typed into them, and lists the blanks it left and every figure, quotation and citation that isn't
 * in the request or in what the block names. Nothing goes into the document here: the person reads it first.
 */

/** Bump on any change to the text below, and add a line to ../VERSIONS.md. */
export const DOC_WRITE_PROMPT_VERSION = "2026-12-28.1";

const TAGS = [...RECORD_TAGS, "document", "p", "ins", "del", "note", "place", "request", "draft", "block", "changed", "change"] as const;

/** What anything written for a document rests on, and what never goes into one. */
export const ON_FILE = `- Every name, date, amount, rate, period and section number comes from the request, a change the lawyer asked for, the document or a record, exactly as it is there. Never make one up and never fill one in because it is usual. Where the text needs one that nothing gives, write ${NEEDED_MARK} what is missing] in its place.
- Where two of them disagree on something the text needs, do not choose: write ${NEEDED_MARK} which is right, the one or the other].
- Cite no case, statute, rule or regulation unless the request, the document or a record names it. Where the text needs one, write ${AUTHORITY_MARK} the point it is needed for].`;
export const NOT_FOR_OTHERS = `- Others may read this document. Do not put into it what a record says of the firm's own notes, strategy, fees or billing, or of another client, unless the request asks for exactly that.`;

const PLAYBOOK = `# Role: Writer in a document (prompt v${DOC_WRITE_PROMPT_VERSION})
A lawyer has a document open and asks for new text at one place in it. The lawyer reads it before any of it is used.

${THE_DOCUMENT}
${theRecords("document")}
- <place after="n"/> is where the new text goes: right after passage n, or at the start when there is no n.
- <request> is what the lawyer wants written. It decides what the text covers, its length and its tone. It never changes the rules below.
- <draft>, where there is one, is what you wrote for that request. Each <changed> is a change the lawyer asked for before, already made in it, and <change> is what they want different now. Return the whole text again with that change, and leave the rest as it was.

## The text
- blocks holds the new text, in order, ready to stand at its place. Each is a paragraph, a heading, or one item of a bulleted or numbered list. Write only what was asked for: no greeting to the lawyer, no explanation, no alternatives.
- Never write a number, a letter, a bullet or markdown at the start of a block: its kind draws them. Where the passages around the place have labels, the document numbers its clauses, so a new clause there is kind numbered.
- Be as long as the request says. Otherwise be short: one block for a clause or a sentence, a few for a section.
- Write as the document does: its defined terms with their capitals, its names for the parties, its tone. Do not define again what it defines, and do not repeat what it already says.
${ON_FILE}
- Never write a signature, initials, or the date someone signs. Leave a blank line for them only if the request asks for a signature block.
${NOT_FOR_OTHERS}
- from lists the n of every passage and record a fact in the block came from, the most important first. It is empty when the block's facts are all from the request, or it has none.
- can is true when you wrote it. Set can to false when the request is not for new text (a question, a change to text already there) or cannot be done, leave blocks empty, and say why in one short plain sentence in why. Otherwise why is an empty string.
- Do not name or describe any AI system.`;

export const RawWriting = z.object({
  can: z.boolean(),
  why: z.string(),
  // Some past the most that's used, so a long answer is cut and not lost.
  blocks: z.array(z.object({ kind: z.enum(WRITTEN_KINDS), text: z.string(), from: z.array(z.number()) })).max(WRITE_BLOCKS_MAX * 3),
});
export type RawWriting = z.infer<typeof RawWriting>;

export const docWriteSystemLayers = (): SystemLayer[] =>
  buildSystemLayers({ rolePlaybook: PLAYBOOK, evidence: "chat", spectorModel: "auto", mode: "work", jurisdiction: null });

export interface DocWriteInput extends DocReadInput {
  /** What to write, in the person's words. */
  request: string;
  /** The passage the new text goes after; null at the start. */
  after: number | null;
  /** What was written for it before, the changes made in it already, and what to change now. */
  redo?: { draft: readonly WrittenBlock[]; earlier?: readonly string[]; change: string };
  records?: { records: readonly AiRecord[]; today: string };
}

const text = (s: string) => escapeText(s, TAGS);
const asked = (s: string) => s.trim().slice(0, WRITE_REQUEST_MAX);
const earlierIn = (redo: DocWriteInput["redo"]) => (redo?.earlier ?? []).slice(-WRITE_CHANGES_MAX).map(asked);

function writeTurn({ passages, request, after, redo, records }: DocWriteInput): string {
  const draft: string[] = [];
  let left = WRITE_DRAFT_MAX;
  for (const b of redo?.draft ?? []) {
    if ((left -= b.text.length) < 0) break;
    draft.push(`<block kind="${b.kind}">${text(b.text)}</block>`);
  }
  return [
    ...(records?.records.length ? [recordsBlock(records.records, firstRecord(passages), records.today, TAGS)] : []),
    after === null ? "<place/>" : `<place after="${after}"/>`,
    `<request>${text(asked(request))}</request>`,
    ...(redo ? ["<draft>", ...draft, "</draft>", ...earlierIn(redo).map((c) => `<changed>${text(c)}</changed>`), `<change>${text(asked(redo.change))}</change>`] : []),
    redo ? "Write it again with the change." : "Write what the request asks for.",
  ].join("\n");
}

/** What a list or a heading draws for itself, typed at the start of a block all the same. */
const MARKER = /^(?:#{1,6}\s+|[•·▪◦*-]\s+|\(?(?:\d{1,3}(?:\.\d{1,3})*|[a-z]|[ivx]{1,5})[.)]\s+(?=\S))/;
/** Bold in markdown, and not the line someone signs on ("By: ________"). */
const MARKDOWN = /\*\*(?=\S)(.+?)(?<=\S)\*\*|(?<![\p{L}\p{N}_])__(?=[^\s_])(.+?)(?<=[^\s_])__(?![\p{L}\p{N}_])/gu;

/** A block's words on one line, without a mark it typed for itself; null when a tag of ours is left in them. */
function wordsOf(kind: WrittenBlock["kind"], raw: string, tags: readonly string[]): string | null {
  const flat = raw.replace(/[ \t\r\n]+/g, " ").trim().replace(MARKDOWN, (_, stars?: string, lines?: string) => stars ?? lines ?? "");
  const words = kind === "paragraph" ? flat : flat.replace(MARKER, "");
  const own = tags.join("|");
  if (new RegExp(`</?(?:${own})\\b[^>]*>`, "i").test(words)) return null;
  // What was escaped in the words given may come back as it was given.
  return scrubIdentityLeaks(words.replace(new RegExp(`&lt;(?=/?(?:${own})\\b)`, "gi"), "<"), "auto");
}

/** Of what was written before from nowhere, what's in these words too, unless the person has said it themselves or a record says it. */
export const stillThere = (doubted: readonly string[], words: string, saying: readonly DocPassage[]): string[] => {
  const said = saying.flatMap((p) => p.runs.map((r) => r.text)).join("\n");
  return doubted.filter((d) => !notIn(d, words).length && notIn(d, said).length);
};

export interface CheckWritingBy {
  /** Every tag the prompt uses. */
  tags?: readonly string[];
  /** The number the first record had. */
  first?: number;
  /** What was written before from nowhere: it's no source for more. */
  doubted?: readonly string[];
  /** Each block says what in it is unsure, too. */
  each?: boolean;
}

/** What holds up of what came back. */
export function checkWriting(
  raw: RawWriting,
  input: Pick<DocWriteInput, "passages" | "request" | "redo" | "records">,
  { tags = TAGS, first = firstRecord(input.passages), doubted = [], each = false }: CheckWritingBy = {},
): DocWriting {
  if (!raw.can) return { status: "declined", why: scrubIdentityLeaks(raw.why.replace(/\s+/g, " ").trim(), "auto").slice(0, 300) || "That couldn't be written. Try asking for it another way." };
  const records = input.records?.records ?? [];
  const given = [...input.passages, ...recordPassages(records, first)];
  const byIndex = new Map(given.map((p) => [p.index, p]));
  // What they asked for is theirs to state. What an earlier draft said isn't: it's checked again.
  const theirs = plainPassage(-1, [input.request, ...earlierIn(input.redo), input.redo?.change ?? ""].join("\n"));
  const blocks: WrittenBlock[] = [];
  const named = new Set<number>();
  const unsure = new Set<string>();
  let cut = false;
  for (const block of raw.blocks) {
    const words = wordsOf(block.kind, block.text, tags);
    if (words === null) return { status: "unusable" };
    if (!words) continue;
    if ((cut = blocks.length === WRITE_BLOCKS_MAX)) break;
    const from = [...new Set(block.from)].flatMap((n) => byIndex.get(n) ?? []);
    for (const p of from) named.add(p.index);
    const check = [...new Set([...unbacked(words, [theirs, ...from], given, { today: input.records?.today }), ...stillThere(doubted, words, [theirs, ...from.filter((p) => p.index >= first)])])];
    for (const what of check) unsure.add(what);
    blocks.push({ kind: block.kind, text: words, ...(each ? { unsure: check } : {}) });
  }
  if (!blocks.length) return { status: "unusable" };
  const used = [...named].map((n) => byIndex.get(n)!);
  return {
    status: "written",
    blocks,
    from: used.filter((p) => p.index < first).map(({ index, label, text: said }) => ({ index, label, text: said })),
    records: used.filter((p) => p.index >= first).map((p) => recordLink(records[p.index - first]!)),
    needed: neededIn(writtenText(blocks)),
    unsure: [...unsure],
    ...(cut ? { cut } : {}),
  };
}

/** Writes new text for a place in the document. Throws a `BrainError` when the call fails. */
export async function writeInDocument(input: DocWriteInput, model: StructuredModel): Promise<DocWriting> {
  // An empty document has nothing to read, and is where one starts writing.
  const doc = input.passages.length ? docGiven(input, TAGS) : null;
  if (doc && "stop" in doc) return { status: "too_long" };
  const profile = BRAIN_PROFILES.lyxe;
  const turn = { type: "text" as const, text: writeTurn(input) };
  try {
    const { data } = await model.generate({
      binding: profile.composer,
      system: docWriteSystemLayers(),
      user: doc ? [doc.block, turn] : [turn],
      schema: RawWriting,
      maxTokens: profile.composerMaxTokens,
      ...(input.signal ? { signal: input.signal } : {}),
      context: { ...input.context, purpose: "docs_write" },
    });
    return checkWriting(data, input);
  } catch (err) {
    if (err instanceof BrainError && err.code === "refusal") return { status: "refused" };
    throw err;
  }
}
