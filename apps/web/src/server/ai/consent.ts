import "server-only";
import type { SpectorDb } from "@spector/db";
import { aiFeatureOn } from "@/lib/ai-features";

export const AI_DECLINED_COPY = "This client declined AI use, so Spector doesn't read their records. It's under AI use on the client's page.";

/**
 * Which of these clients said no to AI use (`clients.ai_consent`, "AI use" on the client's page). Their records are
 * never given to a model. No answer on file isn't a no. Read with the server's own rights, so a no counts even when
 * the person asking can't open the client; nothing of the client is said back.
 */
export async function clientsWhoDeclinedAi(db: SpectorDb, firmId: string, clientIds: readonly string[]): Promise<Set<string>> {
  if (!clientIds.length) return new Set();
  const { rows } = await db.asServer((q) =>
    q.query<{ id: string }>("select id from public.clients where workspace_id = $1 and id = any($2::uuid[]) and ai_consent is false", [firmId, [...new Set(clientIds)]]),
  );
  return new Set(rows.map((r) => r.id));
}

/** Whether a call's or a meeting's notes can be tidied as they're logged: not for a client who said no. The route checks again. */
export const canTidyNotes = (aiConsent: boolean | null | undefined): boolean => aiConsent !== false && aiFeatureOn(process.env, "clients-log");
/** Whether the Email button on a record opens a draft Spector can write: the same. */
export const canDraftFollowUp = (aiConsent: boolean | null | undefined): boolean => aiConsent !== false && aiFeatureOn(process.env, "clients-follow-up");
/** Whether a stalled matter offers a next step: the same. */
export const canSuggestNextStep = (aiConsent: boolean | null | undefined): boolean => aiConsent !== false && aiFeatureOn(process.env, "clients-next-step");
