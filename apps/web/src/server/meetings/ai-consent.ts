import "server-only";
import type { SpectorDb } from "@spector/db";

/**
 * Of these meetings, those whose notes no model may be given: someone in it refused AI use, or took their yes back.
 * Each person's own latest answer counts, whatever anyone else said after it; nobody asked isn't a no. Read with the
 * server's own rights, so that a no can't be missed by whoever asks. It throws when it can't be read, and then no notes
 * are given either.
 */
export async function meetingsThatRefusedAi(db: SpectorDb, firmId: string, meetingIds: readonly string[]): Promise<Set<string>> {
  if (!meetingIds.length) return new Set();
  const { rows } = await db.asServer((q) =>
    q.query<{ id: string }>(
      `select distinct p.session_id as id
       from public.meeting_participants p
       cross join lateral (
         select c.decision from public.meeting_consents c
          where c.participant_id = p.id and c.purpose = 'ai_use'
          order by c.decided_at desc, c.recorded_at desc limit 1) last
       where p.workspace_id = $1 and p.session_id = any($2::uuid[]) and last.decision in ('refused', 'withdrawn')`,
      [firmId, [...new Set(meetingIds)]],
    ),
  );
  return new Set(rows.map((r) => r.id));
}
