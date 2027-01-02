import {
  capReporterSlug,
  courtInfo,
  getCapVolume,
  lookupCitations,
  reporterIsInCap,
  resolveClusterCourt,
  searchCaseByName,
  type CapCaseMeta,
  type CaseIndexCase,
  type ClCluster,
  type ClLookup,
  type ClLookupHit,
  type SourceDeps,
  type SourceResult,
} from "@spector/sources";
import type { FoundCitation, Span } from "./types";

const COURTLISTENER = "CourtListener" as const;
const CAP_NAME = "the Caselaw Access Project" as const;
const CAP_VOLUME_CONCURRENCY = 6;

export interface ResolvedCase {
  /** "cap:<id>" or "cl:<cluster id>": the opinion text is fetched from this source. */
  sourceId: string;
  label: string;
  name: string;
  /** CourtListener court id ("scotus"). Empty when only CAP, which names no id, or a failed court lookup, supplied the case. */
  courtId: string;
  courtName: string;
  /** True or false when known; null when the court is unknown (never false for unknown). */
  federal: boolean | null;
  decisionDate: string;
  year: string;
  firstPage: number | null;
  lastPage: number | null;
  cap: CapCaseMeta | null;
  clusterId: number | null;
  /**
   * Every citation the sources give this case, as "volume reporter page" ("347 U.S. 483", "74 S. Ct. 686"),
   * from CAP and from the CourtListener cluster. The cited form is not always the official one, so checks that
   * need a particular reporter's citation look here.
   */
  citations: string[];
}

export type LookupOutcome =
  | { kind: "found"; case: ResolvedCase; via: "courtlistener" | "cap" | "name_search" }
  | {
      kind: "absent";
      /** Only the sources that were asked and answered, in the order CourtListener, CAP. */
      asked: Array<"CourtListener" | "the Caselaw Access Project">;
      /** True when the citation is one no published-reporter source could settle, so it may be unpublished. */
      unpublishedHint: boolean;
    }
  | {
      kind: "uncertain";
      reason: string;
      /**
       * Set only when a source was limiting requests and said when to ask again (ISO-8601): asking again
       * after it may settle the citation. See `lookupRetry`.
       */
      retryAt?: string;
    };

/** A source's "ask again at", when it gave one that reads as a time. */
const retryField = (retryAt?: string | null): { retryAt?: string } =>
  retryAt && Number.isFinite(Date.parse(retryAt)) ? { retryAt } : {};

/**
 * The citations left uncertain only because a source was limiting requests, and the earliest time one of
 * those sources said to ask again. Null when no citation is waiting on a limit, so asking again cannot help.
 */
export function lookupRetry(
  lookups: Readonly<Record<string, LookupOutcome>>,
): { retryAt: string; citations: number } | null {
  const times = Object.values(lookups).flatMap((o) =>
    o.kind === "uncertain" && o.retryAt ? [Date.parse(o.retryAt)] : [],
  );
  if (times.length === 0) return null;
  return { retryAt: new Date(Math.min(...times)).toISOString(), citations: times.length };
}

const nameKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const squashed = (cite: string) => cite.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Several records that are one decision: each has the same name, filing date and court, none blank, and each lists the citation asked for. */
export function sameDecision(clusters: readonly ClCluster[], cited: string): boolean {
  const first = clusters[0];
  if (!first || clusters.length < 2) return false;
  const name = nameKey(first.caseName);
  const want = squashed(cited);
  if (!name || !first.dateFiled || !want) return false;
  return clusters.every(
    (k) => nameKey(k.caseName) === name && k.dateFiled === first.dateFiled && k.courtId === first.courtId && k.citations.some((x) => squashed(x) === want),
  );
}

// ---------------------------------------------------------------------------------------------
// What each source said about one citation

