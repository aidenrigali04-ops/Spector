import type { CheckResult } from "@specter/core";
import type { OpinionText } from "@specter/sources";
import type { FoundCitation, VerifyClient } from "../types";
import { VerifyRejectedError, VerifyUnavailableError } from "../verify-client";

const result = (
  outcome: CheckResult["outcome"],
  reason: string,
  extra: Partial<CheckResult> = {},
): CheckResult => ({ kind: "quote_fidelity", outcome, performedBy: "code", reason, ...extra });

/** Stands in for the opinion when its text could not be fetched; `unavailable` is the reason to show. */
export interface OpinionUnavailable {
  unavailable: string;
}

/**
 * Quote fidelity: the quotation in the brief against the opinion's own text, matched by the verify
 * service. A tooling problem (opinion not fetched, service down or refusing the request) is uncertain,
 * never a finding against the brief.
 */
export async function quoteCheck(
  c: FoundCitation,
  opinion: OpinionText | OpinionUnavailable,
  verify: VerifyClient,
): Promise<{ result: CheckResult; page: number | null; endPage: number | null }> {
  const quote = c.quotedText;
  if (!quote) {
    return {
      result: result("not_applicable", "The brief quotes nothing from this case"),
      page: null,
      endPage: null,
    };
  }
  if ("unavailable" in opinion) {
    return { result: result("uncertain", opinion.unavailable), page: null, endPage: null };
  }

  let match;
  try {
    match = await verify.matchQuote(quote, opinion.pages, opinion.text);
  } catch (err) {
    if (err instanceof VerifyUnavailableError) {
      return {
        result: result("uncertain", "The quote check is unavailable right now. Try again later"),
        page: null,
        endPage: null,
      };
    }
    if (err instanceof VerifyRejectedError) {
      return { result: result("uncertain", err.message), page: null, endPage: null };
    }
    throw err;
  }

  const page = match.page;
  const endPage = match.endPage;
  const where = page !== null ? ` on page ${page}` : "";
  const evidence: Partial<CheckResult> =
    match.matchedText !== null ? { evidenceText: match.matchedText } : {};

  const truncatedReason =
    "This quote was not found, but the opinion text was cut short, so it may lie in the part not read";
  const uncertain = (reason: string) => ({ result: result("uncertain", reason), page: null, endPage: null });

  if (
    (match.status === "exact" || match.status === "exact_with_alterations") &&
    match.matchedText === null
  ) {
    return uncertain("The quote matched but the source passage wasn't returned");
  }
  if (match.status === "mismatch" && opinion.truncated) return uncertain(truncatedReason);

  switch (match.status) {
    case "exact":
      return { result: result("pass", `The quote matches the opinion word for word${where}`, evidence), page, endPage };
    case "exact_with_alterations":
      return {
        result: result(
          "pass",
          `The quote matches the opinion apart from marked alterations or omissions${where}`,
          evidence,
        ),
        page,
        endPage,
      };
    case "mismatch":
      return {
        result: result("fail", `The quote does not match the opinion's wording${where}`, {
          ...evidence,
          ...(match.diff !== null ? { diff: match.diff } : {}),
        }),
        page,
        endPage,
      };
    case "not_found":
      if (opinion.truncated) return uncertain(truncatedReason);
      return {
        result: result("fail", "This quote doesn't appear in the opinion"),
        page: null,
        endPage: null,
      };
  }
}
