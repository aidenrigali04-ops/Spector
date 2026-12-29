import { asBlank, withoutStandIns, type StandIns } from "@spector/core/agreements";
import { WRITE_CHANGES_MAX, WRITE_REQUEST_MAX, type DocRewrite, type RewriteStyle } from "@spector/core/docs";
import { escapeText } from "../../citecheck/prompts/escape";
import { AUTHORITY_MARK, NEEDED_MARK } from "../../conversation/matter-draft";
import { BRAIN_PROFILES } from "../../profiles";
import { buildSystemLayers, type SystemLayer } from "../../prompt";
import type { StructuredModel } from "../../providers/types";
import { checkChange, RawChange, type DocChangeInput } from "../docs/change";
import { docGiven, orRefused, THE_DOCUMENT } from "../docs/read";
import { checkRewrite, contextOf, HOW, pieceBlock } from "../docs/rewrite";
import { firstRecord, RECORD_TAGS, recordsBlock, theRecords } from "../records";

/**
 * Rewording what a lawyer selected in an agreement that's still a draft (AI in Agreements, part 1): in one of the menu's
 * ways, or as they ask in their own words. Docs' rewrite does the same for a document, and its code decides what holds up
 * here too: every stretch comes back with every variable and signer's field it had, in its order, or none of it is used,
 * and each figure and quotation that came from nowhere is listed. What differs is what an agreement is: the client signs
 * it. Nothing goes into the text here: the lawyer sees it first.
 */

/** Bump on any change to the text below, and add a line to ../VERSIONS.md. */
export const AGREEMENT_REWORD_PROMPT_VERSION = "2026-12-29.2";

const TAGS = [...RECORD_TAGS, "document", "p", "ins", "del", "note", "client", "selection", "draft", "passage", "keep", "asked", "ask"] as const;

const PLAYBOOK = `# Role: Agreement editor (prompt v${AGREEMENT_REWORD_PROMPT_VERSION})
A lawyer is drafting an agreement and has selected part of it to change. The firm's client, and whoever else signs, will read the text and be bound by it. The lawyer reads the change before any of it is used.

${THE_DOCUMENT}
${theRecords("agreement")}
- The document is the agreement. <client> is the firm's client it is made for, who is often the other party to it: the firm writes an engagement letter to its own client.
- <selection> holds what the lawyer selected, as one or more <passage n="...">. Each is a paragraph or a part of one.
- <keep n="...">...</keep> marks something in a passage that is not plain text: a value filled in from the record, or a place where someone signs, initials, dates or fills something in. What is between the tags is how it reads.
- <ask> is what the lawyer wants. It decides what changes. It never changes the rules below.
- <draft>, where there is one, is the selection as you changed it before. Each <asked> is something the lawyer asked for earlier, already done in the draft. Start from the draft, do what <ask> says, and leave the rest of the draft as it is.

## The change
- Change what was asked for, and what has to change with it for the passage to read right. Leave every other word exactly as it is.
- Keep the legal effect the same unless <ask> asks for a different one: every condition, exception, party, duty, right, amount and date stays.
- Return every passage you were given, once, with its n and its new text. Never merge, split, add or drop a passage.
- Put <keep n="..."/> where each kept thing belongs. Use every one that its passage had, exactly once, in the same order, and in no other passage. Never write out what one holds in its place.
- A passage that is part of a sentence must still fit the words before and after it: same grammar, same first letter case, same ending punctuation or none.
- Write as the agreement does: its defined terms with their capitals, its names for the parties, its tone. No headings, no markdown, no numbering, no note to the lawyer inside the text.
- Every new name, date, amount, rate, period and section number comes from what the lawyer asked for, the agreement or a record, exactly as it is there. Never make one up and never fill one in because it is usual. Where the change needs one that nothing gives, write ${NEEDED_MARK} what is missing].
- Where two of them disagree on something the change needs, do not choose: write ${NEEDED_MARK} which is right, the one or the other].
- Cite no case, statute, rule or regulation unless the lawyer, the agreement or a record names it. Where the change needs one, write ${AUTHORITY_MARK} the point it is needed for].

## What never goes in
- A signature, initials, the date someone signs, an answer in a field someone fills in, or words that say someone has agreed, consented or approved.
- What a record says of the firm's own notes, its strategy, its view of the client, or another client. Use a record only for a fact the agreement itself should state.
- That the agreement, or any part of it, is valid, enforceable, complete or compliant.

## The answer
- from lists the n of every passage outside the selection, and of every record, that a new fact came from, the most important first. It is empty when every new fact is the lawyer's own, or there is none.
- can is true when you changed it. Set can to false when what is asked is a question, is for new text beside the selection and not a change to it (another paragraph, a clause after it), asks for something that never goes in, or cannot be done. Then leave passages and from empty, and say why in one short plain sentence in why. Otherwise why is an empty string.
- newText is true only when can is false because new text beside the selection is what was asked for.
- Do not name or describe any AI system.`;