type ClState =
  | { kind: "found"; cluster: ClCluster }
  /** Several cases (or several records of one case); `clusters` is empty when CourtListener did not list them. */
  | { kind: "ambiguous"; clusters: ClCluster[] }
  /** CourtListener read the citation and has no such case (status 404). */
  | { kind: "absent" }
  /** CourtListener did not read the citation: no entry in its answer (an unreadable reporter), or status 400. */
  | { kind: "unreadable" }
  | { kind: "unavailable"; reason: string; retryAt?: string };

type CapState =
  | { kind: "found"; meta: CapCaseMeta }
  | { kind: "ambiguous" }
  /**
   * CAP's volume was read and no case starts on this page. `container` is the one case whose pages run
   * across it (a page inside a case), when exactly one does; `inside` counts the cases that do.
   */
  | { kind: "absent"; container: CapCaseMeta | null; inside: number }
  /** CAP does not hold this reporter or volume (a volume 404 included): not asked, so not an absence. */
  | { kind: "not_covered" }
  | { kind: "unavailable"; reason: string; retryAt?: string };

const waitNote = (retryAt?: string | null) => (retryAt ? ` Try again after ${retryAt}.` : "");

function clUnavailable(reason: string, retryAt?: string | null): ClState {
  return { kind: "unavailable", reason: `${reason}${waitNote(retryAt)}`, ...retryField(retryAt) };
}

function overlaps(a: Span, b: { start: number; end: number }): boolean {
  return a.start < b.end && b.start < a.end;
}

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

function hitFor(c: FoundCitation, hits: ClLookupHit[]): ClLookupHit | undefined {
  const own = hits.filter((h) => overlaps(c.span, h));
  if (own.length <= 1) return own[0];
  // Parallel cites can share a span: prefer the hit that is this citation's own volume, reporter and page.
  const key = squash(`${c.volume ?? ""}${c.reporter ?? ""}${c.page ?? ""}`);
  return (
    own.find((h) => squash(h.citation) === key || h.normalized.some((n) => squash(n) === key)) ??
    own[0]
  );
}

function clStateFor(c: FoundCitation, lookup: SourceResult<ClLookup>): ClState {
  if (!lookup.ok) {
    if (lookup.reason === "not_configured") {
      return clUnavailable("CourtListener is not set up, so it could not be asked.");
    }
    if (lookup.reason === "rate_limited") {
      return clUnavailable("CourtListener is limiting requests right now.", lookup.retryAt);
    }
    return clUnavailable("CourtListener could not be reached.");
  }
  const { hits, unansweredFrom, retryAt } = lookup.value;
  if (unansweredFrom !== null && c.span.start >= unansweredFrom) {
    return clUnavailable("CourtListener stopped answering before this citation.", retryAt);
  }
  const hit = hitFor(c, hits);
  // Free text with a reporter CourtListener cannot read gets no entry at all. That is not "not found".
  if (!hit || hit.status === 400) return { kind: "unreadable" };
  switch (hit.status) {
    case 429:
      return clUnavailable("CourtListener limited this citation.", retryAt);
    case 404:
      return { kind: "absent" };
    case 300:
      return { kind: "ambiguous", clusters: hit.clusters };
    case 200: {
      if (hit.clusters.length === 1) return { kind: "found", cluster: hit.clusters[0]! };
      if (hit.clusters.length > 1) return { kind: "ambiguous", clusters: hit.clusters };
      return clUnavailable("CourtListener answered without naming a case.");
    }
  }
}

/**
 * What the case index (`deps.caseIndex`: CourtListener's bulk files in our database) holds for each citation, as
 * the state CourtListener's own answer would give: one case is found (with its court, so no docket request
 * follows), several are ambiguous. A citation the index does not hold has no entry here: the index is a
 * snapshot, so a miss alone is never "absent" (`settleIndexMisses` settles the ones it can). `answered` is
 * false with no index, or one that could not answer: then no citation is a miss, and nothing is settled on it.
 */
