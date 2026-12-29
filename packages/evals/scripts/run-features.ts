/**
 * Runs AI features on their constructed cases, live (docs/phases/ai-slices.md). Spends real model money: it needs
 * the owner's yes in chat (EVALS_LIVE_CONFIRMED=yes) and a spend cap (SPECTOR_SPEND_CAP_USD); every call reserves
 * its worst case in the spend ledger first, and at the cap the run stops.
 *
 *   EVALS_LIVE_CONFIRMED=yes SPECTOR_SPEND_CAP_USD=2 pnpm --filter @spector/evals evals:features docs-read
 *
 * No gate is set on the result: the owner reads it before a feature is switched on. Re-run it after a change to the
 * feature's prompt.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { AnthropicModel, ModelRouter, parseSpendCap, spendFileFromEnv, SpendRefusal } from "@spector/brain";
import { FEATURE_EVALS, renderFeatureMarkdown, type FeatureOutcome } from "../src/features";
import { meteredModel, ObservedLedger } from "../src/run-store";

const names = process.argv.slice(2).filter((a) => a !== "--");
const unknown = names.filter((n) => !FEATURE_EVALS[n]);
if (!names.length || unknown.length) {
  console.error(`Name the features to run, of: ${Object.keys(FEATURE_EVALS).join(", ")}.${unknown.length ? ` Not one of them: ${unknown.join(", ")}.` : ""}`);
  process.exit(1);
}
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
const dir = fileURLToPath(new URL("../reports/features/", import.meta.url));
mkdirSync(dir, { recursive: true });
let capped = false;
for (const name of names) {
  if (capped) break;
  const feature = FEATURE_EVALS[name]!;
  const outcomes: FeatureOutcome[] = [];
  let usd = 0;
  // One case at a time: each call reserves its worst case in the ledger, and parallel reservations can pass the cap.
  for (const c of feature.cases()) {
    const m = meteredModel(c.id, model);
    let scored;
    try {
      scored = await c.run(m);
    } catch (err) {
      if (err instanceof SpendRefusal) {
        // What was paid for is still reported.
        capped = true;
        console.error(`Stopped at the spend cap, at ${c.id}: ${outcomes.length} cases were scored.`);
        break;
      }
      scored = { pass: false, why: `the call failed (${(err as Error).name})`, got: null };
    }
    usd += Object.values(m.stages).reduce((n, s) => n + s.usd, 0);
    outcomes.push({ caseId: c.id, group: c.group, ...scored });
    console.log(`  ${scored.pass ? "pass" : "FAIL"} ${c.id}: ${scored.why}${scored.pass ? "" : ` ${JSON.stringify(scored.got)}`}`);
  }
  const ranAt = new Date().toISOString();
  const { promptVersion } = feature;
  writeFileSync(`${dir}${name}.md`, renderFeatureMarkdown(name, outcomes, { promptVersion, ranAt, usd }));
  writeFileSync(`${dir}${name}.json`, JSON.stringify({ promptVersion, ranAt, usd: Number(usd.toFixed(4)), outcomes }, null, 2) + "\n");
  console.log(`${name}: ${outcomes.filter((o) => o.pass).length} of ${outcomes.length} passed, $${usd.toFixed(4)}. Report: reports/features/${name}.md\n`);
}
if (capped) process.exit(1);
