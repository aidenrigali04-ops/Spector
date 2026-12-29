import "server-only";
import { ModelRouter, type StructuredModel } from "@spector/brain";
import { fixtureModeEnabled } from "@/lib/checks-server";
import { firmDbFromEnv } from "@/lib/db";
import { chooseAppSpendStore, productionLiveRefusal } from "@/lib/shared-stores";
import { flushWorkLog, workLogged } from "@/lib/work-log";
import { matterClientDeclinedAi } from "@/server/ai/consent";

type Env = Record<string, string | undefined>;

export interface LiveModel {
  model: StructuredModel;
  /** Waits for the call's work log row, where there is one. */
  done(): Promise<void>;
}

/** Whether the connector's own model calls can run here: not in fixture mode (nothing is paid for there), and not where production is not ready. */
export async function liveModelAvailable(env: Env): Promise<boolean> {
  return !fixtureModeEnabled(env) && (await productionLiveRefusal(env)) === null;
}

/**
 * The model a connector tool's own call runs on, logged as the member where there is one; null where no live call
 * can run, or where the matter's client declined AI use: a draft can start some time after its matter was read. A demo link has no member, so its calls are metered but not in a firm's work log.
 */
export function liveModelFromEnv(env: Env): (member: { userId: string; firmId: string } | null, matterId: string) => Promise<LiveModel | null> {
  return async (member, matterId) => {
    if (!(await liveModelAvailable(env))) return null;
    chooseAppSpendStore(env);
    const db = member ? await firmDbFromEnv(env) : null;
    if (member && db) {
      if (await matterClientDeclinedAi(db, member.firmId, matterId)) return null;
      const logged = workLogged(new ModelRouter(), db, { firmId: member.firmId, memberId: member.userId, matterId });
      // Bounded: a stalled log write never holds the answer.
      return { model: logged, done: () => flushWorkLog(logged) };
    }
    return { model: new ModelRouter(), done: async () => undefined };
  };
}