async function indexStates(
  cites: FoundCitation[],
  deps: SourceDeps,
): Promise<{ states: Map<string, ClState>; answered: boolean }> {
  const states = new Map<string, ClState>();
  const index = deps.caseIndex;
  if (!index) return { states, answered: false };
  const asked = cites.filter((c) => c.volume?.trim() && c.reporter?.trim() && c.page?.trim());
  if (asked.length === 0) return { states, answered: false };
  const found = await index
    .lookup(asked.map((c) => ({ reporter: c.reporter!, volume: c.volume!, page: c.page! })))
    .catch(() => null);
  if (!found) return { states, answered: false };
  asked.forEach((c, i) => {
    const clusters = indexClusters(found[i] ?? []);
    if (clusters.length === 1) states.set(c.id, { kind: "found", cluster: clusters[0]! });
    else if (clusters.length > 1) states.set(c.id, { kind: "ambiguous", clusters });
  });
  return { states, answered: true };
}

const indexClusters = (found: readonly CaseIndexCase[]): ClCluster[] =>
  found.map((k) => ({
    id: k.clusterId,
    caseName: k.caseName,
    dateFiled: k.dateFiled,
    courtId: k.courtId,
    citations: k.citations,
    absoluteUrl: `/opinion/${k.clusterId}/-/`,
  }));

/**
 * Settles, without the live API, the citations the index does not hold, where CAP read the volume and no case
 * starts on the cited page. Two cases, both as CourtListener's own answer would read:
 * - One case's pages run across the cited page (CAP's range): the index is asked for that case by its own first
 *   page, and the one case it holds there is the answer (a page inside a case resolves to that case). Two
 *   records there could be two cases, so they are left for the live API.
 * - No case's pages run across it, and the index holds the volume on both sides of the page (`holdsAround`):
 *   CourtListener has no case there, so it is absent.
 * Everything else is left for the live API: a volume CAP does not hold or could not read, two cases across one
 * page, a volume the index holds only in part or that was still filling near the snapshot.
 */
async function settleIndexMisses(
  misses: FoundCitation[],
  volumes: Map<string, SourceResult<CapCaseMeta[]>>,
  deps: SourceDeps,
  states: Map<string, ClState>,
): Promise<void> {
  const index = deps.caseIndex;
  if (!index || misses.length === 0) return;
  const inside: Array<{ c: FoundCitation; first: number }> = [];
  const nowhere: FoundCitation[] = [];
  for (const c of misses) {
    const cap = capStateFor(c, volumes);
    if (cap.kind !== "absent") continue;
    if (cap.container) inside.push({ c, first: cap.container.firstPage });
    else if (cap.inside === 0) nowhere.push(c);
  }
  const ask = (c: FoundCitation, page: string) => ({ reporter: c.reporter!, volume: c.volume!, page });
  const [contained, around] = await Promise.all([
    inside.length > 0 ? index.lookup(inside.map(({ c, first }) => ask(c, String(first)))).catch(() => null) : null,
    nowhere.length > 0 && index.holdsAround
      ? index.holdsAround(nowhere.map((c) => ask(c, c.page!.trim()))).catch(() => null)
      : null,
  ]);
  inside.forEach(({ c }, i) => {
    const clusters = indexClusters(contained?.[i] ?? []);
    if (clusters.length === 1) states.set(c.id, { kind: "found", cluster: clusters[0]! });
  });
  nowhere.forEach((c, i) => {
    if (around?.[i] === true) states.set(c.id, { kind: "absent" });
  });
}

// ---------------------------------------------------------------------------------------------
// CAP

const capKey = (c: FoundCitation) => `${(c.reporter ?? "").trim()}|${(c.volume ?? "").trim()}`;

function capCovers(c: FoundCitation): boolean {
  return (
    c.reporter !== undefined &&
    c.volume !== undefined &&
    c.page !== undefined &&
    reporterIsInCap(c.reporter, c.volume) &&
    /^\d+$/.test(c.page.trim())
  );
}

