import "server-only";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { listLimit, parseCheckRecord, type CheckRecord } from "@/lib/check-record";
import type { CheckStore } from "./index";

const SCHEMA = `
create table if not exists checks (
  id text primary key,
  document_name text not null,
  pasted integer not null,
  mode text not null,
  state text not null,
  started_at text not null,
  finished_at text,
  counts_json text,
  summary text
);
create index if not exists checks_started_at on checks (started_at desc);
`;

interface Row {
  id: string;
  document_name: string;
  pasted: number;
  mode: string;
  state: string;
  started_at: string;
  finished_at: string | null;
  counts_json: string | null;
  summary: string | null;
}

function toRecord(row: Row): CheckRecord | null {
  let counts: unknown = null;
  try {
    counts = row.counts_json === null ? null : JSON.parse(row.counts_json);
  } catch {
    counts = null;
  }
  return parseCheckRecord({
    id: row.id,
    documentName: row.document_name,
    pasted: row.pasted === 1,
    mode: row.mode,
    state: row.state,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    counts,
    summary: row.summary,
  });
}

/** The local check store: one `checks` table in a SQLite file. Creates the folder and table if missing. */
export function sqliteCheckStore(file: string): CheckStore {
  mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("pragma journal_mode = wal; pragma busy_timeout = 5000;");
  db.exec(SCHEMA);

  const insert = db.prepare(
    "insert or ignore into checks (id, document_name, pasted, mode, state, started_at) values (?, ?, ?, ?, 'running', ?)",
  );
  const byId = db.prepare("select * from checks where id = ?");
  const newest = db.prepare("select * from checks order by started_at desc, rowid desc limit ?");
  const settle = db.prepare(
    "update checks set state = ?, finished_at = ?, counts_json = ?, summary = ? where id = ? and state = 'running'",
  );

  return {
    async add(c) {
      insert.run(c.id, c.documentName, c.pasted ? 1 : 0, c.mode, c.startedAt);
    },
    async get(id) {
      const row = byId.get(id) as Row | undefined;
      return row ? toRecord(row) : null;
    },
    async list(opts) {
      const rows = newest.all(listLimit(opts?.limit)) as unknown as Row[];
      return rows.map(toRecord).filter((r): r is CheckRecord => r !== null);
    },
    async settle(id, s) {
      settle.run(s.state, s.finishedAt, JSON.stringify(s.counts), s.summary, id);
    },
  };
}
