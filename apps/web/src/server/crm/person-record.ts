import "server-only";
import type { ClientStatus } from "@spector/core";
import { cache } from "react";
import { canTidyNotes } from "@/server/ai/consent";
import { asViewer, row as oneRow, rows } from "@/server/sql";
import { mergedInto, type ContactRole, type DeletedState, type LogChoices, type MatterStatus, type TaskItem } from "./client-record";
import type { PartyRole } from "./conflicts";
import type { Member } from "./members";
import { otherNames, type OtherName } from "./other-names";
import { outsideRecords, type OutsideRecord } from "./outside-records";
import { getPinned, getTimeline, UUID, type TimelineItem } from "./timeline";

/*
 * One person's record, as HubSpot's contact record: who they are, the client they work for, the
 * matters they're a party on, what's due and what has happened with them. Read as the signed-in
 * person, so the firm's walls apply. A person deleted in the last 90 days is read-only until restored.
 */

export interface PersonDetail {
  id: string;
  firstName: string;
  lastName: string | null;
  /** First and last name, as the record heads it. */
  name: string;
  email: string | null;
  phone: string | null;
  title: string | null;
  /** Where they work, as written: for someone at no client (opposing counsel's firm). */
  company: string | null;
  /** Their roles at their client; none without one. */
  roles: ContactRole[];
  createdAt: string;
  lastActivityAt: string | null;
}

/** A matter they're a party on, in one role: someone with two roles on a matter is listed twice. */
export interface PersonMatter {
  id: string;
  number: string;
  name: string;
  status: MatterStatus;
  role: PartyRole;
}

export interface PersonRecord {
  person: PersonDetail;
  otherNames: OtherName[];
  outside: OutsideRecord[];
  /** The client they're a contact at; null for someone at no client. */
  client: { id: string; name: string; status: ClientStatus; deleted: boolean; aiConsent: boolean | null } | null;
  matters: PersonMatter[];
  /** Their client's matters, which a note, call or task about them can be about too. */
  clientMatters: { id: string; number: string; name: string }[];
  /** Open tasks on them, soonest due first; those with no due date last. */
  upcoming: TaskItem[];
  timeline: TimelineItem[];
  timelineNext: string | null;
  pinned: TimelineItem | null;
  /** Whether the person reading follows them. */
  following: boolean;
  /** Set while a deleted person can still be restored: the record is read-only until they are. */
  deleted: DeletedState | null;
}

/** How long a deleted record can be restored, as the database's check_deletion allows. */
const RESTORE_DAYS = 90;
const DAY = 86_400_000;

const STATUS_ORDER: Record<MatterStatus, number> = { open: 0, intake: 1, closed: 2 };

const fullName = (first: string, last: string | null) => (last ? `${first} ${last}` : first);

/**
 * The person's record, or null when there's no such person for this reader: a malformed id, one
 * that never existed, another firm's (the database's walls decide), or one deleted more than 90 days
 * ago. One deleted since then is returned with `deleted` set.
 */
