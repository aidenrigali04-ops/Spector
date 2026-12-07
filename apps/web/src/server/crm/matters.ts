import "server-only";
import { unstable_rethrow } from "next/navigation";
import { searchFilter, type MatterQuery, type MatterSortKey, type MatterStatus } from "@specter/core";
import { cache } from "react";
import { createSupabase } from "@/server/supabase";
import { getViewer } from "@/server/viewer";
import type { LogChoices, TaskItem } from "./client-record";
import type { Option } from "./clients";
import { getMatterRecord, type MatterDetail, type MatterParty, type MatterRecord } from "./matter-record";
import { firmMembers } from "./members";
import type { TimelineItem } from "./timeline";

/*
 * Matters, as HubSpot's deals index: a row of `matter_index` for each live matter of the firm, with
 * the stage it shows and whether it has sat there too long. Read as the signed-in person, so the
 * firm's walls apply.
 */

export interface MatterRow {
  id: string;
  number: string;
  name: string;
  status: MatterStatus;
  clientId: string;
  clientName: string;
  clientKind: "organization" | "person";
  practiceArea: string | null;
  leadId: string | null;
  leadName: string | null;
  /** Its intake stage's name ("Conflicts"; "Open" or "Closed" at intake's ends). */
  intakeStage: string;
  /** Its stage in its practice area's pipeline, while open. */
  workStage: string | null;
  /** When it entered the stage it shows: its work stage while open, else its intake stage. */
  stageEnteredAt: string;
  /** Whole days it may sit in that stage before it has stalled; null for one that never stalls. */
  stalledAfterDays: number | null;
  stalled: boolean;
  /** The firm's day it entered Open. */
  openedOn: string | null;
  lastActivityAt: string | null;
}

const MATTER_COLUMNS =
  "id, number, name, status, client_id, client_name, client_kind, practice_area, lead_id, lead_name, intake_stage, work_stage, stage_entered_at, stalled_after_days, stalled, opened_on, last_activity_at";

/** The view's column behind each sort. Names sort folded, so "Álvarez" sits with the A's. */
const SORT_COLUMN: Record<MatterSortKey, string> = {
  number: "number",
  name: "sort_name",
  client: "client_sort_name",
  opened: "opened_on",
  last_activity: "last_activity_at",
};

type IndexRow = {
  id: string | null;
  number: string | null;
  name: string | null;
  status: MatterStatus | null;
  client_id: string | null;
  client_name: string | null;
  client_kind: "organization" | "person" | null;
  practice_area: string | null;
  lead_id: string | null;
  lead_name: string | null;
  intake_stage: string | null;
  work_stage: string | null;
  stage_entered_at: string | null;
  stalled_after_days: number | null;
  stalled: boolean | null;
  opened_on: string | null;
  last_activity_at: string | null;
};

function toMatterRow(r: IndexRow): MatterRow {
  return {
    id: r.id!,
    number: r.number ?? "",
    name: r.name ?? "",
    status: r.status ?? "intake",
    clientId: r.client_id!,
    clientName: r.client_name ?? "",
    clientKind: r.client_kind ?? "organization",
    practiceArea: r.practice_area,
    leadId: r.lead_id,
    leadName: r.lead_name,
    intakeStage: r.intake_stage ?? "",
    workStage: r.work_stage,
    stageEnteredAt: r.stage_entered_at!,
    stalledAfterDays: r.stalled_after_days,
    stalled: r.stalled ?? false,
    openedOn: r.opened_on,
    lastActivityAt: r.last_activity_at,
  };
}

/** What `narrowMatters` needs of a read of matter_index: the board and the table narrow theirs alike. */
interface Narrowable<Q> {
  eq(column: string, value: string | boolean): Q;
  or(filters: string): Q;
  in(column: string, values: readonly string[]): Q;
}

