/**
 * Loads the federal courts' case list into the case-law database (docs/PLAN.md §6, "Our own legal sources",
 * step 12).
 *
 *   pnpm --filter @spector/db dockets status
 *   pnpm --filter @spector/db dockets schema
 *   DOCKETS_LOAD_CONFIRMED=yes pnpm --filter @spector/db dockets load --dir <folder> --date 2026-12-31
 *
 * SPECTOR_CASE_TEXT_DATABASE_URL names the database. `schema` and `load` refuse the firm database.
 *
 * load: reads `courts-<date>.csv.bz2` and `dockets-<date>.csv.bz2` from <folder> (CourtListener's quarterly bulk
 * files, Free Law Project, public domain; docs/runbooks/case-index.md says how to download them), keeps the
 * federal courts' dockets and replaces the list. The list stops answering when the load starts and answers
 * again when every row and both indexes are in, so a load that fails leaves it silent, not half there.
 * Needs bzip2 on PATH.
 */
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { databaseTarget, sameDatabase } from "../src/connection-url";
import { hostedSql } from "../src/hosted";
import { columns, copyLine, parseCsv } from "./case-index-lib";
import { COURT_FILE_COLUMNS, courtRow, DOCKET_FILE_COLUMNS, DOCKET_INDEXES, DOCKET_TABLE_COLUMNS, docketRow } from "./dockets-lib";

const MIGRATION = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "supabase", "migrations", "20270102000100_court_dockets.sql");
/** One load of the list at a time on a database. */
const LOAD_LOCK = 20270102100;
/** The federal courts have far more dockets than this: fewer means the file was not whole. */
const FLOOR = 20_000_000;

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
  if (firm && sameDatabase(databaseTarget(url), databaseTarget(firm))) throw new Error("That is the firm database: the case list goes in the case-law database.");
}
const connect = (url: string) => hostedSql(url, { max: 1, idleTimeoutSeconds: 0, maxLifetimeSeconds: null });

/** The unpacked text of a .bz2 file, as it is read. */
async function* unpacked(path: string): AsyncIterable<string> {
  if (!existsSync(path)) throw new Error(`${path} is missing.`);
  const child = spawn("bzip2", ["-dc", path], { stdio: ["ignore", "pipe", "inherit"] });
  const done = new Promise<number | null>((resolve, reject) => {
    child.on("error", reject);
    child.on("exit", resolve);
  });
  child.stdout.setEncoding("utf8");
  for await (const chunk of child.stdout) yield chunk as string;
  const code = await done;
  if (code !== 0) throw new Error(`bzip2 could not unpack ${path} (code ${code}): the download may not be whole.`);
}

