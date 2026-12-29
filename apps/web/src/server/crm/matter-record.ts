import "server-only";
import type { ClientStatus, ConflictsStatus, EngagementStatus, FeeTerms, RequirableProperty } from "@spector/core";
import type { MatterAccess } from "@spector/db";
import { cache } from "react";
import { asViewer, row as oneRow, rows } from "@/server/sql";
import { RESTORE_DAYS, type DeletedState, type MatterStatus, type TaskItem } from "./client-record";
import { toConflictHit, type ConflictHit, type ConflictRow, type PartyRole } from "./conflicts";
import type { OtherName } from "./other-names";
import { getPinned, getTimeline, lastActivityAt, UUID, type TimelineItem } from "./timeline";

/*
 * One matter's record, as HubSpot's deal record: its properties, where it stands in the firm's
 * pipelines, its conflict search, its parties and client, what's due and what has happened on it.
 * Read as the signed-in person, so the firm's walls apply.
 */

export type StageKind = "active" | "open" | "closed";

export interface Stage {
  id: string;
  name: string;
  /** Open and Closed are the intake pipeline's ends; every other stage is active. */
  kind: StageKind;
  /** Whole days a matter may sit here before it has stalled; null for a stage that never stalls. */
  stalledAfterDays: number | null;
  /** What a matter needs before it moves in. */
  required: RequirableProperty[];
}

export interface Pipeline {
  id: string;
  /** "Intake", or the practice area's name. */
  name: string;
  kind: "intake" | "work";
  stages: Stage[];
}

/** A name the matter's conflict search found, beside the name it searched for. */
export interface MatterConflictHit extends ConflictHit {
  /** The name searched: the client's, or a party's. Empty for a hit an earlier search found. */
  query: string;
  /**
   * Whose name that was: the client's, or a party's in its role. "earlier": a search from before the
   * firm kept which name found what, under a name the matter no longer has.
   */
  as: "client" | PartyRole | "earlier";
}

/** A party added after conflicts were cleared, as the conflicts reviewer is asked about it. */
export interface ConflictRecheck {
  id: string;
  status: "open" | "reopened" | "kept" | "superseded";
  role: PartyRole;
  createdAt: string;
  /** Null when the party is a person or client behind a wall this reader isn't on. */
  partyName: string | null;
  aliases: string[];
  /** The cleared parties (or the client) it shares a record, name or alias with; a name is null when it can't be shown. */
  matches: { as: "client" | "party"; basis: "same_record" | "name" | "alias"; name: string | null; role: PartyRole | null }[];
  askedBy: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
  reason: string | null;
  /** The clearing it's compared with. */
  clearance: { basis: "cleared" | "kept" | "before"; decidedAt: string; decidedBy: string | null; parties: number } | null;
}

export interface MatterDetail {
  id: string;
  number: string;
  name: string;
  status: MatterStatus;
  /** Who at the firm can open it. */
  access: MatterAccess;
  practiceArea: string | null;
  jurisdiction: string | null;
  feeTerms: FeeTerms | null;
  leadId: string | null;
  leadName: string | null;
  originatingId: string | null;
  originatingName: string | null;
  engagementStatus: EngagementStatus;
  conflictsStatus: ConflictsStatus;
  /** When the last conflict search ran; null before the first. */
  conflictsCheckedAt: string | null;
  /** What the last search found that this reader may read (the database's walls decide). */
  conflictsHits: MatterConflictHit[];
  /** How many more it found that this reader can't read: on a walled matter, or found only through a party behind a wall. */
  conflictsHidden: number;
  /** Whether this reader can see every name a full search asks about: only such a reader searches, or clears. */
  seesEveryParty: boolean;
  /** A name joined the matter's conflict search after the last one ran: clearing waits for the next. */
  conflictsStale: boolean;
  /** A party joined after conflicts were cleared: the conflicts reviewer decides whether to reopen. */
  conflictsOnHold: boolean;
  /** Who is asked about a party change on this matter. Everyone reading the matter may see who. */
  conflictsReviewers: string[];
  /** The party changes this reader was asked about; empty for everyone else. Open ones first. */
  conflictRechecks: ConflictRecheck[];
  intakeStageId: string;
  intakeEnteredAt: string;
  /** Its stage in its practice area's pipeline, while open. */
  workStageId: string | null;
  workEnteredAt: string | null;
  /** Calendar dates in the firm's zone: the day it entered Open, and the day it last closed. */
  openedOn: string | null;
  closedOn: string | null;
  createdAt: string;
  /** When something was last done on it: a note, call, meeting, email or finished task. */
  lastActivityAt: string | null;
  /** Set while a deleted matter can still be restored: the record is read-only until it is. */
  deleted: DeletedState | null;
}

