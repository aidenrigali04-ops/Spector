import { leftBehind, liveIn, withoutStandIns, type StandIns } from "@spector/core/agreements";
import { WRITE_CHANGES_MAX, WRITE_DRAFT_MAX, WRITE_REQUEST_MAX, writtenText, type DocWriting, type LibraryClause, type WrittenBlock } from "@spector/core/docs";
import { z } from "zod";
import { escapeAttr, escapeText } from "../../citecheck/prompts/escape";
import { AUTHORITY_MARK, NEEDED_MARK } from "../../conversation/matter-draft";
import { BRAIN_PROFILES } from "../../profiles";
import { buildSystemLayers, type SystemLayer } from "../../prompt";
import type { StructuredModel } from "../../providers/types";
import { notIn } from "../docs/checks";
import { docGiven, orRefused, THE_DOCUMENT } from "../docs/read";
import { checkWriting, RawWriting, type DocWriteInput } from "../docs/write";
import { firstRecord, RECORD_TAGS, recordsBlock, theRecords } from "../records";

/**
 * A clause for an agreement that's still a draft (AI in Agreements, part 2), from a lawyer's own words. What the firm
 * keeps comes first: a clause of its library that says what was asked is used word for word, and the model only names it,
 * since code puts it in from the library. Where the firm has one and the terms asked for differ, the new text starts from
 * it. Otherwise it's written, as Help me write does for a document, and the same code checks it. Nothing goes into the
 * agreement here: the lawyer reads it first.
 */

/** Bump on any change to the text below, and add a line to ../VERSIONS.md. */
export const AGREEMENT_WRITE_PROMPT_VERSION = "2026-12-29.1";

const TAGS = [...RECORD_TAGS, "document", "p", "ins", "del", "note", "client", "library", "clause", "place", "request", "draft", "block", "changed", "change"] as const;

const PLAYBOOK = `# Role: Clause writer (prompt v${AGREEMENT_WRITE_PROMPT_VERSION})
A lawyer is drafting an agreement and asks for a clause, or other new text, at one place in it. The firm's client, and whoever else signs, will read it and be bound by it. The lawyer reads it before any of it is used.

${THE_DOCUMENT}
${theRecords("agreement")}
- The document is the agreement. <client> is the firm's client it is made for, who is often the other party to it: the firm writes an engagement letter to its own client.
- <library>, where there is one, holds clauses the firm keeps. Each has its number n, its title, by ("firm" for the firm's own, "starter" for one that came with the product) and its text as it reads in this agreement. cut="yes" means only its start is given.
- In the agreement and the library, a name alone in square brackets, like [Hourly rate], stands for a value that is not filled in yet, and one like [Initials, for the client to fill in] for a field a signer fills in.
- <place after="n"/> is where the new text goes: right after passage n, or at the end of the section n is in when the text starts with a heading. Without n it goes at the start.
- <request> is what the lawyer wants. It decides what the text covers, its length and its tone. It never changes the rules below.
- <draft>, where there is one, is what you wrote for that request. Each <changed> is a change the lawyer asked for before, already made in it, and <change> is what they want different now. Return the whole text again with that change, and leave the rest as it was.

## The firm's own clause first
- Where a clause of the library says what the lawyer asks for, in an agreement of this kind, use it: clause is its n, exact is true, and blocks and from are empty. It goes in word for word from the library, so do not copy it out. Where two do, choose the firm's own over a starter. Where the lawyer names a clause, it is that one.
- Where a clause of the library is on the very subject but the lawyer, the agreement or a record gives different terms, write the text from it: clause is its n, exact is false, and blocks holds its text with only what has to differ changed.
- Otherwise clause is 0, exact is false, and you write the text. A clause that is only on a related subject, or that the agreement already has, is not one to use.

## The text
- blocks holds the new text, in order. Each is a paragraph, a heading, or one item of a bulleted or numbered list. Write only what was asked for: no greeting to the lawyer, no explanation, no alternatives.
- Give a clause a heading where the agreement's sections have them, in the same style. Never write a number, a letter, a bullet or markdown at the start of a block: its kind draws them.
- Be as long as the request says. Otherwise be short: a heading and one paragraph for a clause.
- Write as the agreement does: its defined terms with their capitals, its names for the parties, its tone. Do not define again what it defines, and do not repeat or contradict what it already says.
- Every name, date, amount, rate, period and section number comes from the request, a change the lawyer asked for, the agreement, the library's clause or a record, exactly as it is there. Never make one up and never fill one in because it is usual. Where the text needs one that nothing gives, write ${NEEDED_MARK} what is missing] in its place.
- Where the text needs a value that is not filled in yet, give its name in its brackets just as it is there. Leave out what stands for a field.
- Where two of them disagree on something the text needs, do not choose: write ${NEEDED_MARK} which is right, the one or the other].
- Cite no case, statute, rule or regulation unless the request, the agreement or a record names it. Where the text needs one, write ${AUTHORITY_MARK} the point it is needed for].
- Where the agreement is between the firm and its own client, never take a right away from the client or limit what the firm answers to them for, unless the request asks for exactly that.

## What never goes in
- A signature, a line or block to sign on, initials, the date someone signs, an answer in a field someone fills in, or words that say someone has already signed, consented or approved. The lawyer places those from the Fields tab: where that is what the request asks for, set can to false and say so.
- What a record says of the firm's own notes, its strategy, its view of the client, or another client. Use a record only for a fact the agreement itself should state.
- That the agreement, or any part of it, is valid, enforceable, complete or compliant.

## The answer
- from lists, for each block, the n of every passage and record a fact in it came from, the most important first. It is empty when the block's facts are all from the request or the library's clause, or it has none.
- can is true when you wrote it or named a clause. Set can to false when the request is not for new text (a question, a change to text already there), asks for something that never goes in, or cannot be done. Then leave blocks empty, set clause to 0, and say why in one short plain sentence in why. Otherwise why is an empty string.
- Do not name or describe any AI system.`;