async function main(): Promise<void> {
  if (command === "status") {
    const sql = connect(need("SPECTOR_CASE_TEXT_DATABASE_URL"));
    try {
      const there = await sql.unsafe("select to_regclass('public.court_dockets') is not null as there");
      if (!(there[0] as unknown as { there: boolean }).there) {
        console.log("No tables yet: run `dockets schema`.");
        return;
      }
      const rows = await sql.unsafe("select snapshot::text as snapshot, dockets::text as dockets, loaded_at::text as loaded_at from public.court_docket_releases");
      const r = rows[0] as unknown as { snapshot: string; dockets: string; loaded_at: string } | undefined;
      console.log(r ? `Federal dockets: ${Number(r.dockets).toLocaleString("en-US")}, bulk file of ${r.snapshot}, loaded ${r.loaded_at.slice(0, 10)}.` : "The case list is not loaded.");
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
      const there = await sql.unsafe("select to_regclass('public.court_dockets') is not null as there");
      if ((there[0] as unknown as { there: boolean }).there) console.log("court_dockets: already there.");
      else {
        await sql.unsafe(readFileSync(MIGRATION, "utf8"));
        console.log("court_dockets: created.");
      }
    } finally {
      await sql.end({ timeout: 5 });
    }
    return;
  }
  if (command === "load") {
    if (env.DOCKETS_LOAD_CONFIRMED !== "yes") throw new Error("Set DOCKETS_LOAD_CONFIRMED=yes: a load replaces the whole case list.");
    const dir = valueOf("--dir");
    const date = valueOf("--date") ?? "";
    if (!dir || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("Pass --dir <folder with the bulk files> and --date YYYY-MM-DD, the bulk files' day.");
    const url = need("SPECTOR_CASE_TEXT_DATABASE_URL");
    notTheFirm(url);

    const courts: string[][] = [];
    await parseCsv(
      unpacked(join(dir, `courts-${date}.csv.bz2`)),
      (header) => columns(header, COURT_FILE_COLUMNS),
      (v) => {
        const row = courtRow(v);
        if (row) courts.push(row);
      },
    );
    if (courts.length < 200) throw new Error(`Only ${courts.length} federal courts in the courts file: it is not whole.`);
    const federal = new Set(courts.map((c) => c[0]!));

    const sql = connect(url);
    try {
      const lock = await sql.unsafe(`select pg_try_advisory_lock(${LOAD_LOCK}) as got`);
      if (!(lock[0] as unknown as { got: boolean }).got) throw new Error("Another load of the case list is running on this database.");
      await sql.unsafe("set statement_timeout = 0");
      await sql.unsafe("delete from public.court_docket_releases");
      await sql.unsafe("truncate public.court_dockets, public.docket_courts");
      await sql.unsafe("drop index if exists public.court_dockets_number_idx, public.court_dockets_name_idx");
      for (const c of courts) await sql.unsafe("insert into public.docket_courts (id, name, citation, jurisdiction) values ($1, $2, $3, $4)", c);
      console.log(`${courts.length} federal courts.`);

      const stream = await sql.unsafe(`copy public.court_dockets (${DOCKET_TABLE_COLUMNS.join(", ")}) from stdin`).writable();
      let broke: Error | null = null;
      const failed = new Promise<never>((_, reject) =>
        stream.once("error", (e: Error) => {
          broke = e;
          reject(e);
        }),
      );
      failed.catch(() => {});
      let pending = "";
      let kept = 0;
      let read = 0;
      const flush = async () => {
        // The database refused a row: stop reading the file.
        if (broke) throw broke;
        if (!pending) return;
        const ok = stream.write(pending);
        pending = "";
        if (!ok) await Promise.race([new Promise<void>((resolve) => stream.once("drain", resolve)), failed]);
      };
      await parseCsv(
        unpacked(join(dir, `dockets-${date}.csv.bz2`)),
        (header) => columns(header, DOCKET_FILE_COLUMNS),
        (v) => {
          read++;
          const row = docketRow(v, federal);
          if (!row) return;
          kept++;
          pending += copyLine(row);
          if (kept % 5_000_000 === 0) console.log(`${kept.toLocaleString("en-US")} dockets kept of ${read.toLocaleString("en-US")} read…`);
        },
        flush,
      );
      await flush();
      await Promise.race([
        new Promise<void>((resolve, reject) => {
          stream.once("finish", resolve);
          stream.once("error", reject);
          stream.end();
        }),
        failed,
      ]);
      console.log(`${kept.toLocaleString("en-US")} federal dockets of ${read.toLocaleString("en-US")} in the file. Building the indexes…`);
      if (kept < FLOOR) throw new Error(`Only ${kept} federal dockets: the file was not whole. The list stays silent; load it again.`);
      for (const index of DOCKET_INDEXES) await sql.unsafe(index);
      await sql.unsafe("analyze public.court_dockets");
      await sql.unsafe("insert into public.court_docket_releases (snapshot, dockets) values ($1, $2)", [date, kept]);
      console.log(`The case list answers: ${kept.toLocaleString("en-US")} dockets, bulk file of ${date}.`);
    } finally {
      await sql.end({ timeout: 5 });
    }
    return;
  }
  throw new Error("Usage: dockets status|schema|load (see the top of scripts/dockets.ts).");
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
