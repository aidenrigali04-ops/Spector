import { MemoryCache } from "@spector/sources";
// The recorded eval sources (CAP and CourtListener answers), read straight from the evals package: it
// depends on this one, so it cannot be a dependency here. The file uses only node built-ins.
import {
  FIXTURES_DIR,
  FixtureFetch,
  loadFixtureStore,
  type RawLookupHit,
} from "../../evals/src/fixture-fetch";
import type { CiteCheckDeps } from "../src/citecheck/pipeline";
import type { FoundCitationRaw, QuoteMatchResult, VerifyClient } from "../src/citecheck/types";
import type { ClaimAudit } from "../src/contracts";
import { FIXED_ROLES } from "../src/profiles";
import { userText, type StructuredModel, type StructuredRequest, type StructuredResult } from "../src/providers/types";

/** A real case in the eval fixtures, and a sentence of its opinion. */
export const CLIFFORD = "Helvering v. Clifford, 309 U.S. 331 (1940)";
export const CLIFFORD_QUOTE =
  "There were, we may assume, exceptions, such as his disability to make a gift of the corpus to others during the term of the trust and to make loans to himself";
/** A case that does not exist. */
export const FAKE = "Smith v. Jones, 999 U.S. 999 (2031)";

/**
 * The eval fixture store, plus CourtListener's answer for a citation it doesn't know, recorded the same way
 * as the fabricated eval cases (status 404, no clusters).
 */
function store() {
  const s = loadFixtureStore(FIXTURES_DIR);
  const notFound: RawLookupHit = {
    citation: "999 U.S. 999",
    normalized_citations: ["999 U.S. 999"],
    start_index: 0,
    end_index: 0,
    status: 404,
    error_message: "Citation not found: '999 U.S. 999'",
    clusters: [],
  };
  s.lookupHits.set(notFound.citation, notFound);
  // The U.S. Reports have no volume 999: the Caselaw Access Project answers 404 for it.
  const get = s.get.bind(s);
  return {
    ...s,
    get: (url: string) =>
      url === "https://static.case.law/us/999/CasesMetadata.json" ? { status: 404 } : get(url),
  };
}

// A small stand-in for the verify service's extractor: full case citations of the form
// "Name v. Name, 123 U.S. 456, 789 (Court 1999)". Enough for answers written as briefs.
const CASE_RE =
  /([A-Z][A-Za-z.'&]*(?: [A-Z][A-Za-z.'&]*)*) v\. ([A-Z][^,"]*?), (\d+) (U\.S\.|F\.[234]d) (\d+)(?:, (\d+))? \((?:[^)]*? )?(\d{4})\)/g;

export function extractCases(text: string): FoundCitationRaw[] {
  const out: FoundCitationRaw[] = [];
  for (const m of text.matchAll(CASE_RE)) {
    const [full, plaintiff, defendant, volume, reporter, page, pin, year] = m;
    const core = `${volume} ${reporter} ${page}`;
    const coreStart = m.index + full.indexOf(core);
    out.push({
      id: `c${out.length}`,
      type: "case",
      rawText: core,
      normalized: core,
      span: { start: coreStart, end: coreStart + core.length },
      fullSpan: { start: m.index, end: m.index + full.length },
      fullText: full,
      resolvesTo: null,
      volume: volume!,
      reporter: reporter!,
      page: page!,
      ...(pin ? { pinCite: pin } : {}),
      year: year!,
      plaintiff: plaintiff!,
      defendant: defendant!,
    });
  }
  return out;
}

const squash = (s: string) =>
  s
    .toLowerCase()
    .replace(/[“”"‘’']/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** Exact matches only, as the verify service reports them; a quote that shares most words is a mismatch. */
export async function stubMatchQuote(
  quote: string,
  pages: Array<{ page: number; text: string }> | null,
  text: string,
): Promise<QuoteMatchResult> {
  const q = squash(quote);
  const hit = pages?.find((p) => squash(p.text).includes(q));
  if (hit)
    return {
      status: "exact",
      similarity: 1,
      page: hit.page,
      endPage: hit.page,
      matchedText: quote,
      diff: null,
    };
  const body = pages ? pages.map((p) => p.text).join(" ") : text;
  if (squash(body).includes(q))
    return {
      status: "exact",
      similarity: 1,
      page: null,
      endPage: null,
      matchedText: quote,
      diff: null,
    };
  const words = q.split(" ");
  const shared =
    words.filter((w) => squash(body).split(" ").includes(w)).length / Math.max(1, words.length);
  return shared >= 0.7
    ? {
        status: "mismatch",
        similarity: shared,
        page: null,
        endPage: null,
        matchedText: null,
        diff: null,
      }
    : {
        status: "not_found",
        similarity: 0,
        page: null,
        endPage: null,
        matchedText: null,
        diff: null,
      };
}

export function stubVerify(): VerifyClient & { extracted: string[]; quotes: string[] } {
  const extracted: string[] = [];
  const quotes: string[] = [];
  return {
    async extract(text) {
      extracted.push(text);
      return extractCases(text);
    },
    async documentText() {
      throw new Error("not used");
    },
    async matchQuote(quote, pages, text) {
      quotes.push(quote);
      return stubMatchQuote(quote, pages, text);
    },
    extracted,
    quotes,
  };
}

const OPINION_RE = /<opinion id="[^"]*">\n([\s\S]*)\n<\/opinion>/;
const CLAIM_RE = /<citation claim_id="([^"]*)">/;
const QUOTED_RE = /"([^"]+)"/;

