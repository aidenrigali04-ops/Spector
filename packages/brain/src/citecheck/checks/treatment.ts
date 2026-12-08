import type { CheckResult } from "@spector/core";
import { SpendRefusal } from "../../spend/errors";
import {
  findNegativeTreatment,
  OVERRULED_CURRENT_THROUGH,
  overruledBy,
  type SourceDeps,
  type TreatmentSnippet,
} from "@spector/sources";
import { scrubIdentityLeaks } from "../../identity";
import { FIXED_ROLES } from "../../profiles";
import { BrainError, RunStoppedError, type StructuredModel } from "../../providers/types";
import {
  TREATMENT_MAX_TOKENS,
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
const NOT_IN_INDEX_COPY = "This case isn't in CourtListener's citation index";
/** Shown only once the caller has stopped waiting out a rate limit (its final attempt). */
export const TREATMENT_RATE_LIMITED_COPY =
  "Treatment couldn't be checked: the case database asked us to slow down";
/** How long to wait when a rate limit names no retry time. */
export const DEFAULT_TREATMENT_RETRY_SECONDS = 60;
const NOT_AVAILABLE_COPY = "Treatment checks aren't available right now";
const SEARCH_DOWN_COPY = "Treatment couldn't be checked: CourtListener isn't available right now";
const REVIEW_FAILED_COPY = "The treatment review couldn't finish";
const NO_LIST_CHECK_COPY = "Couldn't check this case against the list of overruled Supreme Court decisions";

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

const US_CITE = /^\s*(\d+)\s+U\.\s?S\.\s+(\d+)\s*$/;

/**
 * Every "<volume> U.S. <page>" citation known for the case: the one the brief wrote, if it is in U.S.
 * Reports, and those the sources list. The table is keyed by U.S. Reports citation, and a brief may cite
 * the same decision in S. Ct. or L. Ed.
 */
function usCites(rc: ResolvedCase, c: Pick<FoundCitation, "volume" | "reporter" | "page">): string[] {
  const own =
    c.reporter !== undefined && squash(c.reporter) === "us" && c.volume && c.page
      ? [`${c.volume} U.S. ${c.page}`]
      : [];
  const found = [...own, ...rc.citations].flatMap((cite) => {
    const m = US_CITE.exec(cite);
    return m ? [`${m[1]} U.S. ${m[2]}`] : [];
  });
  return [...new Set(found)];
}

/**
 * Treatment: has later authority overruled or questioned this case.
 *
 * - The Supreme Court is looked up in the Library of Congress table of overruled decisions. A hit warns
 *   and ends the check, with no search. A miss goes on to the CourtListener search, because the table is the
 *   2022 edition and misses later overrulings such as Chevron.
 * - A Supreme Court case with no U.S. Reports citation to look up can never pass: it warns on a negative
 *   search hit and is otherwise uncertain.
 * - Other federal cases are searched in CourtListener for later opinions with negative-treatment words. The
 *   hits are leads, not verdicts: each snippet (at most 10) is classified for whether it says THIS case was
 *   overruled, abrogated, superseded or called into doubt.
 * - State cases, cases of unknown court and cases outside CourtListener's citation index are out of
 *   coverage. A failed lookup is never a pass. A rate limit always returns `retryAt` (the source's, else
 *   60 seconds from now) for the caller to wait on and retry; its out-of-coverage result is what the caller
 *   shows only if it gives up.
 */
export async function treatmentCheck(
  rc: ResolvedCase,
  deps: { sources: SourceDeps; model: StructuredModel; today: string },
  c: Pick<FoundCitation, "volume" | "reporter" | "page">,
): Promise<{ result: CheckResult; retryAt?: string }> {
  const supreme = isSupremeCourt(rc, c);

  let listChecked = false;
  if (supreme) {
    const cites = usCites(rc, c);
    listChecked = cites.length > 0;
    for (const cite of cites) {
      const entry = overruledBy(cite);
      if (entry) {
        return {
          result: result("warn", `${entry.inPart ? "Overruled in part by" : "Overruled by"} ${entry.overruledBy}`),
        };
      }
    }
  } else {
    if (rc.federal === false) return { result: result("out_of_coverage", STATE_COPY) };
    if (rc.federal === null) return { result: result("out_of_coverage", UNKNOWN_COURT_COPY) };
  }

  if (rc.clusterId === null) return { result: result("out_of_coverage", NO_CLUSTER_COPY) };

  const search = await findNegativeTreatment(rc.clusterId, deps.sources);
  if (!search.ok) {
    switch (search.reason) {
      case "rate_limited":
        return {
          result: result("out_of_coverage", TREATMENT_RATE_LIMITED_COPY),
          retryAt:
            search.retryAt ??
            new Date(
              (deps.sources.now?.() ?? new Date()).getTime() + DEFAULT_TREATMENT_RETRY_SECONDS * 1000,
            ).toISOString(),
        };
      case "not_configured":
        return { result: result("out_of_coverage", NOT_AVAILABLE_COPY) };
      case "not_found":
        return { result: result("out_of_coverage", NOT_IN_INDEX_COPY) };
      default:
        return { result: result("out_of_coverage", SEARCH_DOWN_COPY) };
    }
  }

  const snippets = search.value.slice(0, MAX_CLASSIFIED_SNIPPETS);
  const citedCite = c.volume && c.reporter && c.page ? `${c.volume} ${c.reporter} ${c.page}` : "";
  // Every call is let finish before a stop (spend cap, owner) is rethrown, so the cost of the calls already sent
  // is recorded on this case before it is saved.
  const settled = await Promise.allSettled(snippets.map((s) => classify(rc.name, citedCite, s, deps.model)));
  const rejected = settled.find((r): r is PromiseRejectedResult => r.status === "rejected");
  if (rejected) throw rejected.reason;
  const labels = settled.map((r) => (r as PromiseFulfilledResult<Awaited<ReturnType<typeof classify>>>).value);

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

  // A Supreme Court case that could not be looked up in the table is never given a pass.
  if (supreme && !listChecked) return { result: result("uncertain", NO_LIST_CHECK_COPY) };

  if (labels.length > 0 && labels.every((l) => l.failed)) {
    return { result: result("uncertain", REVIEW_FAILED_COPY) };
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

  const asOf = supreme
    ? `as of ${deps.today}; the list of overruled decisions runs through ${OVERRULED_CURRENT_THROUGH}`
    : `as of ${deps.today}`;
  return { result: result("pass", `No negative treatment found (${asOf})`) };
}

type ClassifiedSnippet = TreatmentLabel & { failed: boolean };

/** One snippet, judged for the cited case only. A snippet that can't be read or judged is unclear. */
async function classify(
  citedCaseName: string,
  citedCite: string,
  s: TreatmentSnippet,
  model: StructuredModel,
): Promise<ClassifiedSnippet> {
  if (s.snippet.trim().length === 0) {
    return { treatment: "unclear", reason: "The excerpt was empty.", failed: false };
  }
  try {
    const { data } = await model.generate({
      binding: FIXED_ROLES.treatmentClassifier,
      system: treatmentSystemLayers(),
      user: treatmentUserTurn({
        citedCaseName,
        citedCite,
        citingCaseName: s.citingCaseName,
        dateFiled: s.dateFiled,
        snippet: s.snippet,
      }),
      schema: TreatmentLabel,
      maxTokens: TREATMENT_MAX_TOKENS,
      context: { purpose: "treatment_classify" },
    });
    return { treatment: data.treatment, reason: scrubIdentityLeaks(data.reason, "auto"), failed: false };
  } catch (err) {
    // A spend stop is never one check's problem: it fails the run (pipeline.ts). Nor is a stop by the owner:
    // it ends the stage and is never an "unclear" label.
    if (err instanceof BrainError && !(err instanceof SpendRefusal) && !(err instanceof RunStoppedError)) {
      return { treatment: "unclear", reason: "The excerpt couldn't be classified.", failed: true };
    }
    throw err;
  }
}
