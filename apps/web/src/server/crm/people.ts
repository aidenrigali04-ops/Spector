import "server-only";
import { PERSON_PROPERTIES, type ClientStatus, type PersonQuery, type PersonSortKey } from "@spector/core";
import { cache } from "react";
import type { Queryable } from "@spector/db";
import { asViewer, row } from "@/server/sql";
import { getViewer, type Viewer } from "@/server/viewer";
import { customOrderSql, shownCustomSql } from "./custom-properties";
import { filterSql, type IndexRead } from "./filters";
import { countOf, indexOrder, pageOf, Where } from "./query";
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
  /** Its values of the firm's own properties the table shows, by key; none for the rest. */
  custom: Record<string, unknown>;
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
  custom?: Record<string, unknown> | null;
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
    custom: r.custom ?? {},
  };
}

/**
 * One page of People for the view, search, roles and sort. A page past the end (a hand-edited
 * URL, or a filter that shrank the list) shows the last page instead.
 */
/**
 * Narrows `where` over person_index to the reader's firm and the address's view, search, roles, More
 * chips and Advanced filters' groups: the table, bulk work and export read the same people.
 */
export async function narrowPeople(q: Queryable, where: Where, query: PersonQuery, viewer: Viewer): Promise<Where> {
  where.and(`workspace_id = ${where.p(viewer.firm.id)}`);
  if (query.view === "contacts") where.and("record = 'person' and client_id is not null");
  else if (query.view === "individuals") where.and("record = 'client'");
  else if (query.view === "parties") where.and("party_roles <> '{}'");
  where.search(query.q, { matterNumbers: false });
  if (query.role.length) {
    const roles = where.p(query.role);
    where.and(`contact_roles::text[] && ${roles}::text[] or party_roles::text[] && ${roles}::text[]`);
  }
  const filters = await filterSql(q, viewer, "person", query, PERSON_PROPERTIES, where);
  if (filters) where.and(filters);
  return where;
}

/** The order a list of people reads in: the address's sorts, then by name, then by id, so pages never overlap. */
export const personOrder = (query: PersonQuery, custom: ReadonlyMap<string, string> = new Map()) =>
  indexOrder(query.sort, SORT_COLUMN, custom, { key: "name", sql: "sort_name asc" });

export async function listPeople(query: PersonQuery, read: IndexRead = {}): Promise<{ rows: PersonRow[]; total: number; page: number }> {
  return asViewer(async (q, viewer) => {
    const where = await narrowPeople(q, new Where(), query, viewer);
    if (read.ids) where.and(`id = any(${where.p([...read.ids])}::uuid[])`);
    const got = await pageOf<IndexRow>(q, {
      from: "public.person_index",
      columns: `${PERSON_COLUMNS}, ${await shownCustomSql(q, viewer, "person", query.cols)}`,
      where,
      order: personOrder(query, await customOrderSql(q, viewer, "person", query.sort)),
      page: query.page,
      pageSize: read.pageSize ?? query.pageSize,
    });
    return { rows: got.rows.map(toPersonRow), total: got.total, page: got.page };
  });
}

/** How many people the firm has, individual clients included: the header shows it. */
export const peopleCount = cache(async (): Promise<number> =>
  asViewer(async (q, viewer) => {
    const where = new Where();
    where.and(`workspace_id = ${where.p(viewer.firm.id)}`);
    return countOf(q, "public.person_index", where);
  }),
);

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

/** Someone in People with this email, whatever its case: who to point to instead of entering them twice. */
export async function personWithEmail(q: Queryable, firm: string, email: string): Promise<{ name: string; clientId: string | null } | null> {
  const p = await row<{ first_name: string; last_name: string | null; client_id: string | null }>(
    q,
    "select first_name, last_name, client_id from public.people where workspace_id = $1 and deleted_at is null and lower(email) = lower($2) limit 1",
    [firm, email],
  );
  return p ? { name: [p.first_name, p.last_name].filter(Boolean).join(" "), clientId: p.client_id } : null;
}
