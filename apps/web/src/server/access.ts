import "server-only";
import type { Queryable } from "@spector/db";
import { hasShareLevel } from "./crm/view-only";
import { isUuid } from "./releases";
import { call, pgCode, row, rows } from "./sql";

/*
 * Shares and access requests (firm setup, slice 4). Every read runs as the member, so row-level security decides
 * what each list holds; every write is one database function, which decides who may.
 */

/** What a share lets somebody do: work on it as its team does, or view it and change nothing. */
export type ShareLevel = "member" | "viewer";

/** Something somebody who can only view is still down to do: an open task, or a deadline they're responsible for. */
export interface WorkLeft {
  kind: "task" | "deadline";
  id: string;
  title: string;
  /** YYYY-MM-DD. */
  dueOn: string | null;
}

export interface Share {
  id: string;
  granteeId: string;
  grantee: string;
  /** The matter or client it opens, as the reader may see it. */
  matterId: string | null;
  matterLabel: string | null;
  clientId: string | null;
  clientName: string | null;
  level: ShareLevel;
  endsAt: string | null;
  grantedBy: string;
  createdAt: string;
  /** What's still theirs to do though they can only view it now. Only for whoever can change the share. */
  left?: WorkLeft[];
}

export interface AccessRequest {
  id: string;
  requesterId: string;
  requester: string;
  /** Null when the reader can't open the matter: who asked never learns its name from the request, or its id. */
  matterLabel: string | null;
  source: "link" | "conflict";
  /** They can view the matter, and ask to work on it. */
  toWork: boolean;
  /** Kept by its team: approving adds them to it, with no last day and no choice of what they can do. */
  walled: boolean;
  /** When the share they view it by ends, to begin from. */
  sharedUntil: string | null;
  note: string | null;
  status: "pending" | "approved" | "declined" | "withdrawn";
  outcome: "shared" | "team" | "already" | null;
  createdAt: string;
  decidedAt: string | null;
}

/** One way a member can open a matter or a client, for the access review. */
export interface Grant {
  key: string;
  personId: string;
  person: string;
  record: string;
  recordHref: string;
  how: "lead" | "member" | "share" | "client_share" | "cover";
  /** What a share lets them do; null for the other ways, which their role or the cover settles. */
  level: ShareLevel | null;
  until: string | null;
  grantedBy: string | null;
  /** A share's id, when the reader may end it. */
  shareId: string | null;
  left?: WorkLeft[];
}

export interface MatterAccess {
  access: "open" | "team" | "walled";
  canDecide: boolean;
  shares: Share[];
  requests: AccessRequest[];
  /** Firm members who could be given a share: not on the team, not already sharing it. */
  candidates: { id: string; name: string }[];
  /** Who works on it, to give somebody else's tasks to. */
  team: { id: string; name: string }[];
}

const NAME = (alias: string) => `coalesce(nullif(${alias}.display_name, ''), ${alias}.email, 'A former member')`;
const LIVE = "g.revoked_at is null and (g.ends_at is null or g.ends_at > now())";

const SHARE_SELECT = `
  select g.id, g.grantee_id as "granteeId", ${NAME("gp")} as grantee,
         g.matter_id as "matterId", case when m.id is null then null else coalesce(m.number || ' · ', '') || m.name end as "matterLabel",
         g.client_id as "clientId", c.name as "clientName", g.level,
         g.ends_at as "endsAt", ${NAME("bp")} as "grantedBy", g.created_at as "createdAt"
  from public.access_grants g
  left join public.profiles gp on gp.id = g.grantee_id
  left join public.profiles bp on bp.id = g.granted_by
  left join public.matters m on m.id = g.matter_id
  left join public.clients c on c.id = g.client_id`;

/** `level`: whether the database keeps what a request is for yet. */
const requestSelect = (level: boolean) => `
  select r.id, r.requester_id as "requesterId", ${NAME("rp")} as requester,
         case when m.id is null then null else coalesce(m.number || ' · ', '') || m.name end as "matterLabel",
         r.source, r.note, r.status, r.outcome, r.created_at as "createdAt", r.decided_at as "decidedAt",
         ${level ? "r.to_work" : "false"} as "toWork", coalesce(m.access = 'walled', false) as walled,
         (select g.ends_at from public.access_grants g where g.matter_id = r.matter_id and g.grantee_id = r.requester_id and ${LIVE}) as "sharedUntil"
  from public.access_requests r
  left join public.profiles rp on rp.id = r.requester_id
  left join public.matters m on m.id = r.matter_id`;

