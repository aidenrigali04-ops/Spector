import "server-only";
import { ChecksEnv, hostedDbConfigured } from "@/lib/env";
import { checkStoreAllowed, fixtureModeEnabled } from "@/lib/checks-server";
import { retentionDays } from "@/lib/check-retention";

type Env = Record<string, string | undefined>;

/** What "What Spector checks" states as numbers, read from this server's settings. No account, no database. */
export interface CoverageFacts {
  /** Case citations checked per run. */
  max: number;
  /** Checks a day. */
  cap: number;
  /** Days a finished check is kept. */
  days: number;
  /** Fixture mode: runs use recorded data. */
  fixture: boolean;
  /** A local check store (and so History) can exist here; false on a deployment, which keeps no local copy. */
  history: boolean;
  /** Members' check records (never the text) are kept in the hosted firm database, with History for members. */
  membersKept: boolean;
}

export function coverageFacts(env: Env): CoverageFacts {
  const settings = ChecksEnv.parse(env);
  return {
    max: settings.SPECTOR_MAX_CITATIONS_PER_RUN,
    cap: settings.SPECTOR_DAILY_RUN_CAP,
    days: retentionDays(env),
    fixture: fixtureModeEnabled(env),
    history: checkStoreAllowed(env),
    membersKept: hostedDbConfigured(env),
  };
}
