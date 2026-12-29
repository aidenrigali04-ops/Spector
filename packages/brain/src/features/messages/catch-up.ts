import { CATCH_UP_PARTS, type CaughtUp } from "@spector/core/messages";
import { z } from "zod";
import { BRAIN_PROFILES } from "../../profiles";
import type { SystemLayer } from "../../prompt";
import { BrainError, type StructuredModel } from "../../providers/types";
import type { CallContext } from "../../worklog/purposes";
import { isFull, rawReading, reading } from "../reading";
import { conversationsGiven, HOW_TO_ANSWER, layers, linked, passages, SEVERAL, THE_CONVERSATION, type SaidIn } from "./read";

/**
 * Catch me up (M3 Slice 6): what's new to someone in each of their conversations, in one call. Each conversation's
 * points may only name its own messages, so nothing said in one is told as said in another.
 */

/** Bump on any change to the text below, and add a line to ../VERSIONS.md. */
export const CATCH_UP_PROMPT_VERSION = "2026-12-29.1";
/** In each part of each conversation. */
export const CATCH_UP_MAX_POINTS = 3;

const PLAYBOOK = `# Role: Catch-up writer (prompt v${CATCH_UP_PROMPT_VERSION})
Someone at a law firm has been away. Tell them what is new in each of their conversations, so they know what needs them.

${THE_CONVERSATION}
${SEVERAL} The messages given are the ones they have not read, and what the reader has said there since. Their own messages are not news to them: use them to see what they have already done or answered.

## The answer
- conversations has one entry for each conversation that has something worth telling, with its number in conversation. Leave out one that has nothing.
- asked holds what someone asked or told the reader to do: by name, or as one of everyone in the conversation. Leave out what the reader has already done or answered, and what was asked of someone else.
- decided holds what was settled: what the people whose call it is agreed to.
- changed holds what is different now and matters to the work: a new date, a new figure, a document that came in. Leave out greetings, thanks and small talk.
- Never put the same thing in two parts. A part with nothing in it is an empty list. Never fill a part to have something in it.
- A point rests only on messages of its own conversation.
${HOW_TO_ANSWER}
- At most ${CATCH_UP_MAX_POINTS} points in each part.`;

const RawPart = rawReading(CATCH_UP_MAX_POINTS).shape.points;
export const RawCatchUp = z.object({ conversations: z.array(z.object({ conversation: z.number(), asked: RawPart, decided: RawPart, changed: RawPart })) });
export type RawCatchUp = z.infer<typeof RawCatchUp>;

export const catchUpLayers = (): SystemLayer[] => layers(PLAYBOOK);

/** What's new in a conversation: the latest of it. */
export interface NewIn extends SaidIn {
  /** Which of the messages are the reader's own, said since, and not new. */
  own?: readonly string[];
  /** How many are new there. */
  of: number;
}

export interface CatchUpInput {
  reader: string;
  places: readonly NewIn[];
  context?: Omit<CallContext, "purpose">;
  signal?: AbortSignal;
}

/** What's new in each of `places`, those with nothing to tell among them. Null when it was refused. Throws a `BrainError` when the call fails. */
export async function catchUp(input: CatchUpInput, model: StructuredModel): Promise<{ places: CaughtUp[]; cut: number } | null> {
  const { given: places, cut } = conversationsGiven(input.places, input.reader);
  if (!places.length) return { places: [], cut };
  const profile = BRAIN_PROFILES.lyxe;
  try {
    const { data } = await model.generate({
      binding: profile.composer,
      system: catchUpLayers(),
      user: [
        { type: "text", text: places.map((p) => p.block).join("\n"), cache: true },
        { type: "text", text: "Tell the reader what is new." },
      ],
      schema: RawCatchUp,
      maxTokens: profile.composerMaxTokens,
      ...(input.signal ? { signal: input.signal } : {}),
      context: { ...input.context, purpose: "messages_catch_up" },
    });
    return {
      cut,
      places: places.map(({ place, messages, from }, i) => {
        const said = data.conversations.filter((c) => c.conversation === i + 1);
        const its = passages(messages).map((p) => ({ ...p, index: p.index + from }));
        let dropped = 0;
        const points = CATCH_UP_PARTS.flatMap((part) => {
          const raw = said.flatMap((c) => c[part]);
          if (!raw.length) return [];
          const read = reading({ found: true, points: raw }, its, CATCH_UP_MAX_POINTS);
          dropped += read.status === "answered" ? read.dropped : raw.filter((p) => p.text.trim()).length;
          return read.status === "answered" ? linked(read.points.map((p) => ({ ...p, from: p.from.map((f) => ({ ...f, index: f.index - from })) })), messages, part) : [];
        });
        const read = messages.filter((m) => !place.own?.includes(m.id)).length;
        const full = isFull(CATCH_UP_PARTS.map((part) => said.flatMap((c) => c[part])), CATCH_UP_MAX_POINTS);
        return { id: place.id, where: place.where, points, dropped, ...full, read, of: Math.max(place.of, read) };
      }),
    };
  } catch (err) {
    if (err instanceof BrainError && err.code === "refusal") return null;
    throw err;
  }
}