export const RawAgreementWriting = RawWriting.extend({ clause: z.number(), exact: z.boolean() });
export type RawAgreementWriting = z.infer<typeof RawAgreementWriting>;

export const agreementWriteSystemLayers = (): SystemLayer[] =>
  buildSystemLayers({ rolePlaybook: PLAYBOOK, evidence: "chat", spectorModel: "auto", mode: "work", jurisdiction: null });

/** A clause of the library, as it reads in this agreement. */
export interface OfferedClause {
  id: string;
  title: string;
  by: "firm" | "starter";
  lines: readonly WrittenBlock[];
  /** What its variables and fields read as in those lines. */
  stands: StandIns;
}

export interface AgreementWriteInput extends DocWriteInput {
  /** What the agreement's own variables and fields read as in its passages. */
  stands: StandIns;
  /** The client the agreement is for. */
  client: string | null;
  /** What the firm keeps that may say it, likeliest first. Left out when the lawyer wants one written, or a change to what came back. */
  clauses?: readonly OfferedClause[];
  /** With `redo`: the clause that what came back was, or was written from. */
  startedFrom?: OfferedClause;
}

export type AgreementWriting =
  /** The library has it: `lacks` is what the lawyer asked for, figure for figure, that it doesn't say. */
  | { status: "clause"; clause: LibraryClause; lacks: string[] }
  /** Never with `kept`: that's for whoever holds the library to fill in. */
  | DocWriting;

const text = (s: string) => escapeText(s, TAGS);
const asked = (s: string) => s.trim().slice(0, WRITE_REQUEST_MAX);

/** The most of the library one request is given, in characters, and of one clause in it. */
const LIBRARY_MAX = 24_000;
const CLAUSE_MAX = 3_000;

/** The clauses that fit, in the order they came: the likeliest are first, so what's left out matters least. Only one of these can be named. */
function offeredOf({ clauses = [], redo }: Pick<AgreementWriteInput, "clauses" | "redo">): (OfferedClause & { shown: string; cut: boolean })[] {
  // A change is to what's there, whatever it started from.
  if (redo) return [];
  const out: (OfferedClause & { shown: string; cut: boolean })[] = [];
  let left = LIBRARY_MAX;
  for (const c of clauses) {
    const said = writtenText(c.lines);
    const shown = said.slice(0, CLAUSE_MAX);
    if ((left -= shown.length) < 0) break;
    out.push({ ...c, shown, cut: shown.length < said.length });
  }
  return out;
}

const libraryBlock = (offered: ReturnType<typeof offeredOf>): string[] =>
  offered.length ? ["<library>", ...offered.map((c, i) => `<clause n="${i + 1}" title="${escapeAttr(c.title)}" by="${c.by}"${c.cut ? ' cut="yes"' : ""}>${text(c.shown)}</clause>`), "</library>"] : [];

