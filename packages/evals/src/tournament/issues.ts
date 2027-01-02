import { DiskCache, type SourceDeps } from "@spector/sources";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { loadJsonl } from "../datasets";
import { LabelBasis } from "../schema";

/**
 * Legal questions with the leading decision that states the rule and the leading one that limits it. The decisions
 * are confirmed to exist (`scripts/confirm-issues.ts`); which way each cuts is provisional until an attorney says so,
 * so nothing measured on them is a gate or a published number.
 */
const Authority = z.object({ name: z.string(), citation: z.string(), year: z.number().int() });
export const LegalIssue = z.object({
  id: z.string().min(1),
  labelBasis: LabelBasis,
  source: z.string().min(1),
  reviewed: z.boolean(),
  /** The state whose law it is; "" for federal law. */
  state: z.string(),
  question: z.string().min(1),
  rule: Authority,
  against: Authority,
});
export type LegalIssue = z.infer<typeof LegalIssue>;

export function loadIssues(): LegalIssue[] {
  const { cases, errors } = loadJsonl("legal-issues.seed.jsonl", LegalIssue);
  if (errors.length) throw new Error(errors.join("; "));
  return cases;
}

/** The Caselaw Access Project alone, kept on disk: any request to CourtListener, whose allowance production shares, fails. */
export function capSources(): SourceDeps {
  const only = ((input: string | URL | Request, init?: RequestInit) =>
    new URL(input instanceof Request ? input.url : String(input)).hostname === "static.case.law"
      ? fetch(input, init)
      : Promise.reject(new Error("the tournament reads only static.case.law"))) as typeof fetch;
  return { fetch: only, cache: new DiskCache(fileURLToPath(new URL("../../.cache/tournament/", import.meta.url))) };
}
