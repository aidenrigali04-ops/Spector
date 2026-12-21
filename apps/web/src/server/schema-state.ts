import "server-only";
import { pendingMigrations, type SpectorDb } from "@spector/db";

/**
 * Whether the firm database has every migration this build was made with. `behind` means code is live that needs a
 * migration nobody pushed (docs/phases/handoff.md, "Going live"); `unknown` that the database or its migration
 * history couldn't be read; `not_configured` that this server has no firm database.
 */
export type SchemaState = "current" | "behind" | "unknown" | "not_configured";

export interface SchemaReport {
  state: SchemaState;
  /** The versions the database lacks, oldest first. */
  pending: string[];
}

const UNKNOWN: SchemaReport = { state: "unknown", pending: [] };

/** Compares `expected` (the build's migration versions, null when it has none) with `db`'s history, within `timeoutMs`. */
export async function schemaReport(
  db: Promise<SpectorDb | null>,
  expected: readonly string[] | null,
  timeoutMs = 5000,
): Promise<SchemaReport> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<SchemaReport>((resolve) => {
    timer = setTimeout(() => resolve(UNKNOWN), timeoutMs);
  });
  const check = (async (): Promise<SchemaReport> => {
    const firmDb = await db;
    if (!firmDb) return { state: "not_configured", pending: [] };
    if (!expected) return UNKNOWN;
    const pending = await firmDb.asServer((q) => pendingMigrations(q, expected));
    if (pending === null) return UNKNOWN;
    return { state: pending.length === 0 ? "current" : "behind", pending };
  })().catch(() => UNKNOWN);
  try {
    return await Promise.race([check, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