function writeTurn({ passages, client, clauses, request, after, redo, records }: AgreementWriteInput): string {
  const draft: string[] = [];
  let left = WRITE_DRAFT_MAX;
  for (const b of redo?.draft ?? []) {
    if ((left -= b.text.length) < 0) break;
    draft.push(`<block kind="${b.kind}">${text(b.text)}</block>`);
  }
  return [
    ...(records?.records.length ? [recordsBlock(records.records, firstRecord(passages), records.today, TAGS)] : []),
    ...(client ? [`<client>${text(client)}</client>`] : []),
    ...libraryBlock(offeredOf({ clauses, redo })),
    after === null ? "<place/>" : `<place after="${after}"/>`,
    `<request>${text(asked(request))}</request>`,
    ...(redo
      ? ["<draft>", ...draft, "</draft>", ...(redo.earlier ?? []).slice(-WRITE_CHANGES_MAX).map((c) => `<changed>${text(asked(c))}</changed>`), `<change>${text(asked(redo.change))}</change>`]
      : []),
    redo ? "Write it again with the change." : "Give the clause the request asks for.",
  ].join("\n");
}

/** A line to sign on, or a signature typed out: the signer's to give, in a field the lawyer places. */
const SIGNS = /_{3,}|(?<![\p{L}\p{N}])\/s\/(?![\p{L}\p{N}])/iu;
const NOT_SIGNED_HERE = "Spector doesn't write signature lines. Place a signature, initials or a date from the Fields tab.";

const asLibrary = ({ id, title, by }: OfferedClause): LibraryClause => ({ id, title, starter: by === "starter" });

/** What holds up of what came back. */
export function checkAgreementWriting(raw: RawAgreementWriting, input: AgreementWriteInput): AgreementWriting {
  const found = raw.can ? offeredOf(input)[raw.clause - 1] : undefined;
  if (found && raw.exact) return { status: "clause", clause: asLibrary(found), lacks: notIn(input.request, `${found.title}\n${writtenText(found.lines)}`) };
  const from = input.redo ? input.startedFrom : found;
  // The firm's own clause is a source, like the request: what it says isn't something to check.
  const said = from ? writtenText(from.lines) : "";
  // What stood in for a field or an empty variable was ours, and is no text for the agreement.
  const stands = [input.stands, ...(from ? [from.stands] : [])];
  const blocks = raw.blocks.map((b) => ({ ...b, text: withoutStandIns(b.text, stands) }));
  const writing = checkWriting({ ...raw, blocks }, from ? { ...input, request: `${input.request}\n${said}` } : input, { tags: TAGS });
  if (writing.status !== "written") return writing;
  if (writing.blocks.some((b) => SIGNS.test(b.text))) return { status: "declined", why: NOT_SIGNED_HERE };
  const live = liveIn(writtenText(writing.blocks), input.stands, from && { stands: from.stands, text: said });
  const leftOut = from ? leftBehind(from.stands) : [];
  return {
    ...writing,
    needed: [...new Set([...writing.needed, ...live.filter((v) => v.empty).map((v) => v.reads.slice(1, -1))])],
    ...(live.length ? { live: live.map(({ reads, key }) => ({ reads, key })) } : {}),
    ...(from ? { basedOn: asLibrary(from) } : {}),
    ...(leftOut.length ? { leftOut } : {}),
  };
}

/** Finds or writes new text for a place in the agreement. Throws a `BrainError` when the call fails. */
export async function writeInAgreement(input: AgreementWriteInput, model: StructuredModel): Promise<AgreementWriting> {
  // One with nothing in it yet has nothing to read.
  const doc = input.passages.length ? docGiven(input, TAGS) : null;
  if (doc && "stop" in doc) return { status: "too_long" };
  const profile = BRAIN_PROFILES.lyxe;
  const turn = { type: "text" as const, text: writeTurn(input) };
  try {
    const { data } = await model.generate({
      binding: profile.composer,
      system: agreementWriteSystemLayers(),
      user: doc ? [doc.block, turn] : [turn],
      schema: RawAgreementWriting,
      maxTokens: profile.composerMaxTokens,
      ...(input.signal ? { signal: input.signal } : {}),
      context: { ...input.context, purpose: "agreements_write" },
    });
    return checkAgreementWriting(data, input);
  } catch (err) {
    return orRefused(err);
  }
}
