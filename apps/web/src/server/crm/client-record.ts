import "server-only";
import { cache } from "react";
import { createSupabase } from "@/server/supabase";
import { getViewer } from "@/server/viewer";
import { CLIENT_COLUMNS, toClientRow, type ClientRow, type IndexRow } from "./clients";

/*
 * One client's record, as its page shows it: who they are, their matters and people, what's due,
 * and what has happened. Everything is read as the signed-in person, so the firm's walls and each
 * person's mailbox apply: Rachel sees the email threads filed from her mailbox, and no one else's.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** How far back the timeline reads for now. Paging through older activity arrives with Slice 2. */
const TIMELINE_LIMIT = 200;

export interface ClientDetail extends ClientRow {
  domain: string | null;
  industry: string | null;
  source: string | null;
  address: string | null;
  /** A calendar date, "2021-03-15". */
  clientSince: string | null;
  /** Whether the client agreed to Specter reading their files; null when no one has asked. */
  aiConsent: boolean | null;
  originatingName: string | null;
}

export type MatterStatus = "intake" | "open" | "closed";

export interface MatterSummary {
  id: string;
  number: string;
  name: string;
  status: MatterStatus;
  stage: string | null;
  practiceArea: string | null;
  leadName: string | null;
  /** Calendar dates. */
  openedOn: string;
  closedOn: string | null;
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
  dueAt: string | null;
  assigneeName: string | null;
  matterNumber: string | null;
}

interface Happened {
  id: string;
  /** When it happened: a note's time, a call's, the last message in a thread, a task's completion. */
  at: string;
  matterNumber: string | null;
}

export type TimelineItem =
  | (Happened & { kind: "note"; by: string | null; body: string; pinned: boolean })
  | (Happened & {
      kind: "call";
      by: string | null;
      title: string | null;
      body: string;
      direction: "inbound" | "outbound" | null;
      outcome: string | null;
      durationMinutes: number | null;
    })
  | (Happened & { kind: "meeting"; by: string | null; title: string | null; body: string; durationMinutes: number | null })
  | (Happened & { kind: "email"; subject: string; messages: number; lastFrom: string; lastInbound: boolean; lastBody: string })
  | (Happened & { kind: "task"; by: string | null; title: string });

export type TimelineKind = TimelineItem["kind"];

export interface ClientRecord {
  client: ClientDetail;
  matters: MatterSummary[];
  people: PersonSummary[];
  /** Open tasks, soonest due first; those with no due date last. */
  upcoming: TaskItem[];
  /** Newest first. */
  timeline: TimelineItem[];
}

const DETAIL_COLUMNS = `${CLIENT_COLUMNS}, domain, industry, source, address, client_since, ai_consent, originating_name`;

const STATUS_ORDER: Record<MatterStatus, number> = { open: 0, intake: 1, closed: 2 };

const fullName = (first: string, last: string | null) => (last ? `${first} ${last}` : first);

const contactRank = (roles: ContactRole[]) => (roles.includes("primary_contact") ? 0 : roles.length ? 1 : 2);

/**
 * The client's record, or null when there's no such client for this person: a malformed id, one
 * that never existed, a deleted client, or another firm's (the database's walls decide).
 */
