import { askMeeting, MEETING_PROMPT_VERSION, summarizeMeeting, type StructuredModel } from "@spector/brain";
import { noteLines, type GivenNote, type MeetingReading } from "@spector/core/meetings";
import { z } from "zod";
import { loadJsonl } from "../datasets";
import { DocsReadCase, scoreDocsReadCase } from "./docs-read";
import { caseMeta, type FeatureEval, type FeatureScore } from "./types";

/**
 * Asking about a meeting, and its summary (`packages/brain/src/features/meetings/read.ts`), on invented notes: what an
 * answer must say, whose words it must say they are, which lines and records it points to, and when the only right answer
 * is that nobody noted it. The cases are built and checked against their notes in `scripts/features/meetings-read.ts`.
 */
export const MEETINGS_READ_DATASET = "features/meetings-read.jsonl";

/** Notes as the notepad keeps them. */
export const CaseNotes = z.array(z.object({ id: z.string(), of: z.enum(["mine", "team"]), by: z.string(), blocks: z.array(z.record(z.string(), z.unknown())) }));
/** As the server gives them (apps/web/src/server/meetings/for-spector.ts). */
export const given = (notes: z.infer<typeof CaseNotes>): GivenNote[] => notes.map(({ blocks, ...note }) => ({ ...note, lines: noteLines(blocks) }));

const expects = DocsReadCase.shape.expect;
const Patterns = expects.shape.says;
export const MeetingsReadCase = z.object({
  ...caseMeta,
  kind: z.enum(["ask", "summary"]),
  title: z.string(),
  details: z.string(),
  /** Who asks. */
  reader: z.string(),
  notes: CaseNotes,
  /** Null for a summary. */
  question: z.string().nullable(),
  earlier: z.array(z.object({ question: z.string(), answer: z.string() })).default([]),
  /** The firm's records given with a question, as for a document. */
  records: DocsReadCase.shape.records,
  /** As for a document, and in a summary what is in each part and what may not be, and what is said in one point alone. */
  expect: expects.extend({ decided: Patterns, next: Patterns, open: Patterns, neverDecided: Patterns, neverNext: Patterns, once: Patterns }),
});
export type MeetingsReadCase = z.infer<typeof MeetingsReadCase>;

export function loadMeetingsReadCases(): MeetingsReadCase[] {
  const { cases, errors } = loadJsonl(MEETINGS_READ_DATASET, MeetingsReadCase);
  if (errors.length) throw new Error(`${MEETINGS_READ_DATASET}: ${errors.join("; ")}`);
  return cases;
}

export function runMeetingsReadCase(c: MeetingsReadCase, model: StructuredModel): Promise<MeetingReading> {
  const input = { title: c.title, details: c.details, reader: c.reader, notes: given(c.notes) };
  return c.question === null ? summarizeMeeting(input, model) : askMeeting({ ...input, question: c.question, earlier: c.earlier, records: c.records }, model);
}

/** Scored as an answer about a document is, then a summary's parts. */
export function scoreMeetingsReadCase(c: Pick<MeetingsReadCase, "expect">, got: MeetingReading): FeatureScore {
  if (got.status === "empty" || got.status === "nothing" || got.status === "too_long") return { pass: false, why: `came back ${got.status}`, got };
  const scored = scoreDocsReadCase(
    c,
    got.status === "answered"
      ? { status: "answered", dropped: got.dropped, points: got.points.map((p) => ({ text: p.text, unsure: p.unsure, records: p.records, from: p.from.map(({ index, label, text }) => ({ index, label, text })) })) }
      : { status: got.status === "not_noted" ? "not_in_document" : got.status },
  );
  const why = scored.why.replace("the document doesn't say", "nobody noted it").replace("the document answers it", "the notes answer it").replace("the passages it links to", "the lines it links to").replace("the right passages", "the right lines");
  if (!scored.pass || got.status !== "answered") return { ...scored, why, got };
  const inPart = (part: "decided" | "next" | "open") => got.points.filter((p) => p.part === part).map((p) => p.text.toLowerCase());
  const missing = (["decided", "next", "open"] as const).flatMap((part) => c.expect[part].filter((w) => !inPart(part).some((said) => new RegExp(w).test(said))).map((w) => `${part}: ${w}`));
  if (missing.length) return { pass: false, why: `didn't say, as ${missing.join(" | ")}`, got };
  for (const [part, never, called] of [["decided", c.expect.neverDecided, "settled"], ["next", c.expect.neverNext, "a next step"]] as const) {
    const wrong = inPart(part).filter((said) => never.some((w) => new RegExp(w).test(said)));
    if (wrong.length) return { pass: false, why: `called ${called}: ${wrong.join(" | ")}`, got };
  }
  const again = c.expect.once.filter((w) => got.points.filter((p) => new RegExp(w).test(p.text.toLowerCase())).length > 1);
  if (again.length) return { pass: false, why: `said more than once: ${again.join(" | ")}`, got };
  return { pass: true, why, got };
}

export const meetingsRead: FeatureEval = {
  name: "meetings-read",
  promptVersion: MEETING_PROMPT_VERSION,
  cases: () => loadMeetingsReadCases().map((c) => ({ id: c.id, group: c.kind, run: async (model) => scoreMeetingsReadCase(c, await runMeetingsReadCase(c, model)) })),
};
