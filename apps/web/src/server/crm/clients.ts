import "server-only";
import { unstable_rethrow } from "next/navigation";
import { activityBounds, CLIENT_PROPERTIES, CLIENT_TABLE, shownColumns, type ClientQuery, type ClientSortKey, type ClientStatus } from "@spector/core";
import type { Queryable } from "@spector/db";
import { cache } from "react";
import { asViewer, rows } from "@/server/sql";
import { withProfileAreas } from "@/server/firm-profile";
import { formChoices, type FormChoice } from "../intake-forms";
import { formReady, type FormReady } from "@/server/intake-links";
import { getViewer, type Viewer } from "@/server/viewer";
import { customOrderSql, shownCustomSql } from "./custom-properties";
import { filterSql, type IndexRead } from "./filters";
import { canPaste } from "./paste";
import { countOf, indexOrder, pageOf, Where } from "./query";

/** One client as the index shows it: a row of `client_index`, the firm's live clients. */
export interface ClientRow {
  id: string;
  kind: "organization" | "person";
  name: string;
  email: string | null;
  phone: string | null;
  status: ClientStatus;
  responsibleId: string | null;
  responsibleName: string | null;
  practiceArea: string | null;
  openMatters: number;
  intakeMatters: number;
  overdueTasks: number;
  unansweredEmails: number;
  /** Its live matters that have sat in their stage past the stage's limit. */
  stalledMatters: number;
  /** Its open invoices past their due date, and what is due on every open one. 0 for a reader who doesn't see billing, and where no column shows them. */
  overdueInvoices: number;
  dueCents: number;
  lastActivityAt: string | null;
  createdAt: string;
  originatingId: string | null;
  originatingName: string | null;
  domain: string | null;
  industry: string | null;
  source: string | null;
  address: string | null;
  /** A calendar date, "2021-03-15". */
  clientSince: string | null;
  /** Whether the client agreed to Spector reading their files; null when no one has asked. */
  aiConsent: boolean | null;
  /** Its values of the firm's own properties the table shows, by key; none for the rest. */
  custom: Record<string, unknown>;
}

export interface Option {
  value: string;
  label: string;
}

export const CLIENT_COLUMNS =
  "id, kind, name, email, phone, status, responsible_id, responsible_name, practice_area, open_matters, intake_matters, overdue_tasks, unanswered_emails, stalled_matters, last_activity_at, created_at, originating_id, originating_name, domain, industry, source, address, client_since, ai_consent";

/** The view's column behind each sort. Names sort folded, so "Álvarez" sits with the A's. */
const SORT_COLUMN: Record<ClientSortKey, string> = {
  name: "sort_name",
  attorney: "responsible_name",
  status: "status",
  matters: "open_matters",
  last_activity: "last_activity_at",
  created: "created_at",
};

/**
 * An overdue invoice the reader can see, overdue tasks, a client email left unanswered for two days, or a matter stalled
 * in its stage: what core's `attention` filter says of the view's counts. The firm's overdue invoices are found once and
 * not counted for every client, and first, so the client of one is asked nothing more.
 */
const needsAttention = (where: Where, firmId: string) => {
  const firm = where.p(firmId);
  return `id in (select i.client_id from public.invoices i where i.workspace_id = ${firm} and i.status = 'open' and i.due_on < (select private.billing_today(${firm})))
          or overdue_tasks > 0 or unanswered_emails > 0 or stalled_matters > 0`;
};

export type IndexRow = {
  id: string | null;
  kind: "organization" | "person" | null;
  name: string | null;
  email: string | null;
  phone: string | null;
  status: ClientStatus | null;
  responsible_id: string | null;
  responsible_name: string | null;
  practice_area: string | null;
  open_matters: number | null;
  intake_matters: number | null;
  overdue_tasks: number | null;
  unanswered_emails: number | null;
  stalled_matters: number | null;
  overdue_invoices?: number | string | null;
  due_cents?: number | string | null;
  last_activity_at: string | null;
  created_at: string | null;
  originating_id: string | null;
  originating_name: string | null;
  domain: string | null;
  industry: string | null;
  source: string | null;
  address: string | null;
  client_since: string | null;
  ai_consent: boolean | null;
  custom?: Record<string, unknown> | null;
};

