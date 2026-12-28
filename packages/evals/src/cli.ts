/**
 * `pnpm evals`: validates every dataset, runs every cite-check case through the real pipeline against
 * recorded fixtures (free, deterministic), scores the gates and writes `reports/latest.{json,md}`.
 * Exit rules (spec §7) are in report.ts.
 *
 * `pnpm evals:live`: the same against real sources and models. It refuses to start unless the owner has
 * approved the run in chat (EVALS_LIVE_CONFIRMED=yes), SPECTOR_SPEND_CAP_USD is set and the estimate fits under it
 * (docs/runbooks/paid-runs.md). Every model call goes through the spend ledger; at the cap the run stops with a partial report.
 * Options: `--sample N` (a fixed sample of N cases), `--balanced` (with --sample: reviewed cases spread across
 * categories and expected outcomes; `--seed <s>`), `--category <name>`.
 *
 * A live run first runs the free preflight (preflight.ts) and refuses to start if any line fails. It saves every
 * finished case, model answer and source response to `runs/<run-id>/` (run-store.ts) as it goes, so a stop by the
 * cap, an error or Ctrl-C loses nothing paid for; `--resume <run-id>` finishes the same sample without re-running a
 * finished case, and `--replay <run-id>` re-runs a saved live run from its recordings, free.
 *
 * A full fixture run also runs the conversation gates (conversation.ts) and writes `reports/conversation/`
 * beside the cite-check report; a failing conversation gate fails the run. Conversation cases are never in
 * a live run, its sample or its estimate.
 */
