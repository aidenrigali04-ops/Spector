import "server-only";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { listLimit, parseCheckRecord, type CheckRecord } from "@/lib/check-record";
import { type CheckStore } from "./index";
import { assertReownable } from "./owner";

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
  summary text,
  owner_id text
);
create index if not exists checks_started_at on checks (started_at desc);
`;

/** RF1 in SQL: a member's own checks, plus ownerless ones for the firm's owner account. */
const VISIBLE = "(owner_id = :member or (owner_id is null and :ownerless = 1))";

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
  owner_id: string | null;
}

function toRecord(row: Row): CheckRecord | null {
  let counts: unknown = null;
  try {
    counts = row.counts_json === null ? null : JSON.parse(row.counts_json);
  } catch {
    counts = null;
  }
  const record = parseCheckRecord({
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
  return record ? { ...record, ownerId: row.owner_id ?? null } : null;
}

/**
 * The local check store: one `checks` table in a SQLite file. Creates the folder and table if missing.
 * `node:sqlite` is loaded here, on first use, so a module that imports the store needn't have it where the
 * store is off (a production deployment, Vercel).
 */
export function sqliteCheckStore(file: string): CheckStore {
  mkdirSync(dirname(file), { recursive: true });
  const { DatabaseSync: Database } = process.getBuiltinModule("node:sqlite") as typeof import("node:sqlite");
  const db: DatabaseSync = new Database(file);
  db.exec("pragma journal_mode = wal; pragma busy_timeout = 5000;");
  db.exec(SCHEMA);
  // A file made before owner_id existed: add it; its rows stay ownerless (RF1: the firm's owner's).
  const columns = (db.prepare("pragma table_info(checks)").all() as Array<{ name: string }>).map((c) => c.name);
  if (!columns.includes("owner_id")) db.exec("alter table checks add column owner_id text");

  const insert = db.prepare(
    "insert or ignore into checks (id, document_name, pasted, mode, state, started_at, owner_id) values (?, ?, ?, ?, 'running', ?, ?)",
  );
  const byId = db.prepare("select * from checks where id = ?");
  const byIdFor = db.prepare(`select * from checks where id = :id and ${VISIBLE}`);
  const newest = db.prepare("select * from checks order by started_at desc, rowid desc limit ?");
  const newestFor = db.prepare(`select * from checks where ${VISIBLE} order by started_at desc, rowid desc limit :limit`);
  // The settle rule (`maySettle`) lives in the WHERE clause, so it holds across processes sharing the file:
  // a real result replaces a running or gone record; a gone settlement replaces only a running one.
  const settleReal = db.prepare(
    `update checks set state = ?, finished_at = ?, counts_json = ?, summary = ?
     where id = ? and (state = 'running' or (state = 'not_finished' and finished_at is null))`,
  );
  const settleGone = db.prepare(
    "update checks set state = ?, finished_at = null, counts_json = ?, summary = ? where id = ? and state = 'running'",
  );
  const remove = db.prepare("delete from checks where id = ?");
  const endedBefore = db.prepare("select id from checks where state <> 'running' and coalesce(finished_at, started_at) < ?");
  const runningBefore = db.prepare("select id from checks where state = 'running' and started_at < ?");
  const reownAll = db.prepare("update checks set owner_id = ? where owner_id = ?");

  return {
    async add(c) {
      insert.run(c.id, c.documentName, c.pasted ? 1 : 0, c.mode, c.startedAt, c.ownerId);
    },
    async get(id, viewer) {
      const row = (viewer ? byIdFor.get({ id, member: viewer.memberId, ownerless: viewer.seesOwnerless ? 1 : 0 }) : byId.get(id)) as
        | Row
        | undefined;
      return row ? toRecord(row) : null;
    },
    async list(opts) {
      const limit = listLimit(opts?.limit);
      const viewer = opts?.viewer;
      const rows = (
        viewer ? newestFor.all({ limit, member: viewer.memberId, ownerless: viewer.seesOwnerless ? 1 : 0 }) : newest.all(limit)
      ) as unknown as Row[];
      return rows.map(toRecord).filter((r): r is CheckRecord => r !== null);
    },
    async settle(id, s) {
      const counts = JSON.stringify(s.counts);
      const result = s.gone
        ? settleGone.run(s.state, counts, s.summary, id)
        : settleReal.run(s.state, s.finishedAt, counts, s.summary, id);
      return Number(result.changes) > 0;
    },
    async reown(from, to) {
      assertReownable(from, to);
      return Number(reownAll.run(to, from).changes);
    },
    async delete(id) {
      return Number(remove.run(id).changes) > 0;
    },
    async listFinishedBefore(iso) {
      return (endedBefore.all(iso) as Array<{ id: string }>).map((r) => r.id);
    },
    async listRunningBefore(iso) {
      return (runningBefore.all(iso) as Array<{ id: string }>).map((r) => r.id);
    },
  };
}
