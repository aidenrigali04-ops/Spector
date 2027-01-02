import type { StatusWord } from "./badge";
import { CHECK_KINDS, type CheckOutcome } from "./checks";
import { NOT_A_CITATOR } from "./modes";
import { checkState, runSummary, type CheckState } from "./run-summary";
import { CHECK_LABELS, citationStatusWord, decidingReason, displayCitations, type CitationView, type RunView } from "./run-view";

/**
 * A check's findings as the Spector connector hands them to an AI assistant: every citation with its status
 * word, each check's result and evidence, and a fix where the run's own data proves one.
 *
 * The only fix is a misquote's: the quote check failed and holds the source's nearest passage, and the quote
 * carries no omission or bracket. Nothing else is
 * rewritten: a wrong citation or an unsupported point comes back with its reason and evidence. A citation the
 * engine has not decided is "Not finished", never verified.
 */
export interface ConnectorFinding {
  /** The citation as the draft wrote it. */
  citation: string;
  status: StatusWord | "Not finished";
  /** Why it is not Verified; null when it is, or when nothing is decided yet. */
  reason: string | null;
  /** The source Spector found for it. */
  source?: string;
  checks: { check: string; result: string; reason: string; evidence?: string }[];
  fix?: { kind: "quote"; replace: string; replaceWith: string };
}

export interface ConnectorFindings {
  state: CheckState;
  summary: string;
  findings: ConnectorFinding[];
  /** What Spector's check is not (it is not a citator). */
  notice: string;
  /** What the assistant must do with the findings. */
  instruction: string;
}

export const CONNECTOR_INSTRUCTION =
  "Apply each fix, and show the lawyer the old and the new wording of every quote you change. Mark every citation that is not Verified as not verified, with its reason. Do not describe the draft as checked beyond what these findings say. Spector does not rewrite argument: where a source does not support a point, tell the lawyer and show the evidence. Report Spector's result for each citation in Spector's own words, and keep it apart from anything you add. Anything you add from your own knowledge or a web search (that a case is fabricated, a pin cite, a suggested rewording, another authority) is yours and not checked by Spector: label it so. Spector gives no verdict on whether a document is ready to file: do not give one in its name.";

const RESULT_WORD: Record<CheckOutcome, string> = {
  pass: "passed",
  not_applicable: "not applicable",
  warn: "needs a look",
  uncertain: "uncertain",
  fail: "failed",
  out_of_coverage: "unchecked",
};

/** An ellipsis (… or three dots, spaced or not) or a bracket: the marks of a deliberate alteration. */
const ALTERED = /…|\.\s?\.\s?\.|\[|\]/;

/** Where a case was found, as an assistant is told: Spector's own name for the case law it reads, never a supplier's. */
export const SPECTOR_SOURCE = "Spector's case law";

const SUPPLIER = "(?:the )?(?:CourtListener|Caselaw Access Project|Free Law Project)";
const WORDING: [RegExp, string][] = [
  // A supplier's site is not somewhere the assistant can send the lawyer: the advice is to read the opinions.
  [new RegExp(`Read (it|them) in ${SUPPLIER}`, "g"), "Read $1 before relying on this case"],
  [new RegExp(`allowance of ${SUPPLIER} requests`, "g"), "allowance of case-law lookups"],
  [new RegExp(`${SUPPLIER}'s`, "g"), "Spector's"],
  [new RegExp(SUPPLIER, "g"), SPECTOR_SOURCE],
];

/**
 * A check's reason in Spector's own words. The checks name the supplier each answer came from (the site's report
 * shows it); through the connector the lawyer deals with Spector, so the supplier's name is replaced. Only
 * Spector's own sentences pass through here, never the opinion's text or the draft's.
 */
export function spectorWording(text: string): string {
  return WORDING.reduce((out, [from, to]) => out.replace(from, to), text);
}

function reasonOf(c: CitationView) {
  const reason = decidingReason(c);
  return typeof reason === "string" ? spectorWording(reason) : reason;
}

function findingOf(c: CitationView): ConnectorFinding {
  const checks: ConnectorFinding["checks"] = [];
  for (const kind of CHECK_KINDS) {
    const check = c.checks[kind];
    if (!check) continue;
    checks.push({
      check: CHECK_LABELS[kind],
      result: RESULT_WORD[check.outcome],
      reason: spectorWording(check.reason),
      ...(check.evidenceText ? { evidence: check.evidenceText } : {}),
    });
  }
  const quote = c.checks.quote_fidelity;
  const quoted = quote?.quotedText ?? c.quotedText;
  // The source text is the nearest passage the quote check found. For a quote the lawyer altered on purpose
  // (an omission, a bracket) it would undo the alteration, so there the evidence is shown and no fix is offered.
  const fix =
    quote?.outcome === "fail" && quote.evidenceText && quoted && !ALTERED.test(quoted)
      ? { kind: "quote" as const, replace: quoted, replaceWith: quote.evidenceText }
      : undefined;
  return {
    citation: c.rawText,
    status: citationStatusWord(c) ?? "Not finished",
    reason: reasonOf(c),
    ...(c.sourceLabel ? { source: spectorWording(c.sourceLabel) } : {}),
    checks,
    ...(fix ? { fix } : {}),
  };
}

function summaryOf(view: RunView, state: CheckState, checkedAt: string): string {
  const total = view.citations.length;
  const decided = view.citations.filter((c) => c.badge !== undefined).length;
  if (state === "running") return total === 0 ? "Still checking: finding the citations." : `Still checking: ${decided} of ${total} citations done.`;
  const line = runSummary(view, checkedAt);
  if (state === "finished") return line;
  return ["This check did not finish.", `${decided} of ${total} citations were checked.`, line].filter(Boolean).join(" ");
}

export function connectorFindings(view: RunView, checkedAt: string): ConnectorFindings {
  const state = checkState(view);
  return {
    state,
    summary: spectorWording(summaryOf(view, state, checkedAt)),
    findings: displayCitations(view).map(findingOf),
    notice: NOT_A_CITATOR,
    instruction: CONNECTOR_INSTRUCTION,
  };
}
