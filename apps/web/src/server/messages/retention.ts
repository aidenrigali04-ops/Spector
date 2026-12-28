import "server-only";
import { RETENTION_SCOPES, type RetentionScope } from "@spector/core/messages";
import { asViewer, rows } from "@/server/sql";
import { NAME } from "./names";

/** How long one kind of conversation keeps its messages. */
export interface Limit {
  scope: RetentionScope;
  /** Null keeps them forever, which is how a firm starts. */
  days: number | null;
  /** Nothing goes before this. */
  startsAt: string | null;
  setAt: string | null;
  setBy: string | null;
}

/** The firm's limits, one for each kind. */
export async function messageLimits(): Promise<Limit[]> {
  return asViewer(async (q, viewer) => {
    const set = await rows<Limit>(
      q,
      `select r.scope, r.days, r.starts_at as "startsAt", r.set_at as "setAt", case when r.set_by is not null then ${NAME} end as "setBy"
       from public.retention_rules r left join public.profiles p on p.id = r.set_by where r.workspace_id = $1`,
      [viewer.firm.id],
    );
    return RETENTION_SCOPES.map(({ scope }) => set.find((r) => r.scope === scope) ?? { scope, days: null, startsAt: null, setAt: null, setBy: null });
  });
}
