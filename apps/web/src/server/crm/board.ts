import "server-only";
import { parseMatterQuery, type MatterQuery, type RequirableProperty } from "@spector/core";
import { createSupabase } from "@/server/supabase";
import { getViewer } from "@/server/viewer";
import type { StageKind } from "./matter-record";
import { matterFacets, narrowMatters, type PipelineChoice } from "./matters";

/*
 * Matters as HubSpot's deals board: a column for each stage of one pipeline, with how many matters
 * are in it and the first of them, longest-waiting first. The intake board holds every matter by its
 * intake stage, Open and Closed included; a practice area's board holds its open matters by their work
 * stage. The index's view, search and filters narrow every column. Read as the signed-in person.
 */

/** How many cards a column shows at first, and how many more each "Show more" adds. */
export const BOARD_PAGE = 20;

export interface BoardStage {
  id: string;
  name: string;
  kind: StageKind;
  stalledAfterDays: number | null;
  /** What a matter needs before it moves in. */
  required: RequirableProperty[];
}

export interface Card {
  id: string;
  number: string;
  name: string;
  clientName: string;
  leadName: string | null;
  /** When it entered this column's stage. */
  enteredAt: string;
  /** It has sat in this column's stage past the stage's limit. */
  stalled: boolean;
  /** The soonest open task on it. */
  nextTask: { title: string; dueAt: string | null } | null;
  /** A conflict search waiting for a lawyer's review: how many names it found. Null when none waits. */
  review: number | null;
  /** What Open waits for, and the required properties it has: a move that will likely go through shows at once. */
  blockers: ("conflicts" | "engagement")[];
  filled: RequirableProperty[];
}

export interface BoardColumn {
  stage: BoardStage;
  /** How many matters are in the stage, as the view and filters narrow them. */
  count: number;
  cards: Card[];
}

export interface Board {
  pipeline: PipelineChoice;
  /** Every pipeline the board can show: Intake, then each practice area's. */
  pipelines: PipelineChoice[];
  columns: BoardColumn[];
}

const CARD_COLUMNS =
  "id, number, name, status, client_name, lead_name, intake_entered_at, work_entered_at, stalled, next_task_title, next_task_due, conflicts_status, conflicts_hit_count, engagement_status, practice_area, jurisdiction, fee_terms, lead_id, originating_id";

type CardRow = {
  id: string | null;
  number: string | null;
  name: string | null;
  status: "intake" | "open" | "closed" | null;
  client_name: string | null;
  lead_name: string | null;
  intake_entered_at: string | null;
  work_entered_at: string | null;
  stalled: boolean | null;
  next_task_title: string | null;
  next_task_due: string | null;
  conflicts_status: "not_started" | "in_review" | "cleared" | "conflict" | null;
  conflicts_hit_count: number | null;
  engagement_status: "not_sent" | "sent" | "signed" | "declined" | null;
  practice_area: string | null;
  jurisdiction: string | null;
  fee_terms: string | null;
  lead_id: string | null;
  originating_id: string | null;
};

function toCard(r: CardRow, kind: "intake" | "work"): Card {
  const filled: RequirableProperty[] = [];
  if (r.practice_area?.trim()) filled.push("practice_area");
  if (r.jurisdiction?.trim()) filled.push("jurisdiction");
  if (r.fee_terms) filled.push("fee_terms");
  if (r.lead_id) filled.push("lead_id");
  if (r.originating_id) filled.push("originating_id");
  const blockers: Card["blockers"] = [];
  if (r.conflicts_status !== "cleared") blockers.push("conflicts");
  if (r.engagement_status !== "signed") blockers.push("engagement");
  return {
    id: r.id!,
    number: r.number ?? "",
    name: r.name ?? "",
    clientName: r.client_name ?? "",
    leadName: r.lead_name,
    enteredAt: (kind === "work" ? r.work_entered_at : r.intake_entered_at)!,
    // The index's stalled is for the stage a matter shows: its work stage once open. On the intake
    // board that's this column only while the matter is still in intake.
    stalled: Boolean(r.stalled) && (kind === "work" || r.status === "intake"),
    nextTask: r.next_task_title ? { title: r.next_task_title, dueAt: r.next_task_due } : null,
    review: r.conflicts_status === "in_review" ? (r.conflicts_hit_count ?? 0) : null,
    blockers,
    filled,
  };
}

type StageRow = { id: string; name: string; kind: StageKind; stalled_after_days: number | null; required: string[] };

const toStage = (s: StageRow): BoardStage => ({
  id: s.id,
  name: s.name,
  kind: s.kind,
  stalledAfterDays: s.stalled_after_days,
  required: s.required as RequirableProperty[],
});

/**
 * A page of one column's cards, and how many it has in all. Longest-waiting first; at intake's ends,
 * where nothing waits, the latest to open or close comes first.
 */
async function columnCards(query: MatterQuery, stage: BoardStage, kind: "intake" | "work", offset: number) {
  const [viewer, supabase] = await Promise.all([getViewer(), createSupabase()]);
  const entered = kind === "work" ? "work_entered_at" : "intake_entered_at";
  let q = narrowMatters(supabase.from("matter_index").select(CARD_COLUMNS, { count: "exact" }), query, viewer);
  q = kind === "work" ? q.eq("work_stage_id", stage.id) : q.eq("intake_stage_id", stage.id);
  const { data, count, error } = await q
    .order(entered, { ascending: stage.kind === "active" })
    .order("number", { ascending: true })
    .order("id", { ascending: true })
    .range(offset, offset + BOARD_PAGE - 1);
  // Past the end of a column that shrank meanwhile: nothing more to show.
  if (error?.code === "PGRST103") return { cards: [], count: count ?? 0 };
  if (error) throw error;
  return { cards: (data as CardRow[]).map((r) => toCard(r, kind)), count: count ?? 0 };
}

/** The board for the address: its pipeline (Intake unless a practice area's is asked for), and each stage's column. */
export async function getBoard(query: MatterQuery): Promise<Board> {
  const [{ pipelines }, supabase] = await Promise.all([matterFacets(), createSupabase()]);
  const intake = pipelines.find((p) => p.kind === "intake");
  if (!intake) throw new Error("The firm has no intake pipeline.");
  const pipeline = pipelines.find((p) => p.id === query.pipeline) ?? intake;

  const stages = await supabase
    .from("pipeline_stages")
    .select("id, name, kind, stalled_after_days, required")
    .eq("pipeline_id", pipeline.id)
    .order("position");
  if (stages.error) throw stages.error;

  const columns = await Promise.all(
    (stages.data as StageRow[]).map(async (row) => {
      const stage = toStage(row);
      const { cards, count } = await columnCards(query, stage, pipeline.kind, 0);
      return { stage, count, cards };
    }),
  );
  return { pipeline, pipelines, columns };
}

/**
 * The next cards of one column, after the `offset` already shown, for the board at `search` (the
 * address's query string). Null when the stage isn't one the reader can see.
 */
export async function moreColumnCards(search: string, stageId: string, offset: number): Promise<{ cards: Card[]; count: number } | null> {
  const query = parseMatterQuery(new URLSearchParams(search));
  const supabase = await createSupabase();
  const { data, error } = await supabase
    .from("pipeline_stages")
    .select("id, name, kind, stalled_after_days, required, pipelines!inner(kind)")
    .eq("id", stageId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const { pipelines, ...row } = data as StageRow & { pipelines: { kind: "intake" | "work" } };
  return columnCards(query, toStage(row), pipelines.kind, offset);
}
