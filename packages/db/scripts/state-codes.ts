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
 *
 * load fl: reads the Florida Statutes from the Legislature's own pages (Online Sunshine), a chapter to a page, one
 * request a second: the table of contents, each title's list of chapters, then each chapter whole. The owner
 * reported the Legislature's permission on 2027-01-02. --dir reads pages saved earlier (toc.html, titles/, chapters/).
 * load ny: asks the New York Senate's Open Legislation service for each consolidated law and court act, whole,
 * one request a second (NY_OPENLEG_API_KEY names the key; the service's terms allow any use, and say it is not
 * itself an official source), and replaces New York in one transaction. The law is current through the newest
 * law's own date. --dir reads laws.json (the list) and <LAWID>.json files already saved, and asks for nothing.
 */
import { spawn } from "node:child_process";
import { createWriteStream, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { databaseTarget, sameDatabase } from "../src/connection-url";
import { hostedSql } from "../src/hosted";
import { CA_DATA_URL, caHeadings, caRows, caSectionListed, type CaSectionListed, datFields, FL_TOC_URL, flChapters, flChapterUrl, flEdition, flSections, flTitles, flTitleUrl, lawInsertSql, type LawSectionRow, NY_API, NY_LAW_TYPES, type NyNode, nyLawName, nySections, TX_CHAPTER_FILE, TX_CODE_KEYS, TX_INDEX_URL, txCodeUrl, txSections } from "./law-text-lib";

/** One load of the law at a time on a database: the same lock as the Code's loader. */
const LOAD_LOCK = 20270101100;
const BATCH = 200;
/** Texas's codes have far more sections than this: fewer means the files were not whole. */
const TX_FLOOR = 100_000;
/** New York's laws have about 39,000 sections in about 100 laws: far fewer means the answers were not whole. */
const NY_FLOOR = 35_000;
const NY_LAWS_FLOOR = 95;
/** The Florida Statutes have about 25,000 sections in about 640 chapters under 49 titles: far fewer means the pages were not whole. */
const FL_FLOOR = 23_000;
const FL_CHAPTERS_FLOOR = 600;
const FL_TITLES_FLOOR = 45;
const STATES: Readonly<Record<string, string>> = { ca: "California", tx: "Texas", ny: "New York", fl: "Florida" };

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
  if (command === "load" && args[0] === "ny") {
    if (env.LAW_TEXT_LOAD_CONFIRMED !== "yes") throw new Error('LAW_TEXT_LOAD_CONFIRMED is not "yes".');
    const url = need("SPECTOR_CASE_TEXT_DATABASE_URL");
    const firm = env.SPECTOR_DATABASE_URL?.trim();
    if (firm && sameDatabase(databaseTarget(url), databaseTarget(firm))) throw new Error("That is the firm database: the codes go in the case-law database.");
    const dir = valueOf("--dir");
    const key = dir ? "" : need("NY_OPENLEG_API_KEY");
    // The key goes in the address, so an address is never printed: only what was asked for and the answer's status.
    const ask = async (path: string, what: string): Promise<unknown> => {
      if (dir) return JSON.parse(readFileSync(join(dir, `${path === "" ? "laws" : path}.json`), "utf8"));
      const res = await fetch(`${NY_API}${path === "" ? "?limit=1000&" : `/${encodeURIComponent(path)}?full=true&`}key=${encodeURIComponent(key)}`, { headers: { "user-agent": "state-codes-loader" } }).catch(() => null);
      if (!res?.ok) throw new Error(`${what} could not be read (HTTP ${res?.status ?? "none"}), so nothing was changed.`);
      await new Promise((done) => setTimeout(done, 1_000));
      return res.json();
    };
    const listed = ((await ask("", "The Senate's list of laws")) as { result?: { items?: { lawId?: string; name?: string; lawType?: string }[] } }).result?.items ?? [];
    const laws = listed.filter((l) => NY_LAW_TYPES.includes(l.lawType ?? "") && /^[A-Z]{3}$/.test(l.lawId ?? ""));
    if (laws.length < NY_LAWS_FLOOR) throw new Error(`The Senate's list names ${laws.length} laws, so nothing was changed.`);
    const today = new Date().toISOString().slice(0, 10);
    const rows: (LawSectionRow & { corpus: "ny" })[] = [];
    let through = "";
    for (const l of laws) {
      const name = nyLawName(l.name ?? "");
      const got = (await ask(l.lawId!, `The ${name}`)) as { success?: boolean; result?: { lawVersion?: { activeDate?: string }; documents?: NyNode } };
      if (!got.success || !got.result?.documents) throw new Error(`The ${name} came back without its text, so nothing was changed.`);
      const day = got.result.lawVersion?.activeDate ?? "";
      if (/^\d{4}-\d{2}-\d{2}$/.test(day) && day > through && day <= today) through = day;
      const found = nySections(got.result.documents, l.lawId!.toLowerCase(), name, today);
      if (found.length === 0) throw new Error(`No sections were read from the ${name}, so nothing was changed.`);
      for (const row of found) rows.push(row);
      console.log(`${name}: ${found.length} sections.`);
    }
    if (!through) throw new Error("The laws do not say when they were last changed, so nothing was changed.");
    if (rows.length < NY_FLOOR) throw new Error(`Only ${rows.length} sections were read, so nothing was changed.`);
    const sql = connect(url);
    try {
      const lock = await sql.unsafe(`select pg_try_advisory_lock(${LOAD_LOCK}) as got`);
      if (!(lock[0] as unknown as { got: boolean }).got) throw new Error("Another load is running on this database.");
      await sql.begin(async (tx) => {
        await tx.unsafe("delete from public.law_sections where corpus = 'ny'");
        for (let i = 0; i < rows.length; i += BATCH) await tx.unsafe(lawInsertSql(), [JSON.stringify(rows.slice(i, i + BATCH))]);
        await tx.unsafe(
          "insert into public.law_text_releases (corpus, release, through, sections) values ('ny', $1::text, $2::date, $3::int) on conflict (corpus) do update set release = excluded.release, through = excluded.through, sections = excluded.sections, loaded_at = now()",
          [`openleg ${through}`, through, rows.length],
        );
      });
      await sql.unsafe("analyze public.law_sections");
      console.log(`New York: ${rows.length} sections of ${laws.length} laws (${rows.filter((r) => r.body === "").length} without words), current through ${through}.`);
    } finally {
      await sql.end({ timeout: 5 });
    }
    return;
  }
  if (command === "load" && args[0] === "fl") {
    if (env.LAW_TEXT_LOAD_CONFIRMED !== "yes") throw new Error('LAW_TEXT_LOAD_CONFIRMED is not "yes".');
    const url = need("SPECTOR_CASE_TEXT_DATABASE_URL");
    const firm = env.SPECTOR_DATABASE_URL?.trim();
    if (firm && sameDatabase(databaseTarget(url), databaseTarget(firm))) throw new Error("That is the firm database: the codes go in the case-law database.");
    const dir = valueOf("--dir");
    const today = new Date().toISOString().slice(0, 10);
    // Pages saved earlier say when they were read: the release says no later day than that.
    const through = dir ? (valueOf("--through") ?? "") : today;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(through) || through > today) throw new Error("With --dir, --through YYYY-MM-DD says the day the pages were read.");
    const page = async (address: string, file: string, what: string): Promise<string> => {
      if (dir) return readFileSync(join(dir, file), "utf8");
      // Three tries, each given ninety seconds, a pause between them: one slow page of about 690 does not end the run.
      let status = "none";
      for (let attempt = 0; attempt < 3; attempt++) {
        const res = await fetch(address, { headers: { "user-agent": "statutes-loader" }, signal: AbortSignal.timeout(90_000) }).catch(() => null);
        const text = res?.ok ? await res.text().catch(() => null) : null;
        await new Promise((done) => setTimeout(done, text === null ? 5_000 : 1_000));
        if (text !== null) return text;
        status = String(res?.status ?? "none");
      }
      throw new Error(`${what} could not be read (HTTP ${status}), so nothing was changed.`);
    };
    const titles = flTitles(await page(FL_TOC_URL, "toc.html", "The table of contents"));
    if (titles.length < FL_TITLES_FLOOR) throw new Error(`The table of contents names ${titles.length} titles, so nothing was changed.`);
    const chapters = new Map<string, string>();
    for (const title of titles) for (const [chapter, range] of flChapters(await page(flTitleUrl(title), join("titles", `${title}.html`), `Title ${title}`))) chapters.set(chapter, range);
    if (chapters.size < FL_CHAPTERS_FLOOR) throw new Error(`The titles name ${chapters.size} chapters, so nothing was changed.`);
    const rows: (LawSectionRow & { corpus: "fl" })[] = [];
    const editions = new Set<string>();
    const seen = new Set<string>();
    for (const [chapter, range] of [...chapters].sort()) {
      const html = await page(flChapterUrl(range, chapter), join("chapters", `${chapter}.html`), `Chapter ${Number(chapter)}`);
      editions.add(flEdition(html));
      const found = flSections(html, today);
      // A few chapters are printed with no sections (all repealed or moved): a page without the chapter itself is not whole.
      // A page cut short would lose its last sections without a word: a whole page ends as a page does.
      if (!/<\/html>\s*$/i.test(html)) throw new Error(`Chapter ${Number(chapter)} came back cut short, so nothing was changed.`);
      if (found.length === 0 && !html.includes('class="ChapterNumber"')) throw new Error(`Chapter ${Number(chapter)} came back without its text, so nothing was changed.`);
      for (const row of found) {
        if (seen.has(row.section)) throw new Error(`Section ${row.section} is printed in two chapters, so nothing was changed.`);
        rows.push(row);
      }
      for (const row of found) seen.add(row.section);
    }
    const edition = editions.size === 1 ? [...editions][0]! : "";
    if (!/^\d{4}$/.test(edition)) throw new Error("The pages do not agree on the edition they show, so nothing was changed.");
    if (rows.length < FL_FLOOR) throw new Error(`Only ${rows.length} sections were read, so nothing was changed.`);
    const sql = connect(url);
    try {
      const lock = await sql.unsafe(`select pg_try_advisory_lock(${LOAD_LOCK}) as got`);
      if (!(lock[0] as unknown as { got: boolean }).got) throw new Error("Another load is running on this database.");
      await sql.begin(async (tx) => {
        await tx.unsafe("delete from public.law_sections where corpus = 'fl'");
        for (let i = 0; i < rows.length; i += BATCH) await tx.unsafe(lawInsertSql(), [JSON.stringify(rows.slice(i, i + BATCH))]);
        await tx.unsafe(
          "insert into public.law_text_releases (corpus, release, through, sections) values ('fl', $1::text, $2::date, $3::int) on conflict (corpus) do update set release = excluded.release, through = excluded.through, sections = excluded.sections, loaded_at = now()",
          [`${edition} Florida Statutes`, through, rows.length],
        );
      });
      await sql.unsafe("analyze public.law_sections");
      console.log(`Florida: ${rows.length} sections of ${chapters.size} chapters, the ${edition} Florida Statutes as read ${through}.`);
    } finally {
      // A pooled connection goes back to its pool alive: the lock is let go by name, not left to the connection's end.
      await sql.unsafe("select pg_advisory_unlock_all()").catch(() => undefined);
      await sql.end({ timeout: 5 });
    }
    return;
  }
  throw new Error("Usage: state-codes status | load ca [--year YYYY] [--zip file --through YYYY-MM-DD] | load tx | load ny [--dir folder] | load fl [--dir folder --through YYYY-MM-DD]");
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
