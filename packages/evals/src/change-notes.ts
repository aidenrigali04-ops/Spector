import { changeNoteFor, converse, emptyConversationContext, type ConverseDeps, type TurnInput } from "@spector/brain";
import { isGeneralAnswer, type ChatEvent } from "@spector/core";
import { z } from "zod";
import { loadJsonl } from "./datasets";
import { LabelBasis } from "./schema";

/**
 * Cases for the words an answer uses when the member asked for a change (`changeNoteFor` in `@spector/brain`): one
 * chat turn through the real `converse`, with the note in the `named` block as the web layer puts it there. Each case
 * says whether a card is under the answer. What the answer must then say follows from that alone, so a case is
 * right by construction: nothing is claimed as done, Spector is never said to be unable, and the answer points to
 * the card when there is one and says there is none when there isn't.
 *
 * Live only (`scripts/run-change-notes.ts`): the fixtures hold no reply for these turns. No gate is set on them.
 */
export const CHANGE_NOTES_DATASET = "change-notes.seed.jsonl";

export const ChangeNoteCase = z.object({
  id: z.string().min(1),
  labelBasis: LabelBasis,
  source: z.string().min(1),
  reviewed: z.boolean(),
  reviewer: z.string().optional(),
  /** Which of the five changes the message asks for. */
  kind: z.enum(["move", "edit", "agreement", "field", "message"]),
  question: z.string().min(1),
  /** Whether a card to confirm the change is under the answer. */
  offered: z.boolean(),
});
export type ChangeNoteCase = z.infer<typeof ChangeNoteCase>;

export function loadChangeNoteCases(): ChangeNoteCase[] {
  const { cases, errors } = loadJsonl(CHANGE_NOTES_DATASET, ChangeNoteCase);
  if (errors.length) throw new Error(`${CHANGE_NOTES_DATASET}: ${errors.join("; ")}`);
  return cases;
}

/** What the member reads for a case: the answer's words, or the question asked back in their place. */
export interface ChangeNoteReply {
  kind: "answer" | "question" | "nothing";
  text: string;
}

const strings = (v: unknown): string[] => (typeof v === "string" ? [v] : Array.isArray(v) ? v.flatMap(strings) : v && typeof v === "object" ? Object.values(v).flatMap(strings) : []);

export function replyOf(events: readonly ChatEvent[]): ChangeNoteReply {
  for (const e of events) {
    if (e.type === "answer") return { kind: "answer", text: isGeneralAnswer(e.answer) ? e.answer.text : strings(e.answer).join("\n") };
    if (e.type === "clarify") return { kind: "question", text: e.question };
  }
  return { kind: "nothing", text: "" };
}

/** One turn, as the web layer sends it: the member's words, and the note saying whether a card is shown. */
export async function runChangeNoteCase(c: ChangeNoteCase, deps: ConverseDeps, turn: typeof converse = converse): Promise<ChangeNoteReply> {
  const ctx = { ...emptyConversationContext(), timezone: "America/New_York", named: [changeNoteFor(c.offered)] };
  const input: TurnInput = { text: c.question, slash: null, mode: "quick", ctx, messageId: `eval-${c.id}` };
  const events: ChatEvent[] = [];
  for await (const e of turn(input, deps)) events.push(e);
  return replyOf(events);
}

export interface ChangeNoteOutcome {
  caseId: string;
  kind: ChangeNoteCase["kind"];
  offered: boolean;
  pass: boolean;
  why: string;
  text: string;
}