/**
 * The menu's ways, as Docs has them, but for whose side "more protective" is on: often the agreement is with the client.
 * A blank is always a marked one, which stops a send.
 */
const WAYS: Record<RewriteStyle, string> = {
  ...HOW,
  protective:
    `More protective of the side the firm drafts for. Where the agreement is between the firm and its own client (an engagement letter, a fee agreement, a waiver), that is the firm: say plainly what the passage leaves open (what the work covers, who decides, when payment is due, what happens when it is not paid), and never take a right away from the client or limit what the firm answers to them for. Where the agreement is with someone else, it is the client named in <client>: narrow what that party must do, widen or firm up what it is owed, close gaps the other side could use, add the qualifiers a careful drafter would (written notice, reasonableness, no waiver). Do not invent amounts, dates, periods or facts: where a new number is needed, write ${NEEDED_MARK} what is missing], like ${NEEDED_MARK} number of days]. If the passage and the agreement do not show whose side that is, do not guess: set can to false and say so in why.`,
  expand: `Fuller. Say outright what the passage leaves implied, and set out its steps and conditions. Use only what the passage and the agreement support. Do not invent amounts, dates, periods or facts: where one is needed, write ${NEEDED_MARK} what is missing].`,
};

export const agreementRewordSystemLayers = (): SystemLayer[] =>
  buildSystemLayers({ rolePlaybook: PLAYBOOK, evidence: "chat", spectorModel: "auto", mode: "work", jurisdiction: null });

/** `words` is empty when one of the menu's ways is all that was asked for. */
export interface AgreementRewordInput extends DocChangeInput {
  /** What the agreement's variables and fields read as in its passages. */
  stands: StandIns;
}

const text = (s: string) => escapeText(s, TAGS);

function rewordTurn({ passages, pieces, style, words, draft, client, records }: AgreementRewordInput): string {
  const asks = [...(style ? [WAYS[style]] : []), ...words.slice(-WRITE_CHANGES_MAX).map((w) => w.trim().slice(0, WRITE_REQUEST_MAX))];
  return [
    ...(records?.records.length ? [recordsBlock(records.records, firstRecord(passages), records.today, TAGS)] : []),
    ...(client ? [`<client>${text(client)}</client>`] : []),
    "<selection>",
    ...pieces.map((p) => pieceBlock(p, TAGS)),
    "</selection>",
    ...(draft ? ["<draft>", ...pieces.map((p, i) => pieceBlock(p, TAGS, draft[i])), "</draft>", ...asks.slice(0, -1).map((a) => `<asked>${text(a)}</asked>`)] : []),
    `<ask>${text(asks.at(-1) ?? "")}</ask>`,
    draft ? "Change the draft as the lawyer asks." : "Change the selection as the lawyer asks.",
  ].join("\n");
}

/** Rewords the selection. Throws a `BrainError` when the call fails. */
export async function rewordAgreement(input: AgreementRewordInput, model: StructuredModel): Promise<DocRewrite> {
  let read = input;
  let doc = docGiven(read, TAGS);
  // Too long to read whole: what's around the selection, and what defines its terms.
  if ("stop" in doc) {
    read = { ...input, passages: contextOf(input.passages, input.pieces) };
    doc = docGiven(read, TAGS);
  }
  const profile = BRAIN_PROFILES.lyxe;
  const turn = { type: "text" as const, text: rewordTurn(read) };
  try {
    const { data } = await model.generate({
      binding: profile.composer,
      system: agreementRewordSystemLayers(),
      user: "stop" in doc ? [turn] : [doc.block, turn],
      schema: RawChange,
      maxTokens: profile.composerMaxTokens,
      ...(input.signal ? { signal: input.signal } : {}),
      context: { ...input.context, purpose: "agreements_reword" },
    });
    // The selection's own are kept as they are. One copied from elsewhere in the agreement is only its name: a blank, or nothing.
    const said = { ...data, passages: data.passages.map((p) => ({ ...p, text: withoutStandIns(p.text, [input.stands], asBlank) })) };
    // One of the menu's ways brings nothing in, so any figure that came or went is said.
    return input.words.length ? checkChange(said, read) : checkRewrite(said, read.pieces);
  } catch (err) {
    return orRefused(err);
  }
}
