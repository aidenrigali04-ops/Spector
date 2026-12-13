/**
 * The spend ledger from the command line (docs/runbooks/paid-runs.md). Nothing here calls a model.
 *
 *   pnpm spend:status                 stored cap, effective cap, spent, reserved, remaining, history (read-only)
 *   pnpm spend:reset --cap N          creates the ledger with cap N, or empties it (and sets the cap if given);
 *                                     needs SPEND_RESET_CONFIRMED=yes
 *   pnpm spend:set-cap N              changes the stored cap; needs SPEND_CAP_CONFIRMED=yes
 *   pnpm spend:estimate [--sample N [--balanced ...]] [--citations K]
 *                                     low and high estimates of the accuracy sample (default 100 cases; the same
 *                                     selection options as the preflight) and of one live check of a document
 *                                     with K case citations (default 20). Estimates, not bounds: the cap limits spend.
 */
import { spendLedgerFromEnv } from "@spector/brain";
import { estimateCheckCost, estimateLiveCost, SCENARIOS, type CostEstimate } from "../src/cost";
import { loadAll } from "../src/datasets";
import { estimateSelection, selectCases } from "../src/sample";

const [command, ...args] = process.argv.slice(2);
const valueOf = (name: string): string | undefined => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const wholeNumber = (name: string, fallback: number) => {
  const raw = valueOf(name);
  const n = raw === undefined ? fallback : Number(raw);
  if (!Number.isInteger(n) || n <= 0) fail(`${name} must be a positive whole number`);
  return n;
};
const dollars = (raw: string | undefined, what: string) => {
  const n = Number(raw);
  if (raw === undefined || !/^\d+(\.\d+)?$/.test(raw) || !(n > 0)) fail(`${what} must be a positive number of dollars`);
  return n;
};
function fail(message: string): never {
  console.error(message);
  process.exit(1);
}
const usd = (n: number | null) => (n === null ? "not set" : `$${n.toFixed(2)}`);

function printEstimate(title: string, e: CostEstimate): void {
  console.log(`  ${title}: ${usd(e.usd)}`);
  for (const l of e.breakdown) {
    console.log(`    ${l.role} (${l.tier} tier): ${l.calls} calls, ~${l.inputTokens} in / ~${l.outputTokens} out tokens, ${usd(l.usd)}`);
  }
}

const ledger = spendLedgerFromEnv(process.env);

async function run(): Promise<void> {
  if (command === "status") {
    const s = await ledger.status();
    console.log(`Ledger:        ${s.file}${s.initialized ? "" : " (does not exist: every live call is refused)"}`);
    if (s.damaged) console.log(`DAMAGED:       ${s.damaged}. Every live call is refused until the owner repairs or resets it.`);
    console.log(`Stored cap:    ${usd(s.storedCapUsd)}`);
    console.log(`Env cap:       ${usd(s.envCapUsd)} (SPECTOR_SPEND_CAP_USD; required, can only lower the stored cap)`);
    console.log(`Effective cap: ${usd(s.capUsd)}`);
    console.log(`Spent:         ${usd(s.spentUsd)} over ${s.calls} calls`);
    console.log(`Reserved:      ${usd(s.reservedUsd)} (calls in flight, or left by a crash until charged after an hour)`);
    console.log(`Remaining:     ${usd(s.remainingUsd)}`);
    if (s.history.length > 0) {
      console.log("History:");
      for (const h of s.history) console.log(`  ${h.at}  ${h.event}  cap ${usd(h.capUsd)}  spent then ${usd(h.spentUsd)}`);
    }
    return;
  }
  if (command === "reset") {
    if (process.env.SPEND_RESET_CONFIRMED !== "yes") fail("Refusing to reset the spend ledger: set SPEND_RESET_CONFIRMED=yes (the owner's call only).");
    const raw = valueOf("--cap");
    await ledger.reset(process.env, raw === undefined ? {} : { capUsd: dollars(raw, "--cap") });
    const s = await ledger.status();
    console.log(`Spend ledger ready at ${ledger.file}: stored cap ${usd(s.storedCapUsd)}, spent ${usd(s.spentUsd)}.`);
    return;
  }
  if (command === "set-cap") {
    if (process.env.SPEND_CAP_CONFIRMED !== "yes") fail("Refusing to change the stored cap: set SPEND_CAP_CONFIRMED=yes (the owner's call only).");
    await ledger.setCap(dollars(args[0], "The cap"), process.env);
    console.log(`Stored cap is now ${usd((await ledger.status()).storedCapUsd)}.`);
    return;
  }
  if (command === "estimate") {
    const k = wholeNumber("--citations", 20);
    // The same selection as the preflight and a live run: `--sample 20 --balanced` prices the sample they run.
    let selection;
    try {
      selection = estimateSelection(args);
    } catch (err) {
      fail(err instanceof Error ? err.message : String(err));
    }
    const sample = selectCases(
      loadAll().citeCheck.flatMap((d) => d.cases),
      selection,
    );
    const { low: L, high: H } = SCENARIOS;
    console.log("Assumptions (cache discounts ignored, thinking counted as output):");
    console.log(`  low:  support ~${L.supportInput} input tokens; auditor ~${L.auditorOutput} out at its listed price; tie-breaker ~${L.tiebreakOutput} out`);
    console.log("        on every unsupported proposition plus one case in five (a quick check: half the citations).");
    console.log(`  high: opinions ~4x longer (~${H.supportInput} tokens); auditor ~${H.auditorOutput} out at the highest listed price (an`);
    console.log(`        unlisted auditor id); tie-breaker ~${H.tiebreakOutput} out on every case that reaches the models.`);
    console.log(`  both: treatment ${L.passagesPerCase} flagged passages per case; fabricated cases stop before any model call.`);
    const a = { low: estimateLiveCost(sample, "low"), high: estimateLiveCost(sample, "high") };
    const quick = { low: estimateCheckCost(k, "quick", "low"), high: estimateCheckCost(k, "quick", "high") };
    const thorough = { low: estimateCheckCost(k, "thorough", "low"), high: estimateCheckCost(k, "thorough", "high") };
    console.log(`\n(a) Accuracy sample of ${sample.length} cases${selection.balanced ? " (balanced)" : ""}: low estimate ${usd(a.low.usd)}, high estimate ${usd(a.high.usd)}`);
    printEstimate("low", a.low);
    printEstimate("high", a.high);
    console.log(`\n(b) One live check, ${k} case citations, quick: low estimate ${usd(quick.low.usd)}, high estimate ${usd(quick.high.usd)}`);
    console.log(`(b) One live check, ${k} case citations, thorough: low estimate ${usd(thorough.low.usd)}, high estimate ${usd(thorough.high.usd)}`);
    printEstimate("thorough high", thorough.high);
    const s = await ledger.status();
    console.log(`\nSample + one quick check: low estimate ${usd(a.low.usd + quick.low.usd)}, high estimate ${usd(a.high.usd + quick.high.usd)}.`);
    console.log("The high estimate is not an upper bound. The spend ledger's cap is what limits spend; a run stops partway if the cap is reached.");
    console.log(`Effective cap ${usd(s.capUsd)}, ${usd(s.remainingUsd)} remaining. Leave at least $5 of headroom under it (the preflight requires it).`);
    return;
  }
  fail("Usage: spend.ts status | reset [--cap N] | set-cap N | estimate [--sample N [--balanced]] [--citations K]");
}

await run().catch((err: unknown) => fail(err instanceof Error ? err.message : String(err)));
