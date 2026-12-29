import { z } from "zod";
import { FixtureFeatureModel, readRecording, type RecordedReply } from "../fixture";
import { RawCalendarCreate } from "./create";

/** Calendar's recordings (`packages/evals/fixtures/features/calendar-*.json`). A line is found by its own words. */
const RecordedCreate = z.object({ typed: z.string(), parts: RawCalendarCreate });
export type RecordedCreate = z.infer<typeof RecordedCreate>;

const plain = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();

export function recordedCreates(recordings: readonly RecordedCreate[]): RecordedReply {
  return (user) => {
    const typed = plain((user.match(/^<typed>([\s\S]*)<\/typed>$/m)?.[1] ?? "").replace(/&lt;/g, "<").replace(/&amp;/g, "&"));
    return recordings.find((r) => plain(r.typed) === typed)?.parts ?? null;
  };
}

export const loadRecordedCreates = (): RecordedCreate[] => z.array(RecordedCreate).parse(readRecording("calendar-create"));

/** What answers in Calendar on a local copy. Reads the recordings on first use. */
export function calendarFixtureModel(): FixtureFeatureModel {
  let create: RecordedReply | undefined;
  return new FixtureFeatureModel({ calendar_create: (user) => (create ??= recordedCreates(loadRecordedCreates()))(user) });
}
