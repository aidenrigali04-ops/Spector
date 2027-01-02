/**
 * Does a quote check read the same from our own copy of the opinion text as from CourtListener's?
 *
 * The store's text is converted from CourtListener's markup by our loader, so a quote could match one text and
 * not the other (docs/OPEN-ITEMS.md). This runs every cite-check case twice on the recorded sources: once as
 * `pnpm evals` does, and once with our own text store answering `getClOpinionText` first. It prints each case
 * whose quote, pin cite or existence result differs. Free: no model is paid for (the recorded replies answer)
 * and CourtListener is not asked. It reads the store at SPECTOR_CASE_TEXT_DATABASE_URL, a few hundred rows.
 *
 *   SPECTOR_CASE_TEXT_DATABASE_URL=... pnpm --filter @spector/evals exec tsx --conditions=react-server scripts/compare-own-text.ts
 */
import { hostedSql, PostgresCaseText } from "@spector/db";
import type { CaseText } from "@spector/sources";
import { loadAll } from "../src/datasets";
import { loadFixtureStore } from "../src/fixture-fetch";
import { evalVerifyClient, runCases } from "../src/runner";
import { startVerifyServer } from "../src/verify-server";

const url = process.env.SPECTOR_CASE_TEXT_DATABASE_URL?.trim();
if (!url) {
  console.error("Set SPECTOR_CASE_TEXT_DATABASE_URL to the case-law database.");
  process.exit(2);
}
const sql = hostedSql(url, { max: 2, idleTimeoutSeconds: 5 });
const store = new PostgresCaseText({
  async query<T>(text: string, params: unknown[] = []) {
    const r = await sql.unsafe(text, params as never[]);
    return { rows: Array.from(r) as T[], affectedRows: 0 };
  },
});

// Counts what the store was asked and what it held, so "no difference" can't mean "never read".
const asked = new Set<number>();
const held = new Set<number>();
const counting: CaseText = {
  search: async () => null,
  async read(clusterId) {
    asked.add(clusterId);
    const text = await store.read(clusterId);
    if (text) held.add(clusterId);
    return text;
  },
};

const cases = loadAll().citeCheck.flatMap((f) => f.cases);
const verify = await startVerifyServer();
const KINDS = ["existence", "metadata", "quote_fidelity", "pin_cite"] as const;
try {
  const base = { verify: evalVerifyClient(verify.url), fixtures: loadFixtureStore() };
  const recorded = await runCases(cases, "fixtures", base);
  const own = await runCases(cases, "fixtures", { ...base, fixtureSources: { caseText: counting } });
  const byId = new Map(own.map((o) => [o.caseId, o]));
  let compared = 0;
  const differ: string[] = [];
  for (const a of recorded) {
    const b = byId.get(a.caseId);
    if (!b) continue;
    compared++;
    for (const kind of KINDS) {
      const was = a.checks?.[kind];
      const now = b.checks?.[kind];
      if (was !== now) differ.push(`${a.caseId}: ${kind} ${was ?? "none"} (recorded) -> ${now ?? "none"} (own text)`);
    }
  }
  console.log(`${compared} cases compared. The store was asked for ${asked.size} cases and held ${held.size}.`);
  console.log(differ.length ? `${differ.length} differences:\n${differ.join("\n")}` : "No quote, pin cite, existence or metadata result differs.");
  process.exitCode = differ.length ? 1 : 0;
} finally {
  await verify.stop();
  await sql.end({ timeout: 5 });
}