export function toClientRow(r: IndexRow): ClientRow {
  return {
    id: r.id!,
    kind: r.kind ?? "organization",
    name: r.name ?? "",
    email: r.email,
    phone: r.phone,
    status: r.status ?? "client",
    responsibleId: r.responsible_id,
    responsibleName: r.responsible_name,
    practiceArea: r.practice_area,
    openMatters: r.open_matters ?? 0,
    intakeMatters: r.intake_matters ?? 0,
    overdueTasks: r.overdue_tasks ?? 0,
    unansweredEmails: r.unanswered_emails ?? 0,
    stalledMatters: r.stalled_matters ?? 0,
    overdueInvoices: Number(r.overdue_invoices ?? 0),
    dueCents: Number(r.due_cents ?? 0),
    lastActivityAt: r.last_activity_at,
    createdAt: r.created_at!,
    originatingId: r.originating_id,
    originatingName: r.originating_name,
    domain: r.domain,
    industry: r.industry,
    source: r.source,
    address: r.address,
    clientSince: r.client_since,
    aiConsent: r.ai_consent,
    custom: r.custom ?? {},
  };
}

/**
 * Narrows `where` over client_index to the reader's firm and the address's view, search, quick filters,
 * More chips and Advanced filters' groups: the table, bulk work and export read the same clients.
 */
export async function narrowClients(q: Queryable, where: Where, query: ClientQuery, viewer: Viewer, now = new Date()): Promise<Where> {
  where.and(`workspace_id = ${where.p(viewer.firm.id)}`);
  const filters = await filterSql(q, viewer, "client", query, CLIENT_PROPERTIES, where);
  if (filters) where.and(filters);
  if (query.view === "mine") where.and(`responsible_id = ${where.p(viewer.id)}`);
  else if (query.view === "leads") where.and("status = 'lead'");
  else if (query.view === "attention") where.and(needsAttention(where, viewer.firm.id));
  where.search(query.q);
  if (query.attorney.length) where.and(`responsible_id = any(${where.p(query.attorney)}::uuid[])`);
  if (query.status.length) where.and(`status::text = any(${where.p(query.status)}::text[])`);
  if (query.practice.length) where.and(`practice_area = any(${where.p(query.practice)}::text[])`);
  if (query.activity) {
    const bounds = activityBounds(query.activity, now, viewer.firm.timezone);
    if ("after" in bounds) where.and(`last_activity_at >= ${where.p(bounds.after)}::timestamptz`);
    else if ("before" in bounds) where.and(`last_activity_at < ${where.p(bounds.before)}::timestamptz`);
    else where.and("last_activity_at is null");
  }
  return where;
}

/** The order a list of clients reads in: the address's sorts, then by name, then by id, so pages never overlap. */
export const clientOrder = (query: ClientQuery, custom: ReadonlyMap<string, string> = new Map()) =>
  indexOrder(query.sort, SORT_COLUMN, custom, { key: "name", sql: "sort_name asc" });

/**
 * One page of the firm's clients for the index's view, search, filters and sort; `read` narrows it to
 * a selection or changes how many a page holds. A page past the end (a hand-edited URL, or a filter
 * that shrank the list) shows the last page instead.
 */
export async function listClients(query: ClientQuery, read: IndexRead = {}): Promise<{ rows: ClientRow[]; total: number; page: number }> {
  return asViewer(async (q, viewer) => {
    const where = await narrowClients(q, new Where(), query, viewer);
    if (read.ids) where.and(`id = any(${where.p([...read.ids])}::uuid[])`);
    // Adding up each client's invoices takes time, so only for a table that shows them.
    const owed = shownColumns(CLIENT_TABLE, query.cols, query.view).some((c) => c.key === "due" || c.key === "attention");
    const got = await pageOf<IndexRow>(q, {
      from: "public.client_index",
      columns: `${CLIENT_COLUMNS}, ${owed ? "overdue_invoices, due_cents, " : ""}${await shownCustomSql(q, viewer, "client", query.cols)}`,
      where,
      order: clientOrder(query, await customOrderSql(q, viewer, "client", query.sort)),
      page: query.page,
      pageSize: read.pageSize ?? query.pageSize,
    });
    return { rows: got.rows.map(toClientRow), total: got.total, page: got.page };
  });
}

/** How many clients the firm has, and how many need attention: the header and the tab show them. */
export const clientCounts = cache(async (): Promise<{ total: number; attention: number }> =>
  asViewer(async (q, viewer) => {
    const all = new Where();
    all.and(`workspace_id = ${all.p(viewer.firm.id)}`);
    const attention = new Where();
    attention.and(`workspace_id = ${attention.p(viewer.firm.id)}`).and(needsAttention(attention, viewer.firm.id));
    return { total: await countOf(q, "public.client_index", all), attention: await countOf(q, "public.client_index", attention) };
  }),
);