export const getPersonRecord = cache(async (id: string): Promise<PersonRecord | null> => {
  if (!UUID.test(id)) return null;
  const target = { object: "person", id } as const;
  type MatterRow = { id: string; number: string; name: string; status: MatterStatus };
  const [read, firstPage, pinned] = await Promise.all([
    asViewer(async (q, viewer) => {
      const firm = viewer.firm.id;
      const row = await oneRow<{
        id: string;
        first_name: string;
        last_name: string | null;
        email: string | null;
        phone: string | null;
        title: string | null;
        company: string | null;
        client_id: string | null;
        client_roles: string[];
        created_at: string;
        last_activity_at: string | null;
        deleted_at: string | null;
        deleted_by: string | null;
      }>(
        q,
        `select id, first_name, last_name, email, phone, title, company, client_id, client_roles, created_at, last_activity_at, deleted_at, deleted_by
         from public.people where workspace_id = $1 and id = $2`,
        [firm, id],
      );
      if (!row) return null;
      const parties = await rows<MatterRow & { role: PartyRole }>(
        q,
        `select p.role, m.id, m.number, m.name, m.status from public.matter_parties p
         join public.matters m on m.id = p.matter_id
         where p.workspace_id = $1 and p.person_id = $2 and p.removed_at is null and m.deleted_at is null`,
        [firm, id],
      );
      // Open tasks: the finished ones are on the timeline.
      const tasks = await rows<{ id: string; title: string; notes: string | null; due_at: string | null; remind_at: string | null; assignee_id: string; matter_id: string | null }>(
        q,
        `select id, title, notes, due_at, remind_at, assignee_id, matter_id from public.tasks
         where workspace_id = $1 and person_id = $2 and deleted_at is null and completed_at is null`,
        [firm, id],
      );
      const follow = await oneRow(q, "select record_id from public.follows where user_id = $1 and object = 'person' and record_id = $2", [viewer.id, id]);
      const others = await otherNames(q, "person", id);
      const outside = await outsideRecords(q, "person", id);
      // Their client, its matters (a note about them can be about one), and the names of who's on the tasks.
      const client = row.client_id
        ? await oneRow<{ id: string | null; name: string | null; status: string | null; deleted_at: string | null; ai_consent: boolean | null }>(
            q,
            "select id, name, status, deleted_at, ai_consent from public.client_records where workspace_id = $1 and id = $2",
            [firm, row.client_id],
          )
        : null;
      const clientMatters = row.client_id
        ? await rows<MatterRow>(q, "select id, number, name, status from public.matters where workspace_id = $1 and client_id = $2 and deleted_at is null", [firm, row.client_id])
        : [];
      const userIds = [...new Set([...tasks.map((t) => t.assignee_id), ...(row.deleted_by ? [row.deleted_by] : [])])];
      const profiles = userIds.length
        ? await rows<{ id: string; name: string | null }>(q, "select id, coalesce(nullif(display_name, ''), email) as name from public.profiles where id = any($1::uuid[])", [userIds])
        : [];
      const into = row.deleted_at ? await mergedInto(q, "person", id) : null;
      return { row, others, outside, parties, tasks, following: follow !== null, client, clientMatters, profiles, into };
    }),
    getTimeline(target),
    getPinned(target),
  ]);
  if (!read) return null;
  const { row, tasks } = read;
  // Past 90 days it's gone for good, whether or not the purge has run yet.
  if (row.deleted_at && Date.parse(row.deleted_at) + RESTORE_DAYS * DAY < Date.now()) return null;
  const names = new Map(read.profiles.map((p) => [p.id, p.name || "Former member"]));
  const nameOf = (userId: string | null) => (userId ? (names.get(userId) ?? "Former member") : null);

  const matters: PersonMatter[] = read.parties
    .map((p) => ({ id: p.id, number: p.number, name: p.name, status: p.status, role: p.role }))
    .sort((x, y) => STATUS_ORDER[x.status] - STATUS_ORDER[y.status] || x.number.localeCompare(y.number, "en", { numeric: true }) || x.role.localeCompare(y.role));
  const about = [...read.clientMatters].sort(
    (x, y) => STATUS_ORDER[x.status] - STATUS_ORDER[y.status] || x.number.localeCompare(y.number, "en", { numeric: true }),
  );
  const numberOf = new Map([...about, ...matters].map((m) => [m.id, m.number]));
  const c = read.client;

  return {
    person: {
      id: row.id,
      firstName: row.first_name,
      lastName: row.last_name,
      name: fullName(row.first_name, row.last_name),
      email: row.email,
      phone: row.phone,
      title: row.title,
      company: row.company,
      roles: row.client_roles as ContactRole[],
      createdAt: row.created_at,
      lastActivityAt: row.last_activity_at,
    },
    otherNames: read.others,
    outside: read.outside,
    client: c && c.id && c.name && c.status ? { id: c.id, name: c.name, status: c.status as ClientStatus, deleted: c.deleted_at !== null, aiConsent: c.ai_consent } : null,
    matters,
    clientMatters: about.map((m) => ({ id: m.id, number: m.number, name: m.name })),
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
        matterNumber: t.matter_id ? (numberOf.get(t.matter_id) ?? null) : null,
      })),
    timeline: firstPage.items,
    timelineNext: firstPage.next,
    pinned,
    following: read.following,
    deleted: row.deleted_at
      ? {
          at: row.deleted_at,
          byName: nameOf(row.deleted_by),
          restoreBy: new Date(Date.parse(row.deleted_at) + RESTORE_DAYS * DAY).toISOString(),
          mergedInto: read.into,
        }
      : null,
  };
});

/**
 * Whether this id is an individual client's: they have a client record, not a person record, so
 * the person address sends the reader there.
 */
export async function isIndividualClient(id: string): Promise<boolean> {
  if (!UUID.test(id)) return false;
  const found = await asViewer((q, viewer) =>
    oneRow(q, "select id from public.clients where workspace_id = $1 and id = $2 and kind = 'person'", [viewer.firm.id, id]),
  );
  return found !== null;
}

/**
 * What logging a note, call or meeting offers on a person: their client's matters and those
 * they're a party on, for About, and the firm's members to @mention. The person is who it's with,
 * so there's no one else to pick.
 */
export function toPersonLogChoices(record: Pick<PersonRecord, "client" | "clientMatters" | "matters">, members: Member[], viewerId: string): LogChoices {
  const seen = new Set<string>();
  const matters = [...record.clientMatters, ...record.matters].flatMap((m) => {
    if (seen.has(m.id)) return [];
    seen.add(m.id);
    return [{ id: m.id, number: m.number, name: m.name }];
  });
  return { matters, people: [], members: members.map((m) => ({ id: m.id, name: m.name })), viewerId, tidy: canTidyNotes(record.client?.aiConsent) };
}
