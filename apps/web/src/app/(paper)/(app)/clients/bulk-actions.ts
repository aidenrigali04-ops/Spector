"use server";

import { checkCustomValue, checkProperty, customKey, isBulkEditable, type Checked, type EditableObject, type PropertyValue } from "@spector/core";
import { z } from "zod";
import { BULK_LIMIT, matchingRecords, peopleByKind } from "@/server/crm/bulk";
import { firmProperties } from "@/server/crm/custom-properties";
import { takeOutFilesAfterADecline } from "@/server/chat/after-a-decline";
import { viewedAmong } from "@/server/crm/view-only";
import { call, rows, tryAsViewer } from "@/server/sql";

/*
 * An index's bulk bar, as HubSpot's: assign, edit, delete and restore many records at once, each
 * returning what its Undo needs. A selection is its ids. "All N" is the address the person was
 * looking at, read again as the change runs, so it is exactly what the index shows. The page decides
 * what to read again.
 */

/** Rows chosen on a page, or every row the address's view and filters match (`expected` of them, then). */
export type BulkTarget = { ids: string[] } | { params: string; expected: number };

/**
 * What the changed records held, grouped by value: what Undo puts back. For a matter's lead attorney, also the place
 * the change gave them on its team, which goes with it.
 */
export type BulkUndo = { before: PropertyValue; ids: string[]; team?: "joined" | "promoted" }[];

/** Deleted records by kind: People's rows include individual clients, which are clients. */
export type BulkDeleted = { ids: string[]; clients: string[] };

export type BulkUpdateResult =
  | {
      ok: true;
      /** Records that changed, and records that already held the value. */
      changed: number;
      unchanged: number;
      /** Individual clients among People's rows: they aren't people, and keep their values. */
      skipped: number;
      /** Matters whose team the new lead attorney joined. */
      joined: number;
      /** Matters left as they were, because the lead couldn't open them, with the first few's names. */
      refused: { ids: string[]; names: string[] };
      /** Records shared with the person to view, left as they were. */
      viewed?: number;
      undo: BulkUndo;
    }
  | { ok: false; message: string };
/** Why a record is kept: a client's matters, a party on one, a matter's legal hold, or it's only theirs to view. */
export type KeptFor = "has_matters" | "is_party" | "on_hold" | "view_only";
export type BulkDeleteResult =
  | { ok: true; deleted: BulkDeleted; refused: { id: string; name: string; reason: KeptFor }[] }
  | { ok: false; message: string };
/** Undone or restored: how many came back, and how many didn't (someone changed them since, or 90 days passed). */
export type BulkUndone = { ok: true; count: number; skipped: number } | { ok: false; message: string };
/**
 * Undone: how many went back, how many someone has changed since, and how many kept the new value because what they
 * held can't be set again (one of the firm's options archived since, or someone who has left the firm).
 */
export type BulkReverted = { ok: true; count: number; skipped: number; kept: number } | { ok: false; message: string };

const Kind = z.enum(["client", "person", "matter"]);
/** A property's name: one of Spector's, or `properties.<key>` (a key is at most 40 characters). */
const Property = z.string().max(60);
const Ids = z.array(z.uuid()).max(BULK_LIMIT);
const Target = z.union([
  z.object({ ids: Ids.min(1) }),
  z.object({ params: z.string().max(8_000), expected: z.number().int().min(0) }),
]);

const NOUNS: Record<EditableObject, [one: string, many: string]> = {
  client: ["client", "clients"],
  person: ["person", "people"],
  matter: ["matter", "matters"],
};
const many = (object: EditableObject) => NOUNS[object][1];

/** Database refusals that mean the value itself is wrong, not that saving failed. */
const BAD_VALUE = new Set(["22P02", "22007", "22008", "22023", "23502", "23514"]);

/** Why an action on "all N" did nothing: the address matches another number now. */
const listChanged = (count: number) => `The list changed since you selected it: ${count.toLocaleString("en-US")} match now. Select them again.`;

