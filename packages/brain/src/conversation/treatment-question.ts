import type { Answer } from "@spector/core";
import { searchCaseByName, type ClCluster } from "@spector/sources";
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
  /** The year given with the name ("Bowers v. Hardwick (1986)"), which a match must have. */
  year?: string;
}

const ASKS =
  /\b(?:good law|overrul(?:ed|e)|overturned|reversed|abrogated|vacated|still (?:valid|binding|good|followed)|been questioned)\b/i;
const CITATION =
  /\b\d{1,4}\s+(?:U\.\s?S\.|S\.\s?Ct\.|L\.\s?Ed\.(?:\s?2d)?|F\.(?:\s?(?:2d|3d|4th))?|F\.\s?Supp\.(?:\s?(?:2d|3d))?|F\.\s?App'x)\s+\d{1,5}\b/;
const QUESTION_WORDS = new Set([
  "is",
  "was",
  "has",
  "have",
  "does",
  "did",
  "are",
  "were",
  "whether",
  "if",
  "can",
  "could",
  "would",
  "should",
  "i",
  "still",
  "and",
  "or",
  "but",
]);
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
    if (/^[A-Z0-9]/.test(w) || (JOINERS.has(bare) && right.length > 0))
      right.push(w.replace(/,$/, ""));
    else break;
    if (/[,?!]$/.test(raw)) break;
  }
  while (right.length && JOINERS.has(right.at(-1)!.toLowerCase())) right.pop();
  if (left.length === 0 || right.length === 0) return null;
  return `${left.join(" ")} v. ${right.join(" ")}`;
}

/** A question's opening: "Is …", "Was …", "Has …", "Can I still cite …". */
const QUESTION_START = /^\s*(?:is|was|has|have|are|were|does|did|do|can|could|should|may|would)\b/i;
/** Asks for work, not a status: the router decides these, with the matter's context and documents. */
const ASKS_FOR_WORK =
  /\b(?:draft|write|rewrite|edit|summari[sz]e|explain|prepare|compose|outline|argue|memo|motion|brief|letter|email|compare|list|analy[sz]e|discuss|describe|translate|why|how)\b/i;
const MAX_QUESTION_LENGTH = 300;

/**
 * The question, only when `text` is a short question about a named or cited case's status: "Is Bowers v.
 * Hardwick still good law?", "Was 478 U.S. 186 overruled?". A request for work that mentions a case and a
 * signal word ("Draft a motion explaining why Bowers v. Hardwick was overruled") is not one: the router
 * decides it, and no name goes to CourtListener from here.
 */
export function treatmentQuestion(text: string): TreatmentQuestion | null {
  const t = text.trim();
  if (t.length === 0 || t.length > MAX_QUESTION_LENGTH) return null;
  if (!QUESTION_START.test(t) && !t.endsWith("?")) return null;
  if (ASKS_FOR_WORK.test(t) || !ASKS.test(t)) return null;
  const hasCitation = CITATION.test(t);
  const caseName = caseNameIn(t);
  if (!hasCitation && !caseName) return null;
  const year = /\((?:[^()]*\s)?(\d{4})\)/.exec(t)?.[1];
  return { caseName, hasCitation, ...(year ? { year } : {}) };
}

export const CASE_NOT_FOUND_COPY = (name: string) =>
  `Spector couldn't find ${name} in CourtListener, so its treatment wasn't checked.`;
const RATE_LIMITED_NEXT = "Ask again later: CourtListener asked Spector to slow down.";
export const SEARCH_DOWN_COPY = (name: string) =>
  `Spector couldn't search CourtListener for ${name} just now, so its treatment wasn't checked.`;
/** More than one case in CourtListener has the name asked about: which one. */
export const whichCaseCopy = (name: string, options: readonly string[]) =>
  `More than one case in CourtListener matches ${name}: ${options.join("; ")}. Which one do you mean? Ask again with its citation.`;

/** A party's words that tell cases apart: no "the", "of", "Inc." or punctuation. */
const FILLER = new Set([
  "the",
  "of",
  "and",
  "a",
  "an",
  "inc",
  "co",
  "corp",
  "ltd",
  "llc",
  "et",
  "al",
  "ex",
  "rel",
  "re",
  "in",
  "for",
]);
const partyWords = (party: string) =>
  party
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 0 && !FILLER.has(w));
const sides = (name: string): [string[], string[]] | null => {
  const m = /^(.*?)\s+v(?:s)?\.?\s+(.*)$/i.exec(name.trim());
  return m ? [partyWords(m[1]!), partyWords(m[2]!)] : null;
};

/**
 * Whether a CourtListener case has the full name asked about: every word of each party as asked is in that
 * party's name ("Brown v. Board of Education" matches "Brown v. Board of Education of Topeka"; "Brown v.
 * Board" matches any Brown v. a board), and the year, when one was given.
 */
function hasFullName(
  asked: [string[], string[]],
  cluster: ClCluster,
  year: string | undefined,
): boolean {
  const theirs = sides(cluster.caseName);
  if (!theirs) return false;
  const [a, b] = asked;
  if (a.length === 0 || b.length === 0) return false;
  const within = (words: string[], of: string[]) => words.every((w) => of.includes(w));
  if (!within(a, theirs[0]) || !within(b, theirs[1])) return false;
  return year === undefined || cluster.dateFiled.startsWith(year);
}