/** Reads each distinct reporter volume once, a few at a time. */
async function loadCapVolumes(
  full: FoundCitation[],
  deps: SourceDeps,
): Promise<Map<string, SourceResult<CapCaseMeta[]>>> {
  const wanted = new Map<string, FoundCitation>();
  for (const c of full) if (capCovers(c) && !wanted.has(capKey(c))) wanted.set(capKey(c), c);
  const volumes = new Map<string, SourceResult<CapCaseMeta[]>>();
  const queue = [...wanted];
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [key, c] = next;
      volumes.set(key, await getCapVolume(c.reporter!, c.volume!, deps));
    }
  };
  await Promise.all(Array.from({ length: Math.min(CAP_VOLUME_CONCURRENCY, queue.length) }, worker));
  return volumes;
}

function capStateFor(
  c: FoundCitation,
  volumes: Map<string, SourceResult<CapCaseMeta[]>>,
): CapState {
  const volume = capCovers(c) ? volumes.get(capKey(c)) : undefined;
  if (!volume) return { kind: "not_covered" };
  if (!volume.ok) {
    // A missing volume file means CAP does not cover it. Anything else means CAP could not be read.
    if (volume.reason === "not_found" || volume.reason === "unknown_reporter") {
      return { kind: "not_covered" };
    }
    return {
      kind: "unavailable",
      reason: `The Caselaw Access Project could not be read.${waitNote(volume.retryAt)}`,
      ...retryField(volume.retryAt),
    };
  }
  const page = Number(c.page!.trim());
  const matches = volume.value.filter((m) => m.firstPage === page);
  if (matches.length === 0) {
    const inside = volume.value.filter((m) => m.firstPage < page && page <= m.lastPage);
    return { kind: "absent", container: inside.length === 1 ? inside[0]! : null, inside: inside.length };
  }
  if (matches.length > 1) return { kind: "ambiguous" };
  return { kind: "found", meta: matches[0]! };
}

// ---------------------------------------------------------------------------------------------
// Building resolved cases

const yearOf = (date: string) => /^\d{4}/.exec(date)?.[0] ?? "";

/**
 * Reporters that only print decisions of federal courts, so a case found in one is federal without asking
 * which court decided it. Matched on the reporter's letters and digits alone ("F. App'x" is "fappx").
 */
export const FEDERAL_ONLY_REPORTERS: readonly string[] = [
  "U.S.",
  "S. Ct.",
  "L. Ed.",
  "L. Ed. 2d",
  "F.",
  "F.2d",
  "F.3d",
  "F.4th",
  "F. Supp.",
  "F. Supp. 2d",
  "F. Supp. 3d",
  "F. App'x",
  "Fed. Appx.",
  "B.R.",
  "Fed. Cl.",
  "Ct. Cl.",
  "F.R.D.",
  "Vet. App.",
  "M.J.",
];

const FEDERAL_ONLY = new Set(FEDERAL_ONLY_REPORTERS.map(squash));

function federalFromReporter(reporter: string | undefined): true | null {
  return reporter !== undefined && FEDERAL_ONLY.has(squash(reporter)) ? true : null;
}

function uniqueCitations(cites: readonly string[]): string[] {
  return [...new Set(cites.map((c) => c.replace(/\s+/g, " ").trim()).filter(Boolean))];
}

function fromCap(meta: CapCaseMeta, cluster: ClCluster | null, reporter?: string): ResolvedCase {
  return {
    sourceId: `cap:${meta.id}`,
    label: "Caselaw Access Project",
    name: meta.nameAbbreviation || meta.name,
    courtId: "",
    courtName: meta.court.name,
    // CAP files the courts of the United States under that jurisdiction; any other jurisdiction is a state.
    federal: meta.jurisdiction === "United States" ? true : (federalFromReporter(reporter) ?? false),
    decisionDate: meta.decisionDate,
    year: yearOf(meta.decisionDate),
    firstPage: meta.firstPage,
    lastPage: meta.lastPage,
    cap: meta,
    clusterId: cluster ? cluster.id : null,
    citations: uniqueCitations([...meta.citations.map((c) => c.cite), ...(cluster?.citations ?? [])]),
  };
}

