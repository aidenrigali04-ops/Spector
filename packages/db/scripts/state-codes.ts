/**
 * Loads a state's codes into the case-law database (docs/PLAN.md §6, "Our own legal sources", step 11).
 *
 *   pnpm --filter @spector/db state-codes status
 *   LAW_TEXT_LOAD_CONFIRMED=yes pnpm --filter @spector/db state-codes load ca
 *
 * SPECTOR_CASE_TEXT_DATABASE_URL names the database. `load` refuses the firm database.
 *
 * load ca: downloads the California Legislature's data file for the session (pubinfo_YYYY.zip, about 130 MB,
 * rebuilt each Sunday; the text is in the public domain, Gov. Code § 10248.5), reads the 29 codes a section to a
 * row, and replaces California in one transaction. The law is current through the day the file was built.
 * --year names another session's file; --zip reads a file already downloaded, with --through YYYY-MM-DD.
 * Only the file is read: leginfo.legislature.ca.gov's pages are never crawled.
 */
import { spawn } from "node:child_process";
import { createWriteStream, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { databaseTarget, sameDatabase } from "../src/connection-url";
import { hostedSql } from "../src/hosted";
import { CA_DATA_URL, caHeadings, caRows, caSectionListed, type CaSectionListed, datFields, lawInsertSql, type LawSectionRow, TX_CHAPTER_FILE, TX_CODE_KEYS, TX_INDEX_URL, txCodeUrl, txSections } from "./law-text-lib";

/** One load of the law at a time on a database: the same lock as the Code's loader. */
const LOAD_LOCK = 20270101100;
const BATCH = 200;
/** Texas's codes have far more sections than this: fewer means the files were not whole. */
const TX_FLOOR = 100_000;
const STATES: Readonly<Record<string, string>> = { ca: "California", tx: "Texas" };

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

function run(cmd: string, argv: string[]): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, argv, { stdio: "ignore" });
    child.on("error", reject);
    child.on("exit", (code) => resolve(code ?? 1));
  });
}

/** California's law tables, unpacked into a new folder, and the day the file was built. */
async function california(): Promise<{ dir: string; release: string; through: string }> {
  const dir = mkdtempSync(join(tmpdir(), "ca-codes-"));
  let zip = valueOf("--zip");
  let through = valueOf("--through") ?? "";
  let release = zip ? (zip.split("/").at(-1) ?? "").replace(/\.zip$/i, "") : "";
  if (!zip) {
    const year = Number(valueOf("--year") ?? new Date().getUTCFullYear());
    if (!Number.isInteger(year) || year < 2000) throw new Error("--year must be a session's year, such as 2027.");
    const url = CA_DATA_URL(year);
    const res = await fetch(url, { headers: { "user-agent": "state-codes-loader" } });
    if (!res.ok || !res.body) throw new Error(`The Legislature's data file could not be read (HTTP ${res.status}): ${url}`);
    const built = new Date(res.headers.get("last-modified") ?? "");
    if (Number.isNaN(built.getTime())) throw new Error("The data file does not say when it was built: download it and pass --zip and --through.");
    through = built.toISOString().slice(0, 10);
    release = `pubinfo_${year}`;
    zip = join(dir, "pubinfo.zip");
    await pipeline(Readable.fromWeb(res.body as never), createWriteStream(zip));
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(through)) throw new Error("--through must be YYYY-MM-DD, the day the data file was built.");
  if ((await run("unzip", ["-oq", zip, "LAW_SECTION_TBL*", "LAW_TOC_TBL.dat", "CODES_TBL.dat", "-d", dir])) !== 0) throw new Error("The data file could not be unpacked.");
  return { dir, release, through };
}