/** Each of these shares with what's still theirs to do, for the ones that let somebody only view. */
async function withWorkLeft(q: Queryable, shares: Share[]): Promise<Share[]> {
  const viewed = shares.filter((s) => s.level === "viewer").map((s) => s.id);
  // Asked only when there's one: the function comes with the level.
  if (!viewed.length) return shares;
  const left = await rows<WorkLeft & { share: string }>(
    q,
    `select s.id as share, w.kind, w.id, w.title, w.due_on::text as "dueOn"
     from unnest($1::uuid[]) as s(id) cross join lateral public.work_left_with_viewer(s.id) w`,
    [viewed],
  );
  return shares.map((s) => ({ ...s, left: left.filter((w) => w.share === s.id).map(({ kind, id, title, dueOn }) => ({ kind, id, title, dueOn })) }));
}

/** A matter's shares, its waiting requests and who could be given one, as the member may see them. */
export async function matterAccessOn(q: Queryable, matterId: string, firmId: string): Promise<MatterAccess | null> {
  if (!isUuid(matterId)) return null;
  const matter = await row<{ access: MatterAccess["access"]; decide: boolean }>(
    q,
    "select m.access, private.can_decide_access(m.id) as decide from public.matters m where m.id = $1",
    [matterId],
  );
  if (!matter) return null;
  const requested = requestSelect(await hasShareLevel(q));
  const [shares, requests, people] = await Promise.all([
    rows<Share>(q, `${SHARE_SELECT} where g.matter_id = $1 and ${LIVE} order by g.created_at`, [matterId]).then((s) => withWorkLeft(q, s)),
    matter.decide
      ? rows<AccessRequest>(q, `${requested} where r.matter_id = $1 and r.status = 'pending' order by r.created_at`, [matterId])
      : Promise.resolve([]),
    matter.decide && matter.access === "team"
      ? rows<{ id: string; name: string; team: boolean; me: boolean }>(
          q,
          `select f.user_id as id, f.name, exists (select 1 from public.matter_team t where t.matter_id = $1 and t.user_id = f.user_id) as team,
                  f.user_id = (select auth.uid()) as me
           from public.firm_team($2) f
           where not f.invited
           order by f.name`,
          [matterId, firmId],
        )
      : Promise.resolve([]),
  ]);
  const sharing = new Set(shares.map((s) => s.granteeId));
  const named = ({ id, name }: { id: string; name: string }) => ({ id, name });
  return {
    access: matter.access,
    canDecide: matter.decide,
    shares,
    requests,
    candidates: people.filter((p) => !p.team && !sharing.has(p.id)).map(named),
    team: people.filter((p) => p.team || p.me).map(named),
  };
}

export interface AccessPage {
  forYou: AccessRequest[];
  mine: AccessRequest[];
  myShares: Share[];
  /** The owner's and admins' view: every grant they can see, and the clients they can share. */
  review: {
    grants: Grant[];
    clients: { id: string; name: string }[];
    people: { id: string; name: string }[];
    last: { at: string; by: string; count: number } | null;
  } | null;
}

