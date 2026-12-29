import type { SpectorDb } from "../types";
import { isUuid } from "./clients";
import { isViewOnly, isViewOnlyOwner, pgCode, pgMessage, type Actor } from "./errors";

/**
 * The discovery register (O: firm operations, slice 4): a matter's discovery, received and served, item by item.
 *
 * Everything runs as the member under row-level security (`can_read_matter`), so a walled matter, a missing one and
 * anything on either answer the same (`[]` or `"not_allowed"`). The database stamps who did what and when, numbers
 * response versions, and works out each item's state (`discovery_item_status`); this module only reads and writes.
 */

export const DISCOVERY_DIRECTIONS = ["received", "served"] as const;
export type DiscoveryDirection = (typeof DISCOVERY_DIRECTIONS)[number];
export const DISCOVERY_KINDS = ["interrogatories", "production", "admissions", "other"] as const;
export type DiscoveryKind = (typeof DISCOVERY_KINDS)[number];
export const DISCOVERY_STATES = ["requested", "partly_answered", "answered", "supplemented", "reviewed", "disputed"] as const;
export type DiscoveryState = (typeof DISCOVERY_STATES)[number];
export const OBJECTION_OUTCOMES = ["withdrawn", "stands", "resolved"] as const;
export type ObjectionOutcome = (typeof OBJECTION_OUTCOMES)[number];
export const DISCOVERY_FILTERS = ["all", "late", "incomplete", "disputed"] as const;
export type DiscoveryFilter = (typeof DISCOVERY_FILTERS)[number];

/** The database's limits. */
export const DISCOVERY_LIMITS = { title: 200, party: 200, item: 20000, response: 50000, ground: 2000, note: 2000, reason: 1000, bates: 100 } as const;

export interface DiscoveryResponseVersion {
  id: string;
  version: number;
  body: string;
  /** YYYY-MM-DD. */
  servedOn: string | null;
  recordedByName: string;
  recordedAt: string;
}

export interface DiscoveryObjection {
  id: string;
  ground: string;
  substantive: boolean;
  raisedByName: string;
  raisedAt: string;
  outcome: ObjectionOutcome | null;
  outcomeNote: string | null;
  resolvedByName: string | null;
  resolvedAt: string | null;
  resolvedAgainstVersion: number | null;
}

export interface DiscoveryReview {
  id: string;
  version: number;
  note: string | null;
  reviewedByName: string;
  reviewedAt: string;
}

export interface DiscoveryExtension {
  id: string;
  itemId: string | null;
  dueOn: string;
  priorDueOn: string | null;
  reason: string;
  recordedByName: string;
  recordedAt: string;
}

export interface DiscoveryProduction {
  id: string;
  fileId: string;
  fileName: string;
  bates: string | null;
  linkedByName: string;
  linkedAt: string;
  unlinkedAt: string | null;
}

export interface DiscoveryItem {
  id: string;
  setId: string;
  parentId: string | null;
  number: number;
  subpart: string | null;
  /** "3" or "3(a)". */
  label: string;
  body: string;
  assignedToId: string | null;
  assignedToName: string | null;
  /** The deadline it has now (its latest extension, else its own, else its request's or set's). */
  dueOn: string | null;
  state: DiscoveryState;
  answered: boolean;
  late: boolean;
  subpartCount: number;
  subpartsAnswered: number;
  responses: DiscoveryResponseVersion[];
  objections: DiscoveryObjection[];
  reviews: DiscoveryReview[];
  extensions: DiscoveryExtension[];
  productions: DiscoveryProduction[];
  subparts: DiscoveryItem[];
}

export interface DiscoverySet {
  id: string;
  matterId: string;
  direction: DiscoveryDirection;
  kind: DiscoveryKind;
  title: string;
  otherParty: string | null;
  servedOn: string | null;
  responseDueOn: string | null;
  createdByName: string;
  createdAt: string;
  /** Extensions of the whole set. */
  extensions: DiscoveryExtension[];
  /** Requests in number order, each with its subparts. */
  items: DiscoveryItem[];
}

