/**
 * The spend ledger from the command line (docs/runbooks/paid-runs.md). Nothing here calls a model.
 *
 *   pnpm spend:status                 cap, spent, reserved and remaining
 *   pnpm spend:reset                  empties the ledger; needs SPEND_RESET_CONFIRMED=yes
 *   pnpm spend:estimate [--sample N] [--citations K]
 *                                     expected cost of the accuracy sample (default 100 cases) and of one live
 *                                     check of a document with K case citations (default 20)
 */
import { spendLedgerFromEnv } from "@spector/brain";
import { estimateCheckCost, estimateLiveCost, TOKEN_ASSUMPTIONS, type CostEstimate } from "../src/cost";
import { fixedSample, loadAll } from "../src/datasets";

const [command, ...args] = process.argv.slice(2);
const option = (name: string, fallback: number) => {
  const i = args.indexOf(name);
  const n = i >= 0 ? Number(args[i + 1]) : fallback;
  if (!Number.isInteger(n) || n <= 0) throw new Error(`${name} must be a positive whole number`);
  return n;
};
const usd = (n: number) => `$${n.toFixed(2)}`;

function printEstimate(title: string, e: CostEstimate): void {
  console.log(`\n${title}: ${usd(e.usd)}`);
  for (const l of e.breakdown) {
    console.log(`  ${l.role} (${l.tier} tier): ${l.calls} calls, ~${l.inputTokens} in / ~${l.outputTokens} out tokens, ${usd(l.usd)}`);
  }
}

const ledger = spendLedgerFromEnv(process.env);

if (command === "status") {
  const s = await ledger.status();
  console.log(`Ledger:    ${s.file}`);
  console.log(`Cap:       ${s.capUsd === null ? "not set (every live call is refused)" : usd(s.capUsd)}`);
  console.log(`Spent:     ${usd(s.spentUsd)} over ${s.calls} calls`);
  console.log(`Reserved:  ${usd(s.reservedUsd)} (calls in flight, or left by a crash until charged after an hour)`);
  console.log(`Remaining: ${usd(s.remainingUsd)}`);
} else if (command === "reset") {
  if (process.env.SPEND_RESET_CONFIRMED !== "yes") {
    console.error("Refusing to reset the spend ledger: set SPEND_RESET_CONFIRMED=yes (the owner's call only).");
    process.exit(1);
  }
  await ledger.reset(process.env);
  console.log(`Spend ledger emptied: ${ledger.file}`);
} else if (command === "estimate") {
  const n = option("--sample", 100);
  const k = option("--citations", 20);
  const all = loadAll().citeCheck.flatMap((d) => d.cases);
  const sample = fixedSample(all, n);
  const a = TOKEN_ASSUMPTIONS;
  console.log("Assumptions (conservative; cache discounts ignored, thinking counted as output):");
  console.log(`  support: ~${a.supportInput} input tokens per call (opinion + prompt); auditor ~${a.auditorOutput} out, tie-breaker ~${a.tiebreakOutput} out`);
  console.log(`  treatment: ${a.snippetsPerCase} snippets per case, ~${a.treatmentInput} in / ~${a.treatmentOutput} out each`);
  console.log("  accuracy sample: fabricated cases stop before any model call; the tie-breaker runs on every");
  console.log("  unsupported-proposition case plus one case in five.");
  console.log("  live check: every citation found; quick asks the tie-breaker on half, thorough on all.");
  const sampleEstimate = estimateLiveCost(sample);
  printEstimate(`(a) Accuracy sample of ${sample.length} cases`, sampleEstimate);
  const quick = estimateCheckCost(k, "quick");
  const thorough = estimateCheckCost(k, "thorough");
  printEstimate(`(b) One live check, ${k} case citations, quick`, quick);
  printEstimate(`(b) One live check, ${k} case citations, thorough`, thorough);
  const s = await ledger.status();
  console.log(`\nSample + one quick check: ${usd(sampleEstimate.usd + quick.usd)}; sample + one thorough check: ${usd(sampleEstimate.usd + thorough.usd)}.`);
  console.log(`Cap ${s.capUsd === null ? "not set" : usd(s.capUsd)}, ${usd(s.remainingUsd)} remaining.`);
} else {
  console.error("Usage: spend.ts status | reset | estimate [--sample N] [--citations K]");
  process.exit(1);
}
