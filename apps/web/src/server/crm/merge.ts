import "server-only";
import type { CustomProperty } from "@spector/core";
import type { Queryable } from "@spector/db";
import { propertiesIn } from "@/server/crm/custom-properties";
import { firmMembers, type Member } from "@/server/crm/members";
import { Where } from "@/server/crm/query";
import { asViewer, call, row, rows, tryAsViewer } from "@/server/sql";
import type { FirmRole, Viewer } from "@/server/viewer";

/*
 * Duplicates and merge (Task 33), read as the signed-in person: the firm's suggested pairs (public.duplicate_pairs,
 * by import's keys, minus pairs marked as not duplicates), each record as the list and the merge sheet show it,
 * and what a merge would move. The merge itself is public.merge_records, called from merge-actions.
 */

export type MergeObject = "client" | "person";
export type DuplicateReason = "name" | "domain" | "email" | "phone";

/** One side of a suggested pair, as the list shows it. */
export interface DuplicateRecord {
  id: string;
  name: string;
  /** What tells it apart at a glance: a client's website or email, a person's job and client. */
  detail: string | null;
  createdAt: string;
}

/** A suggested pair: the older record first, as the one a merge keeps unless the person swaps them. */
export interface DuplicatePair {
  a: DuplicateRecord;
  b: DuplicateRecord;
  reasons: DuplicateReason[];
}

/** One side of a merge, with every value the sheet compares and what's on it. */
export interface MergeSide {
  id: string;
  name: string;
  detail: string | null;
  createdAt: string;
  lastActivityAt: string | null;
  /** Spector's own properties, by key, as stored. */
  values: Record<string, unknown>;
  /** The firm's own properties, by key, as stored. */
  custom: Record<string, unknown>;
  /** A person's client. */
  client: { id: string; name: string } | null;
  /** What a merge would move from it, as far as the person can see: a client's matters, history, calendar and billing, or a person's parties, activities and tasks. */
  counts: Record<string, number>;
}

/** Why two records stay apart: part of the other is on a matter the person can't open, or a wall is between them, one they can't see ("apart") or one they can. */
export type MergeStop = "restricted" | "apart" | "walled";

/** What a merge changes for people, with one of the two kept, as far as the person merging can tell. */
export interface MergeEffect {
  /** Why it's refused; or "team": people who can open only one of the two, because of a matter's team, would see both. */
  opens: MergeStop | "team" | null;
  /** How many people the kept client is shared with would open matters they can't now. */
  shared: number;
  /** Who can open one of the two now and couldn't open what they become, and how many open tasks, promises, deadlines and events of theirs go with it: the most first. */
  closes: { name: string; work: number }[];
  /** Of the people let into the client portal for either: who will see what the firm shared with the other, and who won't see either there any more. */
  portal: { sees: string[]; loses: string[] };
}

/** Asked before anything changes (public.merge_effects). */
export interface MergeEffects {
  /** With the first side kept, then with the second. */
  kept: [MergeEffect, MergeEffect];
}

export interface MergePreview {
  object: MergeObject;
  /** In the order asked for: the kept record first. */
  sides: [MergeSide, MergeSide];
  /** The firm's properties of this kind, archived ones too (a value of one can't be picked). */
  defs: CustomProperty[];
  /** The firm's members, for the names of attorneys and person properties. */
  members: Member[];
  /** Whether the person may merge: the firm's owners, admins and attorneys. */
  canMerge: boolean;
  /** Null to someone who can't merge, and on a database that can't say yet (a release is live before its migration). */
  effects: MergeEffects | null;
}

/** Who merges: whoever may create clients, as with import. */
export const mergesRecords = (role: FirmRole) => role === "owner" || role === "admin" || role === "attorney";

/** The most pairs the list shows at once. */
export const PAIR_LIMIT = 200;

const CLIENT_COLUMNS = [
  "name",
  "status",
  "responsible_id",
  "originating_id",
  "practice_area",
  "client_since",
  "email",
  "phone",
  "domain",
  "source",
  "industry",
  "address",
  "ai_consent",
] as const;
const PERSON_COLUMNS = ["first_name", "last_name", "email", "phone", "title", "company", "client_roles"] as const;

const personName = (first: string | null, last: string | null, email: string | null) => [first, last].filter(Boolean).join(" ") || email || "Unnamed";
const joined = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(" · ") || null;