/**
 * What a write came to. `conflict` carries why: a number already used, a request answered through its subparts (or
 * already answered whole), an objection already resolved, a record removed or already linked, an assignee who can't
 * open the matter, or a deleted matter.
 */
export type DiscoveryWrite =
  | { outcome: "ok"; id: string }
  | { outcome: "invalid" }
  | { outcome: "not_allowed" }
  | { outcome: "attorney_only" }
  | { outcome: "conflict"; reason: DiscoveryConflict };
export type DiscoveryConflict =
  | "duplicate"
  | "has_subparts"
  | "answered_whole"
  | "already_resolved"
  | "already_unlinked"
  | "record_removed"
  | "cannot_open"
  | "matter_deleted"
  | "other";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const SUBPART = /^[a-z]{1,3}$/;
const iso = (v: Date | string): string => (v instanceof Date ? v : new Date(v)).toISOString();
const isoOrNull = (v: Date | string | null): string | null => (v === null ? null : iso(v));
const text = (v: string | undefined | null, max: number): string | null | false => {
  if (v === undefined || v === null) return null;
  const t = v.trim();
  if (!t) return null;
  return t.length > max ? false : t;
};
const required = (v: string | undefined, max: number): string | false => {
  const t = text(v, max);
  return typeof t === "string" ? t : false;
};
const dayOrNull = (v: string | null | undefined): string | null | false => (v === null || v === undefined || v === "" ? null : DAY.test(v) ? v : false);

/** Maps a refused write to its outcome; rethrows anything else. */
function refusal(err: unknown): DiscoveryWrite {
  // They can only look at this matter, or gave work on it to somebody who can: the database's own words say which.
  if (isViewOnly(err) || isViewOnlyOwner(err)) throw err;
  const code = pgCode(err);
  const message = pgMessage(err);
  if (code === "42501" && /an attorney/.test(message)) return { outcome: "attorney_only" };
  if (code === "42501" || code === "23503" || /row-level security/.test(message)) return { outcome: "not_allowed" };
  if (code === "23505") return { outcome: "conflict", reason: "duplicate" };
  if (code === "23514") {
    const reason: DiscoveryConflict = /through its subparts/.test(message)
      ? "has_subparts"
      : /answered as a whole/.test(message)
        ? "answered_whole"
        : /already resolved/.test(message)
          ? "already_resolved"
          : /already unlinked/.test(message)
            ? "already_unlinked"
            : /was removed/.test(message)
              ? "record_removed"
              : /can open the matter/.test(message)
                ? "cannot_open"
                : /deleted matter/.test(message)
                  ? "matter_deleted"
                  : "other";
    return { outcome: "conflict", reason };
  }
  throw err;
}

async function write(db: SpectorDb, m: Actor, sql: string, params: unknown[]): Promise<DiscoveryWrite> {
  try {
    const r = await db.asMember(m.userId, (q) => q.query<{ id: string }>(sql, params));
    return r.rows[0] ? { outcome: "ok", id: r.rows[0].id } : { outcome: "not_allowed" };
  } catch (err) {
    return refusal(err);
  }
}

// ───────────────────────────── reads ─────────────────────────────

type Raw<T, K extends keyof T> = Omit<T, K> & { [P in K]: Date | string | null };

