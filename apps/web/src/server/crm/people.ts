import "server-only";
import { searchFilter, type ClientStatus, type PersonQuery, type PersonSortKey } from "@spector/core";
import { cache } from "react";
import { createSupabase } from "@/server/supabase";
import { getViewer } from "@/server/viewer";
import type { ContactRole, LogChoices, TaskItem } from "./client-record";
import type { PartyRole } from "./conflicts";
import { firmMembers } from "./members";
import { getPersonRecord, toPersonLogChoices, type PersonDetail, type PersonMatter, type PersonRecord } from "./person-record";
import type { TimelineItem } from "./timeline";

/*
 * People, as HubSpot's contacts index: a row of `person_index` for each live person (a contact at a
 * client, or a party or counsel on a matter) and each live individual client, who opens as a client.
 * Read as the signed-in person, so the firm's walls apply.
 */

export interface PersonRow {
  id: string;
  /** "client" for an individual client: their name opens the client's record, not a person's. */
  record: "person" | "client";
  name: string;
  email: string | null;
  phone: string | null;
  title: string | null;
  company: string | null;
  /** The live client a person is a contact at; none for an individual client. */
  clientId: string | null;
  clientName: string | null;
  /** Where an individual client stands; null for a person. */
  status: ClientStatus | null;
  /** Their roles at their client. */
  contactRoles: ContactRole[];
  /** Their roles on the firm's matters, each once. */
  partyRoles: PartyRole[];
  lastActivityAt: string | null;
  createdAt: string;
}

const PERSON_COLUMNS =
  "id, record, name, email, phone, title, company, client_id, client_name, status, contact_roles, party_roles, last_activity_at, created_at";

/** The view's column behind each sort. Names sort folded, so "Álvarez" sits with the A's. */
const SORT_COLUMN: Record<PersonSortKey, string> = {
  name: "sort_name",
  client: "client_name",
  last_activity: "last_activity_at",
  created: "created_at",
};

type IndexRow = {
  id: string | null;
  record: string | null;
  name: string | null;
  email: string | null;
  phone: string | null;
  title: string | null;
  company: string | null;
  client_id: string | null;
  client_name: string | null;
  status: ClientStatus | null;
  contact_roles: string[] | null;
  party_roles: string[] | null;
  last_activity_at: string | null;
  created_at: string | null;
};

function toPersonRow(r: IndexRow): PersonRow {
  return {
    id: r.id!,
    record: r.record === "client" ? "client" : "person",
    name: r.name ?? "",
    email: r.email,
    phone: r.phone,
    title: r.title,
    company: r.company,
    clientId: r.client_id,
    clientName: r.client_name,
    status: r.status,
    contactRoles: (r.contact_roles ?? []) as ContactRole[],
    partyRoles: (r.party_roles ?? []) as PartyRole[],
    lastActivityAt: r.last_activity_at,
    createdAt: r.created_at!,
  };
}

/**
 * One page of People for the view, search, roles and sort. A page past the end (a hand-edited
 * URL, or a filter that shrank the list) shows the last page instead.
 */
export async function listPeople(query: PersonQuery): Promise<{ rows: PersonRow[]; total: number; page: number }> {
  const [viewer, supabase] = await Promise.all([getViewer(), createSupabase()]);

  /** The view's rows that match, counted; `head` counts without fetching them. */
  const matching = (head = false) => {
    let q = supabase.from("person_index").select(PERSON_COLUMNS, { count: "exact", head }).eq("workspace_id", viewer.firm.id);
    if (query.view === "contacts") q = q.eq("record", "person").not("client_id", "is", null);
    else if (query.view === "individuals") q = q.eq("record", "client");
    else if (query.view === "parties") q = q.filter("party_roles", "neq", "{}");
    // Each .or() is its own condition, so the search and the roles both apply.
    const search = searchFilter(query.q, { matterNumbers: false });
    if (search) q = q.or(search);
    if (query.role.length) {
      const roles = `{${query.role.join(",")}}`;
      q = q.or(`contact_roles.ov.${roles},party_roles.ov.${roles}`);
    }
    return q;
  };

  const fetchPage = (page: number) => {
    let q = matching();
    // Empty values sort last whichever way, as in HubSpot; then by name, then by id, so pages never overlap.
    for (const s of query.sort) q = q.order(SORT_COLUMN[s.key], { ascending: s.dir === "asc", nullsFirst: false });
    if (!query.sort.some((s) => s.key === "name")) q = q.order("sort_name", { ascending: true });
    const from = (page - 1) * query.pageSize;
    return q.order("id", { ascending: true }).range(from, from + query.pageSize - 1);
  };

  let page = query.page;
  let result = await fetchPage(page);
  const pastTheEnd = result.error?.code === "PGRST103" || (!result.error && result.data.length === 0 && page > 1);
  if (pastTheEnd) {
    const counted = await matching(true);
    if (counted.error) throw counted.error;
    page = Math.max(1, Math.ceil((counted.count ?? 0) / query.pageSize));
    result = await fetchPage(page);
  }
  if (result.error) throw result.error;
  return { rows: (result.data as IndexRow[]).map(toPersonRow), total: result.count ?? 0, page };
}

/** How many people the firm has, individual clients included: the header shows it. */
export const peopleCount = cache(async (): Promise<number> => {
  const [viewer, supabase] = await Promise.all([getViewer(), createSupabase()]);
  const { count, error } = await supabase.from("person_index").select("id", { count: "exact", head: true }).eq("workspace_id", viewer.firm.id);
  if (error) throw error;
  return count ?? 0;
});

/** How many matters and open tasks the preview lists; the record has the rest. */
const SUMMARY_LIMIT = 5;
/** The latest activity the preview shows, after the pinned note. */
const RECENT_LIMIT = 3;

/** What the preview beside People shows: the top of the person's record, trimmed to fit a side panel. */
export interface PersonSummary {
  person: PersonDetail;
  client: PersonRecord["client"];
  /** One row per matter and role, as on the record. */
  matters: PersonMatter[];
  matterCount: number;
  upcoming: TaskItem[];
  upcomingCount: number;
  /** The pinned note first, then the latest activity. */
  recent: TimelineItem[];
  /** When it was read, and the firm's time zone: "Due today" and every time are read against these. */
  asOf: string;
  timeZone: string;
  /** For Note, Log call and Task in the preview. */
  choices: LogChoices;
}

/** The preview's summary of a person, or null when the reader can't see them or they were deleted. */
export async function getPersonSummary(id: string): Promise<PersonSummary | null> {
  const [record, viewer, members] = await Promise.all([getPersonRecord(id), getViewer(), firmMembers()]);
  if (!record || record.deleted) return null;
  const latest = record.timeline.filter((i) => !(i.kind === "note" && i.pinned)).slice(0, RECENT_LIMIT);
  return {
    person: record.person,
    client: record.client,
    matters: record.matters.slice(0, SUMMARY_LIMIT),
    matterCount: record.matters.length,
    upcoming: record.upcoming.slice(0, SUMMARY_LIMIT),
    upcomingCount: record.upcoming.length,
    recent: record.pinned ? [record.pinned, ...latest] : latest,
    asOf: new Date().toISOString(),
    timeZone: viewer.firm.timezone,
    choices: toPersonLogChoices(record, members, viewer.id),
  };
}
