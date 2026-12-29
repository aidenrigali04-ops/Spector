import { z } from "zod";
import { escapeAttr } from "../../citecheck/prompts/escape";
import { recordedChanges, RecordedChange, RecordedProof, recordedProofs, recordedWritings, RecordedWriting } from "../docs/recorded";
import type { RawWriting } from "../docs/write";
import { FixtureFeatureModel, readRecording, type RecordedReply } from "../fixture";
import type { RawAgreementWriting } from "./write";

/** Recorded rewordings (`packages/evals/fixtures/features/agreements-reword.json`), found as Docs finds a change: by words of what was asked and of the selection. */
export const loadRecordedRewordings = (): RecordedChange[] => z.array(RecordedChange).parse(readRecording("agreements-reword"));

/**
 * Recorded clauses (`packages/evals/fixtures/features/agreements-write.json`), found as Docs finds new text: by words of
 * the request and of the change. `clause` is the title of the library's that's used, or that the text starts from: a
 * recording with one answers only where that clause was offered.
 */
const RecordedClause = RecordedWriting.extend({ clause: z.string().default(""), exact: z.boolean().default(false) });
export type RecordedClause = z.infer<typeof RecordedClause>;
export const loadRecordedClauses = (): RecordedClause[] => z.array(RecordedClause).parse(readRecording("agreements-write"));

export function recordedClauses(recordings: readonly RecordedClause[]): RecordedReply {
  return (user): RawAgreementWriting | null => {
    for (const r of recordings) {
      const got = recordedWritings([r])(user) as RawWriting | null;
      const clause = r.clause ? Number(user.match(new RegExp(`<clause n="(\\d+)" title="${escapeAttr(r.clause).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`))?.[1] ?? 0) : 0;
      if (got && (clause || !r.clause)) return { ...got, clause, exact: r.exact };
    }
    return null;
  };
}

/** Recorded slips (`packages/evals/fixtures/features/agreements-proofread.json`), found as Docs finds a document's. */
export const loadRecordedAgreementProofs = (): RecordedProof[] => z.array(RecordedProof).parse(readRecording("agreements-proofread"));

/** What answers in Agreements on a local copy. Reads the recordings on first use. */
export function agreementsFixtureModel(): FixtureFeatureModel {
  let rewordings: RecordedReply | undefined;
  let clauses: RecordedReply | undefined;
  let proofs: RecordedReply | undefined;
  return new FixtureFeatureModel({
    agreements_reword: (user) => (rewordings ??= recordedChanges(loadRecordedRewordings()))(user),
    agreements_write: (user) => (clauses ??= recordedClauses(loadRecordedClauses()))(user),
    agreements_proofread: (user) => (proofs ??= recordedProofs(loadRecordedAgreementProofs()))(user),
  });
}
