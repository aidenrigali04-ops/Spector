import { z } from "zod";
import { htmlToText, type OpinionText } from "./cap";
import { cached } from "./cached";
import { COURTS_ABOVE } from "./cl-courts";
import { leadCitation, type CaseTextCiter, type CaseTextCiting } from "./case-text";
import { fetchJson, type RequestOptions, type SourceDeps } from "./http";
import { fail, ok, type SourceResult } from "./result";

const CL_ORIGIN = "https://www.courtlistener.com";
const API = `${CL_ORIGIN}/api/rest/v4`;
const LOOKUP_URL = `${API}/citation-lookup/`;
const MAX_LOOKUP_CHARS = 64_000;
/** How far back from the limit a chunk may break at a paragraph boundary rather than any whitespace. */
const PARAGRAPH_WINDOW = 2_000;
const CLUSTER_TTL_SECONDS = 30 * 24 * 60 * 60;
const OPINION_TTL_SECONDS = 30 * 24 * 60 * 60;
const MAX_TREATMENT_RESULTS = 10;
/** A case-name search: new opinions are added, but a found case rarely moves, so a week is safe. */
const SEARCH_TTL_SECONDS = 7 * 24 * 60 * 60;
/** An empty search may be a case CourtListener adds tomorrow, so it is asked again after a day. */
const EMPTY_SEARCH_TTL_SECONDS = 24 * 60 * 60;
/** A case can be overruled tomorrow, so negative treatment is never kept longer than a day. */
const TREATMENT_TTL_SECONDS = 24 * 60 * 60;
/** The longest a remembered 429 blocks requests, so a bad timestamp cannot lock the source out. */
const MAX_BLOCK_MS = 60 * 60 * 1000;

export interface ClCluster {
  id: number;
  caseName: string;
  dateFiled: string;
  /** CourtListener court id ("scotus", "ca9"). Empty for citation-lookup hits: see `resolveClusterCourt`. */
  courtId: string;
  citations: string[];
  absoluteUrl: string;
  /** Present on citation-lookup hits; the lookup response names no court, only the docket. */
  docketId?: number;
}

export interface ClLookupHit {
  citation: string;
  normalized: string[];
  start: number;
  end: number;
  status: 200 | 300 | 400 | 404 | 429;
  clusters: ClCluster[];
}

/**
 * The answer to a citation lookup. `hits` holds what CourtListener answered. If CourtListener throttled a
 * later request, `unansweredFrom` is the offset in the submitted text where answers stop and `retryAt` is
 * when to ask again; both are null for a complete lookup.
 */
export interface ClLookup {
  hits: ClLookupHit[];
  unansweredFrom: number | null;
  retryAt: string | null;
}

export interface TreatmentSnippet {
  citingCaseName: string;
  citingCite: string;
  dateFiled: string;
  snippet: string;
  url: string;
}

// ---------------------------------------------------------------------------------------------
// Shared plumbing

/**
 * A throttled CourtListener request answers HTTP 429 with a JSON body naming when to retry. Recorded live on
 * 2026-12-04 (citation lookup, 60 citations a minute): `{"error_message": "Too many requests (allowed rate:
 * 60/min).", "wait_until": "2026-12-05T00:52:18.405278+00:00"}`, with no Retry-After header. The docs print the
 * key as `wait_util`; both spellings are accepted.
 */
