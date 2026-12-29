import "server-only";
import { cache } from "react";
import type { Queryable } from "@spector/db";
import { canTidyNotes } from "@/server/ai/consent";
import { asViewer, row, rows } from "@/server/sql";
import { getViewer } from "@/server/viewer";
import { CLIENT_COLUMNS, toClientRow, type ClientRow, type IndexRow } from "./clients";
import { firmMembers, type Member } from "./members";
import { otherNames, type OtherName } from "./other-names";
import { outsideRecords, type OutsideRecord } from "./outside-records";
import { getPinned, getTimeline, UUID, type TimelineItem } from "./timeline";

export type { TimelineItem, TimelineKind } from "./timeline";

/*
 * One client's record, as its page shows it: who they are, their matters and people, what's due,
 * and what has happened. Everything is read as the signed-in person, so the firm's walls and each
 * person's mailbox apply: Rachel sees the email threads filed from her mailbox, and no one else's.
 */

export interface ClientDetail extends ClientRow {
  /** Set while a deleted client can still be restored: the record is read-only until it is. */
  deleted: DeletedState | null;
}

export interface DeletedState {
  at: string;
  /** Who deleted it; null when that can't be shown (someone who has since left the firm). */
  byName: string | null;
  /** When it's removed for good: 90 days after it was deleted. */
  restoreBy: string;
  /** The record it was merged into, when a merge deleted it and the reader can see that record. */
  mergedInto?: { id: string; name: string } | null;
}

/** The record a merge sent this one into, as the reader can see it. */
export async function mergedInto(q: Queryable, object: "client" | "person", id: string): Promise<{ id: string; name: string } | null> {
  return row<{ id: string; name: string }>(
    q,
    object === "client"
      ? `select c.id, c.name from public.record_merges r join public.clients c on c.id = r.kept_id
         where r.object = 'client' and r.merged_id = $1 order by r.merged_at desc limit 1`
      : `select p.id, coalesce(nullif(concat_ws(' ', p.first_name, p.last_name), ''), p.email, 'Unnamed') as name
         from public.record_merges r join public.people p on p.id = r.kept_id
         where r.object = 'person' and r.merged_id = $1 order by r.merged_at desc limit 1`,
    [id],
  );
}

/** How long a deleted record can be restored, as the database's check_deletion allows. */
export const RESTORE_DAYS = 90;

export type MatterStatus = "intake" | "open" | "closed";

export interface MatterSummary {
  id: string;
  number: string;
  name: string;
  status: MatterStatus;
  /** Where it stands: its intake stage while in intake, its practice area's stage once open. */
  stage: string | null;
  practiceArea: string | null;
  leadName: string | null;
  /** Calendar dates. A matter that never opened has no opened date. */
  openedOn: string | null;
  closedOn: string | null;
  createdAt: string;
}

export type ContactRole = "primary_contact" | "billing_contact" | "decision_maker";

export interface PersonSummary {
  id: string;
  name: string;
  title: string | null;
  email: string | null;
  phone: string | null;
  roles: ContactRole[];
}

export interface TaskItem {
  id: string;
  title: string;
  notes: string | null;
  dueAt: string | null;
  remindAt: string | null;
  assigneeId: string;
  assigneeName: string | null;
  matterId: string | null;
  matterNumber: string | null;
}

export interface ClientRecord {
  client: ClientDetail;
  otherNames: OtherName[];
  outside: OutsideRecord[];
  matters: MatterSummary[];
  people: PersonSummary[];
  /** Open tasks, soonest due first; those with no due date last. */
  upcoming: TaskItem[];
  /** The timeline's first page, newest first; `timelineNext` starts the next. */
  timeline: TimelineItem[];
  timelineNext: string | null;
  /** The client's pinned note, however old. */
  pinned: TimelineItem | null;
  /** Whether the person reading follows the client. */
  following: boolean;
}

const DETAIL_COLUMNS = `${CLIENT_COLUMNS}, deleted_at, deleted_by_name`;

const STATUS_ORDER: Record<MatterStatus, number> = { open: 0, intake: 1, closed: 2 };

const fullName = (first: string, last: string | null) => (last ? `${first} ${last}` : first);

const contactRank = (roles: ContactRole[]) => (roles.includes("primary_contact") ? 0 : roles.length ? 1 : 2);

