/**
 * Loads the United States Code into the case-law database (docs/PLAN.md §6, "Our own legal sources", step 8).
 *
 *   pnpm --filter @spector/db us-code status
 *   pnpm --filter @spector/db us-code schema
 *   LAW_TEXT_LOAD_CONFIRMED=yes pnpm --filter @spector/db us-code load --release 119-162not155 --through 2026-12-17
 *   LAW_TEXT_LOAD_CONFIRMED=yes pnpm --filter @spector/db us-code load --latest
 *
 * SPECTOR_CASE_TEXT_DATABASE_URL names the database. `schema` and `load` refuse the firm database: its disk is
 * for the firm's own records.
 *
 * schema: creates the tables when they are missing.
 *
 * load: downloads the release point's file of every title from the Office of the Law Revision Counsel (about
 * 110 MB packed), reads each title, and replaces the Code in one transaction, so readers see the old release
 * until the new one is whole. The federal court rules (civil, appellate, evidence, criminal, bankruptcy) are
 * printed in the Code's appendix titles and are loaded with it, each set as its own body of law. --release is the release point's name as its file carries it; --through is the
 * date of the last public law in it (both are on uscode.house.gov's download page). --dir reads titles already
 * unpacked in a folder and downloads nothing; it must hold every title, since the load replaces the whole Code.
 * --latest reads the release and its date from the site's own pages, and does nothing when that release is the
 * one loaded: a scheduled run uses it.
 */
import { spawn } from "node:child_process";
import { createWriteStream, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { databaseTarget, sameDatabase } from "../src/connection-url";
import { hostedSql } from "../src/hosted";
import { courtRules, lawInsertSql, type LawSectionRow, RELEASE_NAME, RULE_CORPORA, releaseInWords, uscCurrentRelease, uscReleaseUrl, uscSections } from "./law-text-lib";

const MIGRATION = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "supabase", "migrations", "20270101000100_law_text.sql");
/** One load at a time on a database. */
const LOAD_LOCK = 20270101100;
const BATCH = 200;
const INSERT_SQL = lawInsertSql("usc");

const env = process.env;
const [command, ...args] = process.argv.slice(2);
const valueOf = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
function need(name: string): string {
  const v = env[name]?.trim();
  if (!v) throw new Error(`${name} is not set.`);
  return v;
}
function notTheFirm(url: string): void {
  const firm = env.SPECTOR_DATABASE_URL?.trim();
  if (firm && sameDatabase(databaseTarget(url), databaseTarget(firm))) throw new Error("That is the firm database: the Code goes in the case-law database.");
}
/** The site's "Currency and Updating" page, which says which release point the Code is current through. */
const USC_HOME = "https://uscode.house.gov/currency.html";
const connect = (url: string) => hostedSql(url, { max: 1, idleTimeoutSeconds: 0, maxLifetimeSeconds: null });

function run(cmd: string, argv: string[]): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, argv, { stdio: "ignore" });
    child.on("error", reject);
    child.on("exit", (code) => resolve(code ?? 1));
  });
}

/** The release's titles, unpacked into a new folder. */
async function download(release: string): Promise<string> {
  const url = uscReleaseUrl(release);
  const dir = mkdtempSync(join(tmpdir(), "us-code-"));
  const zip = join(dir, "all.zip");
  const res = await fetch(url, { headers: { "user-agent": "us-code-loader" } });
  if (!res.ok || !res.body) throw new Error(`The release point's file could not be read (HTTP ${res.status}): ${url}`);
  await pipeline(Readable.fromWeb(res.body as never), createWriteStream(zip));
  if ((await run("unzip", ["-oq", zip, "-d", dir])) !== 0) throw new Error("The release point's file could not be unpacked.");
  rmSync(zip);
  return dir;
}

