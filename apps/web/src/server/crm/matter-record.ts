import "server-only";
import type { ClientStatus, ConflictsStatus, EngagementStatus, FeeTerms, RequirableProperty } from "@spector/core";
import { cache } from "react";
import { createSupabase } from "@/server/supabase";
import { getViewer } from "@/server/viewer";
import type { MatterStatus, TaskItem } from "./client-record";
import { toConflictHit, type ConflictHit, type ConflictRow, type PartyRole } from "./conflicts";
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
  /** The name searched: the client's, or a party's. */
  query: string;
  /** Whose name that was: the client's, or a party's in its role. */
  as: "client" | PartyRole;
}

export interface MatterDetail {
  id: string;
  number: string;
  name: string;
  status: MatterStatus;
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
  conflictsHits: MatterConflictHit[];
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
}

export interface MatterRecord {
  matter: MatterDetail;
  client: { id: string; name: string; status: ClientStatus; phone: string | null };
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

const toHit = (row: ConflictRow & { query?: string; as?: string }): MatterConflictHit => ({
  ...toConflictHit(row),
  query: row.query ?? "",
  as: (row.as ?? "client") as MatterConflictHit["as"],
});

/**
 * The matter's record, or null when there's no such matter for this reader: a malformed id, one
 * that never existed, another firm's (the database's walls decide), or one that was deleted.
 */
export const getMatterRecord = cache(async (id: string): Promise<MatterRecord | null> => {
  if (!UUID.test(id)) return null;
  const [viewer, supabase] = await Promise.all([getViewer(), createSupabase()]);
  const firm = viewer.firm.id;

  const target = { object: "matter", id } as const;
  const [matter, pipelines, parties, tasks, firstPage, pinned, follow, lastActivity] = await Promise.all([
    supabase
      .from("matters")
      .select(
        "id, client_id, number, name, status, practice_area, jurisdiction, fee_terms, lead_id, originating_id, engagement_status, conflicts_status, conflicts_checked_at, conflicts_hits, intake_stage_id, intake_entered_at, work_stage_id, work_entered_at, opened_on, closed_on, created_at, deleted_at",
      )
      .eq("workspace_id", firm)
      .eq("id", id)
      .maybeSingle(),
    supabase.from("pipelines").select("id, name, kind, position, practice_area, pipeline_stages(id, name, position, kind, stalled_after_days, required)").eq("workspace_id", firm).order("position"),
    supabase
      .from("matter_parties")
      .select("id, role, organization, client_id, person_id, clients(name, status), people(first_name, last_name, title, company)")
      .eq("workspace_id", firm)
      .eq("matter_id", id)
      .order("created_at"),
    // Open tasks: the finished ones are on the timeline.
    supabase
      .from("tasks")
      .select("id, title, notes, due_at, remind_at, assignee_id, matter_id")
      .eq("workspace_id", firm)
      .eq("matter_id", id)
      .is("deleted_at", null)
      .is("completed_at", null),
    getTimeline(target),
    getPinned(target),
    supabase.from("follows").select("record_id").eq("user_id", viewer.id).eq("object", "matter").eq("record_id", id).maybeSingle(),
    lastActivityAt(target),
  ]);
  for (const r of [matter, pipelines, parties, tasks, follow]) if (r.error) throw r.error;
  const row = matter.data;
  // A deleted matter is gone for its readers until it can be restored from its record (Task 24).
  if (!row || row.deleted_at) return null;

  // Its client, who's at the client (for a call's With), and the names of the matter's people.
  const userIds = new Set<string>();
  for (const u of [row.lead_id, row.originating_id]) if (u) userIds.add(u);
  for (const t of tasks.data ?? []) userIds.add(t.assignee_id);
  const [client, contacts, profiles] = await Promise.all([
    supabase.from("clients").select("id, name, status, phone").eq("workspace_id", firm).eq("id", row.client_id).maybeSingle(),
    supabase.from("people").select("id, first_name, last_name, phone").eq("workspace_id", firm).eq("client_id", row.client_id).is("deleted_at", null),
    userIds.size ? supabase.from("profiles").select("id, display_name, email").in("id", [...userIds]) : null,
  ]);
  for (const r of [client, contacts, profiles]) if (r?.error) throw r.error;
  if (!client.data) return null;
  const names = new Map((profiles?.data ?? []).map((p) => [p.id, p.display_name || p.email || "Former member"]));
  const nameOf = (userId: string | null) => (userId ? (names.get(userId) ?? "Former member") : null);

  const all = (pipelines.data ?? []).map((p) => ({ ...toPipeline(p as Parameters<typeof toPipeline>[0]), practiceArea: p.practice_area }));
  const intake = all.find((p) => p.kind === "intake");
  if (!intake) throw new Error("The firm has no intake pipeline.");
  const work = row.work_stage_id ? (all.find((p) => p.kind === "work" && p.stages.some((s) => s.id === row.work_stage_id)) ?? null) : null;

  const partyList: MatterParty[] = (parties.data ?? []).map((p) => {
    if (p.client_id && p.clients) {
      return { id: p.id, role: p.role, kind: "client", recordId: p.client_id, name: p.clients.name, detail: STATUS_WORD[p.clients.status] };
    }
    if (p.person_id && p.people) {
      const where = [p.people.title, p.people.company].filter(Boolean).join(" at ");
      return { id: p.id, role: p.role, kind: "person", recordId: p.person_id, name: fullName(p.people.first_name, p.people.last_name), detail: where || null };
    }
    return { id: p.id, role: p.role, kind: "organization", recordId: null, name: p.organization ?? "", detail: null };
  });

  // A call on the matter can be with anyone at the client, or anyone on the matter.
  const people = new Map<string, { id: string; name: string; phone: string | null }>();
  for (const c of contacts.data ?? []) people.set(c.id, { id: c.id, name: fullName(c.first_name, c.last_name), phone: c.phone });
  for (const p of parties.data ?? []) {
    if (p.person_id && p.people && !people.has(p.person_id)) people.set(p.person_id, { id: p.person_id, name: fullName(p.people.first_name, p.people.last_name), phone: null });
  }

  return {
    matter: {
      id: row.id,
      number: row.number,
      name: row.name,
      status: row.status,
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
      conflictsHits: ((row.conflicts_hits ?? []) as unknown as (ConflictRow & { query?: string; as?: string })[]).map(toHit),
      intakeStageId: row.intake_stage_id,
      intakeEnteredAt: row.intake_entered_at,
      workStageId: row.work_stage_id,
      workEnteredAt: row.work_entered_at,
      openedOn: row.opened_on,
      closedOn: row.closed_on,
      createdAt: row.created_at,
      lastActivityAt: lastActivity,
    },
    client: { id: client.data.id, name: client.data.name, status: client.data.status, phone: client.data.phone },
    intake,
    work,
    parties: partyList,
    people: [...people.values()].sort((a, b) => a.name.localeCompare(b.name)),
    upcoming: (tasks.data ?? [])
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
    following: follow.data !== null,
    practiceAreas: all.flatMap((p) => (p.kind === "work" && p.practiceArea ? [p.practiceArea] : [])).sort((a, b) => a.localeCompare(b)),
  };
});
