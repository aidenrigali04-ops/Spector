import { hostedSql, PostgresCaseIndex, type CaseIndexSnapshot } from "@spector/db";

/**
 * The case index for a live run (CourtListener's bulk files, `case_index_*`), read from the database at
 * EVALS_CASE_INDEX_URL: production's checks read the index before CourtListener's live API, so a live run
 * without it measures a slower path than production's and spends CourtListener requests production does not.
 * Null when the variable is unset. A copy of the index on this computer is enough (docs/runbooks/case-index.md).
 */
export interface LiveCaseIndex {
  index: PostgresCaseIndex;
  /** What is loaded, or null when the index is empty, being reloaded or unreachable. */
  snapshot(): Promise<CaseIndexSnapshot | null>;
  close(): Promise<void>;
}

export function liveCaseIndex(env: Record<string, string | undefined> = process.env): LiveCaseIndex | null {
  const url = env.EVALS_CASE_INDEX_URL?.trim();
  if (!url) return null;
  // A short idle timeout: the run's last look-up should not hold the process open after the report is written.
  const sql = hostedSql(url, { max: 2, idleTimeoutSeconds: 5 });
  const index = new PostgresCaseIndex({
    async query<T>(text: string, params: unknown[] = []) {
      const r = await sql.unsafe(text, params as never[]);
      return { rows: Array.from(r) as T[], affectedRows: 0 };
    },
  });
  return { index, snapshot: () => index.snapshot(), close: () => sql.end({ timeout: 5 }) };
}
