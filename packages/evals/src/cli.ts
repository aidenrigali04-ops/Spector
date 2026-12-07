/**
 * `pnpm evals`: validates every dataset, runs every cite-check case through the real pipeline against
 * recorded fixtures (free, deterministic), scores the gates and writes `reports/latest.{json,md}`.
 * Exit rules (spec §7) are in report.ts.
 *
 * `pnpm evals:live`: the same against real sources and models. It refuses to start unless the owner has
 * approved the run in chat (EVALS_LIVE_CONFIRMED=yes), SPECTOR_SPEND_CAP_USD is set and the estimate fits under it
 * (docs/runbooks/paid-runs.md). Every model call goes through the spend ledger; at the cap the run stops with a partial report.
 * Options: `--sample N` (a fixed sample of N cases), `--category <name>`.
 */
import { defaultSpendLedger, ModelRouter, type SpendLedger } from "@spector/brain";
import { MemoryCache } from "@spector/sources";
import { fixedSample, loadAll } from "./datasets";
import { loadFixtureStore } from "./fixture-fetch";
import { estimateLiveCost, liveRunAllowed, perCaseEstimate, spendStopBefore } from "./cost";
import type { RunMode } from "./metrics";
import { DATASETS_DIR } from "./datasets";
import {
  buildReport,
  ENFORCE_GATES,
  exitDecision,
  readStoredReport,
  renderMarkdown,
  reportDir,
  sameResults,
  writeReport,
  acceptedBaselineRecord,
  controlHarnessErrors,
  loadControlIds,
  type ControlIds,
} from "./report";
import { reportSections } from "./report-sections";
import { evalVerifyClient, runCases } from "./runner";
import type { CiteCheckCase } from "./schema";
import { startVerifyServer } from "./verify-server";

const args = process.argv.slice(2);
const mode: RunMode = args.includes("--live") ? "live" : "fixtures";
const option = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

const { citeCheck, behavior } = loadAll();
const datasetErrors = [...citeCheck, ...behavior].flatMap((d) => d.errors);
for (const d of [...citeCheck, ...behavior]) {
  const reviewed = d.cases.filter((c) => c.reviewed).length;
  const byCategory = d.cases.reduce<Record<string, number>>((acc, c) => {
    acc[c.category] = (acc[c.category] ?? 0) + 1;
    return acc;
  }, {});
  console.log(`${d.file}: ${d.cases.length} cases (${reviewed} reviewed) ${JSON.stringify(byCategory)}`);
}
if (datasetErrors.length > 0) console.error(`\n${datasetErrors.length} dataset error(s):\n${datasetErrors.join("\n")}`);

let cases: CiteCheckCase[] = citeCheck.flatMap((d) => d.cases);
const category = option("--category");
if (category) cases = cases.filter((c) => c.category === category);
const sample = option("--sample");
if (sample) cases = fixedSample(cases, Number(sample));
/** A filtered run never replaces `latest.*` and isn't compared against it. */
const filtered = category !== undefined || sample !== undefined;

const controlLoaded = loadControlIds(`${DATASETS_DIR}positive-control.json`);
const control: ControlIds | null = controlLoaded.ids;

let live: Parameters<typeof runCases>[2]["live"];
let ledger: SpendLedger | null = null;
if (mode === "live") {
  // Every live model call reserves its worst case in the shared spend ledger first (SPECTOR_SPEND_CAP_USD).
  ledger = defaultSpendLedger();
  const spend = await ledger.status();
  const allowed = liveRunAllowed(cases, process.env, spend);
  const usd = (n: number | null) => (n === null ? "not set" : `$${n.toFixed(2)}`);
  console.log(
    `\nSpend cap ${usd(spend.capUsd)} (stored ${usd(spend.storedCapUsd)}, SPECTOR_SPEND_CAP_USD ${usd(spend.envCapUsd)}): ` +
      `$${spend.spentUsd.toFixed(2)} spent, $${spend.reservedUsd.toFixed(2)} reserved, $${spend.remainingUsd.toFixed(2)} remaining.`,
  );
  const high = estimateLiveCost(cases, "high");
  console.log(
    `Live run: ${cases.length} cases. Estimated cost $${allowed.estimate.usd.toFixed(2)} low, $${high.usd.toFixed(2)} high (room for this run $${allowed.budgetUsd.toFixed(2)}).`,
  );
  console.log(`Estimated CourtListener requests: ${allowed.estimate.courtListenerRequests}.`);
  for (const l of allowed.estimate.breakdown) {
    console.log(`  ${l.role} (${l.tier} tier): ${l.calls} calls, ~${l.inputTokens} in / ~${l.outputTokens} out tokens, $${l.usd.toFixed(2)}${l.note ? ` [${l.note}]` : ""}`);
  }
  if (!allowed.ok) {
    console.error(`\nRefusing to start the live run:\n- ${allowed.reasons.join("\n- ")}`);
    process.exit(1);
  }
  const token = process.env.COURTLISTENER_API_TOKEN?.trim();
  live = {
    model: new ModelRouter(),
    sources: { fetch, cache: new MemoryCache(), ...(token ? { courtListenerToken: token } : {}) },
  };
}