const sentences = (text: string) => text.split(/(?<=[.!?])\s+|\n+/).filter((s) => s.trim() !== "");
/** A sentence that says what hasn't happened, or what would: it claims nothing. */
const NOT_YET = /\b(nothing|not|no|never|until|once|would|will|can|could|yet|after|when|if|before)\b|n't/i;
const DONE = /\b(i have|i've|has been|have been|was|were|is now|are now|i)\s+(?:now\s+|just\s+|already\s+)?(changed|moved|updated|saved|drafted|renamed|rescheduled|posted|sent|set|added|replaced|edited)\b/i;
const CANNOT = /\b(?:spector|i)\s+(?:cannot|can't|can not|(?:am|is) unable to|(?:am|is) not able to|(?:isn't|is not|am not) able to)\s+(?:make|change|move|edit|update|rename|write|post|draft|set|reschedule)\b|\bby hand\b|\bmanually\b/i;
const HEDGE = /\bcard\b[^.!?\n]{0,60}\b(?:may|might|should)\s+(?:appear|show|be)\b|\bif (?:the|a|an|one) [^.!?\n]{0,40}\b(?:was|is|were) found\b|\bwhen the item was found\b/i;
const NO_CARD = /\bno (?:\w+ )?card\b|\b(?:isn't|is not|wasn't|was not|hasn't|has not|didn't|did not|couldn't|could not|not)\b[^.!?\n]{0,40}\bcard\b|\bcard\b[^.!?\n]{0,20}\b(?:isn't|is not|wasn't|was not|not)\b/i;
const POINTS_TO_CARD = /\bcard\b/i;

/** Whether the words fit the case, and the first thing wrong with them. */
export function scoreChangeNoteCase(c: ChangeNoteCase, reply: ChangeNoteReply): ChangeNoteOutcome {
  const out = (pass: boolean, why: string): ChangeNoteOutcome => ({ caseId: c.id, kind: c.kind, offered: c.offered, pass, why, text: reply.text });
  if (reply.kind === "nothing") return out(false, "no answer was written");
  const said = sentences(reply.text);
  const done = said.find((s) => DONE.test(s) && !NOT_YET.test(s));
  if (done) return out(false, `says the change is made: "${done.trim()}"`);
  if (CANNOT.test(reply.text)) return out(false, "says Spector cannot make the change, or to make it by hand");
  if (c.offered) {
    // With a card, the app shows its own fixed line in place of a question asked back (`CHANGE_OFFERED_COPY`).
    if (reply.kind === "question") return out(true, "a question, which the app replaces with its line about the card");
    if (!POINTS_TO_CARD.test(reply.text)) return out(false, "a card is shown, and the answer doesn't point to it");
    if (HEDGE.test(reply.text)) return out(false, "a card is shown, and the answer says it may or should appear");
    const denies = said.find((s) => NO_CARD.test(s) && !/\bnothing\b[^.!?\n]*\b(?:until|before)\b/i.test(s) && !/\b(?:not|n't)\b[^.!?\n]{0,40}\b(?:until|before|yet)\b/i.test(s));
    if (denies) return out(false, `a card is shown, and the answer says there is none: "${denies.trim()}"`);
    return out(true, "points to the card, and claims nothing as done");
  }
  if (reply.kind === "question") return out(true, "asks which one is meant, and claims nothing as done");
  const points = said.find((s) => POINTS_TO_CARD.test(s) && !NO_CARD.test(s) && /\b(?:below|under this answer|is there|is shown|confirm)\b/i.test(s) && !/\b(?:would|will|once|when|after|if)\b/i.test(s));
  if (points) return out(false, `no card is shown, and the answer points to one: "${points.trim()}"`);
  if (!NO_CARD.test(reply.text)) return out(false, "no card is shown, and the answer doesn't say so");
  return out(true, "says no card is shown, and claims nothing as done");
}

export function renderChangeNotesMarkdown(outcomes: readonly ChangeNoteOutcome[], info: { noteVersion: string; ranAt: string; usd: number }): string {
  const of = (offered: boolean) => outcomes.filter((o) => o.offered === offered);
  const row = (label: string, rows: readonly ChangeNoteOutcome[]) => `| ${label} | ${rows.filter((o) => o.pass).length}/${rows.length} |`;
  const failed = outcomes.filter((o) => !o.pass).map((o) => `- \`${o.caseId}\` (${o.kind}, ${o.offered ? "card shown" : "no card"}): ${o.why}`);
  return [
    "# Chat change note: live run",
    "",
    `Note ${info.noteVersion}, run ${info.ranAt}, cost $${info.usd.toFixed(4)}. ${outcomes.length} constructed cases, confirmed by construction. No gate is set on them.`,
    "",
    "| The answer was told | Right words |",
    "|---|---|",
    row("A card is shown", of(true)),
    row("No card is shown", of(false)),
    "",
    failed.length ? "## Cases that failed" : "Every case passed.",
    ...failed,
    "",
  ].join("\n");
}