/** The matter's discovery register: sets newest first, each with its requests and their subparts. Empty when walled. */
export async function listDiscovery(db: SpectorDb, m: Actor, matterId: string): Promise<DiscoverySet[]> {
  if (!isUuid(matterId)) return [];
  return db.asMember(m.userId, async (q) => {
    const params = [matterId, m.firmId];
    const who = (col: string) => `coalesce((select p.display_name from public.profiles p where p.id = ${col}), '')`;
    const sets = await q.query<Raw<Omit<DiscoverySet, "extensions" | "items">, "createdAt">>(
      `select s.id::text as id, s.matter_id::text as "matterId", s.direction, s.kind, s.title, s.other_party as "otherParty",
              s.served_on::text as "servedOn", s.response_due_on::text as "responseDueOn", ${who("s.created_by")} as "createdByName",
              s.created_at as "createdAt"
       from public.discovery_sets s where s.matter_id = $1 and s.workspace_id = $2 order by s.created_at desc, s.id`,
      params,
    );
    if (sets.rows.length === 0) return [];
    const items = await q.query<
      Raw<
        Omit<DiscoveryItem, "label" | "responses" | "objections" | "reviews" | "extensions" | "productions" | "subparts">,
        never
      >
    >(
      `select i.id::text as id, i.set_id::text as "setId", i.parent_id::text as "parentId", i.number, i.subpart, i.body,
              i.assigned_to::text as "assignedToId",
              (select p.display_name from public.profiles p where p.id = i.assigned_to) as "assignedToName",
              st.due_on::text as "dueOn", st.state, st.answered, st.late, st.subparts as "subpartCount",
              st.subparts_answered as "subpartsAnswered"
       from public.discovery_items i
       join public.discovery_item_status st on st.item_id = i.id
       where i.matter_id = $1 and i.workspace_id = $2
       order by i.number, i.subpart nulls first`,
      params,
    );
    const responses = await q.query<Raw<DiscoveryResponseVersion, "recordedAt"> & { itemId: string }>(
      `select r.id::text as id, r.item_id::text as "itemId", r.version, r.body, r.served_on::text as "servedOn",
              ${who("r.recorded_by")} as "recordedByName", r.recorded_at as "recordedAt"
       from public.discovery_response_versions r where r.matter_id = $1 and r.workspace_id = $2 order by r.version`,
      params,
    );
    const objections = await q.query<Raw<DiscoveryObjection, "raisedAt" | "resolvedAt"> & { itemId: string }>(
      `select o.id::text as id, o.item_id::text as "itemId", o.ground, o.substantive, ${who("o.raised_by")} as "raisedByName",
              o.raised_at as "raisedAt", o.outcome, o.outcome_note as "outcomeNote",
              case when o.outcome is not null then ${who("o.resolved_by")} end as "resolvedByName", o.resolved_at as "resolvedAt",
              o.resolved_against_version as "resolvedAgainstVersion"
       from public.discovery_objections o where o.matter_id = $1 and o.workspace_id = $2 order by o.raised_at, o.id`,
      params,
    );
    const reviews = await q.query<Raw<DiscoveryReview, "reviewedAt"> & { itemId: string }>(
      `select v.id::text as id, v.item_id::text as "itemId", v.version, v.note, ${who("v.reviewed_by")} as "reviewedByName",
              v.reviewed_at as "reviewedAt"
       from public.discovery_reviews v where v.matter_id = $1 and v.workspace_id = $2 order by v.reviewed_at, v.id`,
      params,
    );
    const extensions = await q.query<Raw<DiscoveryExtension, "recordedAt"> & { setId: string }>(
      `select e.id::text as id, e.set_id::text as "setId", e.item_id::text as "itemId", e.due_on::text as "dueOn",
              e.prior_due_on::text as "priorDueOn", e.reason, ${who("e.recorded_by")} as "recordedByName", e.recorded_at as "recordedAt"
       from public.discovery_extensions e where e.matter_id = $1 and e.workspace_id = $2 order by e.recorded_at, e.id`,
      params,
    );
    // Only records the member can read come back (evidence_files' own row-level security), on this matter.
    const productions = await q.query<Raw<DiscoveryProduction, "linkedAt" | "unlinkedAt"> & { itemId: string }>(
      `select l.id::text as id, l.item_id::text as "itemId", l.evidence_file_id::text as "fileId", f.name as "fileName", l.bates,
              ${who("l.linked_by")} as "linkedByName", l.linked_at as "linkedAt", l.unlinked_at as "unlinkedAt"
       from public.discovery_production_links l
       join public.evidence_files f on f.id = l.evidence_file_id and f.matter_id = l.matter_id
       where l.matter_id = $1 and l.workspace_id = $2 order by l.linked_at, l.id`,
      params,
    );

    const group = <T extends { itemId: string | null }>(rows: T[]) => {
      const by = new Map<string, Omit<T, "itemId">[]>();
      for (const { itemId, ...rest } of rows) {
        if (!itemId) continue;
        by.set(itemId, [...(by.get(itemId) ?? []), rest]);
      }
      return by;
    };
    const resp = group(responses.rows.map((r) => ({ ...r, recordedAt: iso(r.recordedAt!) })));
    const objs = group(objections.rows.map((o) => ({ ...o, raisedAt: iso(o.raisedAt!), resolvedAt: isoOrNull(o.resolvedAt) })));
    const revs = group(reviews.rows.map((v) => ({ ...v, reviewedAt: iso(v.reviewedAt!) })));
    const exts = extensions.rows.map((e) => ({ ...e, recordedAt: iso(e.recordedAt!) }));
    const prods = group(productions.rows.map((l) => ({ ...l, linkedAt: iso(l.linkedAt!), unlinkedAt: isoOrNull(l.unlinkedAt) })));

    const all = items.rows.map(
      (i): DiscoveryItem => ({
        ...i,
        label: i.subpart ? `${i.number}(${i.subpart})` : String(i.number),
        responses: (resp.get(i.id) ?? []) as DiscoveryResponseVersion[],
        objections: (objs.get(i.id) ?? []) as DiscoveryObjection[],
        reviews: (revs.get(i.id) ?? []) as DiscoveryReview[],
        extensions: exts.filter((e) => e.itemId === i.id).map(({ setId: _s, ...e }) => e),
        productions: (prods.get(i.id) ?? []) as DiscoveryProduction[],
        subparts: [],
      }),
    );
    const byId = new Map(all.map((i) => [i.id, i]));
    for (const i of all) if (i.parentId) byId.get(i.parentId)?.subparts.push(i);
    return sets.rows.map((s) => ({
      ...s,
      createdAt: iso(s.createdAt!),
      extensions: exts.filter((e) => e.setId === s.id && e.itemId === null).map(({ setId: _s, ...e }) => e),
      items: all.filter((i) => i.setId === s.id && !i.parentId),
    }));
  });
}