const clusterLine = (c: ClCluster) =>
  `${c.caseName}${c.citations[0] ? `, ${c.citations[0]}` : ""}${c.dateFiled ? ` (${c.dateFiled.slice(0, 4)})` : ""}`;

type Resolved =
  | { kind: "found"; rc: ResolvedCase; cite: Pick<FoundCitation, "volume" | "reporter" | "page"> }
  | { kind: "not_found" }
  | { kind: "unavailable" }
  | { kind: "ambiguous"; options: string[] };

/**
 * The case the question names, only from a full citation (the finder and the lookup) or a full name that
 * matches exactly one case in CourtListener. A citation that doesn't resolve is never swapped for a name
 * search; two or more cases with the name asked about are "ambiguous", for the member to choose.
 */
async function resolveCase(
  q: TreatmentQuestion,
  text: string,
  deps: CiteCheckDeps,
): Promise<Resolved> {
  if (q.hasCitation) {
    const found = (await findCitations(text, deps.verify)).filter(
      (c) => c.authorityKind === "case" && c.resolvesTo === null,
    );
    const first = found[0];
    if (!first) return { kind: "not_found" };
    const outcome = (await lookUpAll(text, [first], deps.sources))[first.id];
    if (outcome?.kind === "found") return { kind: "found", rc: outcome.case, cite: first };
    return outcome?.kind === "absent" ? { kind: "not_found" } : { kind: "unavailable" };
  }
  const asked = q.caseName ? sides(q.caseName) : null;
  if (!q.caseName || !asked) return { kind: "not_found" };
  const search = await searchCaseByName(
    { caseName: q.caseName, ...(q.year ? { year: q.year } : {}) },
    deps.sources,
  );
  if (!search.ok)
    return search.reason === "not_found" ? { kind: "not_found" } : { kind: "unavailable" };
  const matches = search.value.filter((c) => hasFullName(asked, c, q.year));
  const distinct = matches.filter((c, i) => matches.findIndex((d) => d.id === c.id) === i);
  if (distinct.length === 0) return { kind: "not_found" };
  if (distinct.length > 1)
    return { kind: "ambiguous", options: distinct.slice(0, 4).map(clusterLine) };
  const rc = fromCluster(distinct[0]!);
  const [volume, reporter, page] = (
    /^(\d+)\s+(.+?)\s+(\d+)$/.exec(rc.citations[0] ?? "") ?? []
  ).slice(1);
  return { kind: "found", rc, cite: { volume, reporter, page } };
}

const SEVERITY_OF = (limit: string): "medium" | "low" =>
  /coverage|table/i.test(limit) ? "medium" : "low";

/**
 * The answer to a treatment question, built in code from the treatment check (no composer call), in the
 * owner's order: the status as the bottom line, each later authority with its passage as a case source (which
 * the answer's own checks then verify), the limits as what is missing, and a next step. Never "good law".
 */
export async function answerTreatmentQuestion(
  q: TreatmentQuestion,
  text: string,
  deps: CiteCheckDeps,
): Promise<{ kind: "answer"; answer: Answer } | { kind: "clarify"; question: string }> {
  const found = await resolveCase(q, text, deps);
  const asked = q.caseName ?? "that citation";
  if (found.kind === "ambiguous")
    return { kind: "clarify", question: whichCaseCopy(asked, found.options) };
  if (found.kind !== "found") {
    const answer: Answer = {
      bottomLine:
        found.kind === "unavailable" ? SEARCH_DOWN_COPY(asked) : CASE_NOT_FOUND_COPY(asked),
      why: [],
      missing: [],
      nextStep:
        found.kind === "unavailable"
          ? RATE_LIMITED_NEXT
          : "Give its full citation, for example 478 U.S. 186, and ask again.",
      notInRecord: false,
    };
    return { kind: "answer", answer };
  }
  const { rc, cite } = found;
  const { result, retryAt } = await treatmentCheck(
    rc,
    {
      sources: deps.sources,
      model: deps.model,
      today: deps.today,
      ...(deps.stopped ? { stopped: deps.stopped } : {}),
    },
    cite,
  );
  const label = rc.citations[0] ? `${rc.name}, ${rc.citations[0]}` : rc.name;
  const t = result.treatment;
  const end = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`);
  const answer: Answer = {
    bottomLine: end(`${label}: ${result.reason}`),
    why: (t?.findings ?? []).slice(0, 3).map((f) => ({
      point: end(f.line),
      source: f.citation
        ? {
            kind: "case" as const,
            citation: `${f.caseName}, ${f.citation}`,
            quote: f.quote || null,
          }
        : { kind: "none" as const },
    })),
    missing: (t?.limits ?? []).map((l) => ({
      flag: l,
      severity: SEVERITY_OF(l),
      source: { kind: "none" as const },
    })),
    nextStep: retryAt
      ? RATE_LIMITED_NEXT
      : t && t.findings.length > 0
        ? "Read the passages in CourtListener before you rely on this case."
        : "Confirm with a citator before you rely on it in a filing.",
    notInRecord: false,
  };
  return { kind: "answer", answer };
}
