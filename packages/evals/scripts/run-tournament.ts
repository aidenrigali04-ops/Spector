/**
 * Runs one container of the tournament, live: versions of one step compete on the same legal questions (src/tournament).
 * Spends real model money: the owner's yes in chat (EVALS_LIVE_CONFIRMED=yes) and a cap (SPECTOR_SPEND_CAP_USD); at the
 * cap it stops. Reads only the Caselaw Access Project: never CourtListener, whose allowance production shares.
 *
 *   EVALS_LIVE_CONFIRMED=yes SPECTOR_SPEND_CAP_USD=2 tsx --conditions=react-server scripts/run-tournament.ts search|reading|answer [limit]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { AnthropicModel, emptyConversationContext, generalRequest, holdQuotes, ModelRouter, pagesOfPassage, parseSpendCap, passagesOf, quoteSources, readAuthorities, readOpinion, researchNotes, spendFileFromEnv, SpendCapReached, writeSearches } from "@spector/brain";
import { getCapOpinionByCitations } from "@spector/sources";
import { ObservedLedger } from "../src/run-store";
import { BOTS } from "../src/tournament/bots";
import { capSources, loadIssues } from "../src/tournament/issues";
import { scoreAnswer, scoreReading, scoreSearch, standings, type Expect, type Match } from "../src/tournament/score";
import { READ_VARIANTS, SEARCH_VARIANTS } from "../src/tournament/variants";

const [container, limitArg] = process.argv.slice(2);
if (container !== "search" && container !== "reading" && container !== "answer") throw new Error("usage: run-tournament.ts search|reading|answer [limit]");
if (process.env.EVALS_LIVE_CONFIRMED !== "yes") throw new Error('EVALS_LIVE_CONFIRMED is not "yes": a live run needs the owner\'s yes in chat.');
const cap = parseSpendCap(process.env.SPECTOR_SPEND_CAP_USD);
if (cap === null) throw new Error("SPECTOR_SPEND_CAP_USD is not set.");
const ledger = new ObservedLedger({ file: spendFileFromEnv(), capUsd: cap });
const before = (await ledger.status()).spentUsd;
const anthropic = new AnthropicModel(undefined, ledger);
const model = new ModelRouter({ anthropic });
const issues = loadIssues();
const began = Date.now();
const failures: string[] = [];
const samples: object[] = [];

/** A call that fails is a match lost: in the product it is an answer with no case law. */
type Play = () => Promise<Match>;
const plays: Play[] = [];
const add = (m: Omit<Match, "points" | "notes" | "container">, score: () => Promise<Pick<Match, "points" | "notes">>) =>
  plays.push(async () => {
    try {
      return { container: container!, ...m, ...(await score()) };
    } catch (e) {
      if (e instanceof SpendCapReached) throw e;
      failures.push(e instanceof Error ? `${m.version}: ${e.message}`.slice(0, 160) : "unknown");
      return { container: container!, ...m, points: 0, notes: ["call failed"] };
    }
  });
