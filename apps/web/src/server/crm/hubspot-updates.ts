import "server-only";
import {
  buildRows,
  chosenColumns,
  HUBSPOT_KINDS,
  hubspotFile,
  importFields,
  updatesFor,
  type HubspotChosen,
  type HubspotKind,
  type HubspotProperty,
  type HubspotRecord,
  type PropertyValue,
} from "@spector/core";
import type { Queryable } from "@spector/db";
import { HubspotError, readAccount, readChanged, readNew, readProperties, type HubspotDeps } from "@/lib/integrations/hubspot";
import { withHubspotOf } from "@/lib/integrations/hubspot-reader";
import { connectableTool } from "@/lib/integrations/settings";
import type { KeepUpToDate } from "@/lib/integrations/tools";
import { asServer, call, rows, tryAsMember } from "@/server/sql";
import type { Viewer } from "@/server/viewer";
import { hubspotDifferences } from "./hubspot-differences";
import { importRecords, KIND, STILL_HERE, type Row } from "./hubspot-import";
import { firmPeople, HUBSPOT_CHANGES_FILE, liveProperties } from "./imports";

/*
 * Keep up to date: what has changed in HubSpot since, brought to the clients and people it came in as. It runs as the member
 * who turned it on, with their own connection, so it can only touch what they can: after a page of theirs has been sent, so
 * nobody waits for it, and on a schedule while they're away. What it changes is an import like any other: in Import history,
 * with Undo.
 */

/** Who it runs as: read before the page is sent, as nobody is signed in after it. */
export interface UpdatesMember {
  userId: string;
  firmId: string;
  timeZone: string;
  /** They may import: the firm's owners, admins and attorneys. */
  imports: boolean;
}
export const updatesMember = (v: Pick<Viewer, "id" | "role"> & { firm: { id: string; timezone: string } }): UpdatesMember => ({
  userId: v.id,
  firmId: v.firm.id,
  timeZone: v.firm.timezone,
  imports: v.role === "owner" || v.role === "admin" || v.role === "attorney",
});

/** How long it leaves HubSpot alone by itself, and when they ask it to look now. */
const EVERY = "1 hour";
const AGAIN = "30 seconds";
/** How often the schedule tries one that has stopped: it carries on at once when they connect it again themselves. */
const STOPPED = "1 day";
/** The rows of one import. Many more than change in an hour, and well inside the time a statement has. */
const AT_ONCE = 2_000;

/** Leaves the transaction with nothing saved: someone is importing from this account, or it was turned off meanwhile. */
class Leave extends Error {
  readonly code = "SPLVE";
}

const MINE = "workspace_id = $1 and user_id = (select auth.uid()) and tool = 'hubspot'";

/** How it stands for a member; null when there's nothing to keep up to date, as they've brought nothing in. What differs is counted for the switch alone: it reads every record that came from HubSpot. */
export async function readUpdates(member: UpdatesMember, { differing = false } = {}): Promise<KeepUpToDate | null> {
  if (!connectableTool("hubspot", process.env) || !member.imports) return null;
  const read = await tryAsMember(member.userId, (q) => standing(q, member.firmId, differing));
  if (read.error) throw new Error(`Could not read what's kept up to date (${read.error.code ?? "no code"})`);
  return read.data;
}
async function standing(q: Queryable, firm: string, count = true): Promise<KeepUpToDate | null> {
  const [now] = await rows<Omit<KeepUpToDate, "waiting" | "differing"> & { waiting: Waiting }>(
    q,
    `select is_on as "on", stopped, checked_at as "checkedAt", changed, waiting from public.integration_updates where ${MINE}`,
    [firm],
  );
  if (!now) return null;
  const differing = count ? await hubspotDifferences(q, firm) : null;
  return {
    ...now,
    // Counted by the checks: with none running, what was new then says nothing of now.
    waiting: now.on && !now.stopped ? waitingText(now.waiting) : null,
    differing: differing?.rows.length ? { n: differing.rows.length, more: differing.limited } : null,
  };
}