/** A read of matter_index, narrowed to the reader's firm and the address's view, search and filters. */
export function narrowMatters<Q extends Narrowable<Q>>(read: Q, query: MatterQuery, viewer: { id: string; firm: { id: string } }): Q {
  let q = read.eq("workspace_id", viewer.firm.id);
  if (query.view === "mine") q = q.eq("lead_id", viewer.id);
  else if (query.view === "intake") q = q.eq("status", "intake");
  else if (query.view === "stalled") q = q.eq("stalled", true);
  const search = searchFilter(query.q, { matterNumbers: false });
  if (search) q = q.or(search);
  if (query.lead.length) q = q.in("lead_id", query.lead);
  if (query.practice.length) q = q.in("practice_area", query.practice);
  if (query.status.length) q = q.in("status", query.status);
  return q;
}

/**
 * One page of the firm's matters for the index's view, search, filters and sort. A page past the
 * end (a hand-edited URL, or a filter that shrank the list) shows the last page instead.
 */
export async function listMatters(query: MatterQuery): Promise<{ rows: MatterRow[]; total: number; page: number }> {
  const [viewer, supabase] = await Promise.all([getViewer(), createSupabase()]);

  /** The view's rows that match, counted; `head` counts without fetching them. */
  const matching = (head = false) => narrowMatters(supabase.from("matter_index").select(MATTER_COLUMNS, { count: "exact", head }), query, viewer);

  const fetchPage = (page: number) => {
    let q = matching();
    // Empty values sort last whichever way, as in HubSpot; then by number, then by id, so pages never overlap.
    for (const s of query.sort) q = q.order(SORT_COLUMN[s.key], { ascending: s.dir === "asc", nullsFirst: false });
    if (!query.sort.some((s) => s.key === "number")) q = q.order("number", { ascending: true });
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
  return { rows: (result.data as IndexRow[]).map(toMatterRow), total: result.count ?? 0, page };
}

/** How many live matters the firm has, and how many have stalled: the header and the tab show them. */
export const mattersCount = cache(async (): Promise<{ total: number; stalled: number }> => {
  const [viewer, supabase] = await Promise.all([getViewer(), createSupabase()]);
  const count = (stalled: boolean) => {
    const q = supabase.from("matter_index").select("id", { count: "exact", head: true }).eq("workspace_id", viewer.firm.id);
    return stalled ? q.eq("stalled", true) : q;
  };
  const [all, stalled] = await Promise.all([count(false), count(true)]);
  if (all.error) throw all.error;
  if (stalled.error) throw stalled.error;
  return { total: all.count ?? 0, stalled: stalled.count ?? 0 };
});

export interface PipelineChoice {
  id: string;
  /** "Intake", or the practice area's name. */
  name: string;
  kind: "intake" | "work";
}

/**
 * What the quick filters offer: who can lead a matter (owners, admins, attorneys, and anyone already
 * leading one), you first; the practice areas the firm's matters are in, with those that have a
 * pipeline; and the firm's pipelines, intake first.
 */
export const matterFacets = cache(async (): Promise<{ leads: Option[]; practices: string[]; pipelines: PipelineChoice[] }> => {
  const [viewer, supabase] = await Promise.all([getViewer(), createSupabase()]);
  const [members, facets, pipelines] = await Promise.all([
    supabase.from("workspace_members").select("user_id, role").eq("workspace_id", viewer.firm.id),
    supabase.rpc("matter_facets", { ws: viewer.firm.id }).single(),
    supabase.from("pipelines").select("id, name, kind, practice_area").eq("workspace_id", viewer.firm.id).order("position"),
  ]);
  if (members.error) throw members.error;
  if (facets.error) throw facets.error;
  if (pipelines.error) throw pipelines.error;

  const leading = new Set(facets.data.lead_ids);
  const ids = members.data
    .filter((m) => m.role === "owner" || m.role === "admin" || m.role === "attorney" || leading.has(m.user_id))
    .map((m) => m.user_id);
  const profiles = ids.length ? await supabase.from("profiles").select("id, display_name, email").in("id", ids) : { data: [], error: null };
  if (profiles.error) throw profiles.error;

  const leads = profiles.data
    .map((p) => ({ value: p.id, label: p.display_name || p.email || "Former member" }))
    .sort((a, b) => Number(b.value === viewer.id) - Number(a.value === viewer.id) || a.label.localeCompare(b.label));
  const areas = pipelines.data.flatMap((p) => (p.kind === "work" && p.practice_area ? [p.practice_area] : []));
  const practices = [...new Set([...facets.data.practice_areas, ...areas])].sort((a, b) => a.localeCompare(b));
  const choices = pipelines.data
    .map((p) => ({ id: p.id, name: p.name, kind: p.kind }))
    .sort((a, b) => Number(b.kind === "intake") - Number(a.kind === "intake"));
  return { leads, practices, pipelines: choices };
});

/**
 * Create matter's choices on the index: who can lead (you first), the practice areas, and who you
 * are. Started by the page without waiting, so the sheet opens with them ready; if they can't be
 * read, the sheet still opens, and asks for a lead it can't offer.
 */
export async function createMatterOptions(): Promise<{ attorneys: Option[]; practices: string[]; viewerId: string }> {
  try {
    const [{ leads, practices }, viewer] = await Promise.all([matterFacets(), getViewer()]);
    return { attorneys: leads, practices, viewerId: viewer.id };
  } catch (err) {
    unstable_rethrow(err);
    console.error("[specter] Couldn't read Create matter's choices", err);
    return { attorneys: [], practices: [], viewerId: "" };
  }
}

/** How many parties and open tasks the preview lists; the record has the rest. */
const SUMMARY_LIMIT = 5;
/** The latest activity the preview shows, after the pinned note. */
const RECENT_LIMIT = 3;

/** What the preview beside Matters shows: the top of the matter's record, trimmed to fit a side panel. */
export interface MatterSummary {
  /** Its properties; the conflict search's hits stay on the record. */
  matter: Omit<MatterDetail, "conflictsHits">;
  client: MatterRecord["client"];
  /**
   * The stage it shows (its work stage while open, else its intake stage), and since when. At intake's
   * ends, Open and Closed, it sits in no pipeline's stage, so there is no pipeline to name.
   */
  stage: { name: string; pipeline: string | null; enteredAt: string; stalledAfterDays: number | null };
  parties: MatterParty[];
  partyCount: number;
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

/** The preview's summary of a matter, or null when the reader can't see it or it was deleted. */
export async function getMatterSummary(id: string): Promise<MatterSummary | null> {
  const [record, viewer, members] = await Promise.all([getMatterRecord(id), getViewer(), firmMembers()]);
  if (!record) return null;
  // The conflict search's hits stay on the record.
  const matter: MatterSummary["matter"] & { conflictsHits?: unknown } = { ...record.matter };
  delete matter.conflictsHits;
  const workStage = record.work?.stages.find((s) => s.id === matter.workStageId);
  const intakeStage = record.intake.stages.find((s) => s.id === matter.intakeStageId);
  const stage =
    workStage && record.work && matter.workEnteredAt
      ? { name: workStage.name, pipeline: record.work.name, enteredAt: matter.workEnteredAt, stalledAfterDays: workStage.stalledAfterDays }
      : {
          name: intakeStage?.name ?? "",
          pipeline: intakeStage?.kind === "active" ? record.intake.name : null,
          enteredAt: matter.intakeEnteredAt,
          stalledAfterDays: intakeStage?.stalledAfterDays ?? null,
        };
  const latest = record.timeline.filter((i) => !(i.kind === "note" && i.pinned)).slice(0, RECENT_LIMIT);
  return {
    matter,
    client: record.client,
    stage,
    parties: record.parties.slice(0, SUMMARY_LIMIT),
    partyCount: record.parties.length,
    upcoming: record.upcoming.slice(0, SUMMARY_LIMIT),
    upcomingCount: record.upcoming.length,
    recent: record.pinned ? [record.pinned, ...latest] : latest,
    asOf: new Date().toISOString(),
    timeZone: viewer.firm.timezone,
    choices: { matters: [], people: record.people, members: members.map((m) => ({ id: m.id, name: m.name })), viewerId: viewer.id },
  };
}
