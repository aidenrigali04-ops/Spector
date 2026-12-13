import { AUDITOR_ENV_KEYS, auditorStandInEnabled, checkAnthropicAccess, checkGeminiAccess, defaultSpendLedger, type AccessCheck, type SpendStatus } from "@spector/brain";
import { findCapCase, lookupCitations, MemoryCache, type SourceDeps } from "@spector/sources";
import { estimateLiveCost } from "./cost";
import { MAX_ATTEMPTS } from "./live-report";
import type { CiteCheckCase } from "./schema";
import { healthy, startVerifyServer } from "./verify-server";

/**
 * `pnpm evals:preflight`, and the first step of every live run: is everything a paid run needs answering,
 * checked without one billed request. One line per check; nothing prints a key, a token or a model id.
 * - each model provider's key is present and accepted (model-metadata endpoints only: providers/*.ts);
 * - each case-law source finds 347 U.S. 483 (CourtListener with its token, the Caselaw Access Project);
 * - the reader service answers /health;
 * - the spend ledger exists and is readable, with the effective cap and what remains;
 * - the requested sample's high estimate leaves at least MIN_HEADROOM_USD under what remains (or under
 *   EVALS_LIVE_BUDGET_USD, when lower). The high estimate is not an upper bound: the ledger's cap limits spend.
 */
export interface PreflightLine {
  name: string;
  ok: boolean;
  detail: string;
}

type LedgerView = Pick<SpendStatus, "initialized" | "damaged" | "storedCapUsd" | "envCapUsd" | "capUsd" | "spentUsd" | "reservedUsd" | "remainingUsd">;

export interface PreflightDeps {
  env: Record<string, string | undefined>;
  anthropic: () => Promise<AccessCheck>;
  gemini: () => Promise<AccessCheck>;
  fetch: typeof fetch;
  verifyHealthy: () => Promise<boolean>;
  ledgerStatus: () => Promise<LedgerView>;
}

/** Headroom the high estimate must leave under what remains: the cap can stop a run partway (final review B2). */
export const MIN_HEADROOM_USD = 5;
const CAP_LIMITS = "The spend ledger's cap is what limits spend; a run stops partway if the cap is reached.";

const KNOWN = { cite: "347 U.S. 483", reporter: "U.S.", volume: "347", page: 483 };
const usd = (n: number | null) => (n === null ? "not set" : `$${n.toFixed(2)}`);

/** A check that throws fails its line, naming only the error's class (its message could carry a request). */
async function guarded(name: string, check: () => Promise<{ ok: boolean; detail: string }>): Promise<PreflightLine> {
  try {
    return { name, ...(await check()) };
  } catch (err) {
    return { name, ok: false, detail: `the check failed (${err instanceof Error ? err.name : "unknown error"})` };
  }
}