import {
  AnthropicModel,
  GeminiModel,
  auditorStandInEnabled,
  ModelRouter,
  parseSpendCap,
  runCiteCheck,
  spendFileFromEnv,
  type SpendLedger,
} from "@spector/brain";
import { mkdirSync, writeFileSync } from "node:fs";
import { MemoryCache } from "@spector/sources";
import { loadAll } from "./datasets";
import { loadFixtureStore } from "./fixture-fetch";
import { liveCaseIndex } from "./live-case-index";
import { estimateLiveCost, liveRunAllowed, perCaseEstimate, spendStopBefore } from "./cost";
import { caseRecord, liveReport, renderLiveMarkdown, type Issue } from "./live-report";
import { formatPreflight, preflight, realPreflightDeps } from "./preflight";
import {
  casesHash,
  collectIssues,
  meteredModel,
  newRunId,
  observedVerify,
  ObservedLedger,
  RecordedModel,
  RunFolder,
  RUNS_DIR,
  SourceRecorder,
  type MeteredModel,
} from "./run-store";
import { describeSample, parseSelection, selectCases } from "./sample";
import type { RunMode } from "./metrics";
import { DATASETS_DIR } from "./datasets";
import {
  buildReport,
  ENFORCE_GATES,
  REPORTS_DIR,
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
import {
  CONVERSATION_FIXTURE_NOTE,
  conversationGateLine,
  conversationRunFails,
  REGRESSION_GUARD_NOTE,
  renderConversationMarkdown,
  runConversationEvals,
} from "./conversation";
import type { ConversationGateResult, ConversationOutcome } from "./metrics";
import {
  renderTreatmentMarkdown,
  runTreatmentEvals,
  TREATMENT_FIXTURE_NOTE,
  treatmentGateLine,
  treatmentRunFails,
  type TreatmentGateResult,
  type TreatmentOutcome,
} from "./treatment";
import {
  RECORD_PAGES_FIXTURE_NOTE,
  recordPagesGateLine,
  recordPagesRunFails,
  renderRecordPagesMarkdown,
  runRecordPagesEvals,
  runRecordSpanEvals,
  runRecordSupportEvals,
  type PageOutcome,
  type RecordPagesGateResult,
} from "./records";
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

const allCases: CiteCheckCase[] = citeCheck.flatMap((d) => d.cases);
const resumeId = option("--resume");
const replayId = option("--replay");
let selection;
try {
  selection = parseSelection(args);
} catch (err) {
  console.error((err as Error).message);
  process.exit(1);
}
/** A saved live run (resume or replay): its sample, in its order. */
const savedRun = resumeId ?? replayId ? RunFolder.open(RUNS_DIR, (resumeId ?? replayId)!) : null;
if (resumeId && mode !== "live") {
  console.error("--resume continues a live run: use it with --live (pnpm evals:live --resume <run-id>).");
  process.exit(1);
}
let cases: CiteCheckCase[];
if (savedRun) {
  const byId = new Map(allCases.map((c) => [c.id, c]));
  const missing = savedRun.meta.caseIds.filter((id) => !byId.has(id));
  if (missing.length > 0) {
    console.error(`Run ${savedRun.meta.runId} names cases the datasets no longer hold: ${missing.join(", ")}`);
    process.exit(1);
  }
  cases = savedRun.meta.caseIds.map((id) => byId.get(id)!);
} else {
  cases = selectCases(allCases, selection);
}
/** A filtered run never replaces `latest.*` and isn't compared against it. */
const filtered = selection.category !== undefined || selection.sample !== undefined || savedRun !== null;

if (selection.balanced || mode === "live" || savedRun) {
  // The sample, before any call.
  console.log(`\nSample: ${cases.length} cases${selection.balanced ? ` (balanced, seed "${selection.seed}", up to ${selection.provisional} provisional)` : ""}.`);
  console.log(describeSample(cases).join("\n"));
}

if (replayId && savedRun) await replay(savedRun, cases);

const controlLoaded = loadControlIds(`${DATASETS_DIR}positive-control.json`);
const control: ControlIds | null = controlLoaded.ids;

let live: Parameters<typeof runCases>[2]["live"];
let ledger: SpendLedger | null = null;
let run: RunFolder | null = null;
let recorder: SourceRecorder | null = null;
/** The cases this invocation runs: on a resume, only the ones not finished. */
let toRun = cases;
if (mode === "live") {
  if (process.env.EVALS_LIVE_CONFIRMED !== "yes") {
    console.error('\nRefusing to start the live run: EVALS_LIVE_CONFIRMED is not "yes". A live run needs the owner\'s approval in chat first.');
    process.exit(1);
  }
  if (savedRun) {
    run = savedRun;
    // One process per run, and the same cases it began with: otherwise a case could be paid for twice, or change.
    const standInNow = auditorStandInEnabled();
    const changed =
      run.changedSince(cases, allCases) ??
      ((run.meta.auditorStandIn ?? false) !== standInNow
        ? `the run began ${run.meta.auditorStandIn ? "with" : "without"} the auditor stand-in (SPECTOR_AUDITOR_STAND_IN) and this resume is ${standInNow ? "with" : "without"} it`
        : null);
    if (changed) {
      console.error(`\nRefusing to resume run ${run.meta.runId}: ${changed}.`);
      process.exit(1);
    }
    try {
      run.lock();
    } catch (err) {
      console.error(`\nRefusing to resume: ${(err as Error).message}`);
      process.exit(1);
    }
    process.on("exit", () => run?.unlock());
    const unreadable = run.unreadableLines();
    if (unreadable > 0) console.error(`${unreadable} unreadable line(s) in the run's records were skipped; those cases count as unfinished.`);
    const retryErrors = !args.includes("--no-retry-errors");
    const left = new Set(run.remaining({ retryErrors }));
    toRun = cases.filter((c) => left.has(c.id));
    const retried = run.notScored().filter((r) => left.has(r.caseId)).length;
    console.log(
      `Resuming run ${run.meta.runId}: ${cases.length - toRun.length} of ${cases.length} cases done, ${toRun.length} to run` +
        (retryErrors ? ` (${retried} of them not scored before; --no-retry-errors skips those).` : " (not-scored cases skipped)."),
    );
  }
  // The free preflight: every line must pass before anything is paid for.
  const checked = await preflight(toRun, realPreflightDeps());
  console.log(`\nPreflight:\n${formatPreflight(checked.lines)}`);
  if (!checked.ok) {
    console.error("\nRefusing to start the live run: a preflight check failed.");
    process.exit(1);
  }
  // Every live model call reserves its worst case in the shared spend ledger first (SPECTOR_SPEND_CAP_USD). The
  // observed ledger is the same ledger; it also tells each case what its calls settled.
  ledger = new ObservedLedger({ file: spendFileFromEnv(), capUsd: parseSpendCap(process.env.SPECTOR_SPEND_CAP_USD) });
  const spend = await ledger.status();
  const allowed = liveRunAllowed(toRun, process.env, spend);
  const usd = (n: number | null) => (n === null ? "not set" : `$${n.toFixed(2)}`);
  console.log(
    `\nSpend cap ${usd(spend.capUsd)} (stored ${usd(spend.storedCapUsd)}, SPECTOR_SPEND_CAP_USD ${usd(spend.envCapUsd)}): ` +
      `$${spend.spentUsd.toFixed(2)} spent, $${spend.reservedUsd.toFixed(2)} reserved, $${spend.remainingUsd.toFixed(2)} remaining.`,
  );
  const high = estimateLiveCost(toRun, "high");
  console.log(
    `Live run: ${toRun.length} cases. Estimated cost $${allowed.estimate.usd.toFixed(2)} low, $${high.usd.toFixed(2)} high (room for this run $${allowed.budgetUsd.toFixed(2)}).`,
  );
  console.log(`Estimated CourtListener requests: ${allowed.estimate.courtListenerRequests}.`);
  for (const l of allowed.estimate.breakdown) {
    console.log(`  ${l.role} (${l.tier} tier): ${l.calls} calls, ~${l.inputTokens} in / ~${l.outputTokens} out tokens, $${l.usd.toFixed(2)}${l.note ? ` [${l.note}]` : ""}`);
  }
  if (!allowed.ok) {
    console.error(`\nRefusing to start the live run:\n- ${allowed.reasons.join("\n- ")}`);
    process.exit(1);
  }
  if (!run) {
    run = RunFolder.create(RUNS_DIR, {
      runId: newRunId(),
      caseIds: cases.map((c) => c.id),
      selection,
      today: new Date().toISOString().slice(0, 10),
      sampleHash: casesHash(cases),
      datasetHash: casesHash(allCases),
      ...(auditorStandInEnabled() ? { auditorStandIn: true } : {}),
    });
    run.lock();
    process.on("exit", () => run?.unlock());
  }
  console.log(`Run folder: ${run.dir}`);
  if (run.meta.auditorStandIn) {
    console.log("Test configuration: the auditor stand-in is on. The support auditor runs on the same model family as the tie-breaker; results are not the product's accuracy.");
  }
  recorder = new SourceRecorder(run.sourcesDir, fetch);
  const token = process.env.COURTLISTENER_API_TOKEN?.trim();
  // Production reads the case index before CourtListener's live API. A run without it is still valid, but it
  // is slower than production and asks CourtListener about citations production settles itself.
  const caseIndex = liveCaseIndex();
  if (caseIndex) {
    const loaded = await caseIndex.snapshot();
    if (!loaded) {
      console.error("\nRefusing to start the live run: EVALS_CASE_INDEX_URL is set, but no case index is loaded there (or it could not be read).");
      process.exit(1);
    }
    console.log(`Case index: snapshot ${loaded.snapshotDate}, ${loaded.cases} cases, ${loaded.citations} citations. Its answers are not recorded, so this run cannot be replayed without it.`);
    process.on("beforeExit", () => void caseIndex.close().catch(() => undefined));
  } else {
    console.log("Case index: not used (EVALS_CASE_INDEX_URL is unset). Every citation goes to CourtListener, unlike production.");
  }
  live = {
    model: new ModelRouter({ anthropic: new AnthropicModel(undefined, ledger), google: new GeminiModel(undefined, ledger) }),
    sources: {
      fetch: recorder.fetch,
      cache: new MemoryCache(),
      ...(token ? { courtListenerToken: token } : {}),
      ...(caseIndex ? { caseIndex: caseIndex.index } : {}),
    },
  };
}

/** Each live case's metered model, by case id (saved as the case finishes, or as unfinished at a stop). */
const meters = new Map<string, MeteredModel>();

/** Ctrl-C: the first stops new cases (cases in flight finish and are saved); a second exits at once. */
let interrupted: string | null = null;
/** The reader service of this invocation, stopped even on a second Ctrl-C. */
let activeVerify: Awaited<ReturnType<typeof startVerifyServer>> | null = null;
if (mode === "live") {
  process.on("SIGINT", async () => {
    if (interrupted) {
      await activeVerify?.stop().catch(() => undefined);
      saveUnfinished("stopped by Ctrl-C");
      writeLiveReport("stopped by Ctrl-C (twice: cases in flight were not saved)");
      process.exit(130);
    }
    interrupted = "stopped by Ctrl-C";
    console.error("\nCtrl-C: no new case will start; cases in flight finish and are saved. Press Ctrl-C again to quit now.");
  });
}

/** The live report from every finished case in the run folder (this invocation's and earlier ones'). */
function writeLiveReport(stoppedReason: string | null): void {
  if (!run) return;
  const report = liveReport({
    runId: run.meta.runId,
    records: [...run.finished(), ...run.notScored()],
    sample: cases,
    stoppedReason,
    auditorStandIn: run.meta.auditorStandIn ?? false,
    extraSpend: { earlierAttemptsUsd: run.earlierAttemptsUsd(), partlyDoneUsd: run.unfinishedUsd(), partlyDoneIds: run.unfinishedIds() },
  });
  run.writeReport(report, renderLiveMarkdown(report));
  console.log(
    `\nLive report (${report.partial ? `PARTIAL: ${report.summary.scored} of ${report.total} cases scored` : `all ${report.total} cases`}): ${run.dir}/report.md` +
      `\n  All spend $${report.summary.cost.allUsd.toFixed(2)}; estimate for the ${report.summary.estimate.cases} cases started $${report.summary.estimate.lowUsd.toFixed(2)} low, $${report.summary.estimate.highUsd.toFixed(2)} high (${report.summary.estimate.verdict}).`,
  );
}

/** `--replay <run-id>`: the saved run again, from its recorded sources and model answers. Free; no ledger. */
async function replay(saved: RunFolder, sample: CiteCheckCase[]): Promise<never> {
  const done = new Map(saved.finished().map((r) => [r.caseId, r]));
  const replayed = sample.filter((c) => done.has(c.id));
  const calls = saved.modelCalls();
  const models = new Map<string, RecordedModel>();
  const server = await startVerifyServer();
  const missed: string[] = [];
  const records: ReturnType<typeof caseRecord>[] = [];
  try {
    await runCases(replayed, "fixtures", {
      verify: evalVerifyClient(server.url),
      fixtures: loadFixtureStore(saved.sourcesDir),
      today: saved.meta.today,
      misses: missed,
      modelFor: (c) => {
        const m = new RecordedModel(calls.filter((x) => x.caseId === c.id));
        models.set(c.id, m);
        return m;
      },
      onCase: ({ kase, outcome, events, startedAt, ms }) => {
        records.push(caseRecord({ kase, outcome, events, stages: {}, startedAt, ms }));
      },
    });
  } finally {
    await server.stop();
  }
  const same = records.filter((r) => done.get(r.caseId)?.actualBadge === r.actualBadge).length;
  const report = liveReport({ runId: `${saved.meta.runId} (replay)`, records, sample: replayed, auditorStandIn: saved.meta.auditorStandIn ?? false });
  saved.writeReport(report, renderLiveMarkdown(report), "replay");
  const unanswered = [...models.values()].reduce((n, m) => n + m.misses, 0);
  console.log(`\nReplayed ${records.length} saved cases free: ${same} of ${records.length} got the badge the live run got.`);
  if (unanswered > 0 || missed.length > 0) console.log(`  ${unanswered} model request(s) and ${new Set(missed).size} source request(s) had no recording.`);
  console.log(`Replay report: ${saved.dir}/replay/report.md`);
  process.exit(0);
}

const verifyServer = await startVerifyServer();
activeVerify = verifyServer;
/** Live: what failed while each case ran (an outage, a model or reader error), by run id. */
const caseIssues = new Map<string, Issue[]>();
const misses: string[] = [];
const stopped: string[] = [];
const nextCaseUsd = perCaseEstimate(toRun);
const started = Date.now();
let outcomes: Awaited<ReturnType<typeof runCases>>;
/** Cases that made model calls but did not finish: their spend and answers are kept, the case is not scored. */
function saveUnfinished(reason: string): void {
  if (!run) return;
  const finished = new Set(run.finished().map((r) => r.caseId));
  for (const [id, m] of meters) {
    if (finished.has(id) || m.calls.length + Object.keys(m.stages).length === 0) continue;
    run.appendModelCalls(m.calls);
    run.appendUnfinished({ caseId: id, reason, stages: m.stages, usd: Object.values(m.stages).reduce((n, s) => n + s.usd, 0) });
  }
  meters.clear();
}
const spendStop = ledger ? spendStopBefore(() => ledger!.statusSync(), nextCaseUsd) : null;
try {
  outcomes = await runCases(toRun, mode, {
    verify: run ? observedVerify(evalVerifyClient(verifyServer.url)) : evalVerifyClient(verifyServer.url),
    ...(mode === "fixtures" ? { fixtures: loadFixtureStore() } : { live, concurrency: 2, ...(run ? { today: run.meta.today } : {}) }),
    misses,
    stopped,
    ...(spendStop ? { stopBefore: () => interrupted ?? spendStop() } : {}),
    ...(run
      ? {
          run: async (input: { runId: string; documentName: string; text: string }, deps: Parameters<typeof runCiteCheck>[1]) => {
            const list: Issue[] = [];
            caseIssues.set(input.runId, list);
            return (await collectIssues(() => runCiteCheck(input, deps, []), list)).value;
          },
          wrapModel: (c: CiteCheckCase, inner: Parameters<typeof meteredModel>[1]) => {
            const m = meteredModel(c.id, inner);
            meters.set(c.id, m);
            return m;
          },
          // Saved as each case finishes: its answers and sources first, then the line that marks it finished.
          onCase: ({ kase, outcome, events, startedAt, ms }: Parameters<NonNullable<Parameters<typeof runCases>[2]["onCase"]>>[0]) => {
            const meter = meters.get(kase.id);
            run!.appendModelCalls(meter?.calls ?? []);
            recorder?.flush();
            const issues = caseIssues.get(`eval-${kase.id}`) ?? [];
            // A case not scored (an outage, an error) goes to notscored.jsonl, and resume runs it again.
            const attempt = run!.attempts(kase.id) + 1;
            run!.append(caseRecord({ kase, outcome, events, stages: meter?.stages ?? {}, startedAt, ms, issues, attempt }));
          },
        }
      : {}),
    onProgress: (done, total) => {
      if (ledger) {
        const s = ledger.statusSync();
        console.log(`  ${done}/${total} cases · spent $${s.spentUsd.toFixed(2)} of $${(s.capUsd ?? 0).toFixed(2)} ($${s.remainingUsd.toFixed(2)} left)`);
        return;
      }
      if (done % 100 === 0 || done === total) console.log(`  ${done}/${total} cases`);
    },
  });
} catch (err) {
  // Everything finished so far is already saved; the report says the run is partial.
  await verifyServer.stop();
  if (run) {
    saveUnfinished("stopped by an error");
    recorder?.flush();
    writeLiveReport(`stopped by an error (${err instanceof Error ? err.name : "unknown"})`);
  }
  throw err;
}
/** Conversation gates: a full fixture run only (never live, never a filtered run). */
const conversationOutcomes: ConversationOutcome[] = [];
/** Conversation source requests with no recording: kept apart from the cite-check report's. */
const conversationMisses: string[] = [];
let conversation: ConversationGateResult[] | null = null;
/** Treatment gates: a full fixture run only, reported apart (PLAN.md §3.7). */
const treatmentOutcomes: TreatmentOutcome[] = [];
const treatmentMisses: string[] = [];
let treatment: TreatmentGateResult[] | null = null;
/** Record page-quality gates (track D, slice 1): a full fixture run only, reported apart. */
const recordPageOutcomes: PageOutcome[] = [];
let recordPages: RecordPagesGateResult[] | null = null;
if (mode === "fixtures" && !filtered) {
  try {
    treatment = await runTreatmentEvals({ outcomes: treatmentOutcomes, misses: treatmentMisses });
    recordPages = [...(await runRecordPagesEvals({ verifyUrl: verifyServer.url, outcomes: recordPageOutcomes })), ...runRecordSpanEvals(), ...(await runRecordSupportEvals())];
    conversation = await runConversationEvals({ verify: evalVerifyClient(verifyServer.url), outcomes: conversationOutcomes, misses: conversationMisses });
  } catch (err) {
    await verifyServer.stop();
    throw err;
  }
}
await verifyServer.stop();
console.log(`Ran ${outcomes.length} of ${toRun.length} cases in ${((Date.now() - started) / 1000).toFixed(1)}s.`);
if (ledger) {
  const s = await ledger.status();
  console.log(`Spend ledger: $${s.spentUsd.toFixed(2)} spent over ${s.calls} model calls in total, $${s.remainingUsd.toFixed(2)} left under the cap.`);
}

if (run) {
  saveUnfinished(stopped[0] ?? "stopped early");
  recorder?.flush();
  writeLiveReport(stopped[0] ?? (outcomes.length < toRun.length ? "stopped early" : null));
  // The gate report covers every scored case of the run, earlier invocations' included.
  outcomes = run.finished().map((r) => r.outcome);
}

/** Live: sample cases with a not-scored result and no scored one, for the gate report. */
const notScoredList = run
  ? run.notScored().map((r) => ({ caseId: r.caseId, reason: r.notScoredReason ?? "not scored", counted: r.counted }))
  : [];
const notRunCount = cases.length - outcomes.length - notScoredList.length;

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
  ...(stopped[0] ? { stoppedEarly: `${stopped[0]}; ${notRunCount} case(s) not run, ${notScoredList.length} not scored` } : {}),
  ...(notScoredList.length > 0 ? { notScored: notScoredList } : {}),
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
/** The treatment report, beside the cite-check one; a failing measured treatment gate fails the run. */
let treatmentFailed = false;
if (treatment) {
  console.log(`\nTreatment gates (${treatmentOutcomes.length} cases), reported separately. ${TREATMENT_FIXTURE_NOTE}`);
  for (const g of treatment) console.log(`  ${treatmentGateLine(g)}`);
  treatmentFailed = treatmentRunFails(treatment);
  const treatmentDir = `${REPORTS_DIR}treatment/${treatmentFailed ? "failed/" : ""}`;
  mkdirSync(treatmentDir, { recursive: true });
  writeFileSync(`${treatmentDir}latest.json`, JSON.stringify({ mode, note: TREATMENT_FIXTURE_NOTE, gates: treatment, outcomes: treatmentOutcomes }, null, 2) + "\n");
  writeFileSync(`${treatmentDir}latest.md`, renderTreatmentMarkdown(treatment, treatmentOutcomes, new Set(treatmentMisses).size));
  if (treatmentFailed) console.error(`Treatment gates failed: report written to ${treatmentDir}latest.md`);
}

/** The record page-quality report, beside the cite-check one; a failing measured gate fails the run. */
let recordPagesFailed = false;
if (recordPages) {
  console.log(`\nRecord page-quality gates (${recordPageOutcomes.length} pages), reported separately. ${RECORD_PAGES_FIXTURE_NOTE}`);
  for (const g of recordPages) console.log(`  ${recordPagesGateLine(g)}`);
  recordPagesFailed = recordPagesRunFails(recordPages);
  const recordsDir = `${REPORTS_DIR}records/${recordPagesFailed ? "failed/" : ""}`;
  mkdirSync(recordsDir, { recursive: true });
  writeFileSync(`${recordsDir}latest.json`, JSON.stringify({ mode, note: RECORD_PAGES_FIXTURE_NOTE, gates: recordPages, outcomes: recordPageOutcomes }, null, 2) + "\n");
  writeFileSync(`${recordsDir}latest.md`, renderRecordPagesMarkdown(recordPages, recordPageOutcomes));
  if (recordPagesFailed) console.error(`Record page-quality gates failed: report written to ${recordsDir}latest.md`);
}

/** The conversation report, beside the cite-check one; a failing conversation gate fails the run. */
let conversationFailed = false;
if (conversation) {
  console.log(`\nConversation gates (${conversationOutcomes.length} cases). ${CONVERSATION_FIXTURE_NOTE}`);
  console.log(`  ${REGRESSION_GUARD_NOTE}`);
  for (const g of conversation) console.log(`  ${conversationGateLine(g)}`);
  if (conversationMisses.length > 0) console.log(`  ${new Set(conversationMisses).size} conversation source request(s) had no recording.`);
  conversationFailed = conversationRunFails(conversation);
  const conversationDir = `${REPORTS_DIR}conversation/${conversationFailed ? "failed/" : ""}`;
  mkdirSync(conversationDir, { recursive: true });
  writeFileSync(`${conversationDir}latest.json`, JSON.stringify({ mode, note: CONVERSATION_FIXTURE_NOTE, gates: conversation, outcomes: conversationOutcomes }, null, 2) + "\n");
  writeFileSync(`${conversationDir}latest.md`, renderConversationMarkdown(conversation, conversationOutcomes));
  if (conversationFailed) console.error(`Conversation gates failed: report written to ${conversationDir}latest.md`);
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
process.exit(decision.code !== 0 ? decision.code : conversationFailed || treatmentFailed || recordPagesFailed ? 1 : 0);