/** For each kind, how many are new in HubSpot since they last brought some in; `more` when there are more than were counted. */
type Waiting = Partial<Record<HubspotKind, { n: number; more: boolean }>>;
const NOUN = { companies: ["company", "companies"], contacts: ["contact", "contacts"] } as const;

/** "2 companies and 5 contacts"; null when nothing is new. */
export function waitingText(waiting: Waiting): string | null {
  const said = HUBSPOT_KINDS.flatMap((kind) => {
    const { n, more } = waiting[kind] ?? { n: 0, more: false };
    return n ? [`${more ? "more than " : ""}${n.toLocaleString("en-US")} ${NOUN[kind][n === 1 ? 0 : 1]}`] : [];
  });
  return said.join(" and ") || null;
}

/** Turns it on or off. Whose it is comes back when a colleague keeps this account up to date already. */
export async function setUpdates(member: UpdatesMember, on: boolean): Promise<{ ok: true; now: KeepUpToDate | null } | { ok: false; keeper: string | null }> {
  if (!connectableTool("hubspot", process.env)) return { ok: false, keeper: null };
  const done = await tryAsMember(member.userId, async (q) => {
    if (!on) {
      await q.query(`update public.integration_updates set is_on = false, stopped = null where ${MINE}`, [member.firmId]);
      return { keeper: null, now: await standing(q, member.firmId) };
    }
    const [mine] = await rows<{ account: string }>(q, `select account from public.integration_updates where ${MINE}`, [member.firmId]);
    if (!mine) return { keeper: null, now: null };
    const holder = await call<string | null>(q, "public.start_integration_updates($1, 'hubspot', $2)", [member.firmId, mine.account]);
    if (holder) return { keeper: (await firmPeople(q, member.firmId)).find((p) => p.id === holder)?.name || "Someone in your firm", now: null };
    return { keeper: null, now: await standing(q, member.firmId) };
  });
  if (done.error) {
    console.error("[spector] Could not turn HubSpot's updates on or off", done.error.code ?? "error");
    return { ok: false, keeper: null };
  }
  return done.data.keeper ? { ok: false, keeper: done.data.keeper } : { ok: true, now: done.data.now };
}

/** What a look came to: how many clients and people it changed, or why it didn't look or couldn't. */
export type Looked = { changed: number } | "not_now" | "stopped" | "failed";

interface Claimed {
  account: string;
  chosen: Partial<Record<HubspotKind, HubspotChosen>>;
  since: Partial<Record<HubspotKind, string>>;
  at: string;
}
interface Theirs {
  kind: HubspotKind;
  chosen: HubspotChosen;
  properties: HubspotProperty[];
  records: HubspotRecord[];
  /** Those made there since they last brought some in. Null when it couldn't be asked. */
  made: { ids: string[]; more: boolean } | null;
}

