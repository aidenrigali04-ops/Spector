"use server";

import { checkCustomValue, checkProperty, customKey, isEditable, type Checked, type EditableObject, type PropertyValue } from "@spector/core";
import type { Queryable } from "@spector/db";
import { z } from "zod";
import { toConflictHit, type ConflictHit, type ConflictRow } from "@/server/crm/conflicts";
import { firmProperties } from "@/server/crm/custom-properties";
import { takeOutFilesAfterADecline } from "@/server/chat/after-a-decline";
import { viewOnlyWords } from "@/server/crm/view-only";
import { asViewer, call, pgCode, pgDetail, pgHint, row } from "@/server/sql";

/** What happened to a change: saved; refused because someone else changed it first; or not saved. */
export type SaveResult =
  | {
      ok: true;
      value: PropertyValue;
      conflicts?: ConflictHit[];
      /** Who the save put on the matter's team: its new lead attorney, by name. */
      joined?: string;
    }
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

/** Why the database refused to clear a matter's conflicts, when a wall is the reason. */
const CLEARING: Record<string, string> = {
  conflicts_walled_party: "A party on this matter is behind a wall you're not on. Someone who can see every party clears conflicts.",
  conflicts_hidden_hits: "Some of what the conflict search found is behind a wall you're not on. Someone who can see it clears conflicts.",
};

/** Why a matter can't be led by someone: they couldn't open it, and choosing them doesn't let them in. */
const LEADING: Record<string, string> = {
  lead_not_on_team: "Only this matter's team can open it. Add them to the team first.",
  lead_cant_open: "They can't open this matter. Ask whoever leads its team to add them first.",
};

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

/** Someone's name, when they're on a matter's team. */
const onTeam = async (q: Queryable, matter: string, who: PropertyValue) =>
  (
    await row<{ name: string }>(
      q,
      `select coalesce(nullif(p.display_name, ''), p.email) as name
       from public.matter_team t join public.profiles p on p.id = t.user_id where t.matter_id = $1 and t.user_id = $2`,
      [matter, who],
    )
  )?.name;

/** Database refusals that mean the value itself is wrong, not that saving failed. */
const BAD_VALUE = new Set(["22P02", "22007", "22008", "22023", "23502", "23514"]);

const NOT_EDITABLE: SaveResult = { ok: false, reason: "invalid", message: "This property can't be edited." };

/** A value held to its property: a built-in one's rules, or the firm's own property as it is now. */
async function check(object: EditableObject, property: string, value: unknown): Promise<Checked | null> {
  if (isEditable(object, property)) return checkProperty(object, property, value);
  const key = customKey(property);
  if (!key) return null;
  const def = (await firmProperties(object)).find((d) => d.key === key);
  return def ? checkCustomValue(def, value) : null;
}

/**
 * Saves one property of a client, a person or a matter, as the signed-in person, unless someone changed it
 * since they saw it: a built-in one, or one of the firm's own (`properties.<key>`). The page decides what to
 * refresh: a record refreshes, a list keeps its rows where they are.
 */
export async function saveProperty(input: SaveInput): Promise<SaveResult> {
  const target = Target.safeParse(input);
  if (!target.success) return NOT_EDITABLE;
  const { object, id, property } = target.data;
  const checked = await check(object, property, input.value);
  if (!checked) return NOT_EDITABLE;
  if (!checked.ok) return { ok: false, reason: "invalid", message: checked.message };

  // A new lead attorney joins the matter's team, where whoever chooses them could add them.
  const leads = object === "matter" && property === "lead_id" ? (checked.value ?? null) : null;
  let answer: Answer;
  let joined: string | undefined;
  let firmId = "";
  try {
    answer = await asViewer(async (q, viewer) => {
      firmId = viewer.firm.id;
      const before = leads === null ? undefined : await onTeam(q, id, leads);
      const saved = await call<Answer>(q, "public.update_property(target_object => $1, target_id => $2, property => $3, expected => $4::jsonb, value => $5::jsonb)", [
        object,
        id,
        property,
        JSON.stringify(input.expected ?? null),
        JSON.stringify(checked.value ?? null),
      ]);
      if (leads !== null && before === undefined && saved.saved) joined = await onTeam(q, id, leads);
      return saved;
    });
  } catch (error) {
    const words = viewOnlyWords(error);
    if (words) return { ok: false, reason: "invalid", message: words };
    const code = pgCode(error);
    const cantLead = LEADING[pgHint(error) ?? ""];
    if (cantLead) return { ok: false, reason: "invalid", message: cantLead };
    if (code === "23503") return { ok: false, reason: "invalid", message: "Choose someone in your firm." };
    // Matter numbers are the firm's filing system: each is used once.
    if (code === "23505" && object === "matter" && property === "number") {
      return { ok: false, reason: "invalid", message: `Matter ${String(checked.value)} already exists. Use another number.` };
    }
    if (code === "23505" && object === "client" && property === "name") {
      return { ok: false, reason: "invalid", message: "A client with this name already exists." };
    }
    // Clearing conflicts is the record of a search: there has to be one, and the person clearing sees all of it.
    if (code === "23514" && object === "matter" && property === "conflicts_status") {
      return { ok: false, reason: "invalid", message: CLEARING[pgDetail(error) ?? ""] ?? "Run a conflict search that includes every party before clearing conflicts." };
    }
    if (code && BAD_VALUE.has(code)) return { ok: false, reason: "invalid", message: "That value can't be saved. Check it and try again." };
    console.error("[spector] Could not save a property", error);
    return { ok: false, reason: "failed", message: "Couldn't save. Try again." };
  }

  if (answer.saved) {
    if (object === "client" && property === "ai_consent" && answer.value === false) takeOutFilesAfterADecline(firmId);
    return {
      ok: true,
      value: answer.value,
      ...(answer.conflicts ? { conflicts: answer.conflicts.map(toConflictHit) } : {}),
      ...(joined ? { joined } : {}),
    };
  }
  if (answer.reason === "changed") return { ok: false, reason: "changed", value: answer.value, by: answer.by, at: answer.at };
  return { ok: false, reason: "missing", message: GONE[object] };
}
