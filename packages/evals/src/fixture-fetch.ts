import { existsSync, readFileSync } from "node:fs";
import { dirname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";

/**
 * Recorded source responses for fixture runs (spec §7: deterministic, free, no network).
 *
 * Layout under `fixtures/sources/`:
 * - `manifest.json`: `{ responses: { <url>: { status, file? } }, lookup: <file> }`. A GET is answered from
 *   `responses` by exact URL (CourtListener's token travels in a header, never the URL). Bodies are gzipped.
 * - the citation-lookup map (ruling R4): CourtListener's answer for each citation, recorded in batches by
 *   `scripts/build-datasets.ts`. A lookup request is answered by composing the hits for the recorded
 *   citations that occur in the text sent, at their offsets in that text.
 */
export interface RecordedResponse {
  status: number;
  /** Gzipped body; absent for a bodiless status such as a 404. */
  body?: Buffer;
}

/** One citation-lookup hit as CourtListener returns it (offsets are rewritten per request). */
export interface RawLookupHit {
  citation: string;
  normalized_citations: string[];
  start_index: number;
  end_index: number;
  status: number;
  clusters: unknown[];
  [key: string]: unknown;
}

export interface FixtureStore {
  get(url: string): RecordedResponse | undefined;
  /** Keyed by the citation text CourtListener matched ("347 U.S. 483"). */
  lookupHits: Map<string, RawLookupHit>;
}

/**
 * Built with `path`, not `new URL("../fixtures/sources/", import.meta.url)`: a bundler (Turbopack, in the web
 * app's fixture mode) treats that form as an asset import and fails on a directory. A bundled caller passes
 * its own `dir` to `loadFixtureStore`.
 */
export const FIXTURES_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures", "sources") + sep;

export interface FixtureManifest {
  version: 1;
  responses: Record<string, { status: number; file?: string }>;
  /** The gzipped citation-lookup map, relative to the fixtures directory. */
  lookup: string;
}

/** Loads the committed fixtures. Bodies are read lazily. */
export function loadFixtureStore(dir = FIXTURES_DIR): FixtureStore {
  const manifestFile = `${dir}manifest.json`;
  if (!existsSync(manifestFile)) return { get: () => undefined, lookupHits: new Map() };
  const manifest = JSON.parse(readFileSync(manifestFile, "utf8")) as FixtureManifest;
  const lookup = JSON.parse(gunzipSync(readFileSync(`${dir}${manifest.lookup}`)).toString("utf8")) as Record<string, RawLookupHit>;
  return {
    get(url) {
      const entry = manifest.responses[url];
      if (!entry) return undefined;
      return { status: entry.status, ...(entry.file ? { body: readFileSync(`${dir}${entry.file}`) } : {}) };
    },
    lookupHits: new Map(Object.entries(lookup)),
  };
}

const LOOKUP_PATH = "/api/rest/v4/citation-lookup/";
const isWordChar = (ch: string | undefined) => ch !== undefined && /[A-Za-z0-9]/.test(ch);

function bodyText(body: RequestInit["body"]): string {
  if (typeof body === "string") return body;
  if (body instanceof URLSearchParams) return body.toString();
  return "";
}

/**
 * A `fetch` that answers from recorded fixtures. Anything not recorded is answered 503 (unavailable),
 * never 404: a missing recording must read as "couldn't ask", not "not found". Misses are kept in
 * `misses` for the report.
 */
export class FixtureFetch {
  readonly misses: string[] = [];

  constructor(private readonly store: FixtureStore) {}

  readonly fetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const method = (init?.method ?? "GET").toUpperCase();
    if (method === "POST" && new URL(url).pathname === LOOKUP_PATH) {
      const text = new URLSearchParams(bodyText(init?.body)).get("text");
      if (text === null) return this.#miss(method, url);
      return Response.json(this.#compose(text));
    }
    if (method !== "GET") return this.#miss(method, url);
    const recorded = this.store.get(url);
    if (!recorded) return this.#miss(method, url);
    const body = recorded.body ? gunzipSync(recorded.body) : null;
    return new Response(body, { status: recorded.status, headers: { "content-type": "application/json" } });
  };

  #miss(method: string, url: string): Response {
    this.misses.push(`${method} ${url}`);
    return new Response("not recorded", { status: 503 });
  }

  /** The recorded hits for every recorded citation that occurs in `text`, in text order. */
  #compose(text: string): RawLookupHit[] {
    const hits: RawLookupHit[] = [];
    for (const [cite, hit] of this.store.lookupHits) {
      for (let at = text.indexOf(cite); at !== -1; at = text.indexOf(cite, at + 1)) {
        const end = at + cite.length;
        if (isWordChar(text[at - 1]) || isWordChar(text[end])) continue;
        hits.push({ ...hit, start_index: at, end_index: end });
      }
    }
    return hits.sort((a, b) => a.start_index - b.start_index);
  }
}