interface ClientRow {
  id: string;
  name: string;
  domain: string | null;
  email: string | null;
  created_at: string;
}
interface PersonRow {
  id: string;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  title: string | null;
  client_name: string | null;
  created_at: string;
}

async function describe(q: Queryable, object: MergeObject, ids: string[]): Promise<Map<string, DuplicateRecord>> {
  if (!ids.length) return new Map();
  if (object === "client") {
    const data = await rows<ClientRow>(q, "select id, name, domain, email, created_at from public.clients where id = any($1::uuid[])", [ids]);
    return new Map(data.map((c) => [c.id, { id: c.id, name: c.name, detail: c.domain ?? c.email, createdAt: c.created_at }]));
  }
  const data = await rows<PersonRow>(
    q,
    `select p.id, p.first_name, p.last_name, p.email, p.title, c.name as client_name, p.created_at
     from public.people p left join public.clients c on c.id = p.client_id and c.deleted_at is null
     where p.id = any($1::uuid[])`,
    [ids],
  );
  return new Map(
    data.map((p) => [
      p.id,
      { id: p.id, name: personName(p.first_name, p.last_name, p.email), detail: joined(p.title, p.client_name) ?? p.email, createdAt: p.created_at },
    ]),
  );
}

/** The firm's suggested duplicates of a kind, as the person can see them. */
export async function duplicatePairs(object: MergeObject): Promise<DuplicatePair[]> {
  return asViewer(async (q, viewer) => {
    const found = await rows<{ record_a: string; record_b: string; reasons: DuplicateReason[] }>(
      q,
      "select record_a, record_b, reasons from public.duplicate_pairs($1, $2, $3)",
      [object, viewer.firm.id, PAIR_LIMIT],
    );
    const records = await describe(q, object, [...new Set(found.flatMap((p) => [p.record_a, p.record_b]))]);
    return found.flatMap((p) => {
      const x = records.get(p.record_a);
      const y = records.get(p.record_b);
      if (!x || !y) return [];
      const [a, b] = x.createdAt <= y.createdAt ? [x, y] : [y, x];
      return [{ a, b, reasons: p.reasons }];
    });
  });
}

async function side(q: Queryable, object: MergeObject, id: string, firm: string): Promise<MergeSide | null> {
  if (object === "client") {
    const c = await row<Record<string, unknown> & { id: string; name: string; properties: Record<string, unknown>; created_at: string; last_activity_at: string | null }>(
      q,
      `select id, ${CLIENT_COLUMNS.join(", ")}, properties, created_at, last_activity_at from public.clients
       where id = $1 and workspace_id = $2 and deleted_at is null`,
      [id, firm],
    );
    if (!c) return null;
    const counts = await row<Record<string, number>>(
      q,
      `select
         (select count(*) from public.matters m where m.client_id = $1)::int as matters,
         (select count(*) from public.people p where p.client_id = $1 and p.deleted_at is null)::int as people,
         (select count(*) from public.activities a where a.client_id = $1 and a.deleted_at is null)::int as activities,
         -- One made from a calendar event is counted as that event.
         (select count(*) from public.meeting_sessions s where s.client_id = $1 and s.event_id is null)::int as meetings,
         (select count(*) from public.events e where e.client_id = $1 and e.deleted_at is null and e.series_id is null)::int as events,
         (select count(*) from public.tasks t where t.client_id = $1 and t.deleted_at is null)::int as tasks,
         (select count(*) from public.documents d where d.client_id = $1 and d.deleted_at is null)::int as documents,
         (select count(*) from public.mail_threads th where th.client_id = $1)::int as emails,
         (select count(*) from public.agreements ag where ag.client_id = $1 and ag.deleted_at is null)::int as agreements,
         (select count(*) from public.intake_inquiries iq where iq.client_id = $1)::int as inquiries,
         (select count(*) from public.client_updates cu where cu.client_id = $1 and cu.deleted_at is null)::int as updates,
         (select count(*) from public.client_promises cp where cp.client_id = $1 and cp.deleted_at is null)::int as promises,
         (select count(*) from public.invoices i where i.client_id = $1)::int as invoices,
         (select count(*) from public.time_entries te where te.client_id = $1)::int as time,
         (select count(*) from public.expenses x where x.client_id = $1)::int as expenses,
         (select count(*) from public.billing_rates br where br.client_id = $1)::int as rates`,
      [id],
    );
    return {
      id: c.id,
      name: c.name,
      detail: (c.domain as string | null) ?? (c.email as string | null),
      createdAt: c.created_at,
      lastActivityAt: c.last_activity_at,
      values: Object.fromEntries(CLIENT_COLUMNS.map((k) => [k, c[k] ?? null])),
      custom: c.properties ?? {},
      client: null,
      counts: counts ?? {},
    };
  }
  const p = await row<
    Record<string, unknown> & {
      id: string;
      first_name: string | null;
      last_name: string | null;
      email: string | null;
      title: string | null;
      properties: Record<string, unknown>;
      client_id: string | null;
      client_name: string | null;
      created_at: string;
      last_activity_at: string | null;
    }
  >(
    q,
    `select p.id, ${PERSON_COLUMNS.map((k) => `p.${k}`).join(", ")}, p.properties, p.client_id, c.name as client_name, p.created_at, p.last_activity_at
     from public.people p left join public.clients c on c.id = p.client_id
     where p.id = $1 and p.workspace_id = $2 and p.deleted_at is null`,
    [id, firm],
  );
  if (!p) return null;
  const counts = await row<Record<string, number>>(
    q,
    `select
       (select count(*) from public.matter_parties mp where mp.person_id = $1 and mp.removed_at is null)::int as parties,
       (select count(*) from public.activities a where a.person_id = $1 and a.deleted_at is null)::int as activities,
       (select count(*) from public.tasks t where t.person_id = $1 and t.deleted_at is null)::int as tasks`,
    [id],
  );
  return {
    id: p.id,
    name: personName(p.first_name, p.last_name, p.email),
    detail: joined(p.title, p.client_name) ?? p.email,
    createdAt: p.created_at,
    lastActivityAt: p.last_activity_at,
    values: Object.fromEntries(PERSON_COLUMNS.map((k) => [k, p[k] ?? null])),
    custom: p.properties ?? {},
    client: p.client_id && p.client_name ? { id: p.client_id, name: p.client_name } : null,
    counts: counts ?? {},
  };
}