/**
 * The cite-check models, as the eval fixture model answers them: the support reviewers say "supported",
 * quoting the opinion's words for the proposition's quotation; the treatment reader says neutral.
 */
export function checkModel(): StructuredModel & { calls: number } {
  return {
    calls: 0,
    async generate<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
      this.calls += 1;
      const usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 };
      if (req.binding === FIXED_ROLES.auditor || req.binding === FIXED_ROLES.tiebreaker) {
        const opinion = OPINION_RE.exec(userText(req.user))?.[1] ?? "";
        const quoted =
          QUOTED_RE.exec(/<proposition>([\s\S]*?)<\/proposition>/.exec(userText(req.user))?.[1] ?? "")?.[1] ??
          "";
        const words = quoted
          .trim()
          .split(/\s+/)
          .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
        const asWritten = new RegExp(words.join("\\s+")).exec(opinion)?.[0] ?? quoted;
        const audit: ClaimAudit = {
          claimId: CLAIM_RE.exec(userText(req.user))?.[1] ?? "",
          verdict: "supported",
          supportingQuote: asWritten,
          reason: "Fixture verdict: the proposition quotes this opinion.",
        };
        return { data: req.schema.parse(audit), usage, servedByFallback: false };
      }
      const data = {
        label: "neutral",
        signal: "none",
        byThisOpinion: false,
        quote: "",
        reason: "Fixture verdict: no sign of negative treatment.",
      };
      return { data: req.schema.parse(data), usage, servedByFallback: false };
    },
  };
}

/** Cite-check dependencies on recorded sources: never a paid call, never the network. */
export function fixtureCheckDeps(): CiteCheckDeps & { verify: ReturnType<typeof stubVerify> } {
  return {
    sources: {
      fetch: withCitingTexts(new FixtureFetch(store()).fetch as typeof fetch),
      cache: new MemoryCache(),
      courtListenerToken: "fixture",
    },
    verify: stubVerify(),
    model: checkModel(),
    spectorModel: "fyse",
    mode: "quick",
    maxCitations: 150,
    today: "2026-12-05",
    treatmentWaitCapSeconds: 0,
  };
}

/**
 * The recordings hold no later opinion's full text, and treatment never passes on an excerpt alone. For
 * these answer tests (treatment has its own, citecheck-treatment.test.ts), a later opinion found by a
 * treatment search answers with a stub text that cites the case and says nothing against it. Only those
 * opinions: every other request is the recording's.
 */
function withCitingTexts(recorded: typeof fetch): typeof fetch {
  const citing = new Set<string>();
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const cluster = /\/opinions\/\?cluster=(\d+)/.exec(url)?.[1];
    if (cluster && citing.has(cluster)) {
      const body = {
        results: [
          {
            id: Number(cluster) * 10,
            plain_text: "This later opinion cites the case and follows it.",
            absolute_url: `/opinion/${cluster}/later/`,
          },
        ],
      };
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    const res = await recorded(input, init);
    if (url.includes("/search/") && decodeURIComponent(url).includes("cites:") && res.ok) {
      const page = (await res.clone().json()) as { results?: { cluster_id?: number }[] };
      for (const r of page.results ?? [])
        if (r.cluster_id !== undefined) citing.add(String(r.cluster_id));
    }
    return res;
  }) as typeof fetch;
}