type Resolved = { ok: true; ids: string[]; clients: string[] } | { ok: false; message: string };

/**
 * The records a target means now. Every record the address matched must still be what matches: if the
 * list grew or shrank since the person chose "all N", nothing is done to it.
 */
async function resolve(object: EditableObject, target: z.infer<typeof Target>): Promise<Resolved> {
  if ("ids" in target) return object === "person" ? { ok: true, ...(await peopleByKind(target.ids)) } : { ok: true, ids: target.ids, clients: [] };
  const found = await matchingRecords(object, target.params);
  if (found.ok) {
    const count = found.ids.length + found.clients.length;
    return count === target.expected ? found : { ok: false, message: listChanged(count) };
  }
  return {
    ok: false,
    message:
      found.reason === "view_missing"
        ? `That view was deleted. Select the ${many(object)} again.`
        : found.reason === "segment_missing"
          ? "A segment in these filters was deleted, so nothing was changed."
          : `Bulk changes work on up to ${BULK_LIMIT.toLocaleString("en-US")} ${many(object)} at a time. Narrow the filters and try again.`,
  };
}

/**
 * The ones the person can work on, and the ones they can only look at. A change to many is one write: the database
 * would refuse all of it for one of those, so they're left out before it's asked.
 */
async function apart(object: EditableObject, ids: string[]): Promise<{ ids: string[]; viewed: string[] }> {
  const looks = object === "person" ? new Set<string>() : await viewedAmong(object, ids);
  return looks.size ? { ids: ids.filter((id) => !looks.has(id)), viewed: ids.filter((id) => looks.has(id)) } : { ids, viewed: [] };
}

const GONE = "That property isn't in use anymore. Reload to see the firm's properties.";

/** How many of the matters left out of a bulk change are named. */
const NAMED = 2;

/**
 * Whether a property can be set in bulk, and how a value of it is saved: one of Spector's own by its rules, one of
 * the firm's own (`properties.<key>`) by its live property, as the record checks it. Null: it can't be set in bulk.
 */
async function bulkCheck(object: EditableObject, property: string): Promise<((value: unknown) => Checked) | string> {
  const key = customKey(property);
  if (key === null) return isBulkEditable(object, property) ? (value) => checkProperty(object, property, value) : "That can't be changed in bulk.";
  const def = (await firmProperties(object)).find((d) => d.key === key && !d.archived);
  return def ? (value) => checkCustomValue(def, value) : GONE;
}

/** Whether a change to many saves a client's AI use as Declined. */
const declines = (object: EditableObject, property: string, value: unknown) => object === "client" && property === "ai_consent" && value === false;