/** Looks at what has changed in HubSpot, if it's on and hasn't lately, and brings it in. It never throws. */
export async function checkHubspot(member: UpdatesMember, asked = false): Promise<Looked> {
  if (!connectableTool("hubspot", process.env)) return "not_now";
  try {
    const { firmId, userId } = member;
    const claimed = await tryAsMember(userId, async (q): Promise<{ claim: Claimed; ids: Record<HubspotKind, string[]> } | null> => {
      if (!member.imports) {
        await q.query(`update public.integration_updates set is_on = false, stopped = 'not_allowed' where ${MINE} and is_on`, [firmId]);
        return null;
      }
      const [claim] = await rows<Claimed>(
        q,
        `update public.integration_updates set tried_at = now()
         where ${MINE} and is_on and (tried_at is null or tried_at < now() - $2::interval or ($3 and stopped is not null))
         returning account, chosen, since, tried_at as at`,
        // Stopped, it isn't left alone: they may have connected it again a moment after the look that found it so.
        [firmId, asked ? AGAIN : EVERY, asked],
      );
      if (!claim) return null;
      return { claim, ids: { companies: await linkedIds(q, firmId, claim, "companies"), contacts: await linkedIds(q, firmId, claim, "contacts") } };
    });
    if (claimed.error) return failed(claimed.error.code);
    if (!claimed.data) return "not_now";
    const { claim, ids } = claimed.data;

    const read = await withHubspotOf(member, async (deps) => {
      const account = await readAccount(deps);
      if (!account) return "unknown" as const;
      if (account.id !== claim.account) return "other_account" as const;
      const all: Theirs[] = [];
      for (const kind of HUBSPOT_KINDS) {
        const [chosen, since] = [claim.chosen[kind], claim.since[kind]];
        if (!chosen || !since) continue;
        const properties = ids[kind].length ? await readProperties(deps, kind) : [];
        const asks = [...new Set(chosenColumns(kind, chosen, properties).flatMap((c) => c.column.from))];
        all.push({ kind, chosen, properties, records: await readChanged(deps, kind, asks, ids[kind], new Date(since)), made: await madeSince(deps, kind, chosen) });
      }
      return all;
    });
    const why = read.ok ? (read.data === "other_account" ? read.data : null) : read.why === "expired" || read.why === "not_connected" ? read.why : null;
    if (why) {
      const said = await tryAsMember(userId, (q) => q.query(`update public.integration_updates set stopped = $3 where ${MINE} and account = $2 and is_on`, [firmId, claim.account, why]));
      return said.error ? failed(said.error.code) : "stopped";
    }
    // It didn't answer, or not in full. The next look goes back to the same moment, so nothing is missed.
    if (!read.ok || typeof read.data === "string") return "failed";
    const theirs = read.data;

    const saved = await tryAsMember(userId, (q) => save(q, member, claim, ids, theirs));
    if (!saved.error) return { changed: saved.data };
    return saved.error.code === "SPLVE" ? "not_now" : failed(saved.error.code);
  } catch (err) {
    return failed(err instanceof Error ? err.name : undefined);
  }
}

/** What a run of the schedule came to. `waiting` is how many it had no time for, which the next run takes first. */
export interface LookedForAll {
  checked: number;
  changed: number;
  stopped: number;
  failed: number;
  waiting: number;
}
/** Looks for each member who's due, longest left first, starting none after `until`. Two runs at once share them: a look is claimed. */
export async function checkHubspotForAll(until: number): Promise<LookedForAll> {
  const did: LookedForAll = { checked: 0, changed: 0, stopped: 0, failed: 0, waiting: 0 };
  if (!connectableTool("hubspot", process.env)) return did;
  const due = await asServer((q) =>
    rows<Parameters<typeof updatesMember>[0]>(
      q,
      `select m.user_id as id, m.role, json_build_object('id', w.id, 'timezone', w.timezone) as firm
       from public.integration_updates u
       join public.workspace_members m on m.workspace_id = u.workspace_id and m.user_id = u.user_id
       join public.workspaces w on w.id = u.workspace_id
       where u.tool = 'hubspot' and u.is_on
         and (u.tried_at is null or u.tried_at < now() - (case when u.stopped is null then $1 else $2 end)::interval)
       order by u.tried_at nulls first`,
      [EVERY, STOPPED],
    ),
  );
  for (const [i, member] of due.entries()) {
    if (Date.now() >= until) return { ...did, waiting: due.length - i };
    const looked = await checkHubspot(updatesMember(member));
    if (looked === "not_now") continue;
    if (typeof looked === "string") did[looked] += 1;
    else {
      did.checked += 1;
      did.changed += looked.changed;
    }
  }
  return did;
}

