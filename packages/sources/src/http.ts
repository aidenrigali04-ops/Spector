import type { SourceCache } from "./cache";
import type { CaseIndex } from "./case-index";
import type { CaseText } from "./case-text";
import type { CourtDockets } from "./dockets";
import type { LawText } from "./law-text";
import { fail, ok, type SourceResult } from "./result";

export interface SourceDeps {
  fetch: typeof fetch;
  cache: SourceCache;
  courtListenerToken?: string;
  /**
   * The case index (CourtListener's bulk files in our database). When set, a citation it holds is answered from
   * it and never sent to CourtListener's live API. Absent: every citation goes to the live API.
   */
  caseIndex?: CaseIndex;
  /**
   * Opinion text in our database. When set and loaded, Research searches and reads it first, and asks
   * CourtListener's live API only for a search it finds nothing for or a case it does not hold.
   */
  caseText?: CaseText;
  /** The text of the law in our database (the United States Code). When set and loaded, the cite check reads a cited section from it. */
  lawText?: LawText;
  /** The federal courts' case list in our database. When set and loaded, chat looks a docket number up in it. */
  courtDockets?: CourtDockets;
  /**
   * Remember a CourtListener 429 in `cache` and answer later requests `rate_limited` until its retry time,
   * without asking. Off by default: a caller that waits out 429s itself (the eval recorder) must see each one.
   */
  rememberRateLimits?: boolean;
  /**
   * The most CourtListener requests the treatment check may make in one clock hour, so it never uses up the
   * allowance the existence and quote checks need. Counted in `cache`. Absent: no share (recorded fixtures).
   */
  treatmentHourlyRequests?: number;
  /**
   * The most CourtListener requests the treatment check may make in one clock minute, so a burst can't use
   * CourtListener's per-minute allowance and earn the 429 the existence checks would then meet. Over it, the
   * request is not sent and answers `rate_limited` until the next minute (the check waits and tries again).
   * Absent: no per-minute share.
   */
  treatmentMinuteRequests?: number;
  now?: () => Date;
  timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_RETRY_SECONDS = 60;

function retryAtFrom(header: string | null, now: Date): string {
  if (header) {
    const seconds = Number(header);
    if (Number.isFinite(seconds) && seconds >= 0) {
      return new Date(now.getTime() + seconds * 1000).toISOString();
    }
    const date = new Date(header);
    if (!Number.isNaN(date.getTime())) return date.toISOString();
  }
  return new Date(now.getTime() + DEFAULT_RETRY_SECONDS * 1000).toISOString();
}

export interface RequestOptions {
  /** Reads a retry time from a 429 response body (an ISO timestamp), for APIs that report one there. */
  retryAtFromBody?: (body: string) => string | undefined;
}

/** Fetches a URL and maps every failure mode to a `SourceResult`. Never throws. */
async function request(
  url: string,
  deps: SourceDeps,
  init?: RequestInit,
  options?: RequestOptions,
): Promise<SourceResult<Response>> {
  const now = deps.now ?? (() => new Date());
  let response: Response;
  try {
    response = await deps.fetch(url, {
      ...init,
      signal: AbortSignal.timeout(deps.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    });
  } catch (error) {
    const timedOut =
      error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    return fail("unavailable", timedOut ? "request timed out" : "network error");
  }
  if (response.ok) return ok(response);
  if (response.status === 404) return fail("not_found", "HTTP 404");
  if (response.status === 429) {
    let fromBody: string | undefined;
    if (options?.retryAtFromBody) {
      try {
        fromBody = options.retryAtFromBody(await response.text());
      } catch {
        fromBody = undefined;
      }
    }
    return fail(
      "rate_limited",
      "HTTP 429",
      fromBody ?? retryAtFrom(response.headers.get("retry-after"), now()),
    );
  }
  return fail("unavailable", `HTTP ${response.status}`);
}

export async function fetchText(
  url: string,
  deps: SourceDeps,
  init?: RequestInit,
  options?: RequestOptions,
): Promise<SourceResult<string>> {
  const res = await request(url, deps, init, options);
  if (!res.ok) return res;
  try {
    return ok(await res.value.text());
  } catch {
    return fail("unavailable", "could not read response body");
  }
}

export async function fetchJson<T = unknown>(
  url: string,
  deps: SourceDeps,
  init?: RequestInit,
  options?: RequestOptions,
): Promise<SourceResult<T>> {
  const text = await fetchText(url, deps, init, options);
  if (!text.ok) return text;
  try {
    return ok(JSON.parse(text.value) as T);
  } catch {
    return fail("unavailable", "response was not valid JSON");
  }
}
