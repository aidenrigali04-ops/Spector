import "server-only";
import { unstable_rethrow } from "next/navigation";
import {
  isStalled,
  MATTER_PROPERTIES,
  parseMatterQuery,
  searchPatterns,
  type ConflictsStatus,
  type EngagementStatus,
  type FeeTerms,
  type MatterQuery,
  type MatterSortKey,
  type MatterStatus,
} from "@spector/core";
import type { Queryable } from "@spector/db";
import { cache } from "react";
import { canSuggestNextStep, canTidyNotes } from "@/server/ai/consent";
import { withProfileAreas } from "@/server/firm-profile";
import { asViewer, rows } from "@/server/sql";
import { getViewer, type Viewer } from "@/server/viewer";
import { customOrderSql, shownCustomSql } from "./custom-properties";
import { filterSql, type IndexRead } from "./filters";
import { countOf, indexOrder, pageOf, Where } from "./query";
import type { LogChoices, TaskItem } from "./client-record";
import type { Option } from "./clients";
import { getMatterRecord, type MatterDetail, type MatterParty, type MatterRecord } from "./matter-record";
import { firmMembers } from "./members";
import type { TimelineItem } from "./timeline";
import { viewOnly } from "./view-only";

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
  jurisdiction: string | null;
  feeTerms: FeeTerms | null;
  conflictsStatus: ConflictsStatus;
  engagementStatus: EngagementStatus;
  originatingId: string | null;
  originatingName: string | null;
  /** The soonest open task on it. */
  nextTask: { title: string; dueAt: string | null } | null;
  /** The firm's day it closed. */
  closedOn: string | null;
  createdAt: string;
  /** Its values of the firm's own properties the table shows, by key; none for the rest. */
  custom: Record<string, unknown>;
}

const MATTER_COLUMNS =
  "id, number, name, status, client_id, client_name, client_kind, practice_area, lead_id, lead_name, intake_stage, work_stage, stage_entered_at, stalled_after_days, stalled, opened_on, last_activity_at, jurisdiction, fee_terms, conflicts_status, engagement_status, originating_id, originating_name, next_task_title, next_task_due, closed_on, created_at";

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
  jurisdiction: string | null;
  fee_terms: FeeTerms | null;
  conflicts_status: ConflictsStatus | null;
  engagement_status: EngagementStatus | null;
  originating_id: string | null;
  originating_name: string | null;
  next_task_title: string | null;
  next_task_due: string | null;
  closed_on: string | null;
  created_at: string | null;
  custom?: Record<string, unknown> | null;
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
    jurisdiction: r.jurisdiction,
    feeTerms: r.fee_terms,
    conflictsStatus: r.conflicts_status ?? "not_started",
    engagementStatus: r.engagement_status ?? "not_sent",
    originatingId: r.originating_id,
    originatingName: r.originating_name,
    nextTask: r.next_task_title ? { title: r.next_task_title, dueAt: r.next_task_due } : null,
    closedOn: r.closed_on,
    createdAt: r.created_at!,
    custom: r.custom ?? {},
  };
}

/**
 * Narrows `where` over matter_index to the reader's firm and the address's view, search, quick filters,
 * More chips and Advanced filters' groups: the table, the board, bulk work and export read the same matters.
 */
export async function narrowMatters(q: Queryable, where: Where, query: MatterQuery, viewer: Viewer): Promise<Where> {
  where.and(`workspace_id = ${where.p(viewer.firm.id)}`);
  if (query.view === "mine") where.and(`lead_id = ${where.p(viewer.id)}`);
  else if (query.view === "intake") where.and("status = 'intake'");
  else if (query.view === "stalled") where.and("stalled");
  where.search(query.q, { matterNumbers: false });
  if (query.lead.length) where.and(`lead_id = any(${where.p(query.lead)}::uuid[])`);
  if (query.practice.length) where.and(`practice_area = any(${where.p(query.practice)}::text[])`);
  if (query.status.length) where.and(`status::text = any(${where.p(query.status)}::text[])`);
  const filters = await filterSql(q, viewer, "matter", query, MATTER_PROPERTIES, where);
  if (filters) where.and(filters);
  return where;
}

/** The order a list of matters reads in: the address's sorts, then by number, then by id, so pages never overlap. */
export const matterOrder = (query: MatterQuery, custom: ReadonlyMap<string, string> = new Map()) =>
  indexOrder(query.sort, SORT_COLUMN, custom, { key: "number", sql: "number asc" });

/**
 * One page of the firm's matters for the index's view, search, filters and sort; `read` narrows it to
 * a selection or changes how many a page holds. A page past the end (a hand-edited URL, or a filter
 * that shrank the list) shows the last page instead.
 */
export async function listMatters(query: MatterQuery, read: IndexRead = {}): Promise<{ rows: MatterRow[]; total: number; page: number }> {
  return asViewer(async (q, viewer) => {
    const where = await narrowMatters(q, new Where(), query, viewer);
    if (read.ids) where.and(`id = any(${where.p([...read.ids])}::uuid[])`);
    const got = await pageOf<IndexRow>(q, {
      from: "public.matter_index",
      columns: `${MATTER_COLUMNS}, ${await shownCustomSql(q, viewer, "matter", query.cols)}`,
      where,
      order: matterOrder(query, await customOrderSql(q, viewer, "matter", query.sort)),
      page: query.page,
      pageSize: read.pageSize ?? query.pageSize,
    });
    return { rows: got.rows.map(toMatterRow), total: got.total, page: got.page };
  });
}

/** A matter the command palette found. */
export interface FoundMatter {
  id: string;
  number: string;
  name: string;
  clientName: string;
}

