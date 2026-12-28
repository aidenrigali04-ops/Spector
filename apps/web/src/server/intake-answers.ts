import "server-only";
import type { FormAnswer } from "@spector/core/intake";
import type { Queryable } from "@spector/db";
import { call } from "./sql";

/** What someone said beyond what every form asks: their answers to one of the firm's own forms, and who each person is. */
export interface MoreAnswers {
  /** The version of the form they had open; null for Spector's own. */
  version: string | null;
  answers: FormAnswer[];
  roles: Record<string, string>;
}

export const NO_MORE: MoreAnswers = { version: null, answers: [], roles: {} };

/** Keeps it on an inquiry just made, in the same transaction: the two are one thing, sent once. */
export async function keepAnswers(q: Queryable, inquiry: string, more: MoreAnswers): Promise<void> {
  if (!more.version && Object.keys(more.roles).length === 0) return;
  // A merge is live before its migrations (20261228000320): what every form asks is kept either way.
  const ready = await q.query<{ ok: boolean }>("select to_regprocedure('public.keep_intake_answers(uuid, uuid, jsonb, jsonb)') is not null as ok");
  if (!ready.rows[0]?.ok) return;
  await call(q, "public.keep_intake_answers($1, $2, $3, $4)", [inquiry, more.version, JSON.stringify(more.answers), JSON.stringify(more.roles)]);
}
