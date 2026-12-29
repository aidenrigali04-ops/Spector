"use server";

import { fold, type RequirableProperty } from "@spector/core";
import { refresh } from "next/cache";
import { z } from "zod";
import { asViewer, call, rows, tryAsViewer } from "@/server/sql";
import { administers } from "@/server/viewer";

/*
 * What Edit stages reads and saves, as in HubSpot's pipeline editor. Only the firm's owners and admins
 * edit stages; the database refuses anyone else. One save changes the whole pipeline, or nothing.
 */

export interface EditableStage {
  id: string;
  name: string;
  kind: "active" | "open" | "closed";
  stalledAfterDays: number | null;
  required: RequirableProperty[];
  /** The live matters in it: a stage that holds any asks where they go before it's removed. */
  matters: number;
}

export interface EditableStages {
  pipeline: { id: string; name: string; kind: "intake" | "work" };
  /** When the pipeline was last saved: a save over a newer one is refused. */
  updatedAt: string;
  stages: EditableStage[];
}

/** A stage as the editor sends it: a new one has no id. Open and Closed send only what they require. */
export interface StageDraft {
  id?: string;
  name: string;
  stalledAfterDays: number | null;
  required: RequirableProperty[];
}

export type StagesSaved =
  | { ok: true }
  | { ok: false; reason: "forbidden" | "failed" }
  /** Someone saved since the editor opened: who, and when. */
  | { ok: false; reason: "changed"; by: string | null; at: string | null }
  /** Removed stages that hold matters, and how many each. */
  | { ok: false; reason: "needs_destination"; stages: { id: string; name: string; matters: number }[] }
  /** Open was picked for a removed stage's matters, and these many aren't ready to open. */
  | { ok: false; reason: "not_ready"; id: string; stage: string; matters: number }
  /** Closed was picked, and these many were open before: a matter like that closes through its checklist. */
  | { ok: false; reason: "was_open"; id: string; stage: string; matters: number }
  /** A stage's name or stall limit the database won't take: which stage, and why. */
  | { ok: false; reason: "invalid"; index: number; field: "name" | "stall"; message: string };

const REQUIRABLE = ["practice_area", "jurisdiction", "fee_terms", "lead_id", "originating_id"] as const;
const Draft = z.object({
  id: z.uuid().optional(),
  name: z.string(),
  stalledAfterDays: z.number().nullable(),
  required: z.array(z.enum(REQUIRABLE)),
});
const Save = z.object({
  pipelineId: z.uuid(),
  expectedUpdatedAt: z.string().min(1),
  stages: z.array(Draft).max(40),
  moves: z.record(z.uuid(), z.uuid()),
});

/** The stages to edit, with how many live matters each holds; null for no such pipeline, or a non-admin. */
export async function stagesToEdit(pipelineId: string): Promise<EditableStages | null> {
  if (!z.uuid().safeParse(pipelineId).success) return null;
  return asViewer(async (q, viewer) => {
    if (!administers(viewer.role)) return null;
    const firm = viewer.firm.id;
    const [pipeline] = await rows<{ id: string; name: string; kind: "intake" | "work"; updated_at: string }>(
      q,
      "select id, name, kind, updated_at from public.pipelines where workspace_id = $1 and id = $2",
      [firm, pipelineId],
    );
    if (!pipeline) return null;
    // A practice area's board holds open matters by their work stage; intake holds every matter.
    const stageColumn = pipeline.kind === "work" ? "work_stage_id" : "intake_stage_id";
    const stages = await rows<{ id: string; name: string; kind: EditableStage["kind"]; stalled_after_days: number | null; required: RequirableProperty[]; matters: number }>(
      q,
      `select s.id, s.name, s.kind, s.stalled_after_days, s.required,
              (select count(*)::int from public.matters m where m.workspace_id = s.workspace_id and m.${stageColumn} = s.id and m.deleted_at is null) as matters
       from public.pipeline_stages s where s.workspace_id = $1 and s.pipeline_id = $2 order by s.position`,
      [firm, pipelineId],
    );
    return {
      pipeline: { id: pipeline.id, name: pipeline.name, kind: pipeline.kind },
      updatedAt: pipeline.updated_at,
      stages: stages.map((s) => ({ id: s.id, name: s.name, kind: s.kind, stalledAfterDays: s.stalled_after_days, required: s.required, matters: s.matters })),
    };
  });
}

