import { z } from "zod";
import { recordedChanges, RecordedChange } from "../docs/recorded";
import { FixtureFeatureModel, readRecording, type RecordedReply } from "../fixture";

/** Recorded rewordings (`packages/evals/fixtures/features/agreements-reword.json`), found as Docs finds a change: by words of what was asked and of the selection. */
export const loadRecordedRewordings = (): RecordedChange[] => z.array(RecordedChange).parse(readRecording("agreements-reword"));

/** What answers in Agreements on a local copy. Reads the recordings on first use. */
export function agreementsFixtureModel(): FixtureFeatureModel {
  let rewordings: RecordedReply | undefined;
  return new FixtureFeatureModel({
    agreements_reword: (user) => (rewordings ??= recordedChanges(loadRecordedRewordings()))(user),
  });
}