// ───────────────────────────── writes ─────────────────────────────

export async function createDiscoverySet(
  db: SpectorDb,
  m: Actor,
  matterId: string,
  input: { direction: DiscoveryDirection; kind: DiscoveryKind; title: string; otherParty?: string | null; servedOn?: string | null; responseDueOn?: string | null },
): Promise<DiscoveryWrite> {
  const title = required(input.title, DISCOVERY_LIMITS.title);
  const party = text(input.otherParty, DISCOVERY_LIMITS.party);
  const served = dayOrNull(input.servedOn);
  const due = dayOrNull(input.responseDueOn);
  if (
    !DISCOVERY_DIRECTIONS.includes(input.direction) ||
    !DISCOVERY_KINDS.includes(input.kind) ||
    title === false ||
    party === false ||
    served === false ||
    due === false
  )
    return { outcome: "invalid" };
  if (!isUuid(matterId)) return { outcome: "not_allowed" };
  return write(
    db,
    m,
    `insert into public.discovery_sets (matter_id, direction, kind, title, other_party, served_on, response_due_on, created_by)
     select $1, $2, $3, $4, $5, $6, $7, $8 where exists (select 1 from public.matters where id = $1 and workspace_id = $9)
     returning id::text as id`,
    [matterId, input.direction, input.kind, title, party, served, due, m.userId, m.firmId],
  );
}

/**
 * Adds a request (with its number) or a subpart of one (`parentId`; its letter defaults to the next free one).
 */
