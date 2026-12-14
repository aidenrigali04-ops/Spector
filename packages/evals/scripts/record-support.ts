/**
 * Records the record-support reviewers' answers once, live, for `pnpm evals` to replay free (records.ts,
 * `runRecordSupportEvals`). Spends real model money: it needs the owner's yes in chat (EVALS_LIVE_CONFIRMED=yes)
 * and a spend cap (SPECTOR_SPEND_CAP_USD); every call reserves its worst case in the spend ledger first, and at the
 * cap the run stops, keeping what it recorded.
 *
 *   EVALS_LIVE_CONFIRMED=yes SPECTOR_SPEND_CAP_USD=3 pnpm --filter @spector/evals record:support
 *
 * Re-run it after a change to the record support prompt (its version) or to the support set. It saves after each case
 * and, for the same prompt version, keeps the cases already recorded, so a stop at the cap loses nothing paid for.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { AnthropicModel, checkRecordSupport, ModelRouter, parseSpendCap, RECORD_SUPPORT_PROMPT_VERSION, spendFileFromEnv } from "@spector/brain";
import { evaluateRecordSupportGates, loadRecordSupportCases, runRecordSupportEvals, RECORD_SUPPORT_FIXTURE, recordPagesGateLine, recordSupportInput, type RecordSupportFixture, type SupportOutcome } from "../src/records";
import { meteredModel, ObservedLedger, type RecordedCall } from "../src/run-store";

// One case at a time: each call reserves its worst case in the ledger, and parallel reservations can pass the cap.

if (process.env.EVALS_LIVE_CONFIRMED !== "yes") {
  console.error('Refusing to start: EVALS_LIVE_CONFIRMED is not "yes". A live run needs the owner\'s yes in chat.');
  process.exit(1);
}
const cap = parseSpendCap(process.env.SPECTOR_SPEND_CAP_USD);
if (cap === null) {
  console.error("Refusing to start: SPECTOR_SPEND_CAP_USD is not set.");
  process.exit(1);
}

const ledger = new ObservedLedger({ file: spendFileFromEnv(), capUsd: cap });
const before = await ledger.status();
console.log(`Spend cap $${before.capUsd?.toFixed(2)}: $${before.spentUsd.toFixed(2)} spent, $${before.remainingUsd.toFixed(2)} remaining.`);

const model = new ModelRouter({ anthropic: new AnthropicModel(undefined, ledger) });
const cases = loadRecordSupportCases();
const prior = existsSync(RECORD_SUPPORT_FIXTURE) ? (JSON.parse(readFileSync(RECORD_SUPPORT_FIXTURE, "utf8")) as RecordSupportFixture) : null;
const kept = prior?.promptVersion === RECORD_SUPPORT_PROMPT_VERSION ? prior : null;
const ids = new Set(cases.map((c) => c.id));
const calls: RecordedCall[] = (kept?.calls ?? []).filter((x) => ids.has(x.caseId));
const done = new Set(calls.map((x) => x.caseId));
let usd = kept?.usd ?? 0;
const t0 = performance.now();
const save = () => {
  calls.sort((a, b) => a.caseId.localeCompare(b.caseId) || a.stage.localeCompare(b.stage));
  const fixture: RecordSupportFixture = { promptVersion: RECORD_SUPPORT_PROMPT_VERSION, recordedAt: new Date().toISOString(), usd: Number(usd.toFixed(4)), calls };
  mkdirSync(dirname(RECORD_SUPPORT_FIXTURE), { recursive: true });
  writeFileSync(RECORD_SUPPORT_FIXTURE, JSON.stringify(fixture, null, 2) + "\n");
};
if (done.size) console.log(`Keeping ${done.size} cases already recorded for prompt ${RECORD_SUPPORT_PROMPT_VERSION}.`);
let ran = 0;
for (const c of cases) {
  if (done.has(c.id)) continue;
  const m = meteredModel(c.id, model);
  const result = await checkRecordSupport(recordSupportInput(c), m);
  usd += Object.values(m.stages).reduce((n, s) => n + s.usd, 0);
  // A review that couldn't finish (a provider failure) is not recorded, so the next run asks again.
  if (result.reason === "The support review couldn't finish") {
    console.log(`  ${c.id}: couldn't finish; not recorded (its cost is counted)`);
    continue;
  }
  calls.push(...m.calls);
  ran += 1;
  save();
  console.log(`  ${c.id}: ${result.outcome} (expected ${c.expectedSupported ? "pass" : "not pass"})`);
}
save();

// Score from the saved recording, as `pnpm evals` will.
const outcomes: SupportOutcome[] = [];
await runRecordSupportEvals({ outcomes });
outcomes.sort((a, b) => a.caseId.localeCompare(b.caseId));
for (const g of evaluateRecordSupportGates(outcomes)) console.log(recordPagesGateLine(g));
console.log(`\n${ran} cases run now (${cases.length} in the set), ${calls.length} model calls recorded, $${usd.toFixed(2)} in all, ${Math.round((performance.now() - t0) / 1000)} s. Recorded to ${RECORD_SUPPORT_FIXTURE}.`);
