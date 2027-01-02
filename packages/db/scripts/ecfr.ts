/**
 * Loads the Code of Federal Regulations into the case-law database (docs/PLAN.md §6, "Our own legal sources",
 * step 9), from the eCFR's bulk XML at GovInfo: one file a title, updated as rules take effect.
 *
 *   pnpm --filter @spector/db ecfr status
 *   LAW_TEXT_LOAD_CONFIRMED=yes pnpm --filter @spector/db ecfr load
 *
 * SPECTOR_CASE_TEXT_DATABASE_URL names the database; `load` refuses the firm database. The tables are the Code's
 * (`us-code schema`).
 *
 * load: downloads each of the fifty titles (about 1 GB in all), reads its sections, and replaces the regulations
 * in one transaction, so readers see the old text until the new is whole. The date shown to readers is the latest
 * date any title says it was amended through. --titles 29,40 replaces only those titles and leaves the others and
 * the date as the last whole load left them.
 */
import { createWriteStream, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { databaseTarget, sameDatabase } from "../src/connection-url";
import { hostedSql } from "../src/hosted";
import { ecfrSections, ecfrTitleUrl, lawInsertSql } from "./law-text-lib";

/** One load at a time on a database (the Code's loader holds the same lock). */
const LOAD_LOCK = 20270101100;
const BATCH = 200;
const TITLES = Array.from({ length: 50 }, (_, i) => i + 1);
/** A whole load reads over 200,000 sections; fewer than this means titles were missed. */
const FLOOR = 150_000;
const INSERT_SQL = lawInsertSql("cfr");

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
const connect = (url: string) => hostedSql(url, { max: 1, idleTimeoutSeconds: 0, maxLifetimeSeconds: null });

/** The one title with no regulations: reserved, and GovInfo has no file for it. */
const RESERVED_TITLE = 35;

/** One title's file, saved to `dir`; null for the reserved title when GovInfo has none. */
async function download(title: number, dir: string): Promise<string | null> {
  const res = await fetch(ecfrTitleUrl(title), { headers: { "user-agent": "ecfr-loader" } });
  if (res.status === 404 && title === RESERVED_TITLE) return null;
  if (!res.ok || !res.body) throw new Error(`Title ${title} could not be read (HTTP ${res.status}).`);
  const file = join(dir, `title${title}.xml`);
  await pipeline(Readable.fromWeb(res.body as never), createWriteStream(file));
  return file;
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
      const rows = await sql.unsafe("select through::text as through, sections, loaded_at::text as loaded_at from public.law_text_releases where corpus = 'cfr'");
      const r = rows[0] as unknown as { through: string; sections: number; loaded_at: string } | undefined;
      console.log(r ? `Loaded: current through ${r.through}, ${r.sections} sections (loaded ${r.loaded_at.slice(0, 10)}).` : "Not loaded.");
    } finally {
      await sql.end({ timeout: 5 });
    }
    return;
  }
  if (command === "load") {
    if (env.LAW_TEXT_LOAD_CONFIRMED !== "yes") throw new Error('LAW_TEXT_LOAD_CONFIRMED is not "yes".');
    const url = need("SPECTOR_CASE_TEXT_DATABASE_URL");
    const firm = env.SPECTOR_DATABASE_URL?.trim();
    if (firm && sameDatabase(databaseTarget(url), databaseTarget(firm))) throw new Error("That is the firm database: the regulations go in the case-law database.");
    const only = valueOf("--titles");
    const titles = only ? only.split(",").map(Number) : TITLES;
    if (titles.some((t) => !Number.isInteger(t) || t < 1 || t > 50)) throw new Error("--titles must be title numbers from 1 to 50, with commas between.");
    const dir = mkdtempSync(join(tmpdir(), "ecfr-"));
    const sql = connect(url);
    try {
      const lock = await sql.unsafe(`select pg_try_advisory_lock(${LOAD_LOCK}) as got`);
      if (!(lock[0] as unknown as { got: boolean }).got) throw new Error("Another load is running on this database.");
      let total = 0;
      let through = "";
      await sql.begin(async (tx) => {
        if (only) await tx.unsafe("delete from public.law_sections where corpus = 'cfr' and title = any($1::text[])", [titles.map(String)]);
        else await tx.unsafe("delete from public.law_sections where corpus = 'cfr'");
        for (const title of titles) {
          const file = await download(title, dir);
          if (!file) {
            console.log(`Title ${title}: none (reserved).`);
            continue;
          }
          const read = ecfrSections(readFileSync(file, "utf8"));
          rmSync(file);
          // A title that reads as empty is a bad download, not an empty title: citations to it would all fail.
          if (read.rows.length === 0) throw new Error(`Title ${title} held no sections, so nothing was changed.`);
          if (read.through > through) through = read.through;
          for (let i = 0; i < read.rows.length; i += BATCH) {
            // Postgres text holds no NUL.
            await tx.unsafe(INSERT_SQL, [JSON.stringify(read.rows.slice(i, i + BATCH).map((r) => ({ ...r, body: r.body.replaceAll("\u0000", "") })))]);
          }
          total += read.rows.length;
          console.log(`Title ${title}: ${read.rows.length} sections, amended through ${read.through || "an unknown date"}.`);
        }
        if (!only && total < FLOOR) throw new Error(`Only ${total} sections were read: a whole load has over 200,000, so nothing was changed.`);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(through)) throw new Error("No title said when it was amended through, so nothing was changed.");
        // A trial replaces its own titles and leaves the release row as the last whole load wrote it.
        if (only) return;
        await tx.unsafe(
          "insert into public.law_text_releases (corpus, release, through, sections) values ('cfr', $1::text, $1::date, $2::int) on conflict (corpus) do update set release = excluded.release, through = excluded.through, sections = excluded.sections, loaded_at = now()",
          [through, total],
        );
      });
      await sql.unsafe("analyze public.law_sections");
      console.log(`Loaded ${total} sections, current through ${through}.`);
    } finally {
      // A pooled connection goes back to its pool alive: the lock is let go by name, not left to the connection's end.
      await sql.unsafe("select pg_advisory_unlock_all()").catch(() => undefined);
      await sql.end({ timeout: 5 });
      rmSync(dir, { recursive: true, force: true });
    }
    return;
  }
  throw new Error("Usage: ecfr status|load (see the top of scripts/ecfr.ts).");
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
