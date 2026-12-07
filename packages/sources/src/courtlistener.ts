import { z } from "zod";
import { htmlToText, type OpinionText } from "./cap";
import { cached } from "./cached";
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
 * Where a 429 is remembered: CourtListener throttles citation lookup and the rest of the API separately.
 * The value is the ISO time requests may start again.
 */
const blockKey = (url: string) =>
  url === LOOKUP_URL ? "cl:blocked-until:citation-lookup" : "cl:blocked-until:api";

/**
 * A CourtListener request. With `deps.rememberRateLimits`, a 429 is remembered (until its retry time, at most an hour) so the next request
 * to the same endpoint group answers `rate_limited` with that time instead of spending a request to learn it.
 */
async function clJson(
  url: string,
  deps: SourceDeps,
  headers: Record<string, string>,
  init?: RequestInit,
): Promise<SourceResult<unknown>> {
  const remember = deps.rememberRateLimits === true;
  const key = blockKey(url);
  const now = (deps.now ?? (() => new Date()))().getTime();
  // The value is the block's end, compared with deps.now; the cache's own TTL only cleans it up.
  const blockedUntil = !remember
    ? undefined
    : await Promise.resolve()
    .then(() => deps.cache.get<string>(key))
    .catch(() => undefined);
  if (typeof blockedUntil === "string" && Date.parse(blockedUntil) > now) {
    return fail("rate_limited", "CourtListener asked to wait; not asked again before then", blockedUntil);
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
        .then(() => deps.cache.set(key, new Date(until).toISOString(), Math.ceil((until - now) / 1000)))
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
  const courtId = await cached(deps, `cl:docket-court:${docketId}`, CLUSTER_TTL_SECONDS, async () => {
    const res = await clJson(`${API}/dockets/${docketId}/?fields=id,court_id`, deps, a.headers);
    if (!res.ok) return res;
    const parsed = z.object({ court_id: z.string().min(1) }).safeParse(res.value);
    if (!parsed.success) return unexpected("docket");
    return ok(parsed.data.court_id);
  });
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

const searchPage = z.object({ results: z.array(searchResult) });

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

/**
 * The full text of a CourtListener cluster, from `html_with_citations` (falling back to `html`, then
 * `plain_text`). CourtListener text carries no reliable page map here, so `pages` is null and a pin cite
 * against it cannot be checked.
 */
export async function getClOpinionText(
  clusterId: number,
  deps: SourceDeps,
): Promise<SourceResult<OpinionText>> {
  const a = auth(deps);
  if (!a.ok) return a.failure;
  return cached(deps, `cl:opinion:${clusterId}`, OPINION_TTL_SECONDS, () =>
    loadClOpinionText(clusterId, deps, a.headers),
  );
}

async function loadClOpinionText(
  clusterId: number,
  deps: SourceDeps,
  headers: Record<string, string>,
): Promise<SourceResult<OpinionText>> {
  const url =
    `${API}/opinions/?cluster=${clusterId}` +
    "&fields=id,html_with_citations,html,plain_text,absolute_url";
  const res = await clJson(url, deps, headers);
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
): Promise<SourceResult<number[]>> {
  return cached(deps, `cl:cluster-opinions:${clusterId}`, CLUSTER_TTL_SECONDS, async () => {
    const res = await clJson(`${API}/clusters/${clusterId}/?fields=id,sub_opinions`, deps, headers);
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
