"use server";

import { checkProperty, isEditable, type EditableObject, type PropertyValue } from "@spector/core";
import type { Json } from "@spector/db";
import { z } from "zod";
import { toConflictHit, type ConflictHit, type ConflictRow } from "@/server/crm/conflicts";
import { createSupabase } from "@/server/supabase";

/** What happened to a change: saved; refused because someone else changed it first; or not saved. */
export type SaveResult =
  | { ok: true; value: PropertyValue; conflicts?: ConflictHit[] }
  | { ok: false; reason: "changed"; value: PropertyValue; by: string | null; at: string | null }
  | { ok: false; reason: "missing" | "invalid" | "failed"; message: string };

export interface SaveInput {
  object: EditableObject;
  id: string;
  property: string;
  /** What the person saw: the save goes through only while the property still holds it. */
  expected: PropertyValue;
  value: PropertyValue;
}

const Target = z.object({ object: z.enum(["client", "person", "matter"]), id: z.uuid(), property: z.string().max(60) });

const GONE: Record<EditableObject, string> = {
  client: "This client was deleted, or you no longer have access to it.",
  person: "This person was deleted, or you no longer have access to them.",
  matter: "This matter was deleted, or you no longer have access to it.",
};

type Answer =
  | { saved: true; value: PropertyValue; conflicts?: ConflictRow[] }
  | { saved: false; reason: "changed"; value: PropertyValue; by: string | null; at: string | null }
  | { saved: false; reason: "missing" };

/** Database refusals that mean the value itself is wrong, not that saving failed. */
const BAD_VALUE = new Set(["22P02", "22007", "22008", "22023", "23502", "23514"]);

/**
 * Saves one property of a client, a person or a matter, as the signed-in person, unless someone changed it
 * since they saw it. The page decides what to refresh: a record refreshes, a list keeps its rows
 * where they are.
 */
export async function saveProperty(input: SaveInput): Promise<SaveResult> {
  const target = Target.safeParse(input);
  if (!target.success || !isEditable(target.data.object, target.data.property)) {
    return { ok: false, reason: "invalid", message: "This property can't be edited." };
  }
  const { object, id, property } = target.data;
  const checked = checkProperty(object, property, input.value);
  if (!checked.ok) return { ok: false, reason: "invalid", message: checked.message };

  const supabase = await createSupabase();
  const { data, error } = await supabase.rpc("update_property", {
    target_object: object,
    target_id: id,
    property,
    expected: (input.expected ?? null) as Json,
    value: checked.value as Json,
  });
  if (error) {
    if (error.code === "23503") return { ok: false, reason: "invalid", message: "Choose someone in your firm." };
    // Matter numbers are the firm's filing system: each is used once.
    if (error.code === "23505" && object === "matter" && property === "number") {
      return { ok: false, reason: "invalid", message: `Matter ${String(checked.value)} already exists. Use another number.` };
    }
    // Clearing conflicts is the record of a search: there has to be one.
    if (error.code === "23514" && object === "matter" && property === "conflicts_status") {
      return { ok: false, reason: "invalid", message: "Run a conflict search before clearing conflicts." };
    }
    if (error.code && BAD_VALUE.has(error.code)) return { ok: false, reason: "invalid", message: "That value can't be saved. Check it and try again." };
    console.error("[spector] Could not save a property", error);
    return { ok: false, reason: "failed", message: "Couldn't save. Try again." };
  }

  const answer = data as Answer;
  if (answer.saved) {
    return answer.conflicts ? { ok: true, value: answer.value, conflicts: answer.conflicts.map(toConflictHit) } : { ok: true, value: answer.value };
  }
  if (answer.reason === "changed") return { ok: false, reason: "changed", value: answer.value, by: answer.by, at: answer.at };
  return { ok: false, reason: "missing", message: GONE[object] };
}