/** What's wrong with a stage's name or stall limit before it's sent, as the editor says it; null when fine. */
function checkDrafts(stages: StageDraft[], fixed: Set<string>): Extract<StagesSaved, { reason: "invalid" }> | null {
  // Open and Closed end the list but keep their names, so a stage above them can't take one.
  const seen = new Map(stages.filter((s) => s.id && fixed.has(s.id)).map((s) => [fold(s.name), s.name]));
  for (const [index, s] of stages.entries()) {
    if (s.id && fixed.has(s.id)) continue;
    const name = s.name.trim();
    if (!name) return { ok: false, reason: "invalid", index, field: "name", message: "Name the stage." };
    if (name.length > 80) return { ok: false, reason: "invalid", index, field: "name", message: "Keep the name to 80 characters." };
    const twin = seen.get(fold(name));
    if (twin !== undefined) return { ok: false, reason: "invalid", index, field: "name", message: `Another stage is called ${twin}.` };
    seen.set(fold(name), name);
    const days = s.stalledAfterDays;
    if (days !== null && (!Number.isInteger(days) || days < 1 || days > 365)) {
      return { ok: false, reason: "invalid", index, field: "stall", message: "Enter 1 to 365 days, or leave it empty so it never stalls." };
    }
  }
  return null;
}

/** Saves the pipeline's stages in one go, moving a removed stage's matters where `moves` says. */
export async function saveStages(input: {
  pipelineId: string;
  expectedUpdatedAt: string;
  stages: StageDraft[];
  moves: Record<string, string>;
}): Promise<StagesSaved> {
  const parsed = Save.safeParse(input);
  if (!parsed.success) return { ok: false, reason: "failed" };
  const v = parsed.data;
  type Answer =
    | { saved: true }
    | { saved: false; reason: "forbidden" }
    | { saved: false; reason: "changed"; by: string | null; at: string | null }
    | { saved: false; reason: "needs_destination"; stages: { id: string; name: string; matters: number }[] }
    | { saved: false; reason: "not_ready" | "was_open"; id: string; stage: string; matters: number };
  const { data, error } = await tryAsViewer(async (q, viewer): Promise<StagesSaved | Answer> => {
    if (!administers(viewer.role)) return { ok: false, reason: "forbidden" };
    const ends = await rows<{ id: string }>(q, "select id from public.pipeline_stages where pipeline_id = $1 and kind <> 'active'", [v.pipelineId]);
    const invalid = checkDrafts(v.stages, new Set(ends.map((s) => s.id)));
    if (invalid) return invalid;
    return call<Answer>(q, "public.save_pipeline(pipeline => $1, expected_updated_at => $2, stages => $3::jsonb, moves => $4::jsonb)", [
      v.pipelineId,
      v.expectedUpdatedAt,
      JSON.stringify(v.stages.map((s) => ({ id: s.id, name: s.name.trim(), stalled_after_days: s.stalledAfterDays, required: s.required }))),
      JSON.stringify(v.moves),
    ]);
  });
  if (error) {
    console.error("[spector] Could not save a pipeline's stages", error);
    return { ok: false, reason: "failed" };
  }
  if ("ok" in data) return data;
  const answer = data;
  if (answer.saved) {
    refresh();
    return { ok: true };
  }
  if (answer.reason === "changed") return { ok: false, reason: "changed", by: answer.by, at: answer.at };
  if (answer.reason === "needs_destination") return { ok: false, reason: "needs_destination", stages: answer.stages };
  if (answer.reason === "not_ready" || answer.reason === "was_open") return { ok: false, reason: answer.reason, id: answer.id, stage: answer.stage, matters: answer.matters };
  return { ok: false, reason: "forbidden" };
}