export async function addDiscoveryItem(
  db: SpectorDb,
  m: Actor,
  setId: string,
  input: { number?: number; parentId?: string | null; subpart?: string | null; body: string; dueOn?: string | null; assignedTo?: string | null },
): Promise<DiscoveryWrite> {
  const body = required(input.body, DISCOVERY_LIMITS.item);
  const due = dayOrNull(input.dueOn);
  const parent = input.parentId ?? null;
  const subpart = input.subpart?.trim().toLowerCase() || null;
  const number = parent ? 1 : input.number;
  if (
    body === false ||
    due === false ||
    !Number.isInteger(number) ||
    number! < 1 ||
    number! > 9999 ||
    (subpart !== null && (!parent || !SUBPART.test(subpart))) ||
    (parent !== null && !isUuid(parent)) ||
    (input.assignedTo != null && !isUuid(input.assignedTo))
  )
    return { outcome: "invalid" };
  if (!isUuid(setId)) return { outcome: "not_allowed" };
  // The next letter after the subparts already there: a, b, ... z, aa.
  const letter = `coalesce($5, (select case when count(*) < 26 then chr(97 + count(*)::int) else 'a' || chr(97 + (count(*)::int - 26) % 26) end
                                from public.discovery_items c where c.parent_id = $4))`;
  return write(
    db,
    m,
    `insert into public.discovery_items (set_id, number, body, parent_id, subpart, due_on, assigned_to, created_by)
     select $1, $2, $3, $4, case when $4::uuid is null then null else ${letter} end, $6, $7, $8
     where exists (select 1 from public.discovery_sets where id = $1 and workspace_id = $9)
     returning id::text as id`,
    [setId, number, body, parent, subpart, due, input.assignedTo ?? null, m.userId, m.firmId],
  );
}

/** Records a response to an item with no subparts. A second one is a new version; the first stays. */
export async function recordDiscoveryResponse(
  db: SpectorDb,
  m: Actor,
  itemId: string,
  input: { body: string; servedOn?: string | null },
): Promise<DiscoveryWrite> {
  const body = required(input.body, DISCOVERY_LIMITS.response);
  const served = dayOrNull(input.servedOn);
  if (body === false || served === false) return { outcome: "invalid" };
  if (!isUuid(itemId)) return { outcome: "not_allowed" };
  return write(
    db,
    m,
    `insert into public.discovery_response_versions (item_id, body, served_on, version, recorded_by)
     select $1, $2, $3, 1, $4 where exists (select 1 from public.discovery_items where id = $1 and workspace_id = $5)
     returning id::text as id`,
    [itemId, body, served, m.userId, m.firmId],
  );
}

export async function raiseDiscoveryObjection(
  db: SpectorDb,
  m: Actor,
  itemId: string,
  input: { ground: string; substantive: boolean },
): Promise<DiscoveryWrite> {
  const ground = required(input.ground, DISCOVERY_LIMITS.ground);
  if (ground === false || typeof input.substantive !== "boolean") return { outcome: "invalid" };
  if (!isUuid(itemId)) return { outcome: "not_allowed" };
  return write(
    db,
    m,
    `insert into public.discovery_objections (item_id, ground, substantive, raised_by)
     select $1, $2, $3, $4 where exists (select 1 from public.discovery_items where id = $1 and workspace_id = $5)
     returning id::text as id`,
    [itemId, ground, input.substantive, m.userId, m.firmId],
  );
}

/** Resolves an objection once. A substantive one only by an attorney (`attorney_only`). */
export async function resolveDiscoveryObjection(
  db: SpectorDb,
  m: Actor,
  objectionId: string,
  input: { outcome: ObjectionOutcome; note?: string | null },
): Promise<DiscoveryWrite> {
  const note = text(input.note, DISCOVERY_LIMITS.note);
  if (!OBJECTION_OUTCOMES.includes(input.outcome) || note === false) return { outcome: "invalid" };
  if (!isUuid(objectionId)) return { outcome: "not_allowed" };
  return write(
    db,
    m,
    `update public.discovery_objections set outcome = $2, outcome_note = $3 where id = $1 and workspace_id = $4 returning id::text as id`,
    [objectionId, input.outcome, note, m.firmId],
  );
}