async function main(): Promise<void> {
  if (command === "status") {
    const sql = connect(need("SPECTOR_CASE_TEXT_DATABASE_URL"));
    try {
      const there = await sql.unsafe("select to_regclass('public.law_text_releases') is not null as there");
      if (!(there[0] as unknown as { there: boolean }).there) {
        console.log("No tables yet: run `us-code schema`.");
        return;
      }
      const rows = await sql.unsafe("select release, through::text as through, sections, loaded_at::text as loaded_at from public.law_text_releases where corpus = 'usc'");
      const r = rows[0] as unknown as { release: string; through: string; sections: number; loaded_at: string } | undefined;
      console.log(r ? `Loaded: ${releaseInWords(r.release)}, current through ${r.through}, ${r.sections} sections (loaded ${r.loaded_at.slice(0, 10)}).` : "Not loaded.");
    } finally {
      await sql.end({ timeout: 5 });
    }
    return;
  }
  if (command === "schema") {
    const url = need("SPECTOR_CASE_TEXT_DATABASE_URL");
    notTheFirm(url);
    const sql = connect(url);
    try {
      const there = await sql.unsafe("select to_regclass('public.law_sections') is not null as there");
      if ((there[0] as unknown as { there: boolean }).there) console.log("law_sections: already there.");
      else {
        await sql.unsafe(readFileSync(MIGRATION, "utf8"));
        console.log("law_sections: created.");
      }
    } finally {
      await sql.end({ timeout: 5 });
    }
    return;
  }
  if (command === "load") {
    if (env.LAW_TEXT_LOAD_CONFIRMED !== "yes") throw new Error('LAW_TEXT_LOAD_CONFIRMED is not "yes".');
    const url = need("SPECTOR_CASE_TEXT_DATABASE_URL");
    notTheFirm(url);
    let release = valueOf("--release") ?? "";
    let through = valueOf("--through") ?? "";
    if (args.includes("--latest")) {
      // The site's own pages say which release point the Code is current through.
      const res = await fetch(USC_HOME, { headers: { "user-agent": "us-code-loader" } }).catch(() => null);
      const current = res?.ok ? uscCurrentRelease(await res.text()) : null;
      if (!current) throw new Error(`The Law Revision Counsel's site did not say which release the Code is current through (HTTP ${res?.status ?? "none"}), so nothing was changed.`);
      const sql = connect(url);
      try {
        const rows = await sql.unsafe("select release from public.law_text_releases where corpus = 'usc'");
        if ((rows[0] as unknown as { release: string } | undefined)?.release === current.release) {
          console.log(`Already loaded: ${releaseInWords(current.release)}, current through ${current.through}.`);
          return;
        }
      } finally {
        await sql.end({ timeout: 5 });
      }
      ({ release, through } = current);
      console.log(`The Code is now at ${releaseInWords(release)}, current through ${through}.`);
    }
    if (!RELEASE_NAME.test(release)) throw new Error('--release must be a release point\'s name, such as "119-162not155".');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(through)) throw new Error("--through must be YYYY-MM-DD, the date of the last public law in the release.");
    const given = valueOf("--dir");
    const dir = given ?? (await download(release));
    const files = readdirSync(dir).filter((f) => /^usc\d+[a-z]?\.xml$/i.test(f)).sort();
    if (files.length === 0) throw new Error(`No title files (usc*.xml) in ${dir}.`);
    const sql = connect(url);
    try {
      const lock = await sql.unsafe(`select pg_try_advisory_lock(${LOAD_LOCK}) as got`);
      if (!(lock[0] as unknown as { got: boolean }).got) throw new Error("Another load is running on this database.");
      let total = 0;
      await sql.begin(async (tx) => {
        await tx.unsafe("delete from public.law_sections where corpus = 'usc'");
        for (const file of files) {
          let batch: LawSectionRow[] = [];
          let count = 0;
          const flush = async () => {
            if (batch.length === 0) return;
            await tx.unsafe(INSERT_SQL, [JSON.stringify(batch)]);
            count += batch.length;
            batch = [];
          };
          for (const row of uscSections(readFileSync(join(dir, file), "utf8"))) {
            // Postgres text holds no NUL.
            batch.push({ ...row, body: row.body.replaceAll("\u0000", "") });
            if (batch.length >= BATCH) await flush();
          }
          await flush();
          total += count;
          console.log(`${file}: ${count} sections.`);
        }
        if (total < 40_000) throw new Error(`Only ${total} sections were read: the Code has over 50,000, so nothing was changed.`);
        const upsert = "insert into public.law_text_releases (corpus, release, through, sections) values ($1::text, $2::text, $3::date, $4::int) on conflict (corpus) do update set release = excluded.release, through = excluded.through, sections = excluded.sections, loaded_at = now()";
        await tx.unsafe(upsert, ["usc", release, through, total]);
        // The federal court rules are printed in the appendices to titles 11, 18 and 28: five sets, each its own body.
        const rules = files.filter((f) => /^usc(?:11|18|28)a\.xml$/i.test(f)).flatMap((f) => [...courtRules(readFileSync(join(dir, f), "utf8"), f)]).map((row) => ({ ...row, body: row.body.replaceAll("\u0000", "") }));
        const counts = RULE_CORPORA.map((corpus) => [corpus, rules.filter((r) => r.corpus === corpus).length] as const);
        const short = counts.filter(([, count]) => count < 40);
        if (short.length > 0) throw new Error(`Too few court rules were read (${counts.map(([c, count]) => `${c} ${count}`).join(", ")}), so nothing was changed.`);
        await tx.unsafe("delete from public.law_sections where corpus = any($1::text[])", [[...RULE_CORPORA]]);
        for (let i = 0; i < rules.length; i += BATCH) await tx.unsafe(lawInsertSql(), [JSON.stringify(rules.slice(i, i + BATCH))]);
        for (const [corpus, count] of counts) await tx.unsafe(upsert, [corpus, release, through, count]);
        console.log(`Court rules: ${counts.map(([c, count]) => `${c} ${count}`).join(", ")}.`);
      });
      await sql.unsafe("analyze public.law_sections");
      console.log(`Loaded ${total} sections: ${releaseInWords(release)}, current through ${through}.`);
    } finally {
      // A pooled connection goes back to its pool alive: the lock is let go by name, not left to the connection's end.
      await sql.unsafe("select pg_advisory_unlock_all()").catch(() => undefined);
      await sql.end({ timeout: 5 });
      if (!given) rmSync(dir, { recursive: true, force: true });
    }
    return;
  }
  throw new Error("Usage: us-code status|schema|load (see the top of scripts/us-code.ts).");
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
