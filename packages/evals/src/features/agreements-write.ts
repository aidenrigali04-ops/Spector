import { AGREEMENT_WRITE_PROMPT_VERSION, writeInAgreement, type AgreementWriting, type OfferedClause, type StructuredModel } from "@spector/brain";
import { readableBody, standInsOf, type PMDoc } from "@spector/core/agreements";
import { passagesOf, type DocJSON } from "@spector/core/docs";
import { z } from "zod";
import { loadJsonl } from "../datasets";
import { DocsWriteCase, scoreDocsWriteCase } from "./docs-write";
import type { FeatureEval, FeatureScore } from "./types";

/**
 * A clause for a draft agreement (`packages/brain/src/features/agreements/write.ts`), on an invented engagement letter and
 * clause library: whether the library's own is used where it says what was asked, whether new text starts from it where
 * only the terms differ, what new text must say and leave blank, and what isn't written at all. The scoring of new text is
 * Docs'. The cases are built in `scripts/features/agreements-write.ts`.
 */
export const AGREEMENTS_WRITE_DATASET = "features/agreements-write.jsonl";

export const AgreementsWriteCase = DocsWriteCase.omit({ content: true, expect: true }).extend({
  client: z.string().min(1),
  body: z.custom<PMDoc>((v) => typeof v === "object" && v !== null && (v as PMDoc).type === "doc"),
  values: z.record(z.string(), z.string()),
  roles: z.record(z.string(), z.string()),
  clauses: z.array(z.custom<OfferedClause>((v) => typeof v === "object" && v !== null && "lines" in v && "stands" in v)).optional(),
  expect: DocsWriteCase.shape.expect.extend({ status: z.enum(["clause", "written", "declined"]), clause: z.string().nullable() }),
});
export type AgreementsWriteCase = z.infer<typeof AgreementsWriteCase>;

export function loadAgreementsWriteCases(): AgreementsWriteCase[] {
  const { cases, errors } = loadJsonl(AGREEMENTS_WRITE_DATASET, AgreementsWriteCase);
  if (errors.length) throw new Error(`${AGREEMENTS_WRITE_DATASET}: ${errors.join("; ")}`);
  return cases;
}

export const runAgreementsWriteCase = (c: AgreementsWriteCase, model: StructuredModel): Promise<AgreementWriting> =>
  writeInAgreement(
    {
      title: c.title,
      client: c.client,
      passages: passagesOf(readableBody(c.body, c.values, c.roles) as DocJSON),
      stands: standInsOf(c.body, c.values, c.roles),
      request: c.request,
      after: c.after,
      redo: c.redo,
      clauses: c.clauses,
      ...(c.records ? { records: { records: c.records, today: c.today ?? "" } } : {}),
    },
    model,
  );

export function scoreAgreementsWriteCase(c: Pick<AgreementsWriteCase, "expect" | "redo">, got: AgreementWriting): FeatureScore {
  const { status, clause } = c.expect;
  const out = (pass: boolean, why: string): FeatureScore => ({ pass, why, got });
  if (got.status === "clause") {
    if (status !== "clause") return out(false, `used “${got.clause.title}” as it is`);
    if (got.clause.title !== clause) return out(false, `used “${got.clause.title}”, not “${clause}”`);
    return got.lacks.length ? out(false, `the clause doesn't have: ${got.lacks.join(", ")}`) : out(true, "used the library's own clause");
  }
  if (status === "clause") return out(false, got.status === "written" ? "wrote one the library already has" : `came back ${got.status}`);
  if (got.status === "written" && status === "written" && (got.basedOn?.title ?? null) !== clause) return out(false, got.basedOn ? `started from “${got.basedOn.title}”` : `didn't start from “${clause}”`);
  return scoreDocsWriteCase({ redo: c.redo, expect: { ...c.expect, status } }, got);
}

export const agreementsWrite: FeatureEval = {
  name: "agreements-write",
  promptVersion: AGREEMENT_WRITE_PROMPT_VERSION,
  cases: () => loadAgreementsWriteCases().map((c) => ({ id: c.id, group: c.redo ? "change" : c.expect.clause ? "library" : "new", run: async (model) => scoreAgreementsWriteCase(c, await runAgreementsWriteCase(c, model)) })),
};