export const getClientRecord = cache(async (id: string): Promise<ClientRecord | null> => {
  if (!UUID.test(id)) return null;
  const [viewer, supabase] = await Promise.all([getViewer(), createSupabase()]);
  const firm = viewer.firm.id;

  const [client, matters, people, tasks, activities, threads, pin] = await Promise.all([
    supabase.from("client_index").select(DETAIL_COLUMNS).eq("workspace_id", firm).eq("id", id).maybeSingle(),
    supabase
      .from("matters")
      .select("id, number, name, status, stage, practice_area, lead_id, opened_on, closed_on")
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
    supabase
      .from("tasks")
      .select("id, title, due_at, assignee_id, matter_id, completed_at, completed_by")
      .eq("workspace_id", firm)
      .eq("client_id", id)
      .is("deleted_at", null)
      .order("completed_at", { ascending: false, nullsFirst: true })
      .limit(TIMELINE_LIMIT),
    supabase
      .from("activities")
      .select("id, kind, occurred_at, title, body, direction, outcome, duration_minutes, created_by, matter_id")
      .eq("workspace_id", firm)
      .eq("client_id", id)
      .is("deleted_at", null)
      .order("occurred_at", { ascending: false })
      .limit(TIMELINE_LIMIT),
    supabase
      .from("mail_threads")
      .select("id, subject, last_message_at, matter_id, mail_messages(direction, from_name, from_address, sent_at, body_text)")
      .eq("workspace_id", firm)
      .eq("client_id", id)
      .order("last_message_at", { ascending: false })
      .limit(TIMELINE_LIMIT),
    // The client's own pin: a note about one of its matters can be pinned there instead.
    supabase.from("record_pins").select("activity_id").eq("workspace_id", firm).eq("object", "client").eq("record_id", id).maybeSingle(),
  ]);
  for (const r of [client, matters, people, tasks, activities, threads, pin]) if (r.error) throw r.error;
  if (!client.data) return null;

  // Names for everyone the record mentions, in one more read.
  const userIds = new Set<string>();
  for (const m of matters.data ?? []) if (m.lead_id) userIds.add(m.lead_id);
  for (const t of tasks.data ?? []) {
    userIds.add(t.assignee_id);
    if (t.completed_by) userIds.add(t.completed_by);
  }
  for (const a of activities.data ?? []) userIds.add(a.created_by);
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
    originating_name: string | null;
  };

  const timeline: TimelineItem[] = [];
  for (const a of activities.data ?? []) {
    const base = { id: a.id, at: a.occurred_at, matterNumber: matterNumber(a.matter_id), by: nameOf(a.created_by), body: a.body };
    if (a.kind === "note") timeline.push({ ...base, kind: "note", pinned: a.id === pin.data?.activity_id });
    else if (a.kind === "call")
      timeline.push({
        ...base,
        kind: "call",
        title: a.title,
        direction: a.direction as "inbound" | "outbound" | null,
        outcome: a.outcome,
        durationMinutes: a.duration_minutes,
      });
    else timeline.push({ ...base, kind: "meeting", title: a.title, durationMinutes: a.duration_minutes });
  }
  for (const t of threads.data ?? []) {
    const messages = [...(t.mail_messages ?? [])].sort((x, y) => y.sent_at.localeCompare(x.sent_at));
    const last = messages[0];
    timeline.push({
      kind: "email",
      id: t.id,
      at: t.last_message_at,
      matterNumber: matterNumber(t.matter_id),
      subject: t.subject || "(no subject)",
      messages: messages.length,
      lastFrom: last ? last.from_name || last.from_address : "",
      lastInbound: last?.direction === "inbound",
      lastBody: last?.body_text ?? "",
    });
  }
  for (const t of tasks.data ?? []) {
    if (t.completed_at) {
      timeline.push({ kind: "task", id: t.id, at: t.completed_at, matterNumber: matterNumber(t.matter_id), by: nameOf(t.completed_by), title: t.title });
    }
  }
  timeline.sort((x, y) => y.at.localeCompare(x.at) || x.id.localeCompare(y.id));

  return {
    client: {
      ...toClientRow(row),
      domain: row.domain,
      industry: row.industry,
      source: row.source,
      address: row.address,
      clientSince: row.client_since,
      aiConsent: row.ai_consent,
      originatingName: row.originating_name,
    },
    matters: (matters.data ?? [])
      .map((m) => ({
        id: m.id,
        number: m.number,
        name: m.name,
        status: m.status,
        stage: m.stage,
        practiceArea: m.practice_area,
        leadName: nameOf(m.lead_id),
        openedOn: m.opened_on,
        closedOn: m.closed_on,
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
      .filter((t) => !t.completed_at)
      .sort((x, y) => (x.due_at ?? "9999").localeCompare(y.due_at ?? "9999"))
      .map((t) => ({ id: t.id, title: t.title, dueAt: t.due_at, assigneeName: nameOf(t.assignee_id), matterNumber: matterNumber(t.matter_id) })),
    timeline,
  };
});

/** How many matters, people and open tasks the preview lists; the record has the rest. */
const SUMMARY_LIMIT = 5;
/** The latest activity the preview shows, after any pinned notes (at most two). */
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
  /** Pinned notes first, then the latest activity. */
  recent: TimelineItem[];
  /** When it was read, and the firm's time zone: "Due today" and every time are read against these. */
  asOf: string;
  timeZone: string;
}

/** The preview's summary of a client, or null when the person can't see them (as getClientRecord). */
export async function getClientSummary(id: string): Promise<ClientSummary | null> {
  const [record, viewer] = await Promise.all([getClientRecord(id), getViewer()]);
  if (!record) return null;
  const pinned = record.timeline.filter((i) => i.kind === "note" && i.pinned).slice(0, 2);
  const latest = record.timeline.filter((i) => !(i.kind === "note" && i.pinned)).slice(0, RECENT_LIMIT);
  return {
    client: record.client,
    matters: record.matters.slice(0, SUMMARY_LIMIT),
    matterCount: record.matters.length,
    people: record.people.slice(0, SUMMARY_LIMIT),
    peopleCount: record.people.length,
    upcoming: record.upcoming.slice(0, SUMMARY_LIMIT),
    upcomingCount: record.upcoming.length,
    recent: [...pinned, ...latest],
    asOf: new Date().toISOString(),
    timeZone: viewer.firm.timezone,
  };
}