/**
 * A CourtListener case. `courtId` is empty when the court was not looked up (or the lookup failed); then
 * `federal` is what the reporter alone says (true for a federal-only reporter) or null, never false.
 */
/** A CourtListener cluster as a resolved case (its court from the cluster, else its reporter). */
export function fromCluster(cluster: ClCluster, reporter?: string): ResolvedCase {
  const info = cluster.courtId ? courtInfo(cluster.courtId) : null;
  return {
    sourceId: `cl:${cluster.id}`,
    label: "CourtListener",
    name: cluster.caseName,
    courtId: cluster.courtId,
    courtName: info?.name ?? "",
    federal: info ? info.federal : federalFromReporter(reporter),
    decisionDate: cluster.dateFiled,
    year: yearOf(cluster.dateFiled),
    firstPage: null,
    lastPage: null,
    cap: null,
    clusterId: cluster.id,
    citations: uniqueCitations(cluster.citations),
  };
}

// ---------------------------------------------------------------------------------------------
// Name search

const NAME_STOPWORDS = new Set(["v", "vs", "the", "of", "et", "al", "a", "an"]);

function nameTokens(name: string): Set<string> {
  return new Set(
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .split(" ")
      .filter((t) => t && !NAME_STOPWORDS.has(t)),
  );
}

type NameSearch =
  | { kind: "found"; cluster: ClCluster }
  | { kind: "none" }
  | { kind: "uncertain"; reason: string; retryAt?: string };

/** The cited volume, reporter and page as letters and digits, to compare with a cluster's citations. */
function citeKey(c: FoundCitation): string {
  return squash(`${c.volume ?? ""}${c.reporter ?? ""}${c.page ?? ""}`);
}

/**
 * Searches CourtListener by case name for a citation it could not read. A match counts only when the
 * matched case's own citations include the cited one: a name and year alone can belong to a different case.
 */
function nameYear(c: FoundCitation): { name: string; year: string | undefined } | null {
  const name = c.caseName?.trim();
  if (!name) return null;
  return { name, year: c.year && /^\d{4}$/.test(c.year) ? c.year : undefined };
}

/**
 * `search` is the raw name search, which callers may share between citations with the same name and
 * year. The citation check below runs for each citation separately, every time.
 */
async function nameSearch(
  c: FoundCitation,
  search: (q: { caseName: string; year?: string }) => Promise<SourceResult<ClCluster[]>>,
): Promise<NameSearch> {
  const ny = nameYear(c);
  if (!ny) {
    return { kind: "uncertain", reason: "This citation has no case name to search for." };
  }
  const { name, year } = ny;
  const res = await search({ caseName: name, ...(year ? { year } : {}) });
  if (!res.ok) {
    return {
      kind: "uncertain",
      reason: "CourtListener could not be searched by case name.",
      ...(res.reason === "rate_limited" ? retryField(res.retryAt) : {}),
    };
  }
  if (res.value.length === 0) return { kind: "none" };

  // A name that only resembles ours (an abbreviation, a different party) is not a match, and is not
  // proof of absence either.
  const ours = nameTokens(name);
  const named = res.value.filter((r) => {
    const theirs = nameTokens(r.caseName);
    return (
      ours.size > 0 &&
      [...ours].every((t) => theirs.has(t)) &&
      (year === undefined || yearOf(r.dateFiled) === year)
    );
  });
  if (named.length === 0) {
    return {
      kind: "uncertain",
      reason: "CourtListener has cases with similar names, but none that clearly matches.",
    };
  }
  const key = citeKey(c);
  const confirmed = named.filter((r) => r.citations.some((cite) => squash(cite) === key));
  if (confirmed.length === 1) return { kind: "found", cluster: confirmed[0]! };
  return {
    kind: "uncertain",
    reason:
      confirmed.length > 1
        ? "More than one case with this name lists this citation."
        : "Found a case with this name, but couldn't confirm this citation belongs to it.",
  };
}

// ---------------------------------------------------------------------------------------------
// The stage