async function mergeEffects(object: MergeObject, keep: string, other: string): Promise<MergeEffects | null> {
  const { data, error } = await tryAsViewer((q) => call<MergeEffects | null>(q, "public.merge_effects($1, $2, $3)", [object, keep, other]));
  if (error && error.code !== "42883") throw new Error(`Couldn't read what a merge would open: ${error.message}`);
  return data;
}

/** Both records of a merge, side by side, or null when either is gone, deleted or not the person's to see. */
export async function mergePreview(object: MergeObject, keep: string, other: string): Promise<MergePreview | null> {
  if (keep === other) return null;
  const [read, members, effects] = await Promise.all([
    asViewer(async (q, viewer: Viewer) => {
      const kept = await side(q, object, keep, viewer.firm.id);
      const gone = kept ? await side(q, object, other, viewer.firm.id) : null;
      if (!kept || !gone) return null;
      return { sides: [kept, gone] as [MergeSide, MergeSide], defs: await propertiesIn(q, viewer, object), canMerge: mergesRecords(viewer.role) };
    }),
    firmMembers(),
    mergeEffects(object, keep, other),
  ]);
  return read ? { object, ...read, members, effects } : null;
}

/** Up to 8 live records of a kind to merge with, by name, leaving out the record itself. */
export async function mergeCandidates(object: MergeObject, query: string, exclude: string): Promise<DuplicateRecord[]> {
  return asViewer(async (q, viewer) => {
    const where = new Where();
    where.and(`workspace_id = ${where.p(viewer.firm.id)}`).and(`id <> ${where.p(exclude)}`);
    if (object === "person") where.and("record = 'person'");
    const searching = where.params.length;
    where.search(String(query).slice(0, 200), { matterNumbers: false });
    const order = where.params.length > searching ? "sort_name, id" : "last_activity_at desc nulls last, id";
    const from = object === "client" ? "public.client_index" : "public.person_index";
    const found = await rows<{ id: string }>(q, `select id from ${from} ${where} order by ${order} limit 8`, where.params);
    const records = await describe(
      q,
      object,
      found.map((r) => r.id),
    );
    return found.flatMap((r) => records.get(r.id) ?? []);
  });
}
