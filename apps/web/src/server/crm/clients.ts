import "server-only";
import { unstable_rethrow } from "next/navigation";
import { activityBounds, searchFilter, type ClientQuery, type ClientSortKey, type ClientStatus } from "@specter/core";
import { cache } from "react";
import { createSupabase } from "@/server/supabase";
import { getViewer } from "@/server/viewer";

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
  lastActivityAt: string | null;
  createdAt: string;
}

export interface Option {
  value: string;
  label: string;
}

export const CLIENT_COLUMNS =
  "id, kind, name, email, phone, status, responsible_id, responsible_name, practice_area, open_matters, intake_matters, overdue_tasks, unanswered_emails, stalled_matters, last_activity_at, created_at";

/** The view's column behind each sort. Names sort folded, so "Álvarez" sits with the A's. */
const SORT_COLUMN: Record<ClientSortKey, string> = {
  name: "sort_name",
  attorney: "responsible_name",
  status: "status",
  matters: "open_matters",
  last_activity: "last_activity_at",
  created: "created_at",
};

/** Overdue tasks, a client email left unanswered for two days, or a matter stalled in its stage. */
const NEEDS_ATTENTION = "overdue_tasks.gt.0,unanswered_emails.gt.0,stalled_matters.gt.0";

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
  last_activity_at: string | null;
  created_at: string | null;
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
    lastActivityAt: r.last_activity_at,
    createdAt: r.created_at!,
  };
}

/**
 * One page of the firm's clients for the index's view, search, filters and sort. A page past the
 * end (a hand-edited URL, or a filter that shrank the list) shows the last page instead.
 */
export async function listClients(query: ClientQuery): Promise<{ rows: ClientRow[]; total: number; page: number }> {
  const [viewer, supabase] = await Promise.all([getViewer(), createSupabase()]);
  const now = new Date();

  /** The view's rows that match, counted; `head` counts without fetching them. */
  const matching = (head = false) => {
    let q = supabase.from("client_index").select(CLIENT_COLUMNS, { count: "exact", head }).eq("workspace_id", viewer.firm.id);
    if (query.view === "mine") q = q.eq("responsible_id", viewer.id);
    else if (query.view === "leads") q = q.eq("status", "lead");
    else if (query.view === "attention") q = q.or(NEEDS_ATTENTION);
    const search = searchFilter(query.q);
    if (search) q = q.or(search);
    if (query.attorney.length) q = q.in("responsible_id", query.attorney);
    if (query.status.length) q = q.in("status", query.status);
    if (query.practice.length) q = q.in("practice_area", query.practice);
    if (query.activity) {
      const bounds = activityBounds(query.activity, now, viewer.firm.timezone);
      if ("after" in bounds) q = q.gte("last_activity_at", bounds.after);
      else if ("before" in bounds) q = q.lt("last_activity_at", bounds.before);
      else q = q.is("last_activity_at", null);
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
  return { rows: (result.data as IndexRow[]).map(toClientRow), total: result.count ?? 0, page };
}

/** How many clients the firm has, and how many need attention: the header and the tab show them. */
export const clientCounts = cache(async (): Promise<{ total: number; attention: number }> => {
  const [viewer, supabase] = await Promise.all([getViewer(), createSupabase()]);
  const count = (attention: boolean) => {
    const q = supabase.from("client_index").select("id", { count: "exact", head: true }).eq("workspace_id", viewer.firm.id);
    return attention ? q.or(NEEDS_ATTENTION) : q;
  };
  const [all, attention] = await Promise.all([count(false), count(true)]);
  if (all.error) throw all.error;
  if (attention.error) throw attention.error;
  return { total: all.count ?? 0, attention: attention.count ?? 0 };
});

/**
 * What the quick filters offer: the firm's attorneys (owners, admins, attorneys, and anyone else
 * already responsible for a client), you first; and the practice areas the firm's clients are in.
 */
export const clientFacets = cache(async (): Promise<{ attorneys: Option[]; practices: string[] }> => {
  const [viewer, supabase] = await Promise.all([getViewer(), createSupabase()]);
  const [members, facets] = await Promise.all([
    supabase.from("workspace_members").select("user_id, role").eq("workspace_id", viewer.firm.id),
    // One row however large the firm: a plain read of every client stops at PostgREST's 1,000 rows.
    supabase.rpc("client_facets", { ws: viewer.firm.id }).single(),
  ]);
  if (members.error) throw members.error;
  if (facets.error) throw facets.error;

  const responsible = new Set(facets.data.responsible_ids);
  const ids = members.data
    .filter((m) => m.role === "owner" || m.role === "admin" || m.role === "attorney" || responsible.has(m.user_id))
    .map((m) => m.user_id);
  const profiles = ids.length ? await supabase.from("profiles").select("id, display_name, email").in("id", ids) : { data: [], error: null };
  if (profiles.error) throw profiles.error;

  const attorneys = profiles.data
    .map((p) => ({ value: p.id, label: p.display_name || p.email || "Former member" }))
    .sort((a, b) => Number(b.value === viewer.id) - Number(a.value === viewer.id) || a.label.localeCompare(b.label));
  const practices = [...facets.data.practice_areas].sort((a, b) => a.localeCompare(b));
  return { attorneys, practices };
});

/** A client as Create matter's picker offers it: enough to suggest the new matter's number, area and lead. */
export interface PickableClient {
  id: string;
  name: string;
  kind: "organization" | "person";
  status: ClientStatus;
  practiceArea: string | null;
  responsibleId: string | null;
  /** Its matters' numbers, deleted ones too: the suggestion follows them and never repeats one. */
  numbers: string[];
}

/** How many clients the picker lists at once; typing more narrows them. */
const PICK_LIMIT = 8;

/** The firm's live clients matching a search, A to Z; with no search, the first of them. */
export async function pickableClients(q: string): Promise<PickableClient[]> {
  const [viewer, supabase] = await Promise.all([getViewer(), createSupabase()]);
  let query = supabase
    .from("client_index")
    .select("id, kind, name, status, practice_area, responsible_id, matter_numbers")
    .eq("workspace_id", viewer.firm.id);
  const search = searchFilter(q.slice(0, 200));
  if (search) query = query.or(search);
  const { data, error } = await query.order("sort_name", { ascending: true }).order("id", { ascending: true }).limit(PICK_LIMIT);
  if (error) throw error;
  return data.map((c) => ({
    id: c.id!,
    name: c.name ?? "",
    kind: c.kind ?? "organization",
    status: c.status ?? "client",
    practiceArea: c.practice_area,
    responsibleId: c.responsible_id,
    numbers: (c.matter_numbers ?? "").split(" ").filter(Boolean),
  }));
}

/** What Create client offers: the firm's attorneys (you first), its practice areas, and who you are. */
export interface CreateClientOptions {
  attorneys: Option[];
  practices: string[];
  viewerId: string;
}

/**
 * Create client's choices. Started by the page without waiting, so the sheet opens with them ready;
 * if they can't be read, the sheet still works, with Unassigned and a blank practice area.
 */
export async function createClientOptions(): Promise<CreateClientOptions> {
  try {
    const [{ attorneys, practices }, viewer] = await Promise.all([clientFacets(), getViewer()]);
    return { attorneys, practices, viewerId: viewer.id };
  } catch (err) {
    unstable_rethrow(err);
    console.error("[specter] Couldn't read Create client's choices", err);
    return { attorneys: [], practices: [], viewerId: "" };
  }
}
