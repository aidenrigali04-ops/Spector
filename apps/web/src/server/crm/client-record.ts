import "server-only";
import { cache } from "react";
import { createSupabase } from "@/server/supabase";
import { getViewer } from "@/server/viewer";
import { CLIENT_COLUMNS, toClientRow, type ClientRow, type IndexRow } from "./clients";
import { firmMembers, type Member } from "./members";
import { getPinned, getTimeline, UUID, type TimelineItem } from "./timeline";

export type { TimelineItem, TimelineKind } from "./timeline";

/*
 * One client's record, as its page shows it: who they are, their matters and people, what's due,
 * and what has happened. Everything is read as the signed-in person, so the firm's walls and each
 * person's mailbox apply: Rachel sees the email threads filed from her mailbox, and no one else's.
 */

export interface ClientDetail extends ClientRow {
  domain: string | null;
  industry: string | null;
  source: string | null;
  address: string | null;
  /** A calendar date, "2021-03-15". */
  clientSince: string | null;
  /** Whether the client agreed to Specter reading their files; null when no one has asked. */
  aiConsent: boolean | null;
  originatingId: string | null;
  originatingName: string | null;
  /** Set while a deleted client can still be restored: the record is read-only until it is. */
  deleted: DeletedState | null;
}

export interface DeletedState {
  at: string;
  /** Who deleted it; null when that can't be shown (someone who has since left the firm). */
  byName: string | null;
  /** When it's removed for good: 90 days after it was deleted. */
  restoreBy: string;
}

/** How long a deleted record can be restored, as the database's check_deletion allows. */
const RESTORE_DAYS = 90;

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

const DETAIL_COLUMNS = `${CLIENT_COLUMNS}, domain, industry, source, address, client_since, ai_consent, originating_id, originating_name, deleted_at, deleted_by_name`;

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
  const [viewer, supabase] = await Promise.all([getViewer(), createSupabase()]);
  const firm = viewer.firm.id;

  const target = { object: "client", id } as const;
  const [client, matters, people, tasks, firstPage, pinned, follow] = await Promise.all([
    supabase.from("client_records").select(DETAIL_COLUMNS).eq("workspace_id", firm).eq("id", id).maybeSingle(),
    supabase
      .from("matters")
      .select(
        "id, number, name, status, practice_area, lead_id, opened_on, closed_on, created_at, intake_stage:pipeline_stages!matters_intake_stage_fkey(name), work_stage:pipeline_stages!matters_work_stage_fkey(name)",
      )
      .eq("workspace_id", firm)
      .eq("client_id", id),
    supabase
      .from("people")
      .select("id, first_name, last_name, title, email, phone, client_roles")
      .eq("workspace_id", firm)
      .eq("client_id", id)
      .is("deleted_at", null)
      .order("last_name", { nullsFirst: false })
      .order("first_name"),
    // Open tasks: the finished ones are on the timeline.
    supabase
      .from("tasks")
      .select("id, title, notes, due_at, remind_at, assignee_id, matter_id")
      .eq("workspace_id", firm)
      .eq("client_id", id)
      .is("deleted_at", null)
      .is("completed_at", null),
    getTimeline(target),
    getPinned(target),
    supabase.from("follows").select("record_id").eq("user_id", viewer.id).eq("object", "client").eq("record_id", id).maybeSingle(),
  ]);
  for (const r of [client, matters, people, tasks, follow]) if (r.error) throw r.error;
  if (!client.data) return null;

  // Names for the matters' leads and the tasks' assignees, in one more read.
  const userIds = new Set<string>();
  for (const m of matters.data ?? []) if (m.lead_id) userIds.add(m.lead_id);
  for (const t of tasks.data ?? []) userIds.add(t.assignee_id);
  const profiles = userIds.size
    ? await supabase.from("profiles").select("id, display_name, email").in("id", [...userIds])
    : { data: [], error: null };
  if (profiles.error) throw profiles.error;
  const names = new Map(profiles.data.map((p) => [p.id, p.display_name || p.email || "Former member"]));
  const nameOf = (userId: string | null) => (userId ? (names.get(userId) ?? "Former member") : null);

  const numberOf = new Map((matters.data ?? []).map((m) => [m.id, m.number]));
  const matterNumber = (matterId: string | null) => (matterId ? (numberOf.get(matterId) ?? null) : null);

  const row = client.data as IndexRow & {
    domain: string | null;
    industry: string | null;
    source: string | null;
    address: string | null;
    client_since: string | null;
    ai_consent: boolean | null;
    originating_id: string | null;
    originating_name: string | null;
    deleted_at: string | null;
    deleted_by_name: string | null;
  };

  return {
    client: {
      ...toClientRow(row),
      domain: row.domain,
      industry: row.industry,
      source: row.source,
      address: row.address,
      clientSince: row.client_since,
      aiConsent: row.ai_consent,
      originatingId: row.originating_id,
      originatingName: row.originating_name,
      deleted: row.deleted_at
        ? {
            at: row.deleted_at,
            byName: row.deleted_by_name,
            restoreBy: new Date(Date.parse(row.deleted_at) + RESTORE_DAYS * 86_400_000).toISOString(),
          }
        : null,
    },
    matters: (matters.data ?? [])
      .map((m) => ({
        id: m.id,
        number: m.number,
        name: m.name,
        status: m.status,
        stage: m.status === "open" ? (m.work_stage?.name ?? null) : m.status === "intake" ? (m.intake_stage?.name ?? null) : null,
        practiceArea: m.practice_area,
        leadName: nameOf(m.lead_id),
        openedOn: m.opened_on,
        closedOn: m.closed_on,
        createdAt: m.created_at,
      }))
      .sort((x, y) => STATUS_ORDER[x.status] - STATUS_ORDER[y.status] || x.number.localeCompare(y.number, "en", { numeric: true })),
    // The primary contact first, then decision makers and billing, then everyone else, A to Z.
    people: (people.data ?? [])
      .map((p) => ({
        id: p.id,
        name: fullName(p.first_name, p.last_name),
        title: p.title,
        email: p.email,
        phone: p.phone,
        roles: p.client_roles as ContactRole[],
      }))
      .sort((x, y) => contactRank(x.roles) - contactRank(y.roles)),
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
        matterNumber: matterNumber(t.matter_id),
      })),
    timeline: firstPage.items,
    timelineNext: firstPage.next,
    pinned,
    following: follow.data !== null,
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
}

export function toLogChoices(record: Pick<ClientRecord, "matters" | "people">, members: Member[], viewerId: string): LogChoices {
  return {
    matters: record.matters.map((m) => ({ id: m.id, number: m.number, name: m.name })),
    people: record.people.map((p) => ({ id: p.id, name: p.name, phone: p.phone })),
    members: members.map((m) => ({ id: m.id, name: m.name })),
    viewerId,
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
