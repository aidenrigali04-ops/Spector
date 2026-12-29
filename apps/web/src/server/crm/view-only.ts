import "server-only";
import type { Queryable } from "@spector/db";
import { row, rows, tryAsViewer } from "@/server/sql";
import { UUID } from "./timeline";

/**
 * A client or a matter somebody was given to look at, not to work on (Firm setup, Slice 4b): they read what its team
 * reads, and the database refuses whatever they'd change (`private.refuse_viewer`). Here pages ask it, so what can't be
 * used isn't shown, and changes to many records leave those as they are.
 */
export type ViewedRecord = "client" | "matter";

/** Whoever is reading can only look at the record, and who they'd ask to work on it: nobody, when that person left. */
export interface ViewOnly {
  ask: string | null;
  /** A matter is asked about from its page, once at a time. A client isn't: each of its matters has its own lead. */
  request: { matterId: string; asked: boolean } | null;
}

const WHOSE = { client: "responsible_id", matter: "lead_id" } as const;

/** Whether the database can give a share to view yet, and take a request to work on what somebody views: pages are live a few minutes before it can. */
export async function hasShareLevel(q: Queryable): Promise<boolean> {
  return (await row<{ on: boolean }>(q, `select to_regprocedure('public.set_share_level(uuid, text)') is not null as "on"`))?.on === true;
}

/** Null for whoever can work on it. Whatever goes wrong here the record still opens, and the database still refuses. */
export async function viewOnly(object: ViewedRecord, id: string): Promise<ViewOnly | null> {
  if (!UUID.test(id)) return null;
  const { data, error } = await tryAsViewer(async (q, viewer) => {
    const found = await row<{ ask: string | null }>(
      q,
      // Its lead or responsible attorney, and whoever shared it when there's none at the firm.
      `select (select coalesce(nullif(p.display_name, ''), p.email)
               from (select r.${WHOSE[object]} as id, 0 as nth from public.${object === "client" ? "clients" : "matters"} r where r.id = $1
                     union all
                     select g.granted_by, 1 from public.access_grants g
                     where g.grantee_id = $2 and g.level = 'viewer' and g.revoked_at is null and (g.ends_at is null or now() < g.ends_at)
                       and (g.${object}_id = $1 or ${
                         object === "client"
                           ? "g.matter_id in (select m.id from public.matters m where m.client_id = $1)"
                           : "g.client_id = (select m.client_id from public.matters m where m.id = $1)"
                       })) who
               join public.workspace_members wm on wm.user_id = who.id and wm.workspace_id = $3
               join public.profiles p on p.id = who.id
               where who.id <> $2 order by who.nth limit 1) as ask
       where private.views_${object}_only($1)`,
      [id, viewer.id, viewer.firm.id],
    );
    if (!found) return null;
    if (object === "client" || !(await hasShareLevel(q))) return { ask: found.ask, request: null };
    const waiting = await rows(q, "select 1 from public.access_requests where matter_id = $1 and requester_id = $2 and status = 'pending' and to_work", [id, viewer.id]);
    return { ask: found.ask, request: { matterId: id, asked: waiting.length > 0 } };
  });
  // 42883: the database hasn't had the change that asks yet, so nobody has such a share.
  if (error && error.code !== "42883") console.error("[spector] Could not read whether a record is only theirs to view", error);
  return data ?? null;
}

/** Which of these records whoever is signed in can only look at. */
export async function viewedAmong(object: ViewedRecord, ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const { data, error } = await tryAsViewer((q) => rows<{ id: string }>(q, "select x as id from private.view_only_among($1, $2::uuid[]) x", [object, ids]));
  if (error && error.code !== "42883") console.error("[spector] Could not read which records are only theirs to view", error);
  return new Set(data?.map((r) => r.id));
}

/** The database refused because they can only look at the matter or the client: `private.refuse_viewer`'s hint. */
export const onlyViews = (error: unknown): boolean => (error as { hint?: unknown } | null)?.hint === "view_only";
/** Or it was work for somebody else, who can only look: `private.refuse_viewer_owner`'s. */
export const theyOnlyView = (error: unknown): boolean => (error as { hint?: unknown } | null)?.hint === "view_only_owner";

/**
 * What the database said when somebody who can only look tried to change something, or was given work: its own words,
 * written for people. Undefined for any other error.
 */
export function viewOnlyWords(error: unknown): string | undefined {
  const { message } = (error ?? {}) as { message?: unknown };
  return (onlyViews(error) || theyOnlyView(error)) && typeof message === "string" ? message : undefined;
}