export interface MatterParty {
  id: string;
  role: PartyRole;
  kind: "client" | "person" | "organization";
  /** The client's or person's record; null for an organization named only on this matter. */
  recordId: string | null;
  name: string;
  /** What they are beyond the role: a person's job and where, or a client's status. */
  detail: string | null;
  /** Other names they're known by, the conflict recheck compares too. */
  aliases: OtherName[];
}

export interface MatterRecord {
  matter: MatterDetail;
  client: { id: string; name: string; status: ClientStatus; phone: string | null; aiConsent: boolean | null };
  intake: Pipeline;
  /** The practice area's pipeline the matter is in while open; null in intake, once closed, or for an area with none. */
  work: Pipeline | null;
  parties: MatterParty[];
  /** The client's people and the people on the matter: who a call or meeting on it can be with. */
  people: { id: string; name: string; phone: string | null }[];
  /** Open tasks on it, soonest due first; those with no due date last. */
  upcoming: TaskItem[];
  timeline: TimelineItem[];
  timelineNext: string | null;
  pinned: TimelineItem | null;
  /** Whether the person reading follows it. */
  following: boolean;
  /** The practice areas with a pipeline, offered when the practice area is edited. */
  practiceAreas: string[];
}

const STATUS_WORD: Record<ClientStatus, string> = { lead: "Lead", client: "Client", former: "Former client" };

const fullName = (first: string, last: string | null) => (last ? `${first} ${last}` : first);

type StageRow = { id: string; name: string; position: number; kind: StageKind; stalled_after_days: number | null; required: string[] };

const toPipeline = (p: { id: string; name: string; kind: "intake" | "work"; pipeline_stages: StageRow[] }): Pipeline => ({
  id: p.id,
  name: p.name,
  kind: p.kind,
  stages: [...p.pipeline_stages]
    .sort((a, b) => a.position - b.position)
    .map((s) => ({ id: s.id, name: s.name, kind: s.kind, stalledAfterDays: s.stalled_after_days, required: s.required as RequirableProperty[] })),
});

const toHit = (row: ConflictRow & { query?: string | null; as?: string }): MatterConflictHit => ({
  ...toConflictHit(row),
  query: row.query ?? "",
  as: (row.as ?? "client") as MatterConflictHit["as"],
});

type RecheckRow = {
  id: string;
  status: ConflictRecheck["status"];
  role: PartyRole;
  created_at: string;
  party_name: string | null;
  aliases: string[];
  matches: ConflictRecheck["matches"];
  asked_by: string | null;
  decided_by: string | null;
  decided_at: string | null;
  reason: string | null;
  clearance: { basis: "cleared" | "kept" | "before"; decided_at: string; decided_by: string | null; parties: number } | null;
};

const toRecheck = (r: RecheckRow): ConflictRecheck => ({
  id: r.id,
  status: r.status,
  role: r.role,
  createdAt: r.created_at,
  partyName: r.party_name,
  aliases: r.aliases,
  matches: r.matches,
  askedBy: r.asked_by,
  decidedBy: r.decided_by,
  decidedAt: r.decided_at,
  reason: r.reason,
  clearance: r.clearance
    ? { basis: r.clearance.basis, decidedAt: r.clearance.decided_at, decidedBy: r.clearance.decided_by, parties: r.clearance.parties }
    : null,
});

/**
 * The matter's record, or null when there's no such matter for this reader: a malformed id, one
 * that never existed, another firm's (the database's walls decide), or one deleted more than 90 days
 * ago. A matter deleted since then is returned with `matter.deleted` set.
 */
