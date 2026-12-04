/**
 * `pnpm evals` — Phase 0 smoke run: validates every dataset and reports what is ready.
 * Phase 1 adds the runners that execute the Brain against these cases and score them with
 * metrics.ts; the gate check then blocks merges on regressions.
 */
import { loadAll } from "./datasets";

const { citeCheck, behavior } = loadAll();
const all = [...citeCheck, ...behavior];
const errors = all.flatMap((d) => d.errors);

for (const d of all) {
  const reviewed = d.cases.filter((c) => c.reviewed).length;
  const byCategory = d.cases.reduce<Record<string, number>>((acc, c) => {
    acc[c.category] = (acc[c.category] ?? 0) + 1;
    return acc;
  }, {});
  console.log(`${d.file}: ${d.cases.length} cases (${reviewed} reviewed) ${JSON.stringify(byCategory)}`);
}

const unreviewed = all.reduce((n, d) => n + d.cases.filter((c) => !c.reviewed).length, 0);
if (unreviewed > 0) {
  console.log(`\n${unreviewed} case(s) await attorney review and do not count toward gates or the public benchmark.`);
}

if (errors.length > 0) {
  console.error(`\n${errors.length} dataset error(s):\n${errors.join("\n")}`);
  process.exit(1);
}
console.log("\nAll datasets valid.");
