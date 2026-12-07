import "server-only";
import type { ClientStatus } from "@spector/core";
import { cache } from "react";
import { createSupabase } from "@/server/supabase";
import { getViewer } from "@/server/viewer";
import type { ContactRole, DeletedState, LogChoices, MatterStatus, TaskItem } from "./client-record";
import type { PartyRole } from "./conflicts";
import type { Member } from "./members";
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
  /** The client they're a contact at; null for someone at no client. */
  client: { id: string; name: string; status: ClientStatus; deleted: boolean } | null;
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
  const [viewer, supabase] = await Promise.all([getViewer(), createSupabase()]);
  const firm = viewer.firm.id;

  const target = { object: "person", id } as const;
  const [person, parties, tasks, firstPage, pinned, follow] = await Promise.all([
    supabase
      .from("people")
      .select("id, first_name, last_name, email, phone, title, company, client_id, client_roles, created_at, last_activity_at, deleted_at, deleted_by")
      .eq("workspace_id", firm)
      .eq("id", id)
      .maybeSingle(),
    supabase.from("matter_parties").select("role, matters!inner(id, number, name, status)").eq("workspace_id", firm).eq("person_id", id),
    // Open tasks: the finished ones are on the timeline.
    supabase
      .from("tasks")
      .select("id, title, notes, due_at, remind_at, assignee_id, matter_id")
      .eq("workspace_id", firm)
      .eq("person_id", id)
      .is("deleted_at", null)
      .is("completed_at", null),
    getTimeline(target),
    getPinned(target),
    supabase.from("follows").select("record_id").eq("user_id", viewer.id).eq("object", "person").eq("record_id", id).maybeSingle(),
  ]);
  for (const r of [person, parties, tasks, follow]) if (r.error) throw r.error;
  const row = person.data;
  if (!row) return null;
  // Past 90 days it's gone for good, whether or not the purge has run yet.
  if (row.deleted_at && Date.parse(row.deleted_at) + RESTORE_DAYS * DAY < Date.now()) return null;

  // Their client, its matters (a note about them can be about one), and the names of who's on the tasks.
  const userIds = new Set<string>();
  for (const t of tasks.data ?? []) userIds.add(t.assignee_id);
  if (row.deleted_by) userIds.add(row.deleted_by);
  const [client, clientMatters, profiles] = await Promise.all([
    row.client_id
      ? supabase.from("client_records").select("id, name, status, deleted_at").eq("workspace_id", firm).eq("id", row.client_id).maybeSingle()
      : null,
    row.client_id ? supabase.from("matters").select("id, number, name, status").eq("workspace_id", firm).eq("client_id", row.client_id) : null,
    userIds.size ? supabase.from("profiles").select("id, display_name, email").in("id", [...userIds]) : null,
  ]);
  for (const r of [client, clientMatters, profiles]) if (r?.error) throw r.error;
  const names = new Map((profiles?.data ?? []).map((p) => [p.id, p.display_name || p.email || "Former member"]));
  const nameOf = (userId: string | null) => (userId ? (names.get(userId) ?? "Former member") : null);

  const matters: PersonMatter[] = (parties.data ?? [])
    .map((p) => ({ id: p.matters.id, number: p.matters.number, name: p.matters.name, status: p.matters.status, role: p.role }))
    .sort((x, y) => STATUS_ORDER[x.status] - STATUS_ORDER[y.status] || x.number.localeCompare(y.number, "en", { numeric: true }) || x.role.localeCompare(y.role));
  const about = [...(clientMatters?.data ?? [])].sort(
    (x, y) => STATUS_ORDER[x.status] - STATUS_ORDER[y.status] || x.number.localeCompare(y.number, "en", { numeric: true }),
  );
  const numberOf = new Map([...about, ...matters].map((m) => [m.id, m.number]));
  const c = client?.data ?? null;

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
    client: c && c.id && c.name && c.status ? { id: c.id, name: c.name, status: c.status as ClientStatus, deleted: c.deleted_at !== null } : null,
    matters,
    clientMatters: about.map((m) => ({ id: m.id, number: m.number, name: m.name })),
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
        matterNumber: t.matter_id ? (numberOf.get(t.matter_id) ?? null) : null,
      })),
    timeline: firstPage.items,
    timelineNext: firstPage.next,
    pinned,
    following: follow.data !== null,
    deleted: row.deleted_at
      ? { at: row.deleted_at, byName: nameOf(row.deleted_by), restoreBy: new Date(Date.parse(row.deleted_at) + RESTORE_DAYS * DAY).toISOString() }
      : null,
  };
});

/**
 * Whether this id is an individual client's: they have a client record, not a person record, so
 * the person address sends the reader there.
 */
export async function isIndividualClient(id: string): Promise<boolean> {
  if (!UUID.test(id)) return false;
  const [viewer, supabase] = await Promise.all([getViewer(), createSupabase()]);
  const { data, error } = await supabase.from("clients").select("id").eq("workspace_id", viewer.firm.id).eq("id", id).eq("kind", "person").maybeSingle();
  if (error) throw error;
  return data !== null;
}

/**
 * What logging a note, call or meeting offers on a person: their client's matters and those
 * they're a party on, for About, and the firm's members to @mention. The person is who it's with,
 * so there's no one else to pick.
 */
export function toPersonLogChoices(record: Pick<PersonRecord, "clientMatters" | "matters">, members: Member[], viewerId: string): LogChoices {
  const seen = new Set<string>();
  const matters = [...record.clientMatters, ...record.matters].flatMap((m) => {
    if (seen.has(m.id)) return [];
    seen.add(m.id);
    return [{ id: m.id, number: m.number, name: m.name }];
  });
  return { matters, people: [], members: members.map((m) => ({ id: m.id, name: m.name })), viewerId };
}
