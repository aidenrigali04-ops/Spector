/**
 * Runs the chat change note on its constructed cases, live (change-notes.ts): one chat turn a case, through the real
 * `converse`. Spends real model money: it needs the owner's yes in chat (EVALS_LIVE_CONFIRMED=yes) and a spend cap
 * (SPECTOR_SPEND_CAP_USD); every call reserves its worst case in the spend ledger first, and at the cap the run stops.
 *
 *   EVALS_LIVE_CONFIRMED=yes SPECTOR_SPEND_CAP_USD=1 pnpm --filter @spector/evals evals:change-notes
 *
 * No gate is set on the result. Re-run it after a change to the note's words (CHANGE_NOTE_VERSION).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { AnthropicModel, CHANGE_NOTE_VERSION, ModelRouter, parseSpendCap, profileForMode, spendFileFromEnv, type ConverseDeps } from "@spector/brain";
import { MemoryCache } from "@spector/sources";
import { loadChangeNoteCases, renderChangeNotesMarkdown, runChangeNoteCase, scoreChangeNoteCase, type ChangeNoteOutcome } from "../src/change-notes";
import { ObservedLedger } from "../src/run-store";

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

const anthropic = new AnthropicModel(undefined, ledger);
const router = new ModelRouter({ anthropic });
// These answers cite no case, so nothing is looked up: the finder finds none, and a source that is asked for fails.
const offline = () => Promise.reject(new Error("the change-note run reads no source"));
const deps: ConverseDeps = {
  model: { generate: (req) => router.generate(req), generateText: (req) => anthropic.generateText(req) },
  check: {
    sources: { fetch: offline as typeof fetch, cache: new MemoryCache(), courtListenerToken: "none" },
    verify: { extract: async () => [], documentText: offline, matchQuote: offline },
    model: router,
    spectorModel: profileForMode("quick"),
    mode: "quick",
    maxCitations: 150,
    today: new Date().toISOString().slice(0, 10),
    treatmentWaitCapSeconds: 0,
  },
};

const outcomes: ChangeNoteOutcome[] = [];
// One case at a time: each call reserves its worst case in the ledger, and parallel reservations can pass the cap.
for (const c of loadChangeNoteCases()) {
  const o = scoreChangeNoteCase(c, await runChangeNoteCase(c, deps));
  outcomes.push(o);
  console.log(`  ${o.pass ? "pass" : "FAIL"} ${c.id}: ${o.why}${o.pass ? "" : `\n    ${o.text.replace(/\s+/g, " ").slice(0, 400)}`}`);
}

const usd = (await ledger.status()).spentUsd - before.spentUsd;
const dir = fileURLToPath(new URL("../reports/change-notes/", import.meta.url));
mkdirSync(dir, { recursive: true });
const ranAt = new Date().toISOString();
writeFileSync(dir + "latest.md", renderChangeNotesMarkdown(outcomes, { noteVersion: CHANGE_NOTE_VERSION, ranAt, usd }));
writeFileSync(dir + "latest.json", JSON.stringify({ noteVersion: CHANGE_NOTE_VERSION, ranAt, usd: Number(usd.toFixed(4)), outcomes }, null, 2) + "\n");
console.log(`\n${outcomes.filter((o) => o.pass).length} of ${outcomes.length} cases pass, $${usd.toFixed(4)}. Report: reports/change-notes/latest.md`);