/** Sets one property on every record of the target the person can change. */
export async function bulkUpdate(input: { object: EditableObject; target: BulkTarget; property: string; value: PropertyValue }): Promise<BulkUpdateResult> {
  const object = Kind.safeParse(input.object);
  const target = Target.safeParse(input.target);
  const property = Property.safeParse(input.property);
  if (!object.success || !target.success || !property.success) return { ok: false, message: "That can't be changed in bulk." };
  const check = await bulkCheck(object.data, property.data);
  if (typeof check === "string") return { ok: false, message: check };
  const checked = check(input.value);
  if (!checked.ok) return { ok: false, message: checked.message };

  try {
    const records = await resolve(object.data, target.data);
    if (!records.ok) return records;
    const skipped = records.clients.length;
    const { ids, viewed } = await apart(object.data, records.ids);
    if (!ids.length) return { ok: true, changed: 0, unchanged: 0, skipped, joined: 0, refused: { ids: [], names: [] }, ...(viewed.length ? { viewed: viewed.length } : {}), undo: [] };

    type Answer = { changed: { id: string; before: PropertyValue; team?: "joined" | "promoted" }[]; unchanged: number; refused?: string[] };
    const { data: answer, error } = await tryAsViewer(async (q, viewer) => {
      const { refused = [], ...done } = await call<Answer>(q, "public.bulk_update($1, $2::uuid[], $3, $4::jsonb)", [
        object.data,
        ids,
        property.data,
        JSON.stringify(checked.value),
      ]);
      const names = refused.length
        ? (await rows<{ name: string }>(q, "select name from public.matters where id = any($1::uuid[]) order by name, id limit $2", [refused, NAMED])).map((m) => m.name)
        : [];
      return { ...done, refused: { ids: refused, names }, firmId: viewer.firm.id };
    });
    if (error) {
      if (error.code === "23503") return { ok: false, message: "Choose someone in your firm." };
      if (error.code && BAD_VALUE.has(error.code)) return { ok: false, message: "That value can't be saved. Check it and try again." };
      throw new Error(error.message);
    }
    if (answer.changed.length && declines(object.data, property.data, checked.value)) takeOutFilesAfterADecline(answer.firmId);
    const groups = new Map<string, BulkUndo[number]>();
    for (const { id, before, team } of answer.changed) {
      const key = JSON.stringify([before, team]);
      const group = groups.get(key) ?? { before, ids: [], ...(team ? { team } : {}) };
      group.ids.push(id);
      groups.set(key, group);
    }
    return {
      ok: true,
      changed: answer.changed.length,
      unchanged: answer.unchanged,
      skipped,
      joined: answer.changed.filter((c) => c.team === "joined").length,
      refused: answer.refused,
      ...(viewed.length ? { viewed: viewed.length } : {}),
      undo: [...groups.values()],
    };
  } catch (error) {
    console.error("[spector] Could not change records in bulk", error);
    return { ok: false, message: "Couldn't change them. Try again." };
  }
}

/**
 * Undo for bulkUpdate: each record gets back what it held, unless someone has changed it since. The value bulkUpdate
 * set is only compared with what each record holds now, never written: it's read as bulkUpdate saved it (roles in
 * their one order, text trimmed, an amount as a number), so a record still holding it is one nobody has changed. For
 * one of the firm's own properties, what each record held goes back only if the live property can still hold it; the
 * database decides, and counts the rest as kept. A place on a matter's team that the change gave its lead goes too.
 */
export async function bulkRevert(input: { object: EditableObject; property: string; value: PropertyValue; undo: BulkUndo }): Promise<BulkReverted> {
  const object = Kind.safeParse(input.object);
  const property = Property.safeParse(input.property);
  const undo = z.array(z.object({ before: z.json(), ids: Ids, team: z.enum(["joined", "promoted"]).optional() })).safeParse(input.undo);
  if (!object.success || !property.success || !undo.success) return { ok: false, message: "That can't be undone." };

  const key = customKey(property.data);
  let saved: Checked;
  let changes: { id: string; before: unknown; team?: "joined" | "promoted" }[];
  if (key !== null) {
    const def = (await firmProperties(object.data)).find((d) => d.key === key && !d.archived);
    if (!def) return { ok: false, message: GONE };
    // An option archived since bulk Edit set it is still the value to compare with.
    saved = checkCustomValue({ ...def, options: def.options.map((o) => ({ ...o, archived: false })) }, input.value);
    changes = undo.data.flatMap(({ before, ids }) => ids.map((id) => ({ id, before })));
  } else {
    if (!isBulkEditable(object.data, property.data)) return { ok: false, message: "That can't be undone." };
    const check = (value: unknown) => checkProperty(object.data, property.data, value);
    saved = check(input.value);
    // What each record held goes back as a change would save it; a value no change could save doesn't go back.
    changes = [];
    for (const { before, ids, team } of undo.data) {
      const held = before === null ? { ok: true as const, value: null } : check(before);
      if (!held.ok) return { ok: false, message: "That can't be undone." };
      for (const id of ids) changes.push({ id, before: held.value ?? null, ...(team ? { team } : {}) });
    }
  }
  if (!saved.ok || changes.length > BULK_LIMIT) return { ok: false, message: "That can't be undone." };

  const { data: answer, error } = await tryAsViewer(async (q, viewer) => ({
    ...(await call<{ reverted: number; skipped: number; kept?: number }>(q, "public.bulk_revert($1, $2, $3::jsonb, $4::jsonb)", [
      object.data,
      property.data,
      JSON.stringify(saved.value),
      JSON.stringify(changes),
    ])),
    firmId: viewer.firm.id,
  }));
  if (error) {
    console.error("[spector] Could not undo a bulk change", error);
    return { ok: false, message: "Couldn't undo. Try again." };
  }
  if (answer.reverted && changes.some((c) => declines(object.data, property.data, c.before))) takeOutFilesAfterADecline(answer.firmId);
  return { ok: true, count: answer.reverted, skipped: answer.skipped, kept: answer.kept ?? 0 };
}