function retryAtFromBody(body: string): string | undefined {
  const parsed: unknown = JSON.parse(body);
  if (typeof parsed !== "object" || parsed === null) return undefined;
  const record = parsed as Record<string, unknown>;
  const raw = record.wait_until ?? record.wait_util;
  if (typeof raw !== "string") return undefined;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

const REQUEST_OPTIONS: RequestOptions = { retryAtFromBody };

type Auth =
  { ok: true; headers: Record<string, string> } | { ok: false; failure: SourceResult<never> };

function auth(deps: SourceDeps): Auth {
  const token = deps.courtListenerToken?.trim();
  if (!token) {
    return {
      ok: false,
      failure: fail("not_configured", "no CourtListener API token is configured"),
    };
  }
  return { ok: true, headers: { Authorization: `Token ${token}` } };
}

/**
 * Which requests share a remembered 429. CourtListener throttles citation lookup and the rest of the API
 * separately; the treatment check's requests are kept apart again, so its 429 never blocks the existence,
 * court and quote checks. A research search's are kept apart for the same reason.
 */
export type ClRequestGroup = "api" | "treatment" | "research";

/** The default hourly share of CourtListener requests for the treatment check (SPECTOR_TREATMENT_HOURLY_REQUESTS). */
export const DEFAULT_TREATMENT_HOURLY_REQUESTS = 20;
/** CourtListener's free tier allows 5 requests a minute; treatment takes at most 2 of them by default. */
export const DEFAULT_TREATMENT_MINUTE_REQUESTS = 2;

/** Where a 429 is remembered. The value is the ISO time requests may start again. */
const blockKey = (url: string, group: ClRequestGroup) =>
  url === LOOKUP_URL
    ? "cl:blocked-until:citation-lookup"
    : group === "treatment"
      ? "cl:blocked-until:treatment"
      : group === "research"
        ? "cl:blocked-until:research"
        : "cl:blocked-until:api";

/**
 * Counts one treatment request against `deps.treatmentMinuteRequests` for the current clock minute and
 * `deps.treatmentHourlyRequests` for the current clock hour; no request is made over either. Over the
 * minute's share: `rate_limited` until the next minute, which the check waits out (pacing). Over the hour's:
 * `rate_limited` marked `budget`, final for the run.
 */
async function takeTreatmentShare(
  deps: SourceDeps,
  now: number,
): Promise<SourceResult<never> | null> {
  const minute = deps.treatmentMinuteRequests;
  if (minute !== undefined) {
    const at = new Date(now).toISOString().slice(0, 16);
    const key = `cl:treatment-requests:${at}`;
    if ((await countOf(deps, key)) >= minute) {
      return {
        ok: false,
        reason: "rate_limited",
        detail: "the treatment check's share of CourtListener requests for this minute is used up",
        retryAt: new Date(new Date(`${at}:00.000Z`).getTime() + 60 * 1000).toISOString(),
      };
    }
  }
  const share = deps.treatmentHourlyRequests;
  const hour = new Date(now).toISOString().slice(0, 13);
  const hourKey = `cl:treatment-requests:${hour}`;
  if (share !== undefined && (await countOf(deps, hourKey)) >= share) {
    const next = new Date(`${hour}:00:00.000Z`).getTime() + 60 * 60 * 1000;
    return {
      ok: false,
      reason: "rate_limited",
      detail: "the treatment check's hourly share of CourtListener requests is used up",
      retryAt: new Date(next).toISOString(),
      budget: true,
    };
  }
  if (minute !== undefined)
    await bump(deps, `cl:treatment-requests:${new Date(now).toISOString().slice(0, 16)}`, 60);
  if (share !== undefined) await bump(deps, hourKey, 60 * 60);
  return null;
}

async function countOf(deps: SourceDeps, key: string): Promise<number> {
  return (
    Number(
      await Promise.resolve()
        .then(() => deps.cache.get<number>(key))
        .catch(() => 0),
    ) || 0
  );
}

async function bump(deps: SourceDeps, key: string, ttlSeconds: number): Promise<void> {
  const used = await countOf(deps, key);
  await Promise.resolve()
    .then(() => deps.cache.set(key, used + 1, ttlSeconds))
    .catch(() => undefined);
}

/**
 * A CourtListener request. With `deps.rememberRateLimits`, a 429 is remembered (until its retry time, at most an hour) so the next request
 * to the same endpoint group answers `rate_limited` with that time instead of spending a request to learn it.
 */
async function clJson(
  url: string,
  deps: SourceDeps,
  headers: Record<string, string>,
  init?: RequestInit,
  group: ClRequestGroup = "api",
): Promise<SourceResult<unknown>> {
  const remember = deps.rememberRateLimits === true;
  const key = blockKey(url, group);
  const now = (deps.now ?? (() => new Date()))().getTime();
  // The value is the block's end, compared with deps.now; the cache's own TTL only cleans it up.
  const blockedUntil = !remember
    ? undefined
    : await Promise.resolve()
        .then(() => deps.cache.get<string>(key))
        .catch(() => undefined);
  if (typeof blockedUntil === "string" && Date.parse(blockedUntil) > now) {
    return fail(
      "rate_limited",
      "CourtListener asked to wait; not asked again before then",
      blockedUntil,
    );
  }
  if (group === "treatment") {
    const over = await takeTreatmentShare(deps, now);
    if (over) return over;
  }
  const res = await fetchJson(
    url,
    deps,
    { ...init, headers: { ...headers, ...(init?.headers as Record<string, string> | undefined) } },
    REQUEST_OPTIONS,
  );
  if (remember && !res.ok && res.reason === "rate_limited" && res.retryAt) {
    const until = Math.min(Date.parse(res.retryAt), now + MAX_BLOCK_MS);
    if (until > now) {
      await Promise.resolve()
        .then(() =>
          deps.cache.set(key, new Date(until).toISOString(), Math.ceil((until - now) / 1000)),
        )
        .catch(() => undefined);
    }
  }
  return res;
}

const unexpected = (what: string) =>
  fail<never>("unavailable", `unexpected CourtListener ${what} shape`);

const citationPart = z.object({
  volume: z.union([z.string(), z.number()]),
  reporter: z.string(),
  page: z.union([z.string(), z.number()]),
});

const lookupCluster = z.object({
  id: z.number(),
  case_name: z.string().nullish(),
  case_name_full: z.string().nullish(),
  date_filed: z.string().nullish(),
  absolute_url: z.string().nullish(),
  docket_id: z.number().nullish(),
  citations: z.array(citationPart).default([]),
});

const lookupHit = z.object({
  citation: z.string(),
  normalized_citations: z.array(z.string()).default([]),
  start_index: z.number(),
  end_index: z.number(),
  status: z.union([z.literal(200), z.literal(300), z.literal(400), z.literal(404), z.literal(429)]),
  clusters: z.array(lookupCluster).default([]),
});

function toLookupCluster(c: z.infer<typeof lookupCluster>): ClCluster {
  return {
    id: c.id,
    caseName: c.case_name || c.case_name_full || "",
    dateFiled: c.date_filed ?? "",
    courtId: "",
    citations: c.citations.map((p) => `${p.volume} ${p.reporter} ${p.page}`),
    absoluteUrl: c.absolute_url ?? "",
    ...(c.docket_id ? { docketId: c.docket_id } : {}),
  };
}

// ---------------------------------------------------------------------------------------------
// Citation lookup

/** Splits text into contiguous slices of at most `limit` characters, breaking at whitespace. */
function chunkText(text: string, limit: number): { offset: number; text: string }[] {
  const chunks: { offset: number; text: string }[] = [];
  let pos = 0;
  while (text.length - pos > limit) {
    const windowEnd = pos + limit;
    const paragraph = text.lastIndexOf("\n\n", windowEnd - 2);
    let cut =
      paragraph > pos && paragraph >= windowEnd - PARAGRAPH_WINDOW ? paragraph + 2 : windowEnd;
    if (cut === windowEnd) {
      // No paragraph break close enough: break after the last whitespace in the window, if any.
      for (let i = windowEnd - 1; i > pos; i--) {
        if (/\s/.test(text[i]!)) {
          cut = i + 1;
          break;
        }
      }
    }
    chunks.push({ offset: pos, text: text.slice(pos, cut) });
    pos = cut;
  }
  chunks.push({ offset: pos, text: text.slice(pos) });
  return chunks;
}

/**
 * Finds the case citations in `text` and looks each up in CourtListener. Offsets (`start`, `end`) are
 * positions in `text`, even when it is sent in several requests.
 *
 * "Not answered" is never "not found". These all mean CourtListener did not answer for a citation, so the
 * caller must treat it as unchecked (uncertain), not as missing from CourtListener:
 * - a hit with `status: 429` (over the 250-citations-per-request limit), passed through unchanged;
 * - any citation at or after `unansweredFrom` (a later request was throttled; earlier hits are kept);
 * - any citation in `text` that has no hit at all: a reporter CourtListener cannot read is silently dropped
 *   from the answer (only the structured volume/reporter/page form reports it, as status 400).
 * A throttle on the first request is `rate_limited`; any other failure fails the whole lookup.
 */
export async function lookupCitations(
  text: string,
  deps: SourceDeps,
): Promise<SourceResult<ClLookup>> {
  const a = auth(deps);
  if (!a.ok) return a.failure;
  if (!text.trim()) return ok({ hits: [], unansweredFrom: null, retryAt: null });

  const hits: ClLookupHit[] = [];
  for (const [index, chunk] of chunkText(text, MAX_LOOKUP_CHARS).entries()) {
    const res = await clJson(LOOKUP_URL, deps, a.headers, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ text: chunk.text }).toString(),
    });
    if (!res.ok) {
      if (res.reason === "rate_limited" && index > 0) {
        return ok({ hits, unansweredFrom: chunk.offset, retryAt: res.retryAt ?? null });
      }
      return res;
    }
    const parsed = z.array(lookupHit).safeParse(res.value);
    if (!parsed.success) return unexpected("citation-lookup response");
    for (const h of parsed.data) {
      hits.push({
        citation: h.citation,
        normalized: h.normalized_citations,
        start: chunk.offset + h.start_index,
        end: chunk.offset + h.end_index,
        status: h.status,
        clusters: h.clusters.map(toLookupCluster),
      });
    }
  }
  return ok({ hits, unansweredFrom: null, retryAt: null });
}

