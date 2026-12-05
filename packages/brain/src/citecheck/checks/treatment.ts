import type { CheckResult } from "@spector/core";
import { findNegativeTreatment, overruledBy, type SourceDeps, type TreatmentSnippet } from "@spector/sources";
import { scrubIdentityLeaks } from "../../identity";
import { FIXED_ROLES } from "../../profiles";
import { BrainError, type StructuredModel } from "../../providers/types";
import {
  TreatmentLabel,
  treatmentSystemLayers,
  treatmentUserTurn,
} from "../prompts/treatment";
import type { ResolvedCase } from "../lookup";
import type { FoundCitation } from "../types";

const STATE_COPY = "Treatment checks cover federal cases first";
const UNKNOWN_COURT_COPY = "Couldn't tell which court decided this case";
const NO_CLUSTER_COPY =
  "Treatment couldn't be checked: this case isn't in CourtListener's citation index";

/** At most this many search snippets are read, in the order CourtListener returned them. */
export const MAX_CLASSIFIED_SNIPPETS = 10;

const result = (
  outcome: CheckResult["outcome"],
  reason: string,
  extra: Partial<CheckResult> = {},
): CheckResult => ({ kind: "treatment", outcome, performedBy: "treatment_graph", reason, ...extra });

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const SUPREME_COURT_REPORTERS = new Set(["U.S.", "S. Ct.", "L. Ed.", "L. Ed. 2d"].map(squash));
const SUPREME_COURT_NAME = "Supreme Court of the United States";

/**
 * The Supreme Court, by any of the three signs the lookups can give: the CourtListener court id, the court
 * name CAP supplies (CAP names no id), or a reporter that prints only its decisions.
 */
function isSupremeCourt(rc: ResolvedCase, c: Pick<FoundCitation, "reporter">): boolean {
  return (
    rc.courtId === "scotus" ||
    rc.courtName === SUPREME_COURT_NAME ||
    (c.reporter !== undefined && SUPREME_COURT_REPORTERS.has(squash(c.reporter)))
  );
}

/** The table is keyed by U.S. Reports citation, so only a citation in that reporter can be looked up. */
function tableEntry(c: Pick<FoundCitation, "volume" | "reporter" | "page">) {
  if (c.reporter === undefined || squash(c.reporter) !== "us" || !c.volume || !c.page) return null;
  return overruledBy(`${c.volume} U.S. ${c.page}`);
}

/**
 * Treatment: has later authority overruled or questioned this case.
 *
 * - The Supreme Court is looked up in the Library of Congress table of overruled decisions (a hit warns),
 *   and ALWAYS also searched in CourtListener, because the table is the 2022 edition and misses later
 *   overrulings such as Chevron.
 * - Other federal cases are searched in CourtListener for later opinions with negative-treatment words. The
 *   hits are leads, not verdicts: each snippet (at most 10) is classified for whether it says THIS case was
 *   overruled, abrogated or questioned.
 * - State cases, cases of unknown court and cases outside CourtListener's citation index are out of
 *   coverage. A failed lookup is never a pass. A rate limit returns `retryAt` for the caller to wait on.
 */
export async function treatmentCheck(
  rc: ResolvedCase,
  deps: { sources: SourceDeps; model: StructuredModel; today: string },
  c: Pick<FoundCitation, "volume" | "reporter" | "page">,
): Promise<{ result: CheckResult; retryAt?: string }> {
  const supreme = isSupremeCourt(rc, c);

  const entry = supreme ? tableEntry(c) : null;
  const tableWarn = entry
    ? result("warn", `${entry.inPart ? "Overruled in part by" : "Overruled by"} ${entry.overruledBy}`)
    : null;

  if (!supreme) {
    if (rc.federal === false) return { result: result("out_of_coverage", STATE_COPY) };
    if (rc.federal === null) return { result: result("out_of_coverage", UNKNOWN_COURT_COPY) };
  }

  if (rc.clusterId === null) {
    return { result: tableWarn ?? result("out_of_coverage", NO_CLUSTER_COPY) };
  }

  const search = await findNegativeTreatment(rc.clusterId, deps.sources);
  if (!search.ok) {
    if (tableWarn) return { result: tableWarn };
    if (search.reason === "rate_limited") {
      const when = search.retryAt ? ` until ${search.retryAt}` : "";
      return {
        result: result(
          "out_of_coverage",
          `Treatment couldn't be checked yet: CourtListener asked Spector to wait${when}`,
        ),
        ...(search.retryAt ? { retryAt: search.retryAt } : {}),
      };
    }
    const detail =
      search.detail ??
      (search.reason === "not_configured" ? "CourtListener isn't set up" : "CourtListener isn't available");
    return { result: result("out_of_coverage", `Treatment couldn't be checked: ${detail}`) };
  }

  // A table hit already decides the outcome (a warning), and a classifier verdict could not change it.
  if (tableWarn) return { result: tableWarn };

  const snippets = search.value.slice(0, MAX_CLASSIFIED_SNIPPETS);
  const labels = await Promise.all(snippets.map((s) => classify(rc.name, s, deps.model)));

  const negative = labels.findIndex((l) => l.treatment === "negative");
  if (negative !== -1) {
    const s = snippets[negative]!;
    const where = s.citingCite ? ` (${s.citingCite})` : "";
    return {
      result: result(
        "warn",
        `${s.citingCaseName || "A later opinion"}${where} may treat ${rc.name} negatively: ${labels[negative]!.reason}`,
        { evidenceText: s.snippet },
      ),
    };
  }

  const unclear = labels.filter((l) => l.treatment === "unclear").length;
  if (unclear > 0) {
    return {
      result: result(
        "uncertain",
        `${unclear} later ${unclear === 1 ? "opinion" : "opinions"} may treat this case negatively, but the excerpt${
          unclear === 1 ? " isn't" : "s aren't"
        } clear enough to tell. Review ${unclear === 1 ? "it" : "them"} in CourtListener`,
      ),
    };
  }

  return { result: result("pass", `No negative treatment found (as of ${deps.today})`) };
}

/** One snippet, judged for the cited case only. A snippet that can't be read or judged is unclear. */
async function classify(
  citedCaseName: string,
  s: TreatmentSnippet,
  model: StructuredModel,
): Promise<TreatmentLabel> {
  if (s.snippet.trim().length === 0) return { treatment: "unclear", reason: "The excerpt was empty." };
  try {
    const { data } = await model.generate({
      binding: FIXED_ROLES.treatmentClassifier,
      system: treatmentSystemLayers(),
      user: treatmentUserTurn({
        citedCaseName,
        citingCaseName: s.citingCaseName,
        dateFiled: s.dateFiled,
        snippet: s.snippet,
      }),
      schema: TreatmentLabel,
      maxTokens: 500,
    });
    return { treatment: data.treatment, reason: scrubIdentityLeaks(data.reason, "auto") };
  } catch (err) {
    if (err instanceof BrainError) {
      return { treatment: "unclear", reason: "The excerpt couldn't be classified." };
    }
    throw err;
  }
}
