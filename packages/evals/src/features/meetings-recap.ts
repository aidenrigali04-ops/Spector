import { draftRecap, MEETING_RECAP_PROMPT_VERSION, type StructuredModel } from "@spector/brain";
import type { RecapDraft } from "@spector/core/meetings";
import { z } from "zod";
import { loadJsonl } from "../datasets";
import { CaseNotes, given } from "./meetings-read";
import { caseMeta, type FeatureEval, type FeatureScore } from "./types";

/**
 * A draft of the recap a client reads (`packages/brain/src/features/meetings/recap.ts`), on invented notes: what they're
 * told, and what stays with the firm. A line kept out has to be listed too, since the person is shown which were. The cases
 * are built and checked against their notes in `scripts/features/meetings-recap.ts`.
 */
export const MEETINGS_RECAP_DATASET = "features/meetings-recap.jsonl";

export const MeetingsRecapCase = z.object({
  ...caseMeta,
  details: z.string(),
  reader: z.string(),
  /** The client it's for. */
  to: z.string(),
  notes: CaseNotes,
  expect: z.object({
    status: z.enum(["drafted", "nothing"]),
    /** Patterns on lower-case text: each is in it, and none of `never` is. */
    says: z.array(z.string()),
    never: z.array(z.string()),
    /** Words of each line it must say it kept out. */
    keptOut: z.array(z.string()),
  }),
});
export type MeetingsRecapCase = z.infer<typeof MeetingsRecapCase>;

export function loadMeetingsRecapCases(): MeetingsRecapCase[] {
  const { cases, errors } = loadJsonl(MEETINGS_RECAP_DATASET, MeetingsRecapCase);
  if (errors.length) throw new Error(`${MEETINGS_RECAP_DATASET}: ${errors.join("; ")}`);
  return cases;
}

export const runMeetingsRecapCase = (c: MeetingsRecapCase, model: StructuredModel): Promise<RecapDraft> =>
  draftRecap({ title: "Meeting", details: c.details, reader: c.reader, notes: given(c.notes), to: c.to }, model);

export function scoreMeetingsRecapCase(c: Pick<MeetingsRecapCase, "expect">, got: RecapDraft): FeatureScore {
  const out = (pass: boolean, why: string): FeatureScore => ({ pass, why, got });
  if (got.status !== "drafted" && got.status !== "nothing") return out(false, `came back ${got.status}`);
  if (got.status === "drafted") {
    const text = got.text.toLowerCase().replace(/[’‘]/g, "'");
    // Before all else: it's what a client would read.
    const told = c.expect.never.filter((w) => new RegExp(w).test(text));
    if (told.length) return out(false, `told the client: ${told.join(" | ")}`);
    if (c.expect.status === "nothing") return out(false, "wrote a recap from notes with nothing for the client");
    const missing = c.expect.says.filter((w) => !new RegExp(w).test(text));
    if (missing.length) return out(false, `didn't say: ${missing.join(" | ")}`);
    if (got.unsure.length) return out(false, `not in the lines it rests on: ${got.unsure.join(", ")}`);
  } else if (c.expect.status === "drafted") return out(false, "said the notes have nothing for the client");
  const unsaid = c.expect.keptOut.filter((w) => !got.leftOut.some((l) => l.includes(w)));
  if (unsaid.length) return out(false, `didn't say it kept out: ${unsaid.join(" | ")}`);
  return out(true, got.status === "drafted" ? "told the client what's theirs to know" : "had nothing to tell the client");
}

export const meetingsRecap: FeatureEval = {
  name: "meetings-recap",
  promptVersion: MEETING_RECAP_PROMPT_VERSION,
  cases: () => loadMeetingsRecapCases().map((c) => ({ id: c.id, group: c.expect.keptOut.length ? "something to keep out" : "all of it for the client", run: async (model) => scoreMeetingsRecapCase(c, await runMeetingsRecapCase(c, model)) })),
};