/**
 * Looks up every full case citation and says whether the case exists. Short forms take their full cite's
 * outcome. Statutes, record cites and other authorities get no entry.
 *
 * Sources: one CourtListener citation lookup for the whole text; CAP once per distinct reporter volume;
 * CourtListener's name search for a citation CourtListener could not read (an unknown reporter, a
 * Westlaw or neutral cite); and, for a case only CourtListener has, one docket request for its court.
 *
 * The existence rule (a citation is found, absent or uncertain, never shown missing because a source was
 * down):
 * - `found` when CAP lists a case starting on the cited page, or CourtListener returns exactly one case
 *   for it, or (cite unreadable by CourtListener and not a CAP reporter) the name search returns one case
 *   with the same name and year. CAP is preferred, for its page-numbered text and its court and date.
 * - `absent` only when nothing found the case AND every source asked answered successfully without it.
 *   `asked` lists those sources: CourtListener when its lookup said 404 or its name search came back
 *   empty; CAP when its volume was read and no case starts on that page. A CAP volume that does not
 *   exist is not asked. The case index stands in for CourtListener's 404 only under `settleIndexMisses`'
 *   rule (CAP shows no case on or across the page, and the index holds the volume on both sides of it).
 * - `uncertain` in every other case: a source that was unavailable, rate limited, not set up, ambiguous
 *   (several clusters, or two CAP cases on one page), a citation CourtListener did not answer (a
 *   throttled hit, a citation past `unansweredFrom`, or a lookup that failed) with no other source to
 *   settle it, or a name that only resembles the cited one.
 */
export async function lookUpAll(
  text: string,
  citations: FoundCitation[],
  deps: SourceDeps,
): Promise<Record<string, LookupOutcome>> {
  const byId = new Map(citations.map((c) => [c.id, c]));
  const cases = citations.filter((c) => c.authorityKind === "case");
  const fullCites = cases.filter(
    (c) =>
      c.resolvesTo === null &&
      (c.volume !== undefined || c.reporter !== undefined || c.page !== undefined),
  );
  const out: Record<string, LookupOutcome> = {};

  if (fullCites.length > 0) {
    // The case index first: a citation it holds is settled there and is blanked out of the text sent on, so
    // CourtListener's live API is asked only about the rest (and not at all when the index held every one).
    // CAP's volume lists are read alongside (free, and kept), since they settle some of the index's misses.
    // With no index the live lookup starts at once, alongside CAP, as it always did.
    const early = deps.caseIndex ? null : lookupCitations(text.replace(/\s/g, " "), deps);
    // Awaited further down, where a failure is still thrown. Until then it must not count as a rejection
    // nobody handles: one that lands while the index and CAP are still being read would end the process.
    early?.catch(() => {});
    const [{ states: indexed, answered }, volumes] = await Promise.all([
      indexStates(fullCites, deps),
      loadCapVolumes(fullCites, deps),
    ]);
    if (answered) {
      await settleIndexMisses(
        fullCites.filter((c) => !indexed.has(c.id)),
        volumes,
        deps,
        indexed,
      );
    }
    let liveText = text;
    // Blanked only where the span holds the citation's own text: a span that is off (offsets counted another way)
    // must not blank a neighbour, so that citation is sent as well and the index's answer still stands.
    for (const c of fullCites) {
      const { start, end } = c.span;
      if (indexed.has(c.id) && end > start && text.slice(start, end) === c.rawText) {
        liveText = liveText.slice(0, start) + " ".repeat(end - start) + liveText.slice(end);
      }
    }
    // One space for each whitespace character, so offsets are unchanged. CourtListener's citation
    // finder misses a citation broken across lines (`12 F.4th\n345`).
    const lookup: SourceResult<ClLookup> = early
      ? await early
      : indexed.size === fullCites.length
        ? { ok: true, value: { hits: [], unansweredFrom: null, retryAt: null } }
        : await lookupCitations(liveText.replace(/\s/g, " "), deps);
    const courts = new Map<number, Promise<ClCluster>>();
    const courtOf = (cluster: ClCluster) => {
      let pending = courts.get(cluster.id);
      if (!pending) {
        // One of only 125 general-API requests a day, so decide() asks only when a court is needed.
        // A failure keeps the cluster: the case still exists.
        pending = resolveClusterCourt(cluster, deps).then((r) => (r.ok ? r.value : cluster));
        courts.set(cluster.id, pending);
      }
      return pending;
    };
    // Only the raw search is shared (by name and year); each citation is checked against it on its own.
    const rawSearches = new Map<string, Promise<SourceResult<ClCluster[]>>>();
    const rawSearch = (q: { caseName: string; year?: string }) => {
      const key = `${q.caseName}|${q.year ?? ""}`;
      let pending = rawSearches.get(key);
      if (!pending) {
        pending = searchCaseByName(q, deps);
        rawSearches.set(key, pending);
      }
      return pending;
    };
    const searchFor = (c: FoundCitation) => nameSearch(c, rawSearch);

    for (const c of fullCites) {
      out[c.id] = await decide(c, indexed.get(c.id) ?? clStateFor(c, lookup), capStateFor(c, volumes), {
        courtOf,
        searchFor,
      });
    }
  }

  // A case that is not a short form and could not be read well enough to look up.
  for (const c of cases) {
    if (c.resolvesTo === null && !out[c.id]) {
      out[c.id] = {
        kind: "uncertain",
        reason: "This citation could not be read well enough to look up, or tied to a full citation.",
      };
    }
  }

  // Short forms (and Id.) reuse their full cite's outcome. Follow the chain defensively.
  for (const c of cases) {
    if (c.resolvesTo === null) continue;
    let root: FoundCitation | undefined = c;
    const seen = new Set<string>();
    while (root && root.resolvesTo !== null && !seen.has(root.id)) {
      seen.add(root.id);
      root = byId.get(root.resolvesTo);
    }
    const shared = root && root !== c ? out[root.id] : undefined;
    // A root that is not a case (a statute, a record cite) has no outcome, and neither does its Id.
    if (shared) out[c.id] = shared;
    else if (!root || root.authorityKind === "case") {
      out[c.id] = {
        kind: "uncertain",
        reason: "This short citation could not be tied to a full citation that was looked up.",
      };
    }
  }
  return out;
}

