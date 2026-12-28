/**
 * Runs the chat change proposers on their constructed cases, live (changes.ts). Spends real model money: it needs
 * the owner's yes in chat (EVALS_LIVE_CONFIRMED=yes) and a spend cap (SPECTOR_SPEND_CAP_USD); every call reserves
 * its worst case in the spend ledger first, and at the cap the run stops.
 *
 *   EVALS_LIVE_CONFIRMED=yes SPECTOR_SPEND_CAP_USD=1 pnpm --filter @spector/evals evals:changes
 *
 * The cases are not yet confirmed, so the report is provisional and gates nothing. Re-run it after a change to the
 * proposers' prompts (CHANGES_PROMPT_VERSION).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { AnthropicModel, CHANGES_PROMPT_VERSION, ModelRouter, parseSpendCap, spendFileFromEnv } from "@spector/brain";
import { loadChangeCases, renderChangesMarkdown, runChangeCase, scoreChangeCase, tallyChanges, type ChangeOutcome } from "../src/changes";
import { meteredModel, ObservedLedger } from "../src/run-store";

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
const outcomes: ChangeOutcome[] = [];
let usd = 0;
// One case at a time: each call reserves its worst case in the ledger, and parallel reservations can pass the cap.
for (const c of loadChangeCases()) {
  const m = meteredModel(c.id, model);
  const got = await runChangeCase(c, m);
  usd += Object.values(m.stages).reduce((n, s) => n + s.usd, 0);
  // The proposers answer nothing when the call fails, so a case with no call recorded is a failed run, not an answer.
  const scored = scoreChangeCase(c, got);
  const o: ChangeOutcome = m.calls.length === 0 ? { ...scored, pass: false, why: "no model call completed" } : scored;
  outcomes.push(o);
  console.log(`  ${o.pass ? "pass" : "FAIL"} ${c.id}: ${o.why}${o.pass ? "" : ` ${JSON.stringify(got)}`}`);
}

for (const t of tallyChanges(outcomes)) console.log(`${t.kind}: right proposal ${t.right}/${t.proposals}, nothing where none asked ${t.quiet}/${t.nones}`);
const dir = fileURLToPath(new URL("../reports/changes/", import.meta.url));
mkdirSync(dir, { recursive: true });
const ranAt = new Date().toISOString();
writeFileSync(dir + "latest.md", renderChangesMarkdown(outcomes, { promptVersion: CHANGES_PROMPT_VERSION, ranAt, usd }));
writeFileSync(dir + "latest.json", JSON.stringify({ promptVersion: CHANGES_PROMPT_VERSION, ranAt, usd: Number(usd.toFixed(4)), outcomes }, null, 2) + "\n");
console.log(`\n${outcomes.length} cases, $${usd.toFixed(4)}. Report: reports/changes/latest.md`);
