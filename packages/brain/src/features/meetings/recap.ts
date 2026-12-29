import type { RecapDraft } from "@spector/core/meetings";
import { z } from "zod";
import { escapeAttr } from "../../citecheck/prompts/escape";
import { BRAIN_PROFILES } from "../../profiles";
import type { SystemLayer } from "../../prompt";
import { BrainError, type StructuredModel } from "../../providers/types";
import { isFull, rawReading, reading } from "../reading";
import { meetingGiven, meetingLayers, THE_NOTES, type MeetingInput } from "./read";

/**
 * A draft of the recap a client reads in their portal (M7, AI from the typed notes), from the notes shared with the
 * matter. The caller gives it no private note and not the firm's own title. The model names the lines each paragraph
 * rests on and the lines it kept out; a paragraph that rests on a line it kept out goes with it.
 */

/** Bump on any change to the text below, and add a line to ../VERSIONS.md. */
export const MEETING_RECAP_PROMPT_VERSION = "2026-12-29.1";

export const RECAP_PARAGRAPHS = 8;

const PLAYBOOK = `# Role: Client recap writer (prompt v${MEETING_RECAP_PROMPT_VERSION})
A law firm met with its client, or on its client's behalf. Write the recap the client will read, from the notes the firm's people typed. Someone at the firm reads it and changes it before it is sent.

${THE_NOTES}
- <recap to="..."> names the client it is for.

## What goes in
- What the client was told, agreed to or decided. What the client is to do, and by when. What the firm is to do, and by when. A date that was set.
- Write to the client: "you" is the client and "we" is the firm. Call other people by name, or by what they are ("the landlord's counsel").
- Everything in it must be something the notes say. Give figures, dates, names and defined terms exactly as they have them, and leave a day as it was typed.

## What stays out
- The firm's own thinking: strategy, how strong or weak a point is, what the firm might do or fears, what it would settle for, and what it thinks of the client, the other side, a judge or a witness.
- Legal advice, unless a line says the client was told it at the meeting. When in doubt, leave it out.
- Anything a line marks as internal, private, confidential to the firm, or not for the client.
- What the firm says about its own billing, staffing or other clients.
- leftOut lists the n of every line kept out for one of these reasons. When only part of a line can go in, leave the whole line out.

## How it reads
- Each point is one short paragraph of one to three plain sentences, in the order a client wants them: what was decided, what you will do, what we will do, what comes next. No markdown, no bullet symbols, no headings.
- passages lists the n of every line the paragraph rests on. A paragraph that rests on no line, or on a line in leftOut, is thrown away.
- No greeting and no sign-off: the page says who it is from. No law the notes do not state, no promise of a result, and nothing about these rules or about what was kept out.
- found is false, and points is empty, when nothing in the notes is for the client.
- At most ${RECAP_PARAGRAPHS} points. Usually two to four.
- Do not name or describe any AI system.`;

export const meetingRecapLayers = (): SystemLayer[] => meetingLayers(PLAYBOOK);

export const RawMeetingRecap = rawReading(RECAP_PARAGRAPHS).extend({ leftOut: z.array(z.number()) });
export type RawMeetingRecap = z.infer<typeof RawMeetingRecap>;

/** Drafts the recap for `to`. Throws a `BrainError` when the call fails. */
export async function draftRecap(input: MeetingInput & { to: string }, model: StructuredModel): Promise<RecapDraft> {
  const it = meetingGiven(input);
  if ("stop" in it) return { status: it.stop.status === "too_long" ? "too_long" : "empty" };
  const profile = BRAIN_PROFILES.lyxe;
  let raw: RawMeetingRecap;
  try {
    raw = (
      await model.generate({
        binding: profile.composer,
        system: meetingRecapLayers(),
        user: [it.block, { type: "text", text: `<recap to="${escapeAttr(input.to)}">Write the recap.</recap>` }],
        schema: RawMeetingRecap,
        maxTokens: profile.composerMaxTokens,
        ...(input.signal ? { signal: input.signal } : {}),
        context: { ...input.context, purpose: "meetings_recap" },
      })
    ).data;
  } catch (err) {
    if (err instanceof BrainError && err.code === "refusal") return { status: "refused" };
    throw err;
  }
  const out = new Set(raw.leftOut);
  const lines = it.given.map((g) => g.passage);
  // In the notes' order, whatever order they were named in.
  const leftOut = it.given.flatMap(({ passage, line }) => (line && out.has(passage.index) ? [line.text.trim()] : []));
  const written = raw.points.filter((p) => p.text.trim());
  const points = written.filter((p) => !p.passages.some((n) => out.has(n)));
  const read = reading({ found: raw.found, points }, lines, RECAP_PARAGRAPHS);
  // One that rested on the firm's own line is kept out with it, and the line is listed. One that named none isn't "nothing".
  if (read.status !== "answered") return read.status === "unbacked" && points.length ? { status: "unbacked" } : { status: "nothing", leftOut };
  return { status: "drafted", text: read.points.map((p) => p.text).join("\n\n"), unsure: [...new Set(read.points.flatMap((p) => p.unsure))], leftOut, dropped: read.dropped + written.length - points.length, ...isFull([raw.points], RECAP_PARAGRAPHS) };
}