/**
 * What the quick filters offer: the firm's attorneys (owners, admins, attorneys, and anyone else
 * already responsible for a client), you first; and the practice areas the firm's clients are in.
 */
export const clientFacets = cache(async (): Promise<{ attorneys: Option[]; practices: string[] }> =>
  asViewer(async (q, viewer) => {
    const facets = (
      await rows<{ practice_areas: string[]; responsible_ids: string[] }>(q, "select * from public.client_facets($1)", [viewer.firm.id])
    )[0] ?? { practice_areas: [], responsible_ids: [] };
    const people = await rows<{ id: string; label: string }>(
      q,
      `select m.user_id as id, coalesce(nullif(p.display_name, ''), p.email, 'Former member') as label
       from public.workspace_members m left join public.profiles p on p.id = m.user_id
       where m.workspace_id = $1 and (m.role in ('owner', 'admin', 'attorney') or m.user_id = any($2::uuid[]))`,
      [viewer.firm.id, facets.responsible_ids],
    );
    const attorneys = people
      .map((p) => ({ value: p.id, label: p.label }))
      .sort((a, b) => Number(b.value === viewer.id) - Number(a.value === viewer.id) || a.label.localeCompare(b.label));
    const practices = [...facets.practice_areas].sort((a, b) => a.localeCompare(b));
    return { attorneys, practices };
  }),
);

/** A client as Create matter's picker offers it: enough to suggest the new matter's number, area and lead. */
export interface PickableClient {
  id: string;
  name: string;
  kind: "organization" | "person";
  status: ClientStatus;
  practiceArea: string | null;
  responsibleId: string | null;
  /** Its matters' numbers, deleted ones too, oldest first: the suggestion follows them and never repeats one. */
  numbers: string[];
}

/** How many clients the picker lists at once; typing more narrows them. */
const PICK_LIMIT = 8;

/** The firm's live clients matching a search, A to Z; with no search, the first of them. */
export async function pickableClients(search: string): Promise<PickableClient[]> {
  return asViewer(async (q, viewer) => {
    const where = new Where();
    where.and(`workspace_id = ${where.p(viewer.firm.id)}`).search(search.slice(0, 200));
    const data = await rows<{
      id: string;
      kind: "organization" | "person" | null;
      name: string | null;
      status: ClientStatus | null;
      practice_area: string | null;
      responsible_id: string | null;
    }>(
      q,
      `select id, kind, name, status, practice_area, responsible_id from public.client_index ${where}
       order by sort_name asc, id asc limit ${PICK_LIMIT}`,
      where.params,
    );
    // The index counts live matters only; a deleted matter keeps its number until it's removed for good.
    const had = data.length
      ? await rows<{ client_id: string; number: string }>(
          q,
          "select client_id, number from public.matters where workspace_id = $1 and client_id = any($2::uuid[]) order by created_at, number",
          [viewer.firm.id, data.map((c) => c.id)],
        )
      : [];
    const numbersOf = new Map<string, string[]>();
    for (const m of had) numbersOf.set(m.client_id, [...(numbersOf.get(m.client_id) ?? []), m.number]);
    return data.map((c) => ({
      id: c.id,
      name: c.name ?? "",
      kind: c.kind ?? "organization",
      status: c.status ?? "client",
      practiceArea: c.practice_area,
      responsibleId: c.responsible_id,
      numbers: numbersOf.get(c.id) ?? [],
    }));
  });
}

/** What Create client offers: the firm's attorneys (you first), its practice areas, and who you are. */
export interface CreateClientOptions {
  attorneys: Option[];
  practices: string[];
  viewerId: string;
  /** Whether the firm's intake form can be sent from here. */
  form: FormReady;
  /** What there is to send; empty for a firm with only Spector's own form. */
  forms: FormChoice[];
  /** Whether the form can be filled in from something pasted. */
  paste?: boolean;
}

/**
 * Create client's choices. Started by the page without waiting, so the sheet opens with them ready;
 * if they can't be read, the sheet still works, with Unassigned and a blank practice area.
 */
export async function createClientOptions(): Promise<CreateClientOptions> {
  try {
    const [{ attorneys, practices }, viewer, form, forms] = await Promise.all([clientFacets(), getViewer(), formReady(), formChoices()]);
    return { attorneys, practices: await withProfileAreas(practices), viewerId: viewer.id, form, forms, paste: canPaste() };
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Couldn't read Create client's choices", err);
    return { attorneys: [], practices: [], viewerId: "", form: "unpublished", forms: [] };
  }
}