/**
 * The client's record, or null when there's no such client for this person: a malformed id, one
 * that never existed, another firm's (the database's walls decide), or one deleted more than 90
 * days ago. A client deleted since then is returned with `client.deleted` set.
 */
export const getClientRecord = cache(async (id: string): Promise<ClientRecord | null> => {
  if (!UUID.test(id)) return null;
  const target = { object: "client", id } as const;
  const [read, firstPage, pinned] = await Promise.all([
    asViewer(async (q, viewer) => {
      const firm = viewer.firm.id;
      const client = await row<Record<string, unknown>>(q, `select ${DETAIL_COLUMNS} from public.client_records where workspace_id = $1 and id = $2`, [firm, id]);
      if (!client) return null;
      const matters = await rows<{
        id: string;
        number: string;
        name: string;
        status: MatterStatus;
        practice_area: string | null;
        lead_id: string | null;
        opened_on: string | null;
        closed_on: string | null;
        created_at: string;
        intake_stage: string | null;
        work_stage: string | null;
      }>(
        q,
        `select m.id, m.number, m.name, m.status, m.practice_area, m.lead_id, m.opened_on, m.closed_on, m.created_at,
                i.name as intake_stage, w.name as work_stage
         from public.matters m
         left join public.pipeline_stages i on i.id = m.intake_stage_id
         left join public.pipeline_stages w on w.id = m.work_stage_id
         where m.workspace_id = $1 and m.client_id = $2 and m.deleted_at is null`,
        [firm, id],
      );
      const people = await rows<{ id: string; first_name: string; last_name: string | null; title: string | null; email: string | null; phone: string | null; client_roles: string[] }>(
        q,
        `select id, first_name, last_name, title, email, phone, client_roles from public.people
         where workspace_id = $1 and client_id = $2 and deleted_at is null
         order by last_name asc nulls last, first_name`,
        [firm, id],
      );
      // Open tasks: the finished ones are on the timeline.
      const tasks = await rows<{ id: string; title: string; notes: string | null; due_at: string | null; remind_at: string | null; assignee_id: string; matter_id: string | null }>(
        q,
        `select id, title, notes, due_at, remind_at, assignee_id, matter_id from public.tasks
         where workspace_id = $1 and client_id = $2 and deleted_at is null and completed_at is null`,
        [firm, id],
      );
      const follow = await row(q, "select record_id from public.follows where user_id = $1 and object = 'client' and record_id = $2", [viewer.id, id]);
      const names = await otherNames(q, "client", id);
      const outside = await outsideRecords(q, "client", id);
      // Names for the matters' leads and the tasks' assignees.
      const userIds = [...new Set([...matters.flatMap((m) => (m.lead_id ? [m.lead_id] : [])), ...tasks.map((t) => t.assignee_id)])];
      const profiles = userIds.length
        ? await rows<{ id: string; name: string | null }>(
            q,
            "select id, coalesce(nullif(display_name, ''), email) as name from public.profiles where id = any($1::uuid[])",
            [userIds],
          )
        : [];
      const into = (client as { deleted_at?: string | null }).deleted_at ? await mergedInto(q, "client", id) : null;
      return { client, names, outside, matters, people, tasks, following: follow !== null, profiles, into };
    }),
    getTimeline(target),
    getPinned(target),
  ]);
  if (!read) return null;
  const { matters, people, tasks } = read;
  const names = new Map(read.profiles.map((p) => [p.id, p.name || "Former member"]));
  const nameOf = (userId: string | null) => (userId ? (names.get(userId) ?? "Former member") : null);

  const numberOf = new Map(matters.map((m) => [m.id, m.number]));
  const matterNumber = (matterId: string | null) => (matterId ? (numberOf.get(matterId) ?? null) : null);

  const client = read.client as IndexRow & {
    deleted_at: string | null;
    deleted_by_name: string | null;
  };

  return {
    client: {
      ...toClientRow(client),
      deleted: client.deleted_at
        ? {
            at: client.deleted_at,
            byName: client.deleted_by_name,
            restoreBy: new Date(Date.parse(client.deleted_at) + RESTORE_DAYS * 86_400_000).toISOString(),
            mergedInto: read.into,
          }
        : null,
    },
    otherNames: read.names,
    outside: read.outside,
    matters: matters
      .map((m) => ({
        id: m.id,
        number: m.number,
        name: m.name,
        status: m.status,
        stage: m.status === "open" ? m.work_stage : m.status === "intake" ? m.intake_stage : null,
        practiceArea: m.practice_area,
        leadName: nameOf(m.lead_id),
        openedOn: m.opened_on,
        closedOn: m.closed_on,
        createdAt: m.created_at,
      }))
      .sort((x, y) => STATUS_ORDER[x.status] - STATUS_ORDER[y.status] || x.number.localeCompare(y.number, "en", { numeric: true })),
    // The primary contact first, then decision makers and billing, then everyone else, A to Z.
    people: people
      .map((p) => ({
        id: p.id,
        name: fullName(p.first_name, p.last_name),
        title: p.title,
        email: p.email,
        phone: p.phone,
        roles: p.client_roles as ContactRole[],
      }))
      .sort((x, y) => contactRank(x.roles) - contactRank(y.roles)),
    // A task on a deleted matter goes with it until the matter is restored.
    upcoming: tasks
      .filter((t) => t.matter_id === null || numberOf.has(t.matter_id))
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
        matterNumber: matterNumber(t.matter_id),
      })),
    timeline: firstPage.items,
    timelineNext: firstPage.next,
    pinned,
    following: read.following,
  };
});