/** An attorney's review of one response version (`attorney_only` for anyone else). */
export async function reviewDiscoveryResponse(db: SpectorDb, m: Actor, responseId: string, input: { note?: string | null } = {}): Promise<DiscoveryWrite> {
  const note = text(input.note, DISCOVERY_LIMITS.note);
  if (note === false) return { outcome: "invalid" };
  if (!isUuid(responseId)) return { outcome: "not_allowed" };
  return write(
    db,
    m,
    `insert into public.discovery_reviews (response_id, note, item_id, version, reviewed_by)
     select r.id, $2, r.item_id, r.version, $3 from public.discovery_response_versions r where r.id = $1 and r.workspace_id = $4
     returning id::text as id`,
    [responseId, note, m.userId, m.firmId],
  );
}

/** A new deadline for a whole set (`itemId` null) or one item. The deadline it replaces is kept with it. */
export async function extendDiscovery(
  db: SpectorDb,
  m: Actor,
  setId: string,
  input: { itemId?: string | null; dueOn: string; reason: string },
): Promise<DiscoveryWrite> {
  const reason = required(input.reason, DISCOVERY_LIMITS.reason);
  const item = input.itemId ?? null;
  if (reason === false || !DAY.test(input.dueOn) || (item !== null && !isUuid(item))) return { outcome: "invalid" };
  if (!isUuid(setId)) return { outcome: "not_allowed" };
  return write(
    db,
    m,
    `insert into public.discovery_extensions (set_id, item_id, due_on, reason, recorded_by)
     select $1, $2, $3, $4, $5 where exists (select 1 from public.discovery_sets where id = $1 and workspace_id = $6)
     returning id::text as id`,
    [setId, item, input.dueOn, reason, m.userId, m.firmId],
  );
}

/** Assigns an item to someone who can open the matter, or to no one. */
export async function assignDiscoveryItem(db: SpectorDb, m: Actor, itemId: string, assignee: string | null): Promise<DiscoveryWrite> {
  if (assignee !== null && !isUuid(assignee)) return { outcome: "invalid" };
  if (!isUuid(itemId)) return { outcome: "not_allowed" };
  return write(db, m, `update public.discovery_items set assigned_to = $2 where id = $1 and workspace_id = $3 returning id::text as id`, [
    itemId,
    assignee,
    m.firmId,
  ]);
}

/** Corrects an item's wording. */
export async function editDiscoveryItem(db: SpectorDb, m: Actor, itemId: string, body: string): Promise<DiscoveryWrite> {
  const t = required(body, DISCOVERY_LIMITS.item);
  if (t === false) return { outcome: "invalid" };
  if (!isUuid(itemId)) return { outcome: "not_allowed" };
  return write(db, m, `update public.discovery_items set body = $2 where id = $1 and workspace_id = $3 returning id::text as id`, [itemId, t, m.firmId]);
}

/** Links a record from the matter's own records to an item as produced. The database checks the member may read it. */
export async function linkDiscoveryProduction(
  db: SpectorDb,
  m: Actor,
  itemId: string,
  input: { fileId: string; bates?: string | null },
): Promise<DiscoveryWrite> {
  const bates = text(input.bates, DISCOVERY_LIMITS.bates);
  if (bates === false) return { outcome: "invalid" };
  if (!isUuid(itemId) || !isUuid(input.fileId)) return { outcome: "not_allowed" };
  return write(
    db,
    m,
    `insert into public.discovery_production_links (item_id, evidence_file_id, bates, linked_by)
     select $1, $2, $3, $4 where exists (select 1 from public.discovery_items where id = $1 and workspace_id = $5)
     returning id::text as id`,
    [itemId, input.fileId, bates, m.userId, m.firmId],
  );
}

/** Unlinks a production; the link stays on the record, marked with who unlinked it and when. */
export async function unlinkDiscoveryProduction(db: SpectorDb, m: Actor, linkId: string): Promise<DiscoveryWrite> {
  if (!isUuid(linkId)) return { outcome: "not_allowed" };
  return write(
    db,
    m,
    `update public.discovery_production_links set unlinked_at = now() where id = $1 and workspace_id = $2 returning id::text as id`,
    [linkId, m.firmId],
  );
}