/** Only a count, so what's changed still comes in when HubSpot won't say. */
async function madeSince(deps: HubspotDeps, kind: HubspotKind, { stages, at }: HubspotChosen): Promise<Theirs["made"]> {
  if (!at) return null;
  try {
    return await readNew(deps, kind, Object.keys(stages), new Date(at));
  } catch (err) {
    if (err instanceof HubspotError && err.status === 401) throw err;
    console.error("[spector] Could not count what's new in HubSpot", err instanceof HubspotError ? err.message : "error");
    return null;
  }
}

/** The code alone: a message may hold a client's details. */
function failed(code: string | undefined): "failed" {
  console.error("[spector] Could not keep HubSpot up to date", code ?? "error");
  return "failed";
}

const live = (object: "client" | "person") => `join public.${object === "client" ? "clients" : "people"} r on r.id = l.${object}_id and r.deleted_at is null`;

async function linkedIds(q: Queryable, firm: string, claim: Claimed, kind: HubspotKind): Promise<string[]> {
  const chosen = claim.chosen[kind];
  if (!chosen) return [];
  const found = await rows<{ id: string }>(
    q,
    `select distinct l.outside_id as id from public.integration_links l
     where l.workspace_id = $1 and l.tool = 'hubspot' and l.account = $2 and l.kind = $3 and l.${chosen.object}_id is not null and ${STILL_HERE}`,
    [firm, claim.account, KIND[kind]],
  );
  return found.map((f) => f.id);
}

/**
 * Saves the changes, what HubSpot gave, and how far this looked, or none of them: a value saved without what HubSpot gave
 * would count as somebody's own from then on. Held against a colleague taking over while HubSpot was being read.
 */
async function save(q: Queryable, member: UpdatesMember, claim: Claimed, ids: Record<HubspotKind, string[]>, theirs: readonly Theirs[]): Promise<number> {
  const [lock] = await rows<{ ok: boolean }>(q, "select pg_try_advisory_xact_lock(private.integration_lock($1, 'hubspot', $2)) as ok", [member.firmId, claim.account]);
  if (!lock!.ok) throw new Leave();
  const on = await q.query<Pick<Claimed, "since" | "chosen">>(`select since, chosen from public.integration_updates where ${MINE} and account = $2 and is_on for update`, [member.firmId, claim.account]);
  if (!on.rows.length) throw new Leave();
  // An import saved since this began may have brought in records it didn't ask about, read before it: the next look starts
  // where this one did.
  const looked: HubspotKind[] = [];
  for (const { kind } of theirs) {
    const asked = new Set(ids[kind]);
    if (on.rows[0]!.since[kind] === claim.since[kind] && (await linkedIds(q, member.firmId, claim, kind)).every((id) => asked.has(id))) looked.push(kind);
  }
  let changed = 0;
  for (const kind of theirs) if (kind.records.length) changed += await saveKind(q, member, claim.account, kind);
  const waiting: Waiting = {};
  for (const { kind, chosen, made } of theirs) {
    // They've brought some in since this began: what's new is counted from there, by the next look.
    if (!made || on.rows[0]!.chosen[kind]?.at !== chosen.at) continue;
    const [here] = await rows<{ n: number }>(
      q,
      "select count(distinct outside_id)::int as n from public.integration_links where workspace_id = $1 and tool = 'hubspot' and account = $2 and kind = $3 and outside_id = any($4::text[])",
      [member.firmId, claim.account, KIND[kind], made.ids],
    );
    waiting[kind] = { n: made.ids.length - here!.n, more: made.more };
  }
  await q.query(
    `update public.integration_updates set checked_at = now(), changed = $3, stopped = null, waiting = waiting || $6::jsonb,
       since = since || coalesce((select jsonb_object_agg(k, $5::timestamptz - interval '5 minutes') from unnest($4::text[]) k), '{}'::jsonb)
     where ${MINE} and account = $2`,
    [member.firmId, claim.account, changed, looked, claim.at, JSON.stringify(waiting)],
  );
  return changed;
}

interface Linked {
  link: string;
  outside: string;
  seen: Record<string, unknown>;
  record: string;
  ours: Record<string, unknown> & { properties: Record<string, unknown> };
}

