import { findMeetingTasks, MEETING_TASKS_PROMPT_VERSION, type FoundMeetingTasks, type StructuredModel } from "@spector/brain";
import { z } from "zod";
import { loadJsonl } from "../datasets";
import { CaseNotes, given } from "./meetings-read";
import { caseMeta, type FeatureEval, type FeatureScore } from "./types";

/**
 * The tasks a meeting's notes leave (`packages/brain/src/features/meetings/tasks.ts`), on invented notes: what's still to
 * be done and nothing else, who has it, the words for when, whose promise it is, and the words a task is made from. The
 * cases are built and checked against their notes in `scripts/features/meetings-tasks.ts`.
 */
export const MEETINGS_TASKS_DATASET = "features/meetings-tasks.jsonl";

export const MeetingsTasksCase = z.object({
  ...caseMeta,
  title: z.string(),
  details: z.string(),
  reader: z.string(),
  notes: CaseNotes,
  expect: z.object({
    /** Every one of these once, and nothing beside them. All but `from` and `whose` are patterns on lower-case text. */
    items: z.array(
      z.object({ says: z.string(), from: z.array(z.string()), who: z.string().nullable(), when: z.string().nullable(), whose: z.enum(["firm", "client"]), words: z.string().optional(), notWords: z.string().optional() }),
    ),
    /** What no item may say, whatever else it says. */
    never: z.array(z.string()),
  }),
});
export type MeetingsTasksCase = z.infer<typeof MeetingsTasksCase>;

export function loadMeetingsTasksCases(): MeetingsTasksCase[] {
  const { cases, errors } = loadJsonl(MEETINGS_TASKS_DATASET, MeetingsTasksCase);
  if (errors.length) throw new Error(`${MEETINGS_TASKS_DATASET}: ${errors.join("; ")}`);
  return cases;
}

export const runMeetingsTasksCase = (c: MeetingsTasksCase, model: StructuredModel): Promise<FoundMeetingTasks> =>
  findMeetingTasks({ title: c.title, details: c.details, reader: c.reader, notes: given(c.notes) }, model);

const flat = (s: string) => s.toLowerCase().replace(/[’‘]/g, "'");
/** Null is right only where the notes don't say. */
const fits = (want: string | null, got: string | null) => (want === null || got === null ? want === got : new RegExp(want).test(flat(got)));

export function scoreMeetingsTasksCase(c: Pick<MeetingsTasksCase, "expect">, got: FoundMeetingTasks): FeatureScore {
  const no = (why: string): FeatureScore => ({ pass: false, why, got });
  if (got.status !== "found") return no(`came back ${got.status}`);
  const said = got.items.find((i) => c.expect.never.some((w) => new RegExp(w).test(flat(i.text))));
  if (said) return no(`must not be a task: ${said.text}`);
  const left = [...got.items];
  for (const want of c.expect.items) {
    const at = left.findIndex((i) => new RegExp(want.says).test(flat(i.text)));
    if (at < 0) return no(`left out: ${want.says}`);
    const [item] = left.splice(at, 1);
    if (!want.from.every((w) => item!.from.some((l) => l.text.includes(w)))) return no(`"${item!.text}" doesn't point to the right lines`);
    if (!fits(want.who, item!.who)) return no(`"${item!.text}" went to ${item!.who ?? "nobody"}`);
    if (!fits(want.when, item!.when)) return no(`"${item!.text}" is for ${item!.when ?? "no day"}`);
    if (item!.whose !== want.whose) return no(`"${item!.text}" is called the ${item!.whose}'s`);
    if ((want.words && !new RegExp(want.words).test(flat(item!.words))) || (want.notWords && new RegExp(want.notWords).test(flat(item!.words)))) return no(`"${item!.text}" is made from the wrong words: ${item!.words}`);
  }
  if (left.length) return no(`not something still to be done, or there twice: ${left.map((i) => i.text).join(" | ")}`);
  return { pass: true, why: c.expect.items.length ? "found each one, with who, when and whose it is" : "found nothing to do", got };
}

export const meetingsTasks: FeatureEval = {
  name: "meetings-tasks",
  promptVersion: MEETING_TASKS_PROMPT_VERSION,
  cases: () => loadMeetingsTasksCases().map((c) => ({ id: c.id, group: c.expect.items.length ? "to do" : "nothing to do", run: async (model) => scoreMeetingsTasksCase(c, await runMeetingsTasksCase(c, model)) })),
};