export async function accessPageOn(q: Queryable, viewer: { id: string; firmId: string; admin: boolean }): Promise<AccessPage> {
  const requested = requestSelect(await hasShareLevel(q));
  const [forYou, mine, myShares] = await Promise.all([
    rows<AccessRequest>(q, `${requested} where r.status = 'pending' and r.requester_id <> $1 order by r.created_at`, [viewer.id]),
    rows<AccessRequest>(q, `${requested} where r.requester_id = $1 order by r.created_at desc limit 50`, [viewer.id]),
    rows<Share>(q, `${SHARE_SELECT} where g.grantee_id = $1 and ${LIVE} order by g.created_at`, [viewer.id]),
  ]);
  if (!viewer.admin) return { forYou, mine, myShares, review: null };

  const [team, shares, covers, clients, people, last] = await Promise.all([
    rows<{ userId: string; person: string; matterId: string; label: string; role: "lead" | "member"; addedBy: string | null }>(
      q,
      `select t.user_id as "userId", ${NAME("p")} as person, m.id as "matterId", coalesce(m.number || ' · ', '') || m.name as label,
              t.role::text as role, ${NAME("a")} as "addedBy"
       from public.matter_team t
       join public.matters m on m.id = t.matter_id and m.workspace_id = $1
       left join public.profiles p on p.id = t.user_id
       left join public.profiles a on a.id = t.added_by
       order by m.number nulls last, m.name, t.role, person`,
      [viewer.firmId],
    ),
    rows<Share>(q, `${SHARE_SELECT} where g.workspace_id = $1 and ${LIVE} order by g.created_at`, [viewer.firmId]).then((s) => withWorkLeft(q, s)),
    rows<{ id: string; personId: string; person: string; matterId: string; label: string; until: string; grantedBy: string }>(
      q,
      `select c.id || ':' || m.id as id, c.substitute_id as "personId", ${NAME("p")} as person, m.id as "matterId", coalesce(m.number || ' · ', '') || m.name as label,
              c.expires_at as until, ${NAME("g")} as "grantedBy"
       from public.covers c
       join public.cover_matters cm on cm.cover_id = c.id
       join public.matters m on m.id = cm.matter_id
       left join public.profiles p on p.id = c.substitute_id
       left join public.profiles g on g.id = c.granted_by
       where c.workspace_id = $1 and c.ended_at is null and now() < c.expires_at`,
      [viewer.firmId],
    ),
    rows<{ id: string; name: string }>(q, "select id, name from public.clients where workspace_id = $1 and deleted_at is null order by name", [
      viewer.firmId,
    ]),
    rows<{ id: string; name: string }>(q, "select user_id as id, name from public.firm_team($1) where not invited order by name", [viewer.firmId]),
    row<{ at: string; by: string; count: number }>(
      q,
      `select r.reviewed_at as at, ${NAME("p")} as by, r.grant_count as count
       from public.access_reviews r left join public.profiles p on p.id = r.reviewed_by
       where r.workspace_id = $1 order by r.reviewed_at desc limit 1`,
      [viewer.firmId],
    ),
  ]);
  const grants: Grant[] = [
    ...team.map((t) => ({
      key: `team:${t.matterId}:${t.userId}`,
      personId: t.userId,
      person: t.person,
      record: t.label,
      recordHref: `/matters/${t.matterId}`,
      how: t.role,
      level: null,
      until: null,
      grantedBy: t.addedBy,
      shareId: null,
    })),
    ...shares.map((s) => ({
      key: `share:${s.id}`,
      personId: s.granteeId,
      person: s.grantee,
      record: s.matterLabel ?? s.clientName ?? "",
      recordHref: s.matterId ? `/matters/${s.matterId}` : `/clients/${s.clientId}`,
      how: s.matterId ? ("share" as const) : ("client_share" as const),
      level: s.level,
      until: s.endsAt,
      grantedBy: s.grantedBy,
      shareId: s.id,
      left: s.left,
    })),
    ...covers.map((c) => ({
      key: `cover:${c.id}`,
      personId: c.personId,
      person: c.person,
      record: c.label,
      recordHref: `/matters/${c.matterId}`,
      how: "cover" as const,
      level: null,
      until: c.until,
      grantedBy: c.grantedBy,
      shareId: null,
    })),
  ].sort((a, b) => a.person.localeCompare(b.person) || a.record.localeCompare(b.record));
  return { forYou, mine, myShares, review: { grants, clients, people, last } };
}

// ───────────────────────────── writes ─────────────────────────────

export type AccessInput =
  | { op: "share_matter"; matter_id: string; grantee_id: string; until: string | null; level: ShareLevel }
  | { op: "share_client"; client_id: string; grantee_id: string; until: string | null; level: ShareLevel }
  | { op: "set_level"; grant_id: string; level: ShareLevel }
  | { op: "give_tasks"; grant_id: string; to: string; task_ids: string[] }
  | { op: "revoke"; grant_id: string }
  | { op: "request"; matter_id: string; note: string | null }
  | { op: "request_conflicts"; matter_id: string; note: string | null }
  | { op: "decide"; request_id: string; approve: boolean; until: string | null; level: ShareLevel }
  | { op: "withdraw"; request_id: string }
  | { op: "review"; firm_id: string };

export class AccessInvalid extends Error {}
const need = (v: unknown, what = "That isn't there."): string => {
  if (!isUuid(v)) throw new AccessInvalid(what);
  return v;
};
const note = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 500) : null);
/** A date from the form ("2027-03-31") ends at the end of that day in the firm's zone. */
export function untilOn(v: unknown, timeZone: string): string | null {
  if (v == null || v === "") return null;
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new AccessInvalid("Choose an end date.");
  return endOfDayIn(v, timeZone);
}