async function saveKind(q: Queryable, member: UpdatesMember, account: string, { kind, chosen, properties, records }: Theirs): Promise<number> {
  const { firmId } = member;
  const object = chosen.object;
  const [defs, members] = [await liveProperties(q, firmId, object), await firmPeople(q, firmId)];
  const reader = { properties: new Map(properties.map((p) => [p.name, p])), timeZone: member.timeZone, stages: chosen.stages };
  const file = hubspotFile(object, chosenColumns(kind, chosen, properties), records, reader, defs);
  const mapping = Object.fromEntries(Object.entries(file.mapping).filter((e): e is [string, string] => e[1] !== null));
  const read = new Map(buildRows({ headers: file.headers, rows: file.rows }, mapping, importFields(object, defs), members).map((row, i) => [file.ids[i]!, row]));

  // Held until this is saved, so a change someone makes meanwhile comes after it and isn't written over.
  const { rows: linked } = await q.query<{ j: Linked }>(
    `select jsonb_build_object('link', l.id, 'outside', l.outside_id, 'seen', l.seen, 'record', r.id, 'ours', to_jsonb(r)) as j
     from public.integration_links l ${live(object)}
     where l.workspace_id = $1 and l.tool = 'hubspot' and l.account = $2 and l.kind = $3 and l.outside_id = any($4::text[])
     order by r.id, l.created_at, l.id for no key update of r`,
    [firmId, account, KIND[kind], [...read.keys()]],
  );
  const viewed = object === "client" ? new Set((await rows<{ id: string }>(q, "select i as id from private.view_only_among('client', $1::uuid[]) i", [linked.map((l) => l.j.record)])).map((v) => v.id)) : null;

  // One client may be two of HubSpot's companies: each one's changes are held against what the one before it left.
  const changes = new Map<string, { set: Record<string, PropertyValue>; now: Record<string, unknown>; cells: string[]; links: { id: string; seen: Record<string, unknown> }[] }>();
  for (const { j: l } of linked) {
    const row = read.get(l.outside);
    if (!row || "refused" in row || viewed?.has(l.record)) continue;
    const known = changes.get(l.record);
    const at = known ?? {
      set: {},
      now: { ...l.ours, ...Object.fromEntries(Object.entries(l.ours.properties ?? {}).map(([k, v]) => [`properties.${k}`, v])) },
      cells: row.cells,
      links: [],
    };
    const { set, seen } = updatesFor({ theirs: row.values, seen: l.seen, ours: at.now });
    if (JSON.stringify(seen) === JSON.stringify(l.seen)) continue;
    if (Object.keys(set).length) at.cells = row.cells;
    Object.assign(at.set, set);
    Object.assign(at.now, set);
    at.links.push({ id: l.link, seen });
    if (!known) changes.set(l.record, at);
  }

  const all = [...changes].map(([record, c], i) => ({ ...c, record, n: i + 2 }));
  const toSave = all.filter((c) => Object.keys(c.set).length);
  const refused = new Set<number>();
  let updated = 0;
  for (let i = 0; i < toSave.length; i += AT_ONCE) {
    const some = toSave.slice(i, i + AT_ONCE).map((c): Row => ({ n: c.n, record: c.record, values: c.set, cells: c.cells }));
    const raw = await importRecords(q, firmId, { object, headers: file.headers }, HUBSPOT_CHANGES_FILE[kind], "update", mapping, some, false);
    updated += raw.counts.updated;
    for (const r of raw.rows) if (r.outcome === "refused") refused.add(r.n);
  }
  const seen = all.filter((c) => !refused.has(c.n)).flatMap((c) => c.links);
  if (seen.length) {
    await q.query("update public.integration_links l set seen = x.seen from jsonb_to_recordset($1::jsonb) as x (id uuid, seen jsonb) where l.id = x.id", [JSON.stringify(seen)]);
  }
  return updated;
}
