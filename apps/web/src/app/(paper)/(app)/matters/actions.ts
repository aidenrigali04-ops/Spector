"use server";

import { checkProperty, REQUIRED_MESSAGE, type ConflictsStatus, type PropertyValue, type RequirableProperty } from "@spector/core";
import { refresh } from "next/cache";
import { z } from "zod";
import { moreColumnCards, type Card } from "@/server/crm/board";
import { createSupabase } from "@/server/supabase";
import { saveProperty, type SaveResult } from "../clients/property-actions";

/*
 * What a matter's record does beyond editing a property: move it between stages, run its conflict
 * search, and record what the search's review decided. Each runs as the signed-in person, so the
 * database decides what they may do, and each reads the record again when it changed something.
 */

/** Why a matter couldn't go where it was dropped, in the order a person can act on it. */
export type MoveResult =
  | { ok: true }
  | { ok: false; reason: "missing" | "stale" | "failed" }
  /** It isn't where the person saw it: where it is now, who moved it there and when. */
  | { ok: false; reason: "changed"; stage: { id: string; name: string } | null; by: string | null; at: string | null }
  /** Open waits for cleared conflicts and a signed engagement. */
  | { ok: false; reason: "not_ready"; blockers: ("conflicts" | "engagement")[] }
  /** The stage needs these first, in the order the record lists them. */
  | { ok: false; reason: "required"; missing: RequirableProperty[] };

const Move = z.object({ id: z.uuid(), stageId: z.uuid(), expectedStageId: z.uuid().nullable() });

type MoveAnswer =
  | { moved: true }
  | { moved: false; reason: "missing" | "stale" }
  | { moved: false; reason: "changed"; stage: { id: string; name: string } | null; by: string | null; at: string | null }
  | { moved: false; reason: "not_ready"; blockers: ("conflicts" | "engagement")[] }
  | { moved: false; reason: "required"; missing: RequirableProperty[] };

async function move(input: z.infer<typeof Move>): Promise<MoveResult> {
  const supabase = await createSupabase();
  const { data, error } = await supabase.rpc("move_matter", { target: input.id, to_stage: input.stageId, expected_stage: input.expectedStageId as string });
  if (error) {
    console.error("[spector] Could not move a matter", error);
    return { ok: false, reason: "failed" };
  }
  const answer = data as MoveAnswer;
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

/**
 * Moves a matter into a stage, from the stage the person saw it in. A move, or a refusal because the
 * record on screen is out of date, reads the record again; a refusal the person can act on leaves it.
 */
export async function moveMatter(input: { id: string; stageId: string; expectedStageId: string | null }): Promise<MoveResult> {
  const parsed = Move.safeParse(input);
  if (!parsed.success) return { ok: false, reason: "stale" };
  const result = await move(parsed.data);
  if (result.ok || result.reason === "changed" || result.reason === "stale") refresh();
  return result;
}

/** What the person filled in for a stage that needs it: the value, as its field holds it. */
export type FillValues = Partial<Record<RequirableProperty, string>>;

export type FillResult =
  | MoveResult
  /** What to fix in each field, before anything was saved. */
  | { ok: false; reason: "invalid"; errors: Partial<Record<RequirableProperty, string>> }
  /** Someone else set one of them first: theirs stands, and the matter stayed where it was. */
  | { ok: false; reason: "taken"; property: RequirableProperty; by: string | null; at: string | null };

const ORDER: RequirableProperty[] = ["practice_area", "jurisdiction", "fee_terms", "lead_id", "originating_id"];
const Fill = Move.extend({ values: z.partialRecord(z.enum(ORDER), z.string().max(300)) });

const same = (a: PropertyValue, b: PropertyValue) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * Saves what a stage needs, then moves the matter into it. Every value is checked before any is
 * saved. Each saves only while the property is still empty, so nothing someone set meanwhile is
 * overwritten: theirs stands and the move waits for the person to look.
 */
export async function fillAndMove(input: { id: string; stageId: string; expectedStageId: string | null; values: FillValues }): Promise<FillResult> {
  const parsed = Fill.safeParse(input);
  if (!parsed.success) return { ok: false, reason: "failed" };
  const { id, values } = parsed.data;
  const asked = ORDER.filter((p) => p in values);

  const errors: Partial<Record<RequirableProperty, string>> = {};
  const checked = new Map<RequirableProperty, PropertyValue>();
  for (const property of asked) {
    const result = checkProperty("matter", property, values[property] === "" ? null : values[property]);
    if (!result.ok) errors[property] = result.message;
    else if (result.value === null) errors[property] = REQUIRED_MESSAGE[property];
    else checked.set(property, result.value);
  }
  if (Object.keys(errors).length) return { ok: false, reason: "invalid", errors };

  let saved = false;
  for (const [property, value] of checked) {
    const result: SaveResult = await saveProperty({ object: "matter", id, property, expected: null, value });
    if (result.ok) {
      saved = true;
      continue;
    }
    // Already holding this value (an earlier try saved it before failing on the next): nothing to do.
    if (result.reason === "changed" && same(result.value, value)) continue;
    if (saved || result.reason === "changed") refresh();
    if (result.reason === "changed") return { ok: false, reason: "taken", property, by: result.by, at: result.at };
    if (result.reason === "invalid") return { ok: false, reason: "invalid", errors: { [property]: result.message } };
    return { ok: false, reason: result.reason };
  }

  const moved = await move(parsed.data);
  if (saved || moved.ok || moved.reason === "changed" || moved.reason === "stale") refresh();
  return moved;
}

export type SearchResult = { ok: true; hits: number } | { ok: false; reason: "missing" | "failed" };

/** Runs the matter's conflict search: the client's name and each party's. The matter goes to In review. */
export async function checkConflicts(id: string): Promise<SearchResult> {
  if (!z.uuid().safeParse(id).success) return { ok: false, reason: "missing" };
  const supabase = await createSupabase();
  const { data, error } = await supabase.rpc("check_matter_conflicts", { target: id });
  if (error) {
    console.error("[spector] Could not run a matter's conflict search", error);
    return { ok: false, reason: "failed" };
  }
  const answer = data as { checked: true; hits: unknown[] } | { checked: false };
  if (!answer.checked) return { ok: false, reason: "missing" };
  refresh();
  return { ok: true, hits: answer.hits.length };
}

/** What the search's review decided: cleared, or a conflict. Saved only while it's still what the person saw. */
export async function decideConflicts(input: { id: string; expected: ConflictsStatus; value: ConflictsStatus }): Promise<SaveResult> {
  const result = await saveProperty({ object: "matter", id: input.id, property: "conflicts_status", expected: input.expected, value: input.value });
  if (result.ok || result.reason === "changed") refresh();
  return result;
}

export type MoreResult = { ok: true; cards: Card[]; count: number } | { ok: false; reason: "missing" | "failed" };

const More = z.object({ search: z.string().max(4000), stageId: z.uuid(), offset: z.number().int().min(0).max(100_000) });

/**
 * The next cards of one board column, after the `offset` already shown, for the board at `search`
 * (the address's query string, read as the page reads it). Reads only; nothing is refreshed.
 */
export async function moreCards(input: { search: string; stageId: string; offset: number }): Promise<MoreResult> {
  const parsed = More.safeParse(input);
  if (!parsed.success) return { ok: false, reason: "missing" };
  try {
    const page = await moreColumnCards(parsed.data.search, parsed.data.stageId, parsed.data.offset);
    return page ? { ok: true, ...page } : { ok: false, reason: "missing" };
  } catch (error) {
    console.error("[spector] Could not read more of a board column", error);
    return { ok: false, reason: "failed" };
  }
}