export async function preflight(cases: readonly CiteCheckCase[], deps: PreflightDeps): Promise<{ ok: boolean; lines: PreflightLine[] }> {
  const token = deps.env.COURTLISTENER_API_TOKEN?.trim();
  const sources: SourceDeps = { fetch: deps.fetch, cache: new MemoryCache(), timeoutMs: 20_000, ...(token ? { courtListenerToken: token } : {}) };
  let ledger: LedgerView | null = null;

  const lines = [
    await guarded("Anthropic credentials", deps.anthropic),
    // The second family's key is used only while the auditor is bound to it, and never under the test stand-in:
    // otherwise its check would only mislead.
    await guarded("Gemini credentials", async () =>
      AUDITOR_ENV_KEYS.length === 0
        ? { ok: true, detail: "not used: the auditor runs on the first family" }
        : auditorStandInEnabled(deps.env)
          ? { ok: true, detail: "not used: the auditor stand-in is on (SPECTOR_AUDITOR_STAND_IN), a test configuration" }
          : deps.gemini(),
    ),
    await guarded("CourtListener", async () => {
      if (!token) return { ok: false, detail: "the API token is not set (COURTLISTENER_API_TOKEN)" };
      const r = await lookupCitations(KNOWN.cite, sources);
      if (!r.ok) return { ok: false, detail: `${KNOWN.cite} lookup answered ${r.reason}` };
      const found = r.value.hits.some((h) => h.clusters.length > 0);
      return found ? { ok: true, detail: `${KNOWN.cite} found (token accepted)` } : { ok: false, detail: `${KNOWN.cite} not found` };
    }),
    await guarded("Caselaw Access Project", async () => {
      const r = await findCapCase(KNOWN.reporter, KNOWN.volume, KNOWN.page, sources);
      return r.ok ? { ok: true, detail: `${KNOWN.cite} found` } : { ok: false, detail: `${KNOWN.cite} lookup answered ${r.reason}` };
    }),
    await guarded("Reader service", async () =>
      (await deps.verifyHealthy()) ? { ok: true, detail: "answers /health" } : { ok: false, detail: "does not answer /health" },
    ),
    await guarded("Spend ledger", async () => {
      const s = await deps.ledgerStatus();
      if (s.damaged) return { ok: false, detail: s.damaged };
      if (!s.initialized) return { ok: false, detail: "does not exist (the owner creates it: see docs/runbooks/paid-runs.md)" };
      if (s.capUsd === null) return { ok: false, detail: `no effective cap (stored ${usd(s.storedCapUsd)}, SPECTOR_SPEND_CAP_USD ${usd(s.envCapUsd)})` };
      ledger = s;
      return {
        ok: true,
        detail: `readable; effective cap ${usd(s.capUsd)} (stored ${usd(s.storedCapUsd)}, SPECTOR_SPEND_CAP_USD ${usd(s.envCapUsd)}), ${usd(s.spentUsd)} spent, ${usd(s.reservedUsd)} reserved, ${usd(s.remainingUsd)} remaining`,
      };
    }),
  ];
  const view = ledger as LedgerView | null;
  lines.push(
    await guarded("Sample estimate", async () => {
      const high = estimateLiveCost(cases, "high").usd;
      const low = estimateLiveCost(cases, "low").usd;
      // A run never retries within itself: a not-scored case runs again only on resume, up to MAX_ATTEMPTS - 1
      // times, and each resume is checked here again for what it will run. The high estimate is not a bound:
      // the ledger's cap is what limits spend.
      const retries = `up to ${MAX_ATTEMPTS - 1} retries per case, on resume only, each resume checked again; all ${MAX_ATTEMPTS} tries of these cases: high estimate ${usd(high * MAX_ATTEMPTS)}`;
      const what = `${cases.length} cases: low estimate ${usd(low)}, high estimate ${usd(high)} (${retries}). ${CAP_LIMITS}`;
      if (!view) return { ok: false, detail: `${what}; no usable ledger to compare with` };
      const budgetText = deps.env.EVALS_LIVE_BUDGET_USD?.trim();
      const budget = budgetText ? Number(budgetText) : Infinity;
      const room = Math.min(view.remainingUsd, Number.isFinite(budget) && budget > 0 ? budget : Infinity);
      const roomText = room < view.remainingUsd ? `EVALS_LIVE_BUDGET_USD ${usd(room)}` : `${usd(room)} remaining`;
      // In whole cents, so $5.00 of headroom is never refused for a rounding error.
      const headroom = Math.round((room - high) * 100) / 100;
      const fit = `the high estimate ${usd(high)} leaves ${usd(headroom)} of headroom under ${roomText}`;
      return headroom >= MIN_HEADROOM_USD
        ? { ok: true, detail: `${what} ${fit}` }
        : { ok: false, detail: `${what} ${fit}; at least ${usd(MIN_HEADROOM_USD)} is needed. Use a smaller --sample.` };
    }),
  );
  return { ok: lines.every((l) => l.ok), lines };
}

export function formatPreflight(lines: readonly PreflightLine[]): string {
  return lines.map((l) => `${l.ok ? "PASS" : "FAIL"}  ${l.name}: ${l.detail}`).join("\n");
}

/** The real checks: provider metadata endpoints, live sources, the reader (SPECTOR_VERIFY_URL or started), the ledger. */
export function realPreflightDeps(env: Record<string, string | undefined> = process.env): PreflightDeps {
  return {
    env,
    anthropic: () => checkAnthropicAccess({ env }),
    gemini: () => checkGeminiAccess({ env }),
    fetch,
    verifyHealthy: async () => {
      let server;
      try {
        server = await startVerifyServer(env);
      } catch {
        return false;
      }
      try {
        return await healthy(server.url);
      } finally {
        await server.stop();
      }
    },
    ledgerStatus: () => defaultSpendLedger(env).status(),
  };
}