/**
 * What logging a note, call or meeting offers for a client: every matter (for About), everyone at
 * the client (for Person and With), and the firm's members to @mention.
 */
export interface LogChoices {
  matters: { id: string; number: string; name: string }[];
  people: { id: string; name: string; phone: string | null }[];
  members: { id: string; name: string }[];
  /** The person logging: mentions list everyone else. */
  viewerId: string;
  /** Spector can read a call's or a meeting's notes: the client hasn't said no to AI use. */
  tidy?: boolean;
}

export function toLogChoices(record: Pick<ClientRecord, "client" | "matters" | "people">, members: Member[], viewerId: string): LogChoices {
  return {
    matters: record.matters.map((m) => ({ id: m.id, number: m.number, name: m.name })),
    people: record.people.map((p) => ({ id: p.id, name: p.name, phone: p.phone })),
    members: members.map((m) => ({ id: m.id, name: m.name })),
    viewerId,
    tidy: canTidyNotes(record.client.aiConsent),
  };
}

/** How many matters, people and open tasks the preview lists; the record has the rest. */
const SUMMARY_LIMIT = 5;
/** The latest activity the preview shows, after the pinned note. */
const RECENT_LIMIT = 3;

/** What the preview beside the list shows: the top of the record, trimmed to fit a side panel. */
export interface ClientSummary {
  client: ClientDetail;
  matters: MatterSummary[];
  matterCount: number;
  people: PersonSummary[];
  peopleCount: number;
  upcoming: TaskItem[];
  upcomingCount: number;
  /** The pinned note first, then the latest activity. */
  recent: TimelineItem[];
  /** When it was read, and the firm's time zone: "Due today" and every time are read against these. */
  asOf: string;
  timeZone: string;
  /** For Note and Log call in the preview. */
  choices: LogChoices;
}

/** The preview's summary of a client, or null when the person can't see them or it was deleted. */
export async function getClientSummary(id: string): Promise<ClientSummary | null> {
  const [record, viewer, members] = await Promise.all([getClientRecord(id), getViewer(), firmMembers()]);
  if (!record || record.client.deleted) return null;
  const latest = record.timeline.filter((i) => !(i.kind === "note" && i.pinned)).slice(0, RECENT_LIMIT);
  return {
    client: record.client,
    matters: record.matters.slice(0, SUMMARY_LIMIT),
    matterCount: record.matters.length,
    people: record.people.slice(0, SUMMARY_LIMIT),
    peopleCount: record.people.length,
    upcoming: record.upcoming.slice(0, SUMMARY_LIMIT),
    upcomingCount: record.upcoming.length,
    recent: record.pinned ? [record.pinned, ...latest] : latest,
    asOf: new Date().toISOString(),
    timeZone: viewer.firm.timezone,
    choices: toLogChoices(record, members, viewer.id),
  };
}
