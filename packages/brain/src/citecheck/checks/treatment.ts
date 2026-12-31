import { createHash } from "node:crypto";
import {
  cautionLine,
  COVERAGE_LIMIT,
  excerptLimit,
  findingLine,
  noneFoundLine,
  overruledByLine,
  passageCapLimit,
  quotedWordCount,
  readLimit,
  sourceWords,
  tableLimit,
  unconfirmedLine,
  unreadLine,
  type CheckResult,
  type TreatmentFinding,
  type TreatmentSource,
  type TreatmentStatus,
} from "@spector/core";
import {
  findCitingOpinions,
  getClOpinionText,
  OVERRULED_CURRENT_THROUGH,
  overruledBy,
  scanForTreatment,
  shortNames,
  type CitedCaseRefs,
  type CitingOpinion,
  type FlaggedPassage,
  type SourceDeps,
} from "@spector/sources";
import { SpendRefusal } from "../../spend/errors";
import { scrubIdentityLeaks } from "../../identity";
import { FIXED_ROLES } from "../../profiles";
import { BrainError, RunStoppedError, type StructuredModel } from "../../providers/types";
import {
  TREATMENT_MAX_TOKENS,
  TREATMENT_PROMPT_VERSION,
  TreatmentPassageLabel,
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
/**
 * Spector's own hourly share of CourtListener for treatment is used up. Final for this run: the existence and
 * quote checks keep the rest of the allowance, and waiting up to an hour would hold the whole run.
 */
export const TREATMENT_SHARE_USED_COPY =
  "Treatment wasn't checked: Spector's hourly allowance of CourtListener requests for this check is used up, so the existence and quote checks keep theirs. Check again in an hour";
/** How long to wait when a rate limit names no retry time. */
export const DEFAULT_TREATMENT_RETRY_SECONDS = 60;
const NOT_AVAILABLE_COPY = "Treatment checks aren't available right now";
const SEARCH_DOWN_COPY = "Treatment couldn't be checked: CourtListener isn't available right now";
const NO_LIST_CHECK_COPY =
  "Couldn't check this case against the list of overruled Supreme Court decisions";

/** Flagged passages read by the model per case, at most: one call each, never one per citing opinion. */
export const MAX_FLAGGED_PASSAGES = 8;
/** Flagged passages taken from one later opinion, at most. */
const MAX_PASSAGES_PER_OPINION = 2;
/** Findings kept on the status, at most. */
const MAX_FINDINGS = 5;
/** How long a passage's label is kept: the passage and the prompt version are its key, so it can't go stale. */
const LABEL_TTL_SECONDS = 30 * 24 * 60 * 60;

const result = (
  outcome: CheckResult["outcome"],
  reason: string,
  extra: Partial<CheckResult> = {},
): CheckResult => ({
  kind: "treatment",
  outcome,
  performedBy: "treatment_graph",
  reason,
  ...extra,
});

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
function usCites(
  rc: ResolvedCase,
  c: Pick<FoundCitation, "volume" | "reporter" | "page">,
): string[] {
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

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
/** "2022-06-24" → "June 2022". */
function monthYear(iso: string): string {
  const m = /^(\d{4})-(\d{2})/.exec(iso);
  return m ? `${MONTHS[Number(m[2]) - 1] ?? ""} ${m[1]}`.trim() : iso;
}

const yearOf = (date: string) => /^\d{4}/.exec(date)?.[0] ?? "";
/** Fewer words than this don't say what was done to which case ("is overruled"). */
const MIN_TREATMENT_QUOTE_WORDS = 3;

/**
 * The source's own words behind a quote, or null when it isn't in `text` word for word (spacing, curly quotes and
 * capitals aside), or is only a word or two.
 */
export function quoteFrom(quote: string, text: string): string | null {
  return quotedWordCount(quote) < MIN_TREATMENT_QUOTE_WORDS ? null : sourceWords(text, quote, { anyCase: true });
}

const ABBREVIATIONS = new Set([
  "v",
  "vs",
  "co",
  "corp",
  "inc",
  "ltd",
  "no",
  "nos",
  "ct",
  "ed",
  "app",
  "cir",
  "supp",
  "mr",
  "ms",
  "mrs",
  "dr",
  "jr",
  "sr",
  "st",
  "art",
  "sec",
  "id",
  "cf",
  "e.g",
  "i.e",
  "u.s",
  "n.y",
  "cal",
  "rev",
  "stat",
  "ann",
  "dist",
  "div",
  "dept",
]);

/** Where sentences end in `text`: after . ! or ? and a space before a capital, but not after "v." or "U.S.". */
function sentenceEnds(text: string): number[] {
  const ends: number[] = [];
  for (const m of text.matchAll(/[.!?]["')\]]*\s+(?=["'(]?[A-Z])/g)) {
    const before = /(\S+)$/.exec(text.slice(0, m.index + 1))?.[1] ?? "";
    const word = before
      .replace(/^[("']+/, "")
      .replace(/\.$/, "")
      .toLowerCase();
    if (word.length <= 1 || ABBREVIATIONS.has(word) || /\.[a-z]$/.test(word)) continue;
    ends.push(m.index + m[0].length);
  }
  return ends;
}

/** The sentence of `passage` that carries a match of `re`, as written: the table path's passage, chosen in code. */
function sentenceWith(passage: string, re: RegExp): string {
  const at = re.exec(passage)?.index;
  if (at === undefined) return "";
  const ends = sentenceEnds(passage);
  const start = ends.filter((e) => e <= at).at(-1) ?? 0;
  const end = ends.find((e) => e > at) ?? passage.length;
  return passage.slice(start, end).trim();
}

export type TreatmentDeps = {
  sources: SourceDeps;
  model: StructuredModel;
  today: string;
  /** Asked before each later opinion is read: once true, nothing new starts (`RunStoppedError`). */
  stopped?: () => boolean | Promise<boolean>;
};

/**
 * Treatment: has later authority overruled, reversed or questioned this case.
 *
 * - The Supreme Court is looked up in the Library of Congress table of overruled decisions. A hit is the
 *   status; CourtListener is then read only for the overruling passage, chosen in code, with no model call.
 *   A miss goes on to CourtListener, because the table runs only through 2022 and misses later overrulings.
 * - Otherwise the later opinions that cite the case with negative words are read (`findCitingOpinions`: most
 *   recent and most cited, and for a lower court its appeal), at most MAX_CITING_OPINIONS. Code flags the
 *   passages around each mention of the case that carry a signal (`scanForTreatment`), at most
 *   MAX_FLAGGED_PASSAGES. The model reads only those, one call each, and quotes the words it relied on; a
 *   quote that isn't in the fetched text is dropped and its passage is unconfirmed.
 * - State cases, cases of unknown court and cases outside CourtListener's citation index are out of
 *   coverage. A failed lookup is never a pass. A rate limit returns `retryAt` (the source's, else 60 seconds
 *   from now) for the caller to wait on and retry; its out-of-coverage result is shown only if it gives up.
 * - The result carries the structured `treatment` status: its line, findings with passages and links,
 *   sources, how many later opinions were read of how many found, and the honest limits.
 */
/**
 * Whether the treatment verdict for this case needs no CourtListener request: a court the check doesn't
 * cover, or a case CourtListener doesn't hold (the overruled table is read in code). A case on the overruled table still reads CourtListener for
 * the overruling passage, so it is not free; when the run's cap stops that reading it still shows the table's
 * verdict (`capped` in `treatmentCheck`).
 */
export function treatmentIsFree(
  rc: ResolvedCase,
  c: Pick<FoundCitation, "volume" | "reporter" | "page">,
): boolean {
  if (isSupremeCourt(rc, c)) return rc.clusterId === null;
  return rc.federal !== true || rc.clusterId === null;
}

/**
 * `opts.capped`: the run's cap on cases that read CourtListener has been reached. The checks that need no
 * request still run (the overruled table, the court tests); the reading is replaced by this line.
 */
export async function treatmentCheck(
  rc: ResolvedCase,
  deps: TreatmentDeps,
  c: Pick<FoundCitation, "volume" | "reporter" | "page">,
  opts: { capped?: string } = {},
): Promise<{ result: CheckResult; retryAt?: string }> {
  const supreme = isSupremeCourt(rc, c);
  const citedCite = c.volume && c.reporter && c.page ? `${c.volume} ${c.reporter} ${c.page}` : "";
  const refs: CitedCaseRefs = {
    cites: [...new Set([citedCite, ...usCites(rc, c), ...rc.citations].filter(Boolean))],
    names: shortNames(rc.name),
  };
  const limits = (read: number, found: number, searched: boolean) => [
    COVERAGE_LIMIT,
    ...(supreme ? [tableLimit(monthYear(OVERRULED_CURRENT_THROUGH))] : []),
    ...(searched ? [readLimit(read, found)] : []),
  ];

  let listChecked = false;
  if (supreme) {
    const cites = usCites(rc, c);
    listChecked = cites.length > 0;
    for (const cite of cites) {
      const entry = overruledBy(cite);
      if (entry) {
        return {
          result: await tableResult(rc, deps, refs, entry, limits, opts.capped === undefined),
        };
      }
    }
  } else {
    if (rc.federal === false) return { result: result("out_of_coverage", STATE_COPY) };
    if (rc.federal === null) return { result: result("out_of_coverage", UNKNOWN_COURT_COPY) };
  }

  if (rc.clusterId === null) return { result: result("out_of_coverage", NO_CLUSTER_COPY) };
  if (opts.capped !== undefined) return { result: result("out_of_coverage", opts.capped) };

  const now = () => deps.sources.now?.() ?? new Date();
  const retryLater = (retryAt?: string) => ({
    result: result("out_of_coverage", TREATMENT_RATE_LIMITED_COPY),
    retryAt:
      retryAt ?? new Date(now().getTime() + DEFAULT_TREATMENT_RETRY_SECONDS * 1000).toISOString(),
  });
  const shareUsed = () => ({ result: result("out_of_coverage", TREATMENT_SHARE_USED_COPY) });

  const search = await findCitingOpinions(rc.clusterId, deps.sources, { history: !supreme });
  if (!search.ok) {
    switch (search.reason) {
      case "rate_limited":
        return search.budget ? shareUsed() : retryLater(search.retryAt);
      case "not_configured":
        return { result: result("out_of_coverage", NOT_AVAILABLE_COPY) };
      case "not_found":
        return { result: result("out_of_coverage", NOT_IN_INDEX_COPY) };
      default:
        return { result: result("out_of_coverage", SEARCH_DOWN_COPY) };
    }
  }

  // Each later opinion's text, one at a time (a rate limit stops the case; what was read stays cached).
  const flagged: { opinion: CitingOpinion; passage: FlaggedPassage; text: string }[] = [];
  let flaggedTotal = 0;
  let excerpts = 0;
  for (const opinion of search.value.opinions) {
    if (deps.stopped && (await deps.stopped())) throw new RunStoppedError();
    const read = await getClOpinionText(opinion.clusterId, deps.sources, { group: "treatment" });
    if (!read.ok && read.reason === "rate_limited")
      return read.budget ? shareUsed() : retryLater(read.retryAt);
    const text = read.ok ? read.value.text : opinion.snippet;
    if (!read.ok) excerpts += 1;
    const passages = scanForTreatment(text, refs, MAX_PASSAGES_PER_OPINION);
    flaggedTotal += passages.length;
    for (const passage of passages) {
      if (flagged.length < MAX_FLAGGED_PASSAGES) flagged.push({ opinion, passage, text });
    }
  }

  // Every call is let finish before a stop (spend cap, owner) is rethrown, so the cost of the calls already sent
  // is recorded on this case before it is saved.
  const settled = await Promise.allSettled(
    flagged.map((f) => classify(rc.name, citedCite, f, deps)),
  );
  const rejected = settled.find((r): r is PromiseRejectedResult => r.status === "rejected");
  if (rejected) throw rejected.reason;
  const labels = settled.map((r) => (r as PromiseFulfilledResult<ClassifiedPassage>).value);

  const findings: (TreatmentFinding & { byThisOpinion: boolean; date: string })[] = [];
  let unconfirmed = 0;
  labels.forEach((l, i) => {
    if (l.kind === "unconfirmed") {
      unconfirmed += 1;
      return;
    }
    if (l.label.label === "neutral") return;
    const { opinion, passage, text } = flagged[i]!;
    // Code has the last word: the quote must be in the passage, and so in the text that was fetched.
    const quote = quoteFrom(l.label.quote, passage.text) && quoteFrom(l.label.quote, text);
    if (!quote) {
      unconfirmed += 1;
      return;
    }
    const signal =
      l.label.signal === "none" ? (passage.signals[0]?.word ?? "questioned") : l.label.signal;
    const base = {
      label: l.label.label,
      signal,
      caseName: opinion.caseName,
      year: yearOf(opinion.dateFiled),
    };
    findings.push({
      ...base,
      line: findingLine(base, l.label.byThisOpinion),
      citation: opinion.citation,
      url: opinion.url,
      quote,
      from: "courtlistener",
      byThisOpinion: l.label.byThisOpinion,
      date: opinion.dateFiled,
    });
  });

  // One finding per later opinion: its most serious passage.
  const rank = (f: (typeof findings)[number]) =>
    f.label === "negative" ? (f.byThisOpinion ? 0 : 1) : 2;
  const ordered = findings.sort((a, b) => rank(a) - rank(b) || b.date.localeCompare(a.date));
  const perOpinion = ordered.filter((f, i) => ordered.findIndex((g) => g.url === f.url) === i);
  const negatives = perOpinion.filter((f) => f.label === "negative");
  const cautions = perOpinion.filter((f) => f.label === "caution");

  const read = search.value.opinions.length;
  const statusLimits = [
    ...limits(read, search.value.found, true),
    ...(excerpts > 0 ? [excerptLimit(excerpts)] : []),
    ...(flaggedTotal > MAX_FLAGGED_PASSAGES ? [passageCapLimit(MAX_FLAGGED_PASSAGES)] : []),
  ];
  const status = (s: Pick<TreatmentStatus, "status" | "line">): TreatmentStatus => ({
    ...s,
    asOf: deps.today,
    sources: supreme ? ["loc_table", "courtlistener"] : ["courtlistener"],
    findings: perOpinion.slice(0, MAX_FINDINGS).map(({ byThisOpinion: _b, date: _d, ...f }) => f),
    read,
    found: search.value.found,
    limits: statusLimits,
  });

  if (negatives.length > 0) {
    const top = negatives[0]!;
    const t = status({
      status: top.signal === "overruled" || top.signal === "abrogated" ? "overruled" : "negative",
      line: top.line,
    });
    return { result: result("warn", t.line, { evidenceText: top.quote, treatment: t }) };
  }
  if (cautions.length > 0) {
    const t = status({
      status: "caution",
      line: cautionLine(
        cautions.length,
        cautions.map((f) => f.signal),
      ),
    });
    return { result: result("warn", t.line, { evidenceText: cautions[0]!.quote, treatment: t }) };
  }
  if (unconfirmed > 0) {
    const t = status({ status: "unconfirmed", line: unconfirmedLine(unconfirmed) });
    return { result: result("uncertain", t.line, { treatment: t }) };
  }
  // A later opinion read only from its excerpt may treat the case in words the excerpt left out: never a pass.
  if (excerpts > 0) {
    const t = status({ status: "unconfirmed", line: unreadLine(excerpts) });
    return { result: result("uncertain", t.line, { treatment: t }) };
  }
  // A Supreme Court case that could not be looked up in the table is never given a pass.
  if (supreme && !listChecked) {
    const t = status({ status: "none_found", line: NO_LIST_CHECK_COPY });
    return { result: result("uncertain", NO_LIST_CHECK_COPY, { treatment: t }) };
  }
  const t = status({ status: "none_found", line: noneFoundLine(deps.today) });
  return { result: result("pass", t.line, { treatment: t }) };
}

/**
 * A table hit: the status is the table's. CourtListener is read for the overruling opinion's passage, chosen in
 * code (the sentence of a flagged passage that says "overrule"), with no model call. Any failure there leaves
 * the status without a passage; it never delays or weakens it.
 */
async function tableResult(
  rc: ResolvedCase,
  deps: TreatmentDeps,
  refs: CitedCaseRefs,
  entry: NonNullable<ReturnType<typeof overruledBy>>,
  limits: (read: number, found: number, searched: boolean) => string[],
  readCourtListener = true,
): Promise<CheckResult> {
  const finding: TreatmentFinding = {
    label: "negative",
    signal: "overruled",
    line: overruledByLine(entry.overruledBy, entry.inPart, entry.seeAlso),
    caseName: entry.name,
    citation: entry.cite.startsWith("No.") ? "" : entry.cite,
    year: String(entry.year),
    url: tableUrl(entry.cite),
    quote: "",
    from: "loc_table",
  };
  const sources: TreatmentSource[] = ["loc_table"];
  let read = 0;
  let found = 0;
  let searched = false;
  if (rc.clusterId !== null && readCourtListener) {
    const search = await findCitingOpinions(rc.clusterId, deps.sources, { history: false });
    if (search.ok) {
      searched = true;
      read = search.value.opinions.length;
      found = search.value.found;
      const key = squash(entry.cite);
      const overruling = search.value.opinions.find(
        (o) => o.citation && squash(o.citation) === key,
      );
      if (overruling) {
        const text = await getClOpinionText(overruling.clusterId, deps.sources, {
          group: "treatment",
        });
        if (text.ok) {
          const passage = scanForTreatment(text.value.text, refs).find((p) =>
            p.signals.some((s) => s.word === "overruled"),
          );
          const quote = passage ? quoteFrom(sentenceWith(passage.text, /\boverrul/i), text.value.text) : null;
          if (quote) {
            finding.quote = quote;
            finding.url = overruling.url;
            sources.push("courtlistener");
          }
        }
      }
    }
  }
  const treatment: TreatmentStatus = {
    status: "overruled",
    line: finding.line,
    asOf: deps.today,
    sources,
    findings: [finding],
    read,
    found,
    limits: limits(read, found, searched),
  };
  return result("warn", finding.line, {
    ...(finding.quote ? { evidenceText: finding.quote } : {}),
    treatment,
  });
}

/** CourtListener's citation address for a U.S. Reports cite ("539 U.S. 558"); its search when it has none. */
function tableUrl(cite: string): string {
  const m = /^(\d+)\s+U\.\s?S\.\s+(\d+)/.exec(cite);
  return m
    ? `https://www.courtlistener.com/c/U.S./${m[1]}/${m[2]}/`
    : `https://www.courtlistener.com/?q=${encodeURIComponent(cite)}`;
}

type ClassifiedPassage =
  { kind: "labelled"; label: TreatmentPassageLabel } | { kind: "unconfirmed" };

/** One flagged passage, read for the cited case only. Cached by prompt version, case and passage. */
async function classify(
  citedCaseName: string,
  citedCite: string,
  f: { opinion: CitingOpinion; passage: FlaggedPassage },
  deps: TreatmentDeps,
): Promise<ClassifiedPassage> {
  const key = `treatment-label:${createHash("sha256")
    .update(
      JSON.stringify([
        TREATMENT_PROMPT_VERSION,
        citedCaseName,
        citedCite,
        f.opinion.clusterId,
        f.passage.text,
      ]),
    )
    .digest("hex")}`;
  const hit = await Promise.resolve()
    .then(() => deps.sources.cache.get<TreatmentPassageLabel>(key))
    .catch(() => undefined);
  const known = hit === undefined ? null : TreatmentPassageLabel.safeParse(hit);
  if (known?.success) return { kind: "labelled", label: known.data };
  try {
    const { data } = await deps.model.generate({
      binding: FIXED_ROLES.treatmentPassage,
      system: treatmentSystemLayers(),
      user: treatmentUserTurn({
        citedCaseName,
        citedCite,
        citingCaseName: f.opinion.caseName,
        dateFiled: f.opinion.dateFiled,
        passage: f.passage.text,
      }),
      schema: TreatmentPassageLabel,
      maxTokens: TREATMENT_MAX_TOKENS,
      context: { purpose: "treatment_classify" },
    });
    const label = { ...data, reason: scrubIdentityLeaks(data.reason, "auto") };
    await Promise.resolve()
      .then(() => deps.sources.cache.set(key, label, LABEL_TTL_SECONDS))
      .catch(() => undefined);
    return { kind: "labelled", label };
  } catch (err) {
    // A spend stop is never one check's problem: it fails the run (pipeline.ts). Nor is a stop by the owner.
    // A refusal or any other model failure leaves the passage unconfirmed, never neutral.
    if (
      err instanceof BrainError &&
      !(err instanceof SpendRefusal) &&
      !(err instanceof RunStoppedError)
    ) {
      return { kind: "unconfirmed" };
    }
    throw err;
  }
}