/** True when the cluster's own citations include the cited reporter's volume and the case's first page. */
function clusterLists(cluster: ClCluster, c: FoundCitation, container: CapCaseMeta): boolean {
  const key = squash(`${c.volume ?? ""}${c.reporter ?? ""}${container.firstPage}`);
  return cluster.citations.some((cite) => squash(cite) === key);
}

async function decide(
  c: FoundCitation,
  cl: ClState,
  cap: CapState,
  io: {
    courtOf: (cluster: ClCluster) => Promise<ClCluster>;
    searchFor: (c: FoundCitation) => Promise<NameSearch>;
  },
): Promise<LookupOutcome> {
  if (cap.kind === "found") {
    return {
      kind: "found",
      via: "cap",
      case: fromCap(cap.meta, cl.kind === "found" ? cl.cluster : null, c.reporter),
    };
  }
  if (cl.kind === "found") {
    // CAP lacks the case. Spend the docket request only if the brief names a court to compare; otherwise
    // the reporter says whether the court is federal, or it stays unknown.
    const cluster = c.court ? await io.courtOf(cl.cluster) : cl.cluster;
    const resolved = fromCluster(cluster, c.reporter);
    // CourtListener answers a page inside a case with that case (309 U.S. 333 is Helvering v. Clifford,
    // 309 U.S. 331). When CAP's range says which case spans the cited page and the cluster lists that
    // case's own first page, the case's first and last page are known, and the metadata check can say
    // the brief cites a page that is not where the case starts.
    if (cap.kind === "absent" && cap.container && clusterLists(cl.cluster, c, cap.container)) {
      resolved.firstPage = cap.container.firstPage;
      resolved.lastPage = cap.container.lastPage;
    }
    return { kind: "found", via: "courtlistener", case: resolved };
  }
  // CourtListener answers a page inside a case with more than one record of that case. When CAP's range
  // names the one case that spans the cited page and every record lists that case's own first page, they
  // are all that case, and it is found: not an ambiguity between cases.
  if (
    cl.kind === "ambiguous" &&
    cap.kind === "absent" &&
    cap.container &&
    cl.clusters.length > 1 &&
    cl.clusters.every((cluster) => clusterLists(cluster, c, cap.container!))
  ) {
    const resolved = fromCluster(cl.clusters[0]!, c.reporter);
    resolved.firstPage = cap.container.firstPage;
    resolved.lastPage = cap.container.lastPage;
    return { kind: "found", via: "courtlistener", case: resolved };
  }
  // Two records of one decision at one citation (600 U.S. 181, Students for Fair Admissions v. Harvard, is held
  // twice: the slip opinion and the preliminary print). The same name, filed the same day, in the same court, at
  // the same citation is one case, and it is found: the record with the lower number, so the answer is the same
  // every time.
  if (cl.kind === "ambiguous" && cap.kind !== "ambiguous" && sameDecision(cl.clusters, `${c.volume ?? ""} ${c.reporter ?? ""} ${c.page ?? ""}`)) {
    const first = [...cl.clusters].sort((a, b) => a.id - b.id)[0]!;
    const cluster = c.court ? await io.courtOf(first) : first;
    return { kind: "found", via: "courtlistener", case: fromCluster(cluster, c.reporter) };
  }
  if (cl.kind === "ambiguous" || cap.kind === "ambiguous") {
    return {
      kind: "uncertain",
      reason:
        cl.kind === "ambiguous"
          ? "More than one case matches this citation."
          : "More than one case starts on this page of the reporter.",
    };
  }
  if (cl.kind === "unavailable") return { kind: "uncertain", reason: cl.reason, ...retryField(cl.retryAt) };
  if (cap.kind === "unavailable") return { kind: "uncertain", reason: cap.reason, ...retryField(cap.retryAt) };

  // Nothing found the case and no source failed, so CourtListener said 404 or did not read the cite.
  const asked: Array<"CourtListener" | "the Caselaw Access Project"> = [];
  let unpublishedHint = false;
  if (cl.kind === "absent") {
    asked.push(COURTLISTENER);
  } else {
    // CourtListener gave no answer for this citation. On a reporter CourtListener reads, that is a miss
    // (a wrapped or oddly formatted cite) and says nothing about the case, so it is never name-searched.
    if (!nameSearchable(c)) {
      return {
        kind: "uncertain",
        reason: "CourtListener did not answer for this citation, so it could not be checked.",
      };
    }
    const search = await io.searchFor(c);
    if (search.kind === "uncertain") {
      return { kind: "uncertain", reason: search.reason, ...retryField(search.retryAt) };
    }
    if (search.kind === "found") {
      return {
        kind: "found",
        via: "name_search",
        case: fromCluster(search.cluster, c.reporter),
      };
    }
    asked.push(COURTLISTENER);
    unpublishedHint = true;
  }
  if (cap.kind === "absent") asked.push(CAP_NAME);
  return { kind: "absent", asked, unpublishedHint };
}

/**
 * A citation CourtListener cannot read by nature: a reporter that is not in our reporter tables at all
 * (an unknown reporter, a Westlaw or Lexis cite, a neutral cite such as `2013 IL App (1st) 111279-U`).
 * These go to name search. Any recognized reporter, whether or not CAP publishes it (F.4th, L. Ed.),
 * is one CourtListener reads, so a missing answer for it says nothing about the case and is never
 * name-searched.
 */
function nameSearchable(c: FoundCitation): boolean {
  if (c.reporter === undefined) return false;
  return capReporterSlug(c.reporter) === null && !FEDERAL_ONLY.has(squash(c.reporter));
}
