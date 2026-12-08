import type { Answer } from "@spector/core";
import { searchCaseByName, shortNames } from "@spector/sources";
import { treatmentCheck } from "../citecheck/checks/treatment";
import { findCitations } from "../citecheck/find";
import { fromCluster, lookUpAll, type ResolvedCase } from "../citecheck/lookup";
import type { CiteCheckDeps } from "../citecheck/pipeline";
import type { FoundCitation } from "../citecheck/types";

/** A question about a case's standing: "Is Bowers v. Hardwick still good law?", "Was 478 U.S. 186 overruled?". */
export interface TreatmentQuestion {
  /** The case name as asked ("Bowers v. Hardwick"), or null when only a citation was given. */
  caseName: string | null;
  /** True when the question carries a reporter citation, which the finder reads. */
  hasCitation: boolean;
}

const ASKS = /\b(?:good law|overrul(?:ed|e)|overturned|reversed|abrogated|vacated|still (?:valid|binding|good|followed)|been questioned)\b/i;
const CITATION = /\b\d{1,4}\s+(?:U\.\s?S\.|S\.\s?Ct\.|L\.\s?Ed\.(?:\s?2d)?|F\.(?:\s?(?:2d|3d|4th))?|F\.\s?Supp\.(?:\s?(?:2d|3d))?|F\.\s?App'x)\s+\d{1,5}\b/;
const QUESTION_WORDS = new Set(["is", "was", "has", "have", "does", "did", "are", "were", "whether", "if", "can", "could", "would", "should", "i", "still", "and", "or", "but"]);
const JOINERS = new Set(["of", "and", "&", "the", "for", "ex", "rel.", "rel"]);

/** "Is Bowers v. Hardwick still good law?" → "Bowers v. Hardwick". Null when no "A v. B" is asked about. */
export function caseNameIn(text: string): string | null {
  const m = /\s(v\.?|vs\.?)\s/.exec(text);
  if (!m) return null;
  const before = text.slice(0, m.index).split(/\s+/);
  const left: string[] = [];
  for (let i = before.length - 1; i >= 0 && left.length < 6; i--) {
    const w = before[i]!.replace(/^["'(]+/, "");
    const bare = w.toLowerCase().replace(/[^a-z.&]/g, "");
    if (QUESTION_WORDS.has(bare) && left.length > 0) break;
    if (/^[A-Z0-9]/.test(w) || (JOINERS.has(bare) && left.length > 0)) left.unshift(w);
    else break;
  }
  while (left.length && JOINERS.has(left[0]!.toLowerCase())) left.shift();
  const after = text.slice(m.index + m[0].length).split(/\s+/);
  const right: string[] = [];
  for (const raw of after) {
    if (right.length >= 6) break;
    const w = raw.replace(/[?!"')]+$/, "");
    const bare = w.toLowerCase().replace(/[^a-z.&]/g, "");
    if (/^[A-Z0-9]/.test(w) || (JOINERS.has(bare) && right.length > 0)) right.push(w.replace(/,$/, ""));
    else break;
    if (/[,?!]$/.test(raw)) break;
  }
  while (right.length && JOINERS.has(right.at(-1)!.toLowerCase())) right.pop();
  if (left.length === 0 || right.length === 0) return null;
  return `${left.join(" ")} v. ${right.join(" ")}`;
}

/** The question, when `text` asks whether a named or cited case was overruled, reversed or is still good law. */
export function treatmentQuestion(text: string): TreatmentQuestion | null {
  if (!ASKS.test(text)) return null;
  const hasCitation = CITATION.test(text);
  const caseName = caseNameIn(text);
  if (!hasCitation && !caseName) return null;
  return { caseName, hasCitation };
}

export const CASE_NOT_FOUND_COPY = (name: string) =>
  `Spector couldn't find ${name} in CourtListener, so its treatment wasn't checked.`;
const RATE_LIMITED_NEXT = "Ask again in a minute: CourtListener asked Spector to slow down.";

/** The case the question names: through the finder and the lookup for a citation, else a name search. */
async function resolveCase(q: TreatmentQuestion, text: string, deps: CiteCheckDeps): Promise<{ rc: ResolvedCase; cite: Pick<FoundCitation, "volume" | "reporter" | "page"> } | null> {
  if (q.hasCitation) {
    const found = (await findCitations(text, deps.verify)).filter((c) => c.authorityKind === "case" && c.resolvesTo === null);
    const first = found[0];
    if (first) {
      const outcome = (await lookUpAll(text, [first], deps.sources))[first.id];
      if (outcome?.kind === "found") return { rc: outcome.case, cite: first };
    }
  }
  if (!q.caseName) return null;
  const search = await searchCaseByName({ caseName: q.caseName }, deps.sources);
  if (!search.ok) return null;
  const want = new Set(shortNames(q.caseName).map((n) => n.toLowerCase()));
  const cluster = search.value.find((c) => shortNames(c.caseName).some((n) => want.has(n.toLowerCase())));
  if (!cluster) return null;
  const rc = fromCluster(cluster);
  const [volume, reporter, page] = (/^(\d+)\s+(.+?)\s+(\d+)$/.exec(rc.citations[0] ?? "") ?? []).slice(1);
  return { rc, cite: { volume, reporter, page } };
}

const SEVERITY_OF = (limit: string): "medium" | "low" => (/coverage|table/i.test(limit) ? "medium" : "low");

/**
 * The answer to a treatment question, built in code from the treatment check (no composer call), in the
 * owner's order: the status as the bottom line, each later authority with its passage as a case source (which
 * the answer's own checks then verify), the limits as what is missing, and a next step. Never "good law".
 */
export async function answerTreatmentQuestion(q: TreatmentQuestion, text: string, deps: CiteCheckDeps): Promise<Answer> {
  const found = await resolveCase(q, text, deps);
  if (!found) {
    return {
      bottomLine: CASE_NOT_FOUND_COPY(q.caseName ?? "that citation"),
      why: [],
      missing: [],
      nextStep: "Give its full citation, for example 478 U.S. 186, and ask again.",
      notInRecord: false,
    };
  }
  const { rc, cite } = found;
  const { result, retryAt } = await treatmentCheck(
    rc,
    { sources: deps.sources, model: deps.model, today: deps.today, ...(deps.stopped ? { stopped: deps.stopped } : {}) },
    cite,
  );
  const label = rc.citations[0] ? `${rc.name}, ${rc.citations[0]}` : rc.name;
  const t = result.treatment;
  const end = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`);
  return {
    bottomLine: end(`${label}: ${result.reason}`),
    why: (t?.findings ?? []).slice(0, 3).map((f) => ({
      point: end(f.line),
      source: f.citation
        ? { kind: "case" as const, citation: `${f.caseName}, ${f.citation}`, quote: f.quote || null }
        : { kind: "none" as const },
    })),
    missing: (t?.limits ?? []).map((l) => ({ flag: l, severity: SEVERITY_OF(l), source: { kind: "none" as const } })),
    nextStep: retryAt
      ? RATE_LIMITED_NEXT
      : t && t.findings.length > 0
        ? "Read the passages in CourtListener before you rely on this case."
        : "Confirm with a citator before you rely on it in a filing.",
    notInRecord: false,
  };
}