async function main(): Promise<void> {
  if (command === "status") {
    const sql = connect(need("SPECTOR_CASE_TEXT_DATABASE_URL"));
    try {
      const rows = (await sql.unsafe("select corpus, release, through::text as through, sections, loaded_at::text as loaded_at from public.law_text_releases where corpus = any($1::text[]) order by corpus", [Object.keys(STATES)])) as unknown as { corpus: string; release: string; through: string; sections: number; loaded_at: string }[];
      if (rows.length === 0) console.log("No state is loaded.");
      for (const r of rows) console.log(`${STATES[r.corpus]}: ${r.sections} sections, current through ${r.through} (${r.release}, loaded ${r.loaded_at.slice(0, 10)}).`);
    } finally {
      await sql.end({ timeout: 5 });
    }
    return;
  }
  if (command === "load" && args[0] === "ca") {
    if (env.LAW_TEXT_LOAD_CONFIRMED !== "yes") throw new Error('LAW_TEXT_LOAD_CONFIRMED is not "yes".');
    const url = need("SPECTOR_CASE_TEXT_DATABASE_URL");
    const firm = env.SPECTOR_DATABASE_URL?.trim();
    if (firm && sameDatabase(databaseTarget(url), databaseTarget(firm))) throw new Error("That is the firm database: the codes go in the case-law database.");
    const { dir, release, through } = await california();
    try {
      // CODES_TBL.dat names each code, "Penal Code - PEN"; the Constitution's line starts with a star and is left out.
      const names = new Map(
        readFileSync(join(dir, "CODES_TBL.dat"), "utf8")
          .split("\n")
          .map((line) => datFields(line))
          .filter((f) => f.length >= 2 && /^[A-Z]/.test(f[1]!))
          .map((f) => [f[0]!.toLowerCase(), f[1]!.replace(/\s+-\s+[A-Z]+$/, "")] as const),
      );
      const codes = new Set(names.keys());
      if (codes.size !== 29) throw new Error(`The data file names ${codes.size} codes, not California's 29, so nothing was changed.`);
      const listed = readFileSync(join(dir, "LAW_SECTION_TBL.dat"), "utf8").split("\n").map((line) => caSectionListed(line, codes)).filter((s): s is CaSectionListed => s !== null);
      const headings = caHeadings(readFileSync(join(dir, "LAW_TOC_TBL.dat"), "utf8").split("\n"));
      const rows = caRows(listed, headings, names, (lob) => readFileSync(join(dir, lob.replace(/[^A-Za-z0-9_.]/g, "")), "utf8"));
      const empty = rows.filter((r) => r.body === "").length;
      // The codes have about 160,000 sections: far fewer means the file was not whole, and nothing is changed.
      if (rows.length < 140_000 || codes.size !== new Set(rows.map((r) => r.title)).size) throw new Error(`Only ${rows.length} sections of ${new Set(rows.map((r) => r.title)).size} codes were read, so nothing was changed.`);
      const sql = connect(url);
      try {
        const lock = await sql.unsafe(`select pg_try_advisory_lock(${LOAD_LOCK}) as got`);
        if (!(lock[0] as unknown as { got: boolean }).got) throw new Error("Another load is running on this database.");
        await sql.begin(async (tx) => {
          await tx.unsafe("delete from public.law_sections where corpus = 'ca'");
          for (let i = 0; i < rows.length; i += BATCH) await tx.unsafe(lawInsertSql(), [JSON.stringify(rows.slice(i, i + BATCH))]);
          await tx.unsafe(
            "insert into public.law_text_releases (corpus, release, through, sections) values ('ca', $1::text, $2::date, $3::int) on conflict (corpus) do update set release = excluded.release, through = excluded.through, sections = excluded.sections, loaded_at = now()",
            [release, through, rows.length],
          );
        });
        await sql.unsafe("analyze public.law_sections");
        console.log(`California: ${rows.length} sections of ${codes.size} codes (${empty} without words), current through ${through}.`);
      } finally {
        await sql.end({ timeout: 5 });
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    return;
  }
  if (command === "load" && args[0] === "tx") {
    if (env.LAW_TEXT_LOAD_CONFIRMED !== "yes") throw new Error('LAW_TEXT_LOAD_CONFIRMED is not "yes".');
    const url = need("SPECTOR_CASE_TEXT_DATABASE_URL");
    const firm = env.SPECTOR_DATABASE_URL?.trim();
    if (firm && sameDatabase(databaseTarget(url), databaseTarget(firm))) throw new Error("That is the firm database: the codes go in the case-law database.");
    const dir = mkdtempSync(join(tmpdir(), "tx-codes-"));
    try {
      const index = await fetch(TX_INDEX_URL, { headers: { "user-agent": "state-codes-loader" } });
      if (!index.ok) throw new Error(`The Legislature's list of codes could not be read (HTTP ${index.status}).`);
      const listed = ((await index.json()) as { StatuteCode?: { code?: string; CodeName?: string }[] }).StatuteCode ?? [];
      const names = new Map(listed.map((c) => [String(c.code ?? "").toLowerCase(), String(c.CodeName ?? "").replace(/&/g, "and")]));
      const rows: (LawSectionRow & { corpus: "tx" })[] = [];
      const today = new Date().toISOString().slice(0, 10);
      // The law is as current as the newest of the codes' files.
      let through = "";
      for (const key of TX_CODE_KEYS) {
        const name = names.get(key);
        if (!name) throw new Error(`The Legislature's list has no code "${key.toUpperCase()}", so nothing was changed.`);
        const res = await fetch(txCodeUrl(key), { headers: { "user-agent": "state-codes-loader" } });
        if (!res.ok || !res.body) throw new Error(`The ${name} could not be read (HTTP ${res.status}), so nothing was changed.`);
        const built = new Date(res.headers.get("last-modified") ?? "");
        if (!Number.isNaN(built.getTime()) && built.toISOString().slice(0, 10) > through) through = built.toISOString().slice(0, 10);
        const into = join(dir, key);
        mkdirSync(into);
        const zip = join(dir, `${key}.zip`);
        await pipeline(Readable.fromWeb(res.body as never), createWriteStream(zip));
        if ((await run("unzip", ["-oq", zip, "-d", into])) !== 0) throw new Error(`The ${name}'s file could not be unpacked.`);
        rmSync(zip);
        let count = 0;
        // Only a chapter's own file, "pe.22.htm": "pe.22_old.htm" and "cr.17 - Copy.htm" are earlier copies left in the zip.
        for (const file of readdirSync(into).filter((f) => TX_CHAPTER_FILE.test(f)).sort()) {
          const found = txSections(readFileSync(join(into, file), "utf8"), key, name, today);
          // A section two chapter files print is numbered on across them.
          for (const row of found) rows.push(row);
          count += found.length;
        }
        if (count === 0) throw new Error(`No sections were read from the ${name}, so nothing was changed.`);
        console.log(`${name}: ${count} sections.`);
      }
      if (!through) throw new Error("The files do not say when they were built, so nothing was changed.");
      const seen = new Map<string, number>();
      for (const row of rows) {
        const key = `${row.title}|${row.section}`;
        row.n = seen.get(key) ?? 0;
        seen.set(key, row.n + 1);
      }
      if (rows.length < TX_FLOOR) throw new Error(`Only ${rows.length} sections were read, so nothing was changed.`);
      const sql = connect(url);
      try {
        const lock = await sql.unsafe(`select pg_try_advisory_lock(${LOAD_LOCK}) as got`);
        if (!(lock[0] as unknown as { got: boolean }).got) throw new Error("Another load is running on this database.");
        await sql.begin(async (tx) => {
          await tx.unsafe("delete from public.law_sections where corpus = 'tx'");
          for (let i = 0; i < rows.length; i += BATCH) await tx.unsafe(lawInsertSql(), [JSON.stringify(rows.slice(i, i + BATCH))]);
          await tx.unsafe(
            "insert into public.law_text_releases (corpus, release, through, sections) values ('tx', $1::text, $2::date, $3::int) on conflict (corpus) do update set release = excluded.release, through = excluded.through, sections = excluded.sections, loaded_at = now()",
            [`tcss ${through}`, through, rows.length],
          );
        });
        await sql.unsafe("analyze public.law_sections");
        console.log(`Texas: ${rows.length} sections of ${TX_CODE_KEYS.length} codes (${rows.filter((r) => r.body === "").length} without words), files as of ${through}.`);
      } finally {
        await sql.end({ timeout: 5 });
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    return;
  }
  throw new Error("Usage: state-codes status | load ca [--year YYYY] [--zip file --through YYYY-MM-DD] | load tx");
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
