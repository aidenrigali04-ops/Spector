import "server-only";
import { parseMatterQuery, type EngagementStatus, type MatterQuery, type RequirableProperty } from "@spector/core";
import type { Queryable } from "@spector/db";
import { unstable_rethrow } from "next/navigation";
import { asViewer, row as oneRow, rows } from "@/server/sql";
import { canSuggestNextStep, clientsWhoDeclinedAi } from "@/server/ai/consent";
import { firmDbFromEnv } from "@/lib/db";
import { getViewer, type Viewer } from "@/server/viewer";
import type { StageKind } from "./matter-record";
import { matterFacets, narrowMatters, type PipelineChoice } from "./matters";
import { Where } from "./query";
import { UUID } from "./timeline";
import { viewedAmong } from "./view-only";
import { resolveView } from "./views";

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
  practiceArea: string | null;
  jurisdiction: string | null;
  engagementStatus: EngagementStatus;
  /** The firm's day it entered Open. */
  openedOn: string | null;
  /** When it entered this column's stage. */
  enteredAt: string;
  /** It has sat in this column's stage past the stage's limit. */
  stalled: boolean;
  /** Spector can suggest what to do next: it has stalled, the reader can add a task to it, and its client hasn't said no to AI use. */
  nextStep: boolean;
  /** The soonest open task on it. */
  nextTask: { title: string; dueAt: string | null } | null;
  /** A conflict search waiting for a lawyer's review: how many names it found. Null when none waits. */
  review: number | null;
  /** A name joined its conflict search after the last one ran: the search comes before the review. */
  stale: boolean;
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
  "id, client_id, number, name, status, client_name, lead_name, intake_entered_at, work_entered_at, stalled, next_task_title, next_task_due, conflicts_status, conflicts_hit_count, conflicts_stale, engagement_status, practice_area, jurisdiction, fee_terms, lead_id, originating_id, opened_on";

type CardRow = {
  id: string | null;
  client_id: string | null;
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
  conflicts_stale: boolean | null;
  engagement_status: "not_sent" | "sent" | "signed" | "declined" | null;
  opened_on: string | null;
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
    practiceArea: r.practice_area?.trim() || null,
    jurisdiction: r.jurisdiction?.trim() || null,
    engagementStatus: r.engagement_status ?? "not_sent",
    openedOn: r.opened_on,
    enteredAt: (kind === "work" ? r.work_entered_at : r.intake_entered_at)!,
    // The index's stalled is for the stage a matter shows: its work stage once open. On the intake
    // board that's this column only while the matter is still in intake.
    stalled: Boolean(r.stalled) && (kind === "work" || r.status === "intake"),
    nextStep: false,
    nextTask: r.next_task_title ? { title: r.next_task_title, dueAt: r.next_task_due } : null,
    review: r.conflicts_status === "in_review" ? (r.conflicts_hit_count ?? 0) : null,
    stale: Boolean(r.conflicts_stale),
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
  const { cards, count, clientOf } = await asViewer(async (q, viewer) => {
    const entered = kind === "work" ? "work_entered_at" : "intake_entered_at";
    const where = await narrowMatters(q, new Where(), query, viewer);
    where.and(`${kind === "work" ? "work_stage_id" : "intake_stage_id"} = ${where.p(stage.id)}`);
    const got = await rows<CardRow & { total_count: number }>(
      q,
      `select ${CARD_COLUMNS}, count(*) over () as total_count from public.matter_index ${where}
       order by ${entered} ${stage.kind === "active" ? "asc" : "desc"}, number asc, id asc
       limit ${BOARD_PAGE} offset ${where.p(offset)}`,
      where.params,
    );
    // Past the end of a column that shrank meanwhile: nothing more to show, and the count comes from a count.
    const count = got.length ? Number(got[0]!.total_count) : offset > 0 ? await countOfColumn(q, query, viewer, kind, stage.id) : 0;
    return { cards: got.map((r) => toCard(r, kind)), count, clientOf: new Map(got.map((r) => [r.id!, r.client_id!])) };
  });
  return { cards: await withNextSteps(cards, clientOf), count };
}

/** Which stalled cards offer a next step. Whatever goes wrong here none does, and the board is as it was. */
async function withNextSteps(cards: Card[], clientOf: ReadonlyMap<string, string>): Promise<Card[]> {
  const stalled = cards.filter((c) => c.stalled);
  if (!stalled.length || !canSuggestNextStep(null)) return cards;
  try {
    const [db, viewer] = await Promise.all([firmDbFromEnv(process.env), getViewer()]);
    if (!db) return cards;
    const [declined, viewed] = await Promise.all([clientsWhoDeclinedAi(db, viewer.firm.id, stalled.map((c) => clientOf.get(c.id)!)), viewedAmong("matter", stalled.map((c) => c.id))]);
    return cards.map((c) => ({ ...c, nextStep: c.stalled && !viewed.has(c.id) && !declined.has(clientOf.get(c.id)!) }));
  } catch (error) {
    unstable_rethrow(error);
    console.error("[spector] Could not read which stalled matters offer a next step", error instanceof Error ? error.name : "unknown");
    return cards;
  }
}

async function countOfColumn(
  q: Queryable,
  query: MatterQuery,
  viewer: Viewer,
  kind: "intake" | "work",
  stageId: string,
): Promise<number> {
  const where = await narrowMatters(q, new Where(), query, viewer);
  where.and(`${kind === "work" ? "work_stage_id" : "intake_stage_id"} = ${where.p(stageId)}`);
  const r = await q.query<{ n: number }>(`select count(*)::int as n from public.matter_index ${where}`, where.params);
  return r.rows[0]?.n ?? 0;
}

/** The board for the address: its pipeline (Intake unless a practice area's is asked for), and each stage's column. */
export async function getBoard(query: MatterQuery): Promise<Board> {
  const { pipelines } = await matterFacets();
  const intake = pipelines.find((p) => p.kind === "intake");
  if (!intake) throw new Error("The firm has no intake pipeline.");
  const pipeline = pipelines.find((p) => p.id === query.pipeline) ?? intake;

  const stages = await asViewer((q) =>
    rows<StageRow>(q, "select id, name, kind, stalled_after_days, required from public.pipeline_stages where pipeline_id = $1 order by position", [pipeline.id]),
  );
  const columns = await Promise.all(
    stages.map(async (row) => {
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
  if (!UUID.test(stageId)) return null;
  // A saved view's address may be just the view: its filters are the view's own.
  const { query } = await resolveView("matter", new URLSearchParams(search), parseMatterQuery);
  const found = await asViewer((q) =>
    oneRow<StageRow & { pipeline_kind: "intake" | "work" }>(
      q,
      `select s.id, s.name, s.kind, s.stalled_after_days, s.required, p.kind as pipeline_kind
       from public.pipeline_stages s join public.pipelines p on p.id = s.pipeline_id where s.id = $1`,
      [stageId],
    ),
  );
  if (!found) return null;
  const { pipeline_kind, ...row } = found;
  return columnCards(query, toStage(row), pipeline_kind, offset);
}