/** Fills in `courtId` (a citation-lookup hit knows only its docket) with one cached docket request. */
export async function resolveClusterCourt(
  cluster: ClCluster,
  deps: SourceDeps,
): Promise<SourceResult<ClCluster>> {
  if (cluster.courtId) return ok(cluster);
  if (!cluster.docketId) return fail("unavailable", "cluster has no docket to read the court from");
  const a = auth(deps);
  if (!a.ok) return a.failure;

  const docketId = cluster.docketId;
  const courtId = await cached(
    deps,
    `cl:docket-court:${docketId}`,
    CLUSTER_TTL_SECONDS,
    async () => {
      const res = await clJson(`${API}/dockets/${docketId}/?fields=id,court_id`, deps, a.headers);
      if (!res.ok) return res;
      const parsed = z.object({ court_id: z.string().min(1) }).safeParse(res.value);
      if (!parsed.success) return unexpected("docket");
      return ok(parsed.data.court_id);
    },
  );
  if (!courtId.ok) return courtId;
  return ok({ ...cluster, courtId: courtId.value });
}

// ---------------------------------------------------------------------------------------------
// Search

const searchResult = z.object({
  cluster_id: z.number(),
  caseName: z.string().nullish(),
  dateFiled: z.string().nullish(),
  court_id: z.string().nullish(),
  citation: z.array(z.string()).default([]),
  absolute_url: z.string().nullish(),
  docket_id: z.number().nullish(),
  opinions: z.array(z.object({ snippet: z.string().nullish() })).default([]),
});