/**
 * Deletes the target's records, except what the firm keeps for conflict checks: a client that has had
 * a matter, and anyone who is a party on one; and a matter on legal hold. Those come back named, with the reason. Everything
 * the person selected must still be what matches: if the list grew or shrank, nothing is deleted.
 */
export async function bulkDelete(input: { object: EditableObject; target: BulkTarget }): Promise<BulkDeleteResult> {
  const object = Kind.safeParse(input.object);
  const target = Target.safeParse(input.target);
  if (!object.success || !target.success) return { ok: false, message: "Those can't be deleted." };

  try {
    const records = await resolve(object.data, target.data);
    if (!records.ok) return records;

    const [mine, theirs] = await Promise.all([apart(object.data, records.ids), apart("client", records.clients)]);
    const viewed = [...mine.viewed, ...theirs.viewed].map((id) => ({ id, name: "", reason: "view_only" as const }));

    type Answer = { deleted: string[]; refused: { id: string; name: string; reason: KeptFor }[] };
    // People's rows and their individual clients go in one transaction: all of them, or none.
    const { data, error } = await tryAsViewer(async (q) => {
      const run = async (kind: EditableObject, ids: string[]): Promise<Answer> =>
        ids.length ? call<Answer>(q, "public.bulk_delete($1, $2::uuid[])", [kind, ids]) : { deleted: [], refused: [] };
      return { own: await run(object.data, mine.ids), clients: await run("client", theirs.ids) };
    });
    if (error) throw new Error(error.message);
    const { own, clients } = data;
    return { ok: true, deleted: { ids: own.deleted, clients: clients.deleted }, refused: [...own.refused, ...clients.refused, ...viewed] };
  } catch (error) {
    console.error("[spector] Could not delete records in bulk", error);
    return { ok: false, message: "Couldn't delete them. Try again." };
  }
}

/** Undo for bulkDelete, and Restore for many: brings back what can still come back. */
export async function bulkRestore(input: { object: EditableObject; deleted: BulkDeleted }): Promise<BulkUndone> {
  const object = Kind.safeParse(input.object);
  const deleted = z.object({ ids: Ids, clients: Ids }).safeParse(input.deleted);
  if (!object.success || !deleted.success) return { ok: false, message: "Those can't be restored." };

  const { data, error } = await tryAsViewer(async (q) => {
    let count = 0;
    let skipped = 0;
    for (const [kind, ids] of [
      [object.data, deleted.data.ids],
      ["client", deleted.data.clients],
    ] as const) {
      if (!ids.length) continue;
      const answer = await call<{ restored: string[]; refused: unknown[] }>(q, "public.bulk_restore($1, $2::uuid[])", [kind, ids]);
      count += answer.restored.length;
      skipped += answer.refused.length;
    }
    return { count, skipped };
  });
  if (error) {
    console.error("[spector] Could not restore records in bulk", error);
    return { ok: false, message: "Couldn't restore them. Try again." };
  }
  return { ok: true, ...data };
}