export const getMatterRecord = cache(async (id: string): Promise<MatterRecord | null> => {
  if (!UUID.test(id)) return null;
  const target = { object: "matter", id } as const;
  type PartyRow = {
    id: string;
    role: PartyRole;
    organization: string | null;
    client_id: string | null;
    person_id: string | null;
    clients: { name: string; status: ClientStatus } | null;
    people: { first_name: string; last_name: string | null; title: string | null; company: string | null } | null;
    aliases: OtherName[];
  };
  const [read, firstPage, pinned, lastActivity] = await Promise.all([
    asViewer(async (q, viewer) => {
      const firm = viewer.firm.id;
      const row = await oneRow<{
        id: string;
        client_id: string;
        number: string;
        name: string;
        status: MatterStatus;
        access: MatterAccess;
        practice_area: string | null;
        jurisdiction: string | null;
        fee_terms: FeeTerms | null;
        lead_id: string | null;
        originating_id: string | null;
        engagement_status: EngagementStatus;
        conflicts_status: ConflictsStatus;
        conflicts_checked_at: string | null;
        conflicts_review: { hits: (ConflictRow & { query: string | null; as: string })[]; hidden: number; sees_every_party: boolean };
        conflicts_stale: boolean;
        conflicts_on_hold: boolean;
        conflicts_reviewers: string[];
        conflict_rechecks: RecheckRow[];
        intake_stage_id: string;
        intake_entered_at: string;
        work_stage_id: string | null;
        work_entered_at: string | null;
        opened_on: string | null;
        closed_on: string | null;
        created_at: string;
        deleted_at: string | null;
        deleted_by: string | null;
      }>(
        q,
        `select id, client_id, number, name, status, access::text as access, practice_area, jurisdiction, fee_terms, lead_id, originating_id, engagement_status,
                conflicts_status, conflicts_checked_at, public.matter_conflict_review(id) as conflicts_review, conflicts_stale,
                conflicts_on_hold, public.matter_conflicts_reviewers(id) as conflicts_reviewers, public.matter_conflict_rechecks(id) as conflict_rechecks, intake_stage_id, intake_entered_at, work_stage_id, work_entered_at,
                opened_on, closed_on, created_at, deleted_at, deleted_by
         from public.matters where workspace_id = $1 and id = $2`,
        [firm, id],
      );
      if (!row) return null;
      const pipelines = await rows<{ id: string; name: string; kind: "intake" | "work"; position: number; practice_area: string | null; pipeline_stages: StageRow[] }>(
        q,
        `select p.id, p.name, p.kind, p.position, p.practice_area,
                coalesce((select json_agg(json_build_object('id', s.id, 'name', s.name, 'position', s.position, 'kind', s.kind,
                                                           'stalled_after_days', s.stalled_after_days, 'required', s.required))
                          from public.pipeline_stages s where s.pipeline_id = p.id), '[]'::json) as pipeline_stages
         from public.pipelines p where p.workspace_id = $1 order by p.position`,
        [firm],
      );
      const parties = await rows<PartyRow>(
        q,
        `select mp.id, mp.role, mp.organization, mp.client_id, mp.person_id,
                case when c.id is null then null else json_build_object('name', c.name, 'status', c.status) end as clients,
                case when pe.id is null then null
                     else json_build_object('first_name', pe.first_name, 'last_name', pe.last_name, 'title', pe.title, 'company', pe.company) end as people,
                coalesce((select json_agg(json_build_object('id', a.id, 'alias', a.alias) order by a.created_at, a.id)
                          from public.name_aliases a
                          where a.person_id = mp.person_id or a.client_id = mp.client_id
                             -- An organization's names are the same in each role it's had on the matter (private.same_party).
                             or a.party_id = any (array(select o.id from public.matter_parties o
                                                        where o.matter_id = mp.matter_id and o.organization_folded = mp.organization_folded))), '[]'::json) as aliases
         from public.matter_parties mp
         left join public.clients c on c.id = mp.client_id
         left join public.people pe on pe.id = mp.person_id
         where mp.workspace_id = $1 and mp.matter_id = $2 and mp.removed_at is null order by mp.created_at`,
        [firm, id],
      );
      // Open tasks: the finished ones are on the timeline.
      const tasks = await rows<{ id: string; title: string; notes: string | null; due_at: string | null; remind_at: string | null; assignee_id: string; matter_id: string | null }>(
        q,
        `select id, title, notes, due_at, remind_at, assignee_id, matter_id from public.tasks
         where workspace_id = $1 and matter_id = $2 and deleted_at is null and completed_at is null`,
        [firm, id],
      );
      const follow = await oneRow(q, "select record_id from public.follows where user_id = $1 and object = 'matter' and record_id = $2", [viewer.id, id]);
      // Its client, who's at the client (for a call's With), and the names of the matter's people.
      const client = await oneRow<{ id: string; name: string; status: ClientStatus; phone: string | null; ai_consent: boolean | null }>(
        q,
        "select id, name, status, phone, ai_consent from public.clients where workspace_id = $1 and id = $2",
        [firm, row.client_id],
      );
      const contacts = await rows<{ id: string; first_name: string; last_name: string | null; phone: string | null }>(
        q,
        "select id, first_name, last_name, phone from public.people where workspace_id = $1 and client_id = $2 and deleted_at is null",
        [firm, row.client_id],
      );
      const userIds = [...new Set([row.lead_id, row.originating_id, row.deleted_by, ...tasks.map((t) => t.assignee_id)].filter((u): u is string => Boolean(u)))];
      const profiles = userIds.length
        ? await rows<{ id: string; name: string | null }>(q, "select id, coalesce(nullif(display_name, ''), email) as name from public.profiles where id = any($1::uuid[])", [userIds])
        : [];
      return { row, pipelines, parties, tasks, following: follow !== null, client, contacts, profiles };
    }),
    getTimeline(target),
    getPinned(target),
    lastActivityAt(target),
  ]);
  if (!read || !read.client) return null;
  const { row, tasks, parties, contacts } = read;
  // Deleted: it opens read-only while it can be restored, and is gone after that.
  const restoreBy = row.deleted_at ? Date.parse(row.deleted_at) + RESTORE_DAYS * 86_400_000 : null;
  if (restoreBy !== null && restoreBy <= Date.now()) return null;
  const client = read.client;
  const names = new Map(read.profiles.map((p) => [p.id, p.name || "Former member"]));
  const nameOf = (userId: string | null) => (userId ? (names.get(userId) ?? "Former member") : null);

  const all = read.pipelines.map((p) => ({ ...toPipeline(p), practiceArea: p.practice_area }));
  const intake = all.find((p) => p.kind === "intake");
  if (!intake) throw new Error("The firm has no intake pipeline.");
  const work = row.work_stage_id ? (all.find((p) => p.kind === "work" && p.stages.some((s) => s.id === row.work_stage_id)) ?? null) : null;

  const partyList: MatterParty[] = parties.map((p) => {
    if (p.client_id && p.clients) {
      return { id: p.id, role: p.role, kind: "client", recordId: p.client_id, name: p.clients.name, detail: STATUS_WORD[p.clients.status], aliases: p.aliases };
    }
    if (p.person_id && p.people) {
      const where = [p.people.title, p.people.company].filter(Boolean).join(" at ");
      return { id: p.id, role: p.role, kind: "person", recordId: p.person_id, name: fullName(p.people.first_name, p.people.last_name), detail: where || null, aliases: p.aliases };
    }
    return { id: p.id, role: p.role, kind: "organization", recordId: null, name: p.organization ?? "", detail: null, aliases: p.aliases };
  });

  // A call on the matter can be with anyone at the client, or anyone on the matter.
  const people = new Map<string, { id: string; name: string; phone: string | null }>();
  for (const c of contacts) people.set(c.id, { id: c.id, name: fullName(c.first_name, c.last_name), phone: c.phone });
  for (const p of parties) {
    if (p.person_id && p.people && !people.has(p.person_id)) people.set(p.person_id, { id: p.person_id, name: fullName(p.people.first_name, p.people.last_name), phone: null });
  }

  return {
    matter: {
      id: row.id,
      number: row.number,
      name: row.name,
      status: row.status,
      access: row.access,
      practiceArea: row.practice_area,
      jurisdiction: row.jurisdiction,
      feeTerms: row.fee_terms,
      leadId: row.lead_id,
      leadName: nameOf(row.lead_id),
      originatingId: row.originating_id,
      originatingName: nameOf(row.originating_id),
      engagementStatus: row.engagement_status,
      conflictsStatus: row.conflicts_status,
      conflictsCheckedAt: row.conflicts_checked_at,
      conflictsHits: row.conflicts_review.hits.map(toHit),
      conflictsHidden: row.conflicts_review.hidden,
      seesEveryParty: row.conflicts_review.sees_every_party,
      conflictsStale: row.conflicts_stale,
      conflictsOnHold: row.conflicts_on_hold,
      conflictsReviewers: row.conflicts_reviewers,
      conflictRechecks: row.conflict_rechecks.map(toRecheck),
      intakeStageId: row.intake_stage_id,
      intakeEnteredAt: row.intake_entered_at,
      workStageId: row.work_stage_id,
      workEnteredAt: row.work_entered_at,
      openedOn: row.opened_on,
      closedOn: row.closed_on,
      createdAt: row.created_at,
      lastActivityAt: lastActivity,
      // Who deleted it, when they can still be shown (not someone who has since left the firm).
      deleted:
        row.deleted_at && restoreBy !== null
          ? { at: row.deleted_at, byName: (row.deleted_by && names.get(row.deleted_by)) || null, restoreBy: new Date(restoreBy).toISOString() }
          : null,
    },
    client: { id: client.id, name: client.name, status: client.status, phone: client.phone, aiConsent: client.ai_consent },
    intake,
    work,
    parties: partyList,
    people: [...people.values()].sort((a, b) => a.name.localeCompare(b.name)),
    upcoming: tasks
      .sort((x, y) => (x.due_at ?? "9999").localeCompare(y.due_at ?? "9999"))
      .map((t) => ({
        id: t.id,
        title: t.title,
        notes: t.notes,
        dueAt: t.due_at,
        remindAt: t.remind_at,
        assigneeId: t.assignee_id,
        assigneeName: nameOf(t.assignee_id),
        matterId: t.matter_id,
        // On its own record, a task needn't name the matter.
        matterNumber: null,
      })),
    timeline: firstPage.items,
    timelineNext: firstPage.next,
    pinned,
    following: read.following,
    practiceAreas: all.flatMap((p) => (p.kind === "work" && p.practiceArea ? [p.practiceArea] : [])).sort((a, b) => a.localeCompare(b)),
  };
});