const searchPage = z.object({ count: z.number().nullish(), results: z.array(searchResult) });

const quote = (s: string) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

function searchUrl(params: Record<string, string>): string {
  return `${API}/search/?${new URLSearchParams(params).toString()}`;
}

/** Searches CourtListener opinions by case name, optionally narrowed to a court and a filing year. */
export async function searchCaseByName(
  q: { caseName: string; courtId?: string; year?: string },
  deps: SourceDeps,
): Promise<SourceResult<ClCluster[]>> {
  const a = auth(deps);
  if (!a.ok) return a.failure;
  if (q.courtId !== undefined && !/^[a-z0-9]+$/i.test(q.courtId)) {
    return fail("unavailable", "invalid court id");
  }
  if (q.year !== undefined && !/^\d{4}$/.test(q.year)) return fail("unavailable", "invalid year");

  const parts = [`caseName:${quote(q.caseName)}`];
  if (q.courtId) parts.push(`court_id:${q.courtId}`);
  if (q.year) parts.push(`dateFiled:[${q.year}-01-01 TO ${q.year}-12-31]`);

  const key = `cl:search:${JSON.stringify([q.caseName, q.courtId ?? "", q.year ?? ""])}`;
  const ttl = (clusters: ClCluster[]) =>
    clusters.length === 0 ? EMPTY_SEARCH_TTL_SECONDS : SEARCH_TTL_SECONDS;
  return cached(deps, key, ttl, async () => {
    const res = await clJson(searchUrl({ type: "o", q: parts.join(" AND ") }), deps, a.headers);
    if (!res.ok) return res;
    const parsed = searchPage.safeParse(res.value);
    if (!parsed.success) return unexpected("search response");
    return ok(
      parsed.data.results.map((r) => ({
        id: r.cluster_id,
        caseName: r.caseName ?? "",
        dateFiled: r.dateFiled ?? "",
        courtId: r.court_id ?? "",
        citations: r.citation,
        absoluteUrl: r.absolute_url ?? "",
        ...(r.docket_id ? { docketId: r.docket_id } : {}),
      })),
    );
  });
}

/** A case a research search found: enough to cite it and to open it. */
export interface ClFoundCase {
  clusterId: number;
  caseName: string;
  /** Its first citation ("93 N.Y.2d 508"): a result with none can't be cited, so it is never returned. */
  citation: string;
  /** Every citation CourtListener lists for it, the first included (parallel reporters). */
  citations: string[];
  courtId: string;
  /** The filing date, "YYYY-MM-DD", or "". */
  dateFiled: string;
  /** CourtListener's search excerpt, without its highlight marks: the only words of the opinion read here. */
  snippet: string;
  url: string;
}

/** The most cases one research search returns. */
export const MAX_RESEARCH_RESULTS = 6;
/** The longest research query sent: a query is a few keywords, never a pasted document. */
export const MAX_RESEARCH_QUERY_CHARS = 300;
/** Three days: the same search asked again costs no request, and a decision newer than that is rarely the leading one. */
const RESEARCH_TTL_SECONDS = 3 * 24 * 60 * 60;

/**
 * Searches CourtListener opinions by keywords, most relevant first (`/search/?type=o&highlight=on`, the request
 * the treatment check was verified with on 2026-12-04, without its `cites:` clause). Only results that carry a
 * citation are returned. Its 429 is remembered apart from the checks' (`research` group).
 */
/** A result field without the search's highlight tags. */
const unmarked = (s: string) => s.replace(/<\/?mark>/gi, "");