/** The command palette's matter search (⌘K): up to 8 matters the person can read, matched as the index's search box matches. */
export async function findMatters(search: string): Promise<FoundMatter[]> {
  const query = parseMatterQuery(new URLSearchParams({ q: search.slice(0, 200) }));
  // The index reads "*" as "everything"; here a wildcard-only search finds nothing ("*" in a longer term is literal).
  if (!searchPatterns(query.q, { matterNumbers: false })) return [];
  const { rows: found } = await listMatters(query);
  return found.slice(0, 8).map((m) => ({ id: m.id, number: m.number, name: m.name, clientName: m.clientName }));
}

/** How many live matters the firm has, and how many have stalled: the header and the tab show them. */
export const mattersCount = cache(async (): Promise<{ total: number; stalled: number }> =>
  asViewer(async (q, viewer) => {
    const all = new Where();
    all.and(`workspace_id = ${all.p(viewer.firm.id)}`);
    const stalled = new Where();
    stalled.and(`workspace_id = ${stalled.p(viewer.firm.id)}`).and("stalled");
    return { total: await countOf(q, "public.matter_index", all), stalled: await countOf(q, "public.matter_index", stalled) };
  }),
);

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
  const { viewerId, leads: people, facets, pipelines } = await asViewer(async (q, viewer) => {
    const facets = (await rows<{ practice_areas: string[]; lead_ids: string[] }>(q, "select * from public.matter_facets($1)", [viewer.firm.id]))[0] ?? {
      practice_areas: [],
      lead_ids: [],
    };
    const pipelines = await rows<{ id: string; name: string; kind: "intake" | "work"; practice_area: string | null }>(
      q,
      "select id, name, kind, practice_area from public.pipelines where workspace_id = $1 order by position",
      [viewer.firm.id],
    );
    const leads = await rows<{ id: string; label: string }>(
      q,
      `select m.user_id as id, coalesce(nullif(p.display_name, ''), p.email, 'Former member') as label
       from public.workspace_members m left join public.profiles p on p.id = m.user_id
       where m.workspace_id = $1 and (m.role in ('owner', 'admin', 'attorney') or m.user_id = any($2::uuid[]))`,
      [viewer.firm.id, facets.lead_ids],
    );
    return { viewerId: viewer.id, leads, facets, pipelines };
  });

  const leads = people
    .map((p) => ({ value: p.id, label: p.label }))
    .sort((a, b) => Number(b.value === viewerId) - Number(a.value === viewerId) || a.label.localeCompare(b.label));
  const areas = pipelines.flatMap((p) => (p.kind === "work" && p.practice_area ? [p.practice_area] : []));
  const practices = [...new Set([...facets.practice_areas, ...areas])].sort((a, b) => a.localeCompare(b));
  const choices = pipelines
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
    return { attorneys: leads, practices: await withProfileAreas(practices), viewerId: viewer.id };
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Couldn't read Create matter's choices", err);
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
  /** Spector can suggest what to do next: it has stalled, the reader can add a task to it, and its client hasn't said no to AI use. */
  nextStep: boolean;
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

/** The stage a matter shows: its work stage while it's open, else its intake stage. */
function shownStage({ matter, intake, work }: Pick<MatterRecord, "matter" | "intake" | "work">): MatterSummary["stage"] {
  const workStage = work?.stages.find((s) => s.id === matter.workStageId);
  const intakeStage = intake.stages.find((s) => s.id === matter.intakeStageId);
  return workStage && work && matter.workEnteredAt
    ? { name: workStage.name, pipeline: work.name, enteredAt: matter.workEnteredAt, stalledAfterDays: workStage.stalledAfterDays }
    : {
        name: intakeStage?.name ?? "",
        pipeline: intakeStage?.kind === "active" ? intake.name : null,
        enteredAt: matter.intakeEnteredAt,
        stalledAfterDays: intakeStage?.stalledAfterDays ?? null,
      };
}

/** Whether it has sat in that stage past the stage's limit. */
export function hasStalled(record: Pick<MatterRecord, "matter" | "intake" | "work">, now: Date, timeZone: string): boolean {
  const stage = shownStage(record);
  return record.matter.status !== "closed" && stage.pipeline !== null && isStalled(stage.enteredAt, stage.stalledAfterDays, now, timeZone);
}

/** The preview's summary of a matter, or null when the reader can't see it or it was deleted. */
export async function getMatterSummary(id: string): Promise<MatterSummary | null> {
  const [record, viewer, members] = await Promise.all([getMatterRecord(id), getViewer(), firmMembers()]);
  if (!record || record.matter.deleted) return null;
  // The conflict search's hits stay on the record.
  const matter: MatterSummary["matter"] & { conflictsHits?: unknown } = { ...record.matter };
  delete matter.conflictsHits;
  const latest = record.timeline.filter((i) => !(i.kind === "note" && i.pinned)).slice(0, RECENT_LIMIT);
  return {
    matter,
    client: record.client,
    stage: shownStage(record),
    nextStep: canSuggestNextStep(record.client.aiConsent) && hasStalled(record, new Date(), viewer.firm.timezone) && !(await viewOnly("matter", matter.id)),
    parties: record.parties.slice(0, SUMMARY_LIMIT),
    partyCount: record.parties.length,
    upcoming: record.upcoming.slice(0, SUMMARY_LIMIT),
    upcomingCount: record.upcoming.length,
    recent: record.pinned ? [record.pinned, ...latest] : latest,
    asOf: new Date().toISOString(),
    timeZone: viewer.firm.timezone,
    choices: { matters: [], people: record.people, members: members.map((m) => ({ id: m.id, name: m.name })), viewerId: viewer.id, tidy: canTidyNotes(record.client.aiConsent) },
  };
}
