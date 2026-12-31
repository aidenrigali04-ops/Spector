import "server-only";
import type { RequirableProperty } from "@spector/core";
import { z } from "zod";
import type { MoveResult } from "@/app/(paper)/(app)/matters/actions";
import { viewOnlyWords } from "@/server/crm/view-only";
import { call, tryAsViewer } from "@/server/sql";

export const MatterMove = z.object({ id: z.uuid(), stageId: z.uuid(), expectedStageId: z.uuid().nullable() });

type MoveAnswer =
  | { moved: true }
  | { moved: false; reason: "missing" | "stale" | "closing" | "reopening" }
  | { moved: false; reason: "changed"; stage: { id: string; name: string } | null; by: string | null; at: string | null }
  | { moved: false; reason: "not_ready"; blockers: ("conflicts" | "engagement")[] }
  | { moved: false; reason: "required"; missing: RequirableProperty[] };

/** Moves a matter into a stage as the signed-in person, and reads nothing again: the caller decides what to refresh. */
export async function moveMatterAsViewer(input: z.infer<typeof MatterMove>): Promise<MoveResult> {
  const { data: answer, error } = await tryAsViewer((q) =>
    call<MoveAnswer>(q, "public.move_matter(target => $1, to_stage => $2, expected_stage => $3)", [input.id, input.stageId, input.expectedStageId ?? null]),
  );
  if (error) {
    if (viewOnlyWords(error)) return { ok: false, reason: "view_only" };
    console.error("[spector] Could not move a matter", error);
    return { ok: false, reason: "failed" };
  }
  if (answer.moved) return { ok: true };
  switch (answer.reason) {
    case "changed":
      return { ok: false, reason: "changed", stage: answer.stage, by: answer.by, at: answer.at };
    case "not_ready":
      return { ok: false, reason: "not_ready", blockers: answer.blockers };
    case "required":
      return { ok: false, reason: "required", missing: answer.missing };
    default:
      return { ok: false, reason: answer.reason };
  }
}