export async function searchOpinions(
  q: { query: string; courts?: readonly string[] },
  deps: SourceDeps,
): Promise<SourceResult<ClFoundCase[]>> {
  const a = auth(deps);
  if (!a.ok) return a.failure;
  const cut = q.query.replace(/\s+/g, " ").trim().slice(0, MAX_RESEARCH_QUERY_CHARS);
  // A cut through a quoted phrase would leave one quote open and change what the rest means.
  const query = (cut.match(/"/g)?.length ?? 0) % 2 === 0 ? cut : cut.replace(/"/g, "").trim();
  if (query === "") return ok([]);
  // Only these courts' opinions (`court=ny nyappdiv`, checked on a live search 2026-12-27). An id that isn't one is dropped.
  const courts = [...new Set((q.courts ?? []).filter((c) => /^[a-z0-9]+$/.test(c)))].sort().join(" ");
  return cached(deps, `cl:research:${courts ? `${courts}:` : ""}${query}`, RESEARCH_TTL_SECONDS, async () => {
    const res = await clJson(
      searchUrl({ type: "o", q: query, highlight: "on", order_by: "score desc", ...(courts ? { court: courts } : {}) }),
      deps,
      a.headers,
      undefined,
      "research",
    );
    if (!res.ok) return res;
    const parsed = searchPage.safeParse(res.value);
    if (!parsed.success) return unexpected("search response");
    return ok(
      parsed.data.results
        .filter((r) => r.citation.length > 0 && (r.caseName ?? "") !== "")
        .slice(0, MAX_RESEARCH_RESULTS)
        .map((r) => ({
          clusterId: r.cluster_id,
          // `highlight=on` marks the search's words in the name and the citations too ("2013 <mark>Tex</mark>. App."):
          // left in, a found case is not recognised by its citation.
          caseName: unmarked(r.caseName ?? ""),
          citation: unmarked(r.citation[0]!),
          citations: r.citation.map(unmarked),
          courtId: r.court_id ?? "",
          dateFiled: (r.dateFiled ?? "").slice(0, 10),
          snippet: plainSnippet(r.opinions.find((o) => o.snippet)?.snippet ?? ""),
          url: `${CL_ORIGIN}${r.absolute_url ?? `/opinion/${r.cluster_id}/`}`,
        })),
    );
  });
}

// ---------------------------------------------------------------------------------------------
// Opinion text

const opinionsPage = z.object({
  results: z.array(
    z.object({
      id: z.number(),
      html_with_citations: z.string().nullish(),
      html: z.string().nullish(),
      plain_text: z.string().nullish(),
      absolute_url: z.string().nullish(),
    }),
  ),
});

/** CourtListener's HTML carries footnote reference links and star-page markers that are not opinion text. */
function clHtmlToText(html: string): string {
  return htmlToText(
    html
      .replace(/<a\b[^>]*\bclass="footnote"[^>]*>[\s\S]*?<\/a>/gi, "")
      .replace(/<span\b[^>]*\bclass="star-pagination"[^>]*>[\s\S]*?<\/span>/gi, ""),
  ).trim();
}

/** How long a read of our own text may take before the live API is asked instead: a store that hangs must not hang a check. */
export const OWN_TEXT_WAIT_MS = 8_000;

async function ownText(clusterId: number, deps: SourceDeps): Promise<string | null> {
  const read = deps.caseText?.read(clusterId);
  if (!read) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), OWN_TEXT_WAIT_MS);
  });
  try {
    return await Promise.race([read.catch(() => null), late]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The full text of a CourtListener cluster, from `html_with_citations` (falling back to `html`, then
 * `plain_text`). CourtListener text carries no reliable page map here, so `pages` is null and a pin cite
 * against it cannot be checked.
 */
export async function getClOpinionText(
  clusterId: number,
  deps: SourceDeps,
  opts: { group?: ClRequestGroup } = {},
): Promise<SourceResult<OpinionText>> {
  // Our own copy of the text answers when it holds the case: no request. That is every caller, the cite check's
  // quote and support checks included (until 2027-01-02 only the treatment check read it, and a check of five
  // citations asked CourtListener for two opinions). A case the copy lacks (newer than the snapshot, or kept with
  // an empty body), a copy that is not loaded, and a database that fails all go on to the live API as before.
  // Research has already asked the store, within its own wait, before it calls this.
  const own = opts.group === "research" ? null : await ownText(clusterId, deps);
  if (own) {
    return ok({ sourceId: `cl:${clusterId}`, sourceLabel: "CourtListener", url: `${CL_ORIGIN}/opinion/${clusterId}/`, text: own, pages: null, truncated: false });
  }
  const a = auth(deps);
  if (!a.ok) return a.failure;
  return cached(deps, `cl:opinion:${clusterId}`, OPINION_TTL_SECONDS, () =>
    loadClOpinionText(clusterId, deps, a.headers, opts.group ?? "api"),
  );
}

async function loadClOpinionText(
  clusterId: number,
  deps: SourceDeps,
  headers: Record<string, string>,
  group: ClRequestGroup,
): Promise<SourceResult<OpinionText>> {
  const url =
    `${API}/opinions/?cluster=${clusterId}` +
    "&fields=id,html_with_citations,html,plain_text,absolute_url";
  const res = await clJson(url, deps, headers, undefined, group);
  if (!res.ok) return res;
  const parsed = opinionsPage.safeParse(res.value);
  if (!parsed.success) return unexpected("opinions response");
  if (parsed.data.results.length === 0) {
    return fail("not_found", `CourtListener has no opinions for cluster ${clusterId}`);
  }

  const texts = parsed.data.results
    .map(
      (o) =>
        (o.html_with_citations && clHtmlToText(o.html_with_citations)) ||
        (o.html && clHtmlToText(o.html)) ||
        (o.plain_text ?? "").trim(),
    )
    .filter(Boolean);
  if (texts.length === 0)
    return fail("unavailable", "CourtListener returned an opinion with no text");

  const path = parsed.data.results.find((o) => o.absolute_url)?.absolute_url;
  const value: OpinionText = {
    sourceId: `cl:${clusterId}`,
    sourceLabel: "CourtListener",
    url: `${CL_ORIGIN}${path ?? `/opinion/${clusterId}/`}`,
    text: texts.join("\n\n"),
    pages: null,
    truncated: false,
  };
  return ok(value);
}

// ---------------------------------------------------------------------------------------------
// Negative treatment

const NEGATIVE_TERMS =
  '(overruled OR abrogated OR "no longer good law" OR disapproved OR superseded)';

async function opinionIds(
  clusterId: number,
  deps: SourceDeps,
  headers: Record<string, string>,
  group: ClRequestGroup = "api",
): Promise<SourceResult<number[]>> {
  return cached(deps, `cl:cluster-opinions:${clusterId}`, CLUSTER_TTL_SECONDS, async () => {
    const res = await clJson(
      `${API}/clusters/${clusterId}/?fields=id,sub_opinions`,
      deps,
      headers,
      undefined,
      group,
    );
    if (!res.ok) return res;
    const parsed = z.object({ sub_opinions: z.array(z.string()) }).safeParse(res.value);
    if (!parsed.success) return unexpected("cluster");
    const ids = parsed.data.sub_opinions
      .map((u) => /\/opinions\/(\d+)\/?$/.exec(u)?.[1])
      .filter((id): id is string => id !== undefined)
      .map(Number);
    if (ids.length === 0)
      return fail("unavailable", `cluster ${clusterId} lists no opinions to check`);
    return ok(ids);
  });
}

function plainSnippet(html: string): string {
  return htmlToText(html.replace(/<\/?mark>/gi, ""))
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Looks for later opinions that cite this case and use negative-treatment language.
 *
 * Verified against the live API on 2026-12-04: `GET /api/rest/v4/search/?type=o&highlight=on` with
 * `q=cites:(<opinion id>[ OR <opinion id>]) AND (overruled OR abrogated OR "no longer good law" OR
 * disapproved OR superseded)`. `cites:` takes OPINION ids (the cluster's `sub_opinions`), not cluster ids or
 * reporter citations, and combines with ordinary text terms; each result lists the ids it cites under
 * `opinions[].cites`, and `opinions[].snippet` marks the matched words with `<mark>`.
 *
 * This is a lead, not a verdict: it finds opinions that cite the case AND contain those words somewhere, not
 * words about this case. Brown v. Board of Education (about 3,800 citing opinions) returns over 1,100 such
 * hits, none of them negative treatment of Brown. Callers must read the snippets before treating a hit as
 * treatment, and an empty list is evidence only for the cases searched, not proof of good law.
 */
export async function findNegativeTreatment(
  clusterId: number,
  deps: SourceDeps,
): Promise<SourceResult<TreatmentSnippet[]>> {
  const a = auth(deps);
  if (!a.ok) return a.failure;
  return cached(deps, `cl:treatment:${clusterId}`, TREATMENT_TTL_SECONDS, () =>
    loadNegativeTreatment(clusterId, deps, a.headers),
  );
}

async function loadNegativeTreatment(
  clusterId: number,
  deps: SourceDeps,
  headers: Record<string, string>,
): Promise<SourceResult<TreatmentSnippet[]>> {
  const ids = await opinionIds(clusterId, deps, headers);
  if (!ids.ok) return ids;

  const q = `cites:(${ids.value.join(" OR ")}) AND ${NEGATIVE_TERMS}`;
  const res = await clJson(
    searchUrl({ type: "o", q, highlight: "on", order_by: "score desc" }),
    deps,
    headers,
  );
  if (!res.ok) return res;
  const parsed = searchPage.safeParse(res.value);
  if (!parsed.success) return unexpected("search response");

  return ok(
    parsed.data.results.slice(0, MAX_TREATMENT_RESULTS).map((r) => ({
      citingCaseName: r.caseName ?? "",
      citingCite: r.citation[0] ?? "",
      dateFiled: r.dateFiled ?? "",
      snippet: plainSnippet(r.opinions.find((o) => o.snippet)?.snippet ?? ""),
      url: `${CL_ORIGIN}${r.absolute_url ?? `/opinion/${r.cluster_id}/`}`,
    })),
  );
}

// ---------------------------------------------------------------------------------------------
// Citing opinions and subsequent history (the treatment check's reading list)

/**
 * Words a later opinion uses when it treats a case negatively or with caution. Our own copy of the opinions marks
 * each one that holds these (NEGATIVE_WORDS and HISTORY_WORDS in packages/db/scripts/case-text-lib.ts): change
 * both together, and load the text again.
 */
const CITING_TERMS =
  "(overruled OR overrule OR abrogated OR reversed OR vacated OR disapproved OR superseded OR repudiated OR " +
  '"no longer good law" OR "called into doubt" OR "called into question" OR questioned OR criticized OR ' +
  '"limited to its facts" OR "decline to follow" OR undermined)';
/** Words of an appeal's disposition: the case's own subsequent history. */
const HISTORY_TERMS = '(reversed OR vacated OR "reverse the judgment" OR "vacate the judgment")';

/** Later opinions read per case, at most: one CourtListener search must never fan out into hundreds of reads. */
export const MAX_CITING_OPINIONS = 6;
/** Of those, at most this many come from the subsequent-history search (the appeal). */
export const MAX_HISTORY_OPINIONS = 2;
/** How many of the map's overruling candidates are read before anything else that cites the case. */
const MAX_OVERRULING_OPINIONS = 2;

export interface CitingOpinion {
  clusterId: number;
  caseName: string;
  /** Its first citation ("539 U.S. 558"), or "" when CourtListener lists none. */
  citation: string;
  dateFiled: string;
  courtId: string;
  url: string;
  /** CourtListener's search excerpt, without its highlight marks: what is read when the text can't be. */
  snippet: string;
  /** `history`: found by the reversed-or-vacated search (an appeal); `citing`: any later citing opinion. */
  from: "citing" | "history";
}

export interface CitingOpinions {
  /** At most MAX_CITING_OPINIONS: history first, then most recent and most cited, alternately. */
  opinions: CitingOpinion[];
  /** How many later opinions CourtListener found that cite the case with those words. */
  found: number;
  /** The cap that applied. */
  cap: number;
}

function toCiting(r: z.infer<typeof searchResult>, from: CitingOpinion["from"]): CitingOpinion {
  return {
    clusterId: r.cluster_id,
    caseName: r.caseName ?? "",
    citation: r.citation[0] ?? "",
    dateFiled: r.dateFiled ?? "",
    courtId: r.court_id ?? "",
    url: `${CL_ORIGIN}${r.absolute_url ?? `/opinion/${r.cluster_id}/`}`,
    snippet: plainSnippet(r.opinions.find((o) => o.snippet)?.snippet ?? ""),
    from,
  };
}

async function citingSearch(
  params: Record<string, string>,
  deps: SourceDeps,
  headers: Record<string, string>,
): Promise<SourceResult<{ count: number; results: z.infer<typeof searchResult>[] }>> {
  const url = searchUrl(params);
  return cached(deps, `cl:citing:${url}`, TREATMENT_TTL_SECONDS, async () => {
    const res = await clJson(url, deps, headers, undefined, "treatment");
    if (!res.ok) return res;
    const parsed = searchPage.safeParse(res.value);
    if (!parsed.success) return unexpected("search response");
    return ok({
      count: parsed.data.count ?? parsed.data.results.length,
      results: parsed.data.results,
    });
  });
}

/**
 * The treatment check's reading list from our own citation map, plus one live search for what was filed after
 * the map's snapshot (a case overruled last month is not in a quarterly file): one request where the live
 * path makes three or four. That search failing fails the read, as any live failure does, so a case is never
 * called unquestioned on a stale map alone.
 */
/** How far before the snapshot date the live top-up search starts. */
const TOP_UP_OVERLAP_DAYS = 120;

async function citingFromOwn(
  clusterId: number,
  own: CaseTextCiting,
  deps: SourceDeps,
  headers: Record<string, string>,
): Promise<SourceResult<CitingOpinions>> {
  // From some months before the snapshot: an opinion filed then may have reached CourtListener, or its citation
  // map, only after the file was cut. A case found both ways is read once.
  const since = new Date(Date.parse(`${own.through}T00:00:00Z`) - TOP_UP_OVERLAP_DAYS * 86_400_000).toISOString().slice(0, 10);
  const q = `cites:(${own.opinionIds.join(" OR ")}) AND ${CITING_TERMS} AND dateFiled:[${since}T00:00:00Z TO *]`;
  const later = await citingSearch({ type: "o", q, highlight: "on", order_by: "dateFiled desc" }, deps, headers);
  if (!later.ok) return later;

  const picked: CitingOpinion[] = [];
  const seen = new Set<number>([clusterId]);
  // CourtListener holds some cases under two ids: the same name, day and court is the same case, read once.
  const twins = new Set<string>();
  const take = (c: CitingOpinion) => {
    if (picked.length >= MAX_CITING_OPINIONS || seen.has(c.clusterId)) return;
    const name = c.caseName.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const twin = name && c.dateFiled ? `${name}|${c.dateFiled.slice(0, 10)}|${c.courtId}` : "";
    if (twin && twins.has(twin)) return;
    if (twin) twins.add(twin);
    seen.add(c.clusterId);
    picked.push(c);
  };
  const held = (c: CaseTextCiter, from: CitingOpinion["from"]): CitingOpinion => ({
    clusterId: c.clusterId,
    caseName: c.caseName,
    citation: leadCitation(c.citations),
    dateFiled: c.dateFiled,
    courtId: c.courtId,
    url: `${CL_ORIGIN}/opinion/${c.clusterId}/`,
    snippet: "",
    from,
  });
  for (const c of own.history.slice(0, MAX_HISTORY_OPINIONS)) take(held(c, "history"));
  // First the opinions that say "overrule" beside the case's name: the one decision a cite check must not miss
  // (Loper Bright for Chevron) was fifth among the newest of its court, and only two of those are read.
  for (const c of own.overruling.slice(0, MAX_OVERRULING_OPINIONS)) take(held(c, "citing"));
  // In turn: the newest since the snapshot, the map's newest from a court that can overrule the case (its own
  // court or the Supreme Court), the map's most cited, the map's most recent. An overruling comes from such a
  // court and is usually much cited; the newest opinions of every court alone would crowd it out.
  const fresh = later.value.results;
  for (let i = 0; i < Math.max(fresh.length, own.binding.length, own.recent.length, own.cited.length); i++) {
    const r0 = fresh[i];
    const r1 = own.binding[i];
    const r2 = own.cited[i];
    const r3 = own.recent[i];
    if (r0) take(toCiting(r0, "citing"));
    if (r1) take(held(r1, "citing"));
    if (r2) take(held(r2, "citing"));
    if (r3) take(held(r3, "citing"));
  }
  return ok({ opinions: picked, found: own.found + later.value.count, cap: MAX_CITING_OPINIONS });
}

/**
 * The later opinions the treatment check reads for one case: those that cite it (by its opinion ids, see
 * `findNegativeTreatment`) and use negative-treatment words, asked twice, most recent first and most cited
 * first; and, with `history`, those that cite it with an appeal's words, oldest first. At most
 * MAX_CITING_OPINIONS are returned, the case itself never; `found` is how many CourtListener reported.
 *
 * Three or four requests, each cached a day (the cluster's opinion ids for 30). Any failure fails the whole
 * read, a rate limit with its retry time, so the caller can wait and ask again.
 */
export async function findCitingOpinions(
  clusterId: number,
  deps: SourceDeps,
  opts: { history: boolean },
): Promise<SourceResult<CitingOpinions>> {
  const a = auth(deps);
  if (!a.ok) return a.failure;
  // Our own citation map first. A case it holds no opinion of (one newer than the snapshot) is asked live.
  const own = await deps.caseText?.citing?.(clusterId, { ...opts, above: COURTS_ABOVE }).catch(() => null);
  if (own && own.opinionIds.length > 0) return citingFromOwn(clusterId, own, deps, a.headers);
  const ids = await opinionIds(clusterId, deps, a.headers, "treatment");
  if (!ids.ok) return ids;
  const cites = `cites:(${ids.value.join(" OR ")})`;
  const q = `${cites} AND ${CITING_TERMS}`;

  const recent = await citingSearch(
    { type: "o", q, highlight: "on", order_by: "dateFiled desc" },
    deps,
    a.headers,
  );
  if (!recent.ok) return recent;
  const cited = await citingSearch(
    { type: "o", q, highlight: "on", order_by: "citeCount desc" },
    deps,
    a.headers,
  );
  if (!cited.ok) return cited;
  let history: z.infer<typeof searchResult>[] = [];
  let historyCount = 0;
  if (opts.history) {
    // Oldest first: every citing opinion is later than the case, so the first ones are where an appeal is.
    const res = await citingSearch(
      { type: "o", q: `${cites} AND ${HISTORY_TERMS}`, highlight: "on", order_by: "dateFiled asc" },
      deps,
      a.headers,
    );
    if (!res.ok) return res;
    history = res.value.results;
    historyCount = res.value.count;
  }

  const picked: CitingOpinion[] = [];
  const seen = new Set<number>([clusterId]);
  const take = (r: z.infer<typeof searchResult>, from: CitingOpinion["from"]) => {
    if (picked.length >= MAX_CITING_OPINIONS || seen.has(r.cluster_id)) return;
    seen.add(r.cluster_id);
    picked.push(toCiting(r, from));
  };
  for (const r of history.slice(0, MAX_HISTORY_OPINIONS)) take(r, "history");
  const longest = Math.max(recent.value.results.length, cited.value.results.length);
  for (let i = 0; i < longest; i++) {
    const r1 = recent.value.results[i];
    const r2 = cited.value.results[i];
    if (r1) take(r1, "citing");
    if (r2) take(r2, "citing");
  }
  return ok({
    opinions: picked,
    // The two citing searches ask the same question in two orders; history is a different question.
    found: Math.max(recent.value.count, cited.value.count) + historyCount,
    cap: MAX_CITING_OPINIONS,
  });
}
