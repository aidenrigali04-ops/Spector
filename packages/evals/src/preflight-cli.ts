/**
 * `pnpm evals:preflight [--sample N [--balanced [--seed s] [--provisional N]]] [--category c] [--resume <run-id> [--no-retry-errors]]`:
 * the free checks a
 * live run makes before it starts (preflight.ts), for the same selection. Makes no billed request. Exit 1 if any
 * line fails.
 */
import { loadAll } from "./datasets";
import { formatPreflight, preflight, realPreflightDeps } from "./preflight";
import { RunFolder, RUNS_DIR } from "./run-store";
import { describeSample, parseSelection, selectCases } from "./sample";

const args = process.argv.slice(2);
const all = loadAll().citeCheck.flatMap((d) => d.cases);
const i = args.indexOf("--resume");
let cases;
if (i >= 0) {
  const run = RunFolder.open(RUNS_DIR, args[i + 1] ?? "");
  const left = new Set(run.remaining({ retryErrors: !args.includes("--no-retry-errors") }));
  cases = all.filter((c) => left.has(c.id));
} else {
  cases = selectCases(all, parseSelection(args));
}
console.log(`Sample: ${cases.length} cases.\n${describeSample(cases).join("\n")}`);
const result = await preflight(cases, realPreflightDeps());
console.log(formatPreflight(result.lines));
process.exit(result.ok ? 0 : 1);