/** The instant a calendar day ends in a time zone, as ISO. */
export function endOfDayIn(day: string, timeZone: string): string {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  const guess = Date.UTC(y, m - 1, d, 23, 59, 59);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(guess));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asZone = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return new Date(guess - (asZone - guess)).toISOString();
}

/** The level as an argument of its own, and only to view: without it a share is to work on, as the function always had it. */
function toView(level: unknown): string {
  if (level === "viewer") return ", p_level => 'viewer'";
  // Left out by a tab opened before there was a choice.
  if (level === "member" || level === undefined) return "";
  throw new AccessInvalid("Choose whether they can view it or work on it.");
}

export async function accessWriteOn(q: Queryable, input: AccessInput, timeZone: string): Promise<unknown> {
  switch (input.op) {
    case "share_matter":
      return call(q, `public.share_matter($1, $2, $3::timestamptz${toView(input.level)})`, [
        need(input.matter_id),
        need(input.grantee_id, "Choose someone from the list."),
        untilOn(input.until, timeZone),
      ]);
    case "share_client":
      return call(q, `public.share_client($1, $2, $3::timestamptz${toView(input.level)})`, [
        need(input.client_id, "Choose a client from the list."),
        need(input.grantee_id, "Choose someone from the list."),
        untilOn(input.until, timeZone),
      ]);
    case "set_level": {
      const id = await call<string>(q, "public.set_share_level($1, $2)", [need(input.grant_id), input.level]);
      if (input.level !== "viewer") return { left: 0 };
      return row<{ left: number }>(q, "select count(*)::int as left from public.work_left_with_viewer($1)", [id]);
    }
    case "give_tasks": {
      const tasks = Array.isArray(input.task_ids) ? input.task_ids.filter((id) => isUuid(id)) : [];
      const given = await call(q, "public.give_work_left($1, $2, $3::uuid[])", [need(input.grant_id), need(input.to, "Choose someone from the list."), tasks]);
      if (!given) throw new AccessInvalid("Those tasks have changed. Look at the list again.");
      return { given: Number(given) };
    }
    case "revoke":
      return call(q, "public.revoke_access_grant($1)", [need(input.grant_id)]);
    case "request":
      return call(q, "public.request_matter_access($1, $2)", [need(input.matter_id), note(input.note)]);
    case "request_conflicts":
      return call(q, "public.request_access_from_conflicts($1, $2)", [need(input.matter_id), note(input.note)]);
    case "decide":
      return call(q, `public.decide_access_request($1, $2, $3::timestamptz${input.approve === true ? toView(input.level) : ""})`, [
        need(input.request_id),
        input.approve === true,
        input.approve === true ? untilOn(input.until, timeZone) : null,
      ]);
    case "withdraw":
      return call(q, "public.withdraw_access_request($1)", [need(input.request_id)]);
    case "review":
      return call(q, "public.record_access_review($1)", [need(input.firm_id)]);
    default:
      throw new AccessInvalid("No such step.");
  }
}

export type AccessRefusal = { error: "invalid" | "forbidden" | "conflict" | "failed"; message: string };

/** A refusal as the page words it: the database's own sentence where it wrote one for people. */
export function accessRefusal(err: unknown): AccessRefusal {
  if (err instanceof AccessInvalid) return { error: "invalid", message: err.message };
  const hint = (err as { hint?: unknown } | null)?.hint;
  const message = (err as Error | null)?.message ?? "";
  if (hint === "access_not_allowed") return { error: "forbidden", message };
  if (hint === "access_decided") return { error: "conflict", message };
  if (typeof hint === "string" && hint.startsWith("access_")) return { error: "invalid", message };
  // Given to somebody who can only view it: the database's own words.
  if (hint === "view_only_owner") return { error: "invalid", message };
  const code = pgCode(err);
  if (code === "22023" || code === "22P02" || code === "22007" || code === "22008" || code === "23514") return { error: "invalid", message };
  if (code === "42501") return { error: "forbidden", message: "You can't do that." };
  // The database hasn't had the change that brings the level yet.
  if (code === "42883") return { error: "failed", message: "This isn't ready yet. Try again in a few minutes." };
  return { error: "failed", message: "Something went wrong. Try again." };
}