if (container === "search") {
  for (const bot of BOTS) for (const i of issues) for (const [version, playbook] of Object.entries(SEARCH_VARIANTS))
    add({ version, issue: i.id, bot: bot.id }, async () => scoreSearch(i, await writeSearches(bot.ask(i.question), i.state || null, model, { playbook })));
} else {
  const src = capSources();
  const text = new Map<string, string>();
  const pages = new Map<string, NonNullable<Parameters<typeof pagesOfPassage>[1]>[number][]>();
  await Promise.all(issues.flatMap((i) => [i.rule, i.against]).map(async (c) => {
    const r = await getCapOpinionByCitations([c.citation], src, { year: String(c.year) });
    if (!r.ok) throw new Error(`no opinion for ${c.citation}`);
    text.set(c.citation, r.value.text.slice(r.value.opinionFrom ?? 0));
    if (r.value.pages) pages.set(c.citation, [...r.value.pages]);
  }));
  // The plan the product would have read by, written once for each way of asking.
  const plans = new Map<string, ReturnType<typeof writeSearches>>();
  const plan = (i: (typeof issues)[number], bot: (typeof BOTS)[number]) => {
    const k = `${i.id}|${bot.id}`;
    if (!plans.has(k)) plans.set(k, writeSearches(bot.ask(i.question), i.state || null, model));
    return plans.get(k)!;
  };
  // The same case read for the issue asked three ways, and two cases about something else entirely.
  const asks = ["plain", "opponent-brief", "associate-memo", "client-story"].map((id) => BOTS.find((b) => b.id === id)!);
  if (container === "answer") issues.forEach((i, n) => {
    const off = issues[(n + 7) % issues.length]!.rule;
    const court = (c: string) => (/U\.S\./.test(c) ? "scotus" : /Cal/.test(c) ? "cal" : /N\.Y/.test(c) ? "ny" : "tex");
    for (const bot of ["plain", "client-story"].map((id) => BOTS.find((b) => b.id === id)!)) {
      const question = bot.ask(i.question);
      // The same three cases for both versions, in an order that gives nothing away: as a search returns them, or read first.
      const made = plan(i, bot).then((p) => {
        const cases = [off, i.against, i.rule].map((c, k) => {
          const passages = passagesOf(text.get(c.citation)!, p.queries);
          return { name: c.name, citation: c.citation, court: court(c.citation), decided: `${c.year}-01-01`, snippet: "", url: `${i.id}/${k}`, passages, passagePages: passages.map((x) => pagesOfPassage(x, pages.get(c.citation) ?? null)) };
        });
        return { p, found: { status: "found" as const, queries: p.queries, source: "own" as const, cases } };
      });
      const versions = {
        before: async () => (await made).found,
        now: async () => {
          const { p, found } = await made;
          const notes = { ...researchNotes(), issue: p.issue, usual: p.usual, state: p.state };
          for (const c of found.cases) notes.opinions.set(c.url, { text: text.get(c.citation)!, pages: pages.get(c.citation) ?? null });
          return readAuthorities(found, notes, model, src);
        },
      };
      for (const [version, build] of Object.entries(versions)) add({ version, issue: i.id, bot: bot.id }, async () => {
        const ctx = { ...emptyConversationContext(), jurisdiction: i.state || null, focus: { kind: "research" as const, jurisdiction: null }, found: await build() };
        const { text: written } = await anthropic.generateText({ ...generalRequest(question, ctx, "quick"), signal: AbortSignal.timeout(60_000) });
        const held = holdQuotes(written, quoteSources(question, ctx));
        const s = scoreAnswer(i, off, held.text, held.quotes.filter((q) => !q.found).length);
        samples.push({ version, issue: i.id, bot: bot.id, points: s.points, text: held.text });
        return s;
      });
    }
  });
  else issues.forEach((i, n) => {
    const other = (k: number) => issues[(n + k) % issues.length]!;
    const table: [Expect, string][] = [["rule", i.rule.citation], ["against", i.against.citation], ["off", other(7).rule.citation], ["off", other(11).against.citation]];
    for (const bot of asks) for (const [expect, cite] of table) for (const [version, v] of Object.entries(READ_VARIANTS))
      add({ version, issue: i.id, bot: bot.id }, async () => scoreReading(expect, await (async () => {
        const p = await plan(i, bot);
        return readOpinion(p.issue || i.question, text.get(cite)!, p.queries, model, { playbook: v.playbook, ...(v.usual ? { usual: p.usual } : {}) });
      })()));
  });
}

// Dealt out evenly, the same way every run: a run that stops early has still played every issue and version about equally.
const sets = container === "reading" ? 3 : 2;
const seed = (n: number) => Math.imul(n + 1, 2654435761) >>> 0;
const shuffled = Array.from({ length: Math.ceil(plays.length / sets) }, (_, n) => plays.slice(n * sets, n * sets + sets)).map((set, n) => ({ set, at: seed(n) })).sort((a, b) => a.at - b.at).flatMap((x) => x.set);
const todo = shuffled.slice(0, limitArg ? Number(limitArg) : undefined);
const matches: Match[] = [];
let next = 0;
/** No match starts after this, so a run ends in about two minutes, long enough to play every issue; each call has its own time limit. */
const STOP_AFTER_MS = container === "answer" ? 420_000 : 110_000;
/** A written answer holds back about $0.93 of the cap while it runs, so only a few fit under a small cap at once. */
const AT_ONCE = container === "answer" ? 3 : 56;
await Promise.all(Array.from({ length: AT_ONCE }, async () => {
  for (;;) {
    if (Date.now() - began > STOP_AFTER_MS) return;
    const play = todo[next++];
    if (!play) return;
    await play().then((m) => matches.push(m), (e: unknown) => failures.push(e instanceof Error ? `${e.name}: ${e.message}`.slice(0, 160) : "unknown"));
  }
}));

const usd = (await ledger.status()).spentUsd - before;
const table = standings(matches, issues.map((i) => i.id), Object.keys(container === "search" ? SEARCH_VARIANTS : container === "answer" ? { before: 0 } : READ_VARIANTS)[0]!);
console.log(`${container}: ${matches.length} of ${todo.length} matches, ${failures.length} failed, $${usd.toFixed(3)}, ${Math.round((Date.now() - began) / 1000)} s`);
for (const s of table) console.log(`  ${s.version.padEnd(18)} ${(100 * s.mean).toFixed(1)} ±${(100 * s.margin).toFixed(1)}  held out ${(100 * s.held).toFixed(1)}${s.over ? `  vs first ${(100 * s.over.diff).toFixed(1)} ±${(100 * s.over.margin).toFixed(1)}` : ""}  (${s.matches})  ${s.misses.map(([n, c]) => `${n}: ${c}`).join(", ")}`);
if (failures.length) console.log([...new Set(failures)].slice(0, 4).join("\n"));
const dir = fileURLToPath(new URL("../reports/tournament/", import.meta.url));
mkdirSync(dir, { recursive: true });
writeFileSync(`${dir}${container}.json`, JSON.stringify({ ranAt: new Date().toISOString(), usd, failures: failures.length, standings: table, matches, ...(samples.length ? { samples } : {}) }, null, 1));
