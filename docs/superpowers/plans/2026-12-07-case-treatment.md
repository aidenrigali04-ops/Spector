# Case treatment: plan

Spec: [2026-12-07-case-treatment-design.md](../specs/2026-12-07-case-treatment-design.md). TDD, one commit per task.

1. **Sources.** `findCitingOpinions` (two ordered searches plus history, capped, found and read counts) and `scanForTreatment` (mentions, windows, signals). Tests with fake fetch.
2. **Core.** `TreatmentStatus` and `TreatmentFinding` on `CheckResult`, `check_completed` and `CheckView`; reducer carries it. Copy constants; a test that no line says "good law".
3. **Brain.** `treatmentPassage` role in profiles; passage prompt and schema; `caseTreatment` (table, read, flag, classify, verify quote, cache, status); `treatmentCheck` maps it. Tests with a fake model, including dropped quotes, refusals and caps.
4. **Check integration.** Stages emit the status on `check_completed`; the Sources tab and the report show the status line, passages, links and limits in the shell's look; report text export carries the line.
5. **Chat.** Treatment question detection, case resolution, code-built answer. Tests in `converse.test.ts` style.
6. **Evals.** Dataset in `build-datasets.ts`, derived fixtures, `treatment.ts` suite in `pnpm evals`, `reports/treatment/`.
7. **Add to client context.** Migration `20261211000000_fact_sources.sql` (source columns, audit detail), db repo and test, server action, `SelectionPopover`, wired into treatment passages, check results and chat answers.
8. **Gate and docs.** Full gate, OPEN-ITEMS, report.