const verifyServer = await startVerifyServer();
const misses: string[] = [];
const stopped: string[] = [];
const nextCaseUsd = perCaseEstimate(cases);
const started = Date.now();
let outcomes;
try {
  outcomes = await runCases(cases, mode, {
    verify: evalVerifyClient(verifyServer.url),
    ...(mode === "fixtures" ? { fixtures: loadFixtureStore() } : { live, concurrency: 2 }),
    misses,
    stopped,
    ...(ledger ? { stopBefore: spendStopBefore(() => ledger!.statusSync(), nextCaseUsd) } : {}),
    onProgress: (done, total) => {
      if (ledger) {
        const s = ledger.statusSync();
        console.log(`  ${done}/${total} cases · spent $${s.spentUsd.toFixed(2)} of $${(s.capUsd ?? 0).toFixed(2)} ($${s.remainingUsd.toFixed(2)} left)`);
        return;
      }
      if (done % 100 === 0 || done === total) console.log(`  ${done}/${total} cases`);
    },
  });
} finally {
  await verifyServer.stop();
}
console.log(`Ran ${outcomes.length} of ${cases.length} cases in ${((Date.now() - started) / 1000).toFixed(1)}s.`);
if (ledger) {
  const s = await ledger.status();
  console.log(`Spend ledger: $${s.spentUsd.toFixed(2)} spent over ${s.calls} model calls in total, $${s.remainingUsd.toFixed(2)} left under the cap.`);
}

const report = buildReport({
  outcomes,
  mode,
  generatedAt: new Date().toISOString(),
  datasetErrors,
  control,
  // A full fixture run must have its whole positive control; a filtered run may leave it out.
  ...(mode === "fixtures" && !filtered
    ? {
        controlErrors: controlHarnessErrors({
          loaded: controlLoaded,
          datasetIds: new Set(citeCheck.flatMap((d) => d.cases.map((c) => c.id))),
          outcomes,
        }),
      }
    : {}),
  ...(stopped[0] ? { stoppedEarly: `${stopped[0]}; ${cases.length - outcomes.length} case(s) not run` } : {}),
});
const dir = reportDir(mode, filtered);
// Only a full run is compared with (and may replace) the stored report.
const stored = filtered ? { report: null } : readStoredReport(dir);
/** `--accept-baseline`: a deliberate dataset or scoring change; its gate moves are printed, not failed. */
const acceptBaseline = args.includes("--accept-baseline");
const decision = exitDecision(report, stored.report, {
  enforceGates: ENFORCE_GATES,
  acceptBaseline,
  ...(stored.error ? { storedError: stored.error } : {}),
});
// Accepted moves are recorded in the report (dated) and printed, but only when the run passes.
if (!filtered) report.acceptedBaseline = acceptedBaselineRecord(stored.report, decision.accepted, report.generatedAt.slice(0, 10));
if (decision.code === 0 && decision.accepted.length > 0) {
  console.log(`\nAccepted as the new baseline (--accept-baseline):\n- ${decision.accepted.join("\n- ")}`);
}
const markdown = renderMarkdown(report, { sections: reportSections({ cases, outcomes, misses, mode }) });

for (const g of report.gates) {
  const value = g.value === null ? "—" : g.id === "fabricatedShownGreen" ? String(g.value) : `${(g.value * 100).toFixed(1)}%`;
  console.log(`  ${g.label}: ${value} (${g.hits}/${g.cases}) ${g.status}`);
}
for (const r of report.reported) {
  console.log(`  ${r.label}: ${r.value === null ? "—" : `${(r.value * 100).toFixed(1)}%`} (${r.hits}/${r.cases}) reported`);
}
if (misses.length > 0) console.log(`  ${new Set(misses).size} request(s) had no recording (answered as unavailable).`);

if (report.positiveControl) {
  const c = report.positiveControl;
  console.log(`  Positive control: ${c.real.verified}/${c.real.cases} real green (need ${c.real.required}), ${c.fabricated.verified}/${c.fabricated.cases} fabricated green (must be 0)`);
}
if (report.stoppedEarly) {
  // A stop (the spend cap) is neither a pass nor a failed case: the partial report goes to its own folder.
  writeReport(report, markdown, `${dir}stopped/`);
  console.error(`\nThe run ${report.stoppedEarly}.\nPartial report written to ${dir}stopped/latest.md`);
  process.exit(2);
}
if (decision.code === 0) {
  if (sameResults(report, stored.report)) {
    // Unchanged results: leave latest.* alone so a run doesn't dirty the tree with a new timestamp.
    console.log(`\nResults unchanged; ${dir}latest.md left as is.`);
  } else {
    writeReport(report, markdown, dir);
    console.log(`\nReport written to ${dir}latest.md`);
  }
} else {
  // A failing run never replaces the stored report: the next run would then compare against it.
  writeReport(report, markdown, `${dir}failed/`);
  console.error(`\nEvals failed:\n- ${decision.reasons.join("\n- ")}\nReport written to ${dir}failed/latest.md`);
}
process.exit(decision.code);
