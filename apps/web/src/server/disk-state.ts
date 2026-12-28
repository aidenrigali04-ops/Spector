import "server-only";
import type { Queryable } from "@spector/db";

/**
 * How full the database's disk is: `high` at 80% or more of the disk, `unknown` when this server has no database
 * connection or the size could not be read. The size is the database plus its write-ahead log: a bulk load on
 * 2026-12-27 grew the log to 3.4 GB, and a full disk turns the database read-only (docs/runbooks/case-index.md).
 */
export type DiskState = "ok" | "high" | "unknown";

export interface DiskReport {
  state: DiskState;
  /** Bytes used and the disk's size; null when unknown. Never shown in production. */
  usedBytes: number | null;
  limitBytes: number;
}

/** The hosted plan's disk, in GB, when SPECTOR_DB_DISK_GB is unset. */
export const DEFAULT_DISK_GB = 8;
export const DISK_HIGH_FRACTION = 0.8;
const GB = 1_000_000_000;

const SIZE_SQL =
  "select (pg_database_size(current_database()) + (select sum(size) from pg_ls_waldir()))::text as used";

/** Reads the size through `q` (null: no database) and compares it with a disk of `diskGb`, within `timeoutMs`. */
export async function diskReport(q: Queryable | null, diskGb: number = DEFAULT_DISK_GB, timeoutMs = 5000): Promise<DiskReport> {
  const limitBytes = diskGb * GB;
  const unknown: DiskReport = { state: "unknown", usedBytes: null, limitBytes };
  if (!q) return unknown;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<DiskReport>((resolve) => {
    timer = setTimeout(() => resolve(unknown), timeoutMs);
  });
  const check = (async (): Promise<DiskReport> => {
    const { rows } = await q.query<{ used: string | null }>(SIZE_SQL);
    const used = rows[0]?.used;
    if (!used || !/^\d+$/.test(used)) return unknown;
    const usedBytes = Number(used);
    return { state: usedBytes >= limitBytes * DISK_HIGH_FRACTION ? "high" : "ok", usedBytes, limitBytes };
  })().catch(() => unknown);
  try {
    return await Promise.race([check, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
