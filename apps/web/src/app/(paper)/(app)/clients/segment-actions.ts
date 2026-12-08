"use server";

import {
  CLIENT_PROPERTIES,
  conditionsParam,
  groupsParam,
  MATTER_PROPERTIES,
  parseConditions,
  parseGroups,
  PERSON_PROPERTIES,
  segmentKeepProblem,
  type EditableObject,
} from "@spector/core";
import { z } from "zod";
import { BULK_LIMIT, matchingRecords, peopleByKind } from "@/server/crm/bulk";
import { call, row, rows, tryAsViewer, type DbError } from "@/server/sql";
import type { BulkTarget } from "./bulk-actions";

/*
 * Segments, as HubSpot's lists: made, renamed and deleted (with Undo) from Segments; filled from an
 * index's bulk bar; kept from filters in Advanced filters. A fixed segment holds the records people
 * add; one from filters holds whatever its filters find.
 */

export type SegmentDone = { ok: true } | { ok: false; message: string };
export type SegmentMade = { ok: true; id: string; name: string } | { ok: false; message: string };
/** Added: the records that joined (Undo takes out only those), and how many were in it already. */
export type SegmentAdded =
  | { ok: true; segment: { id: string; name: string; created: boolean }; added: string[]; already: number }
  | { ok: false; message: string };
export type SegmentRemoved = { ok: true; removed: string[] } | { ok: false; message: string };

const Kind = z.enum(["client", "person", "matter"]);
const Name = z.string().trim().min(1, "Give the segment a name.").max(80, "Keep the name under 80 characters.");
const Id = z.uuid();
const Ids = z.array(z.uuid()).max(BULK_LIMIT);
const Target = z.union([z.object({ ids: Ids.min(1) }), z.object({ params: z.string().max(8_000), expected: z.number().int().min(0) })]);

const MANY = { client: "clients", person: "people", matter: "matters" } as const;
const PROPERTIES = { client: CLIENT_PROPERTIES, person: PERSON_PROPERTIES, matter: MATTER_PROPERTIES } as const;

type Failure = DbError | null;

/** Why a segment wasn't saved, in words: a name in use, or a segment gone. */
function failed(error: Failure, object: EditableObject, name: string, fallback: string): { ok: false; message: string } {
  if (error?.code === "23505") return { ok: false, message: `There's already a segment called ${name} for ${MANY[object]}. Use another name.` };
  if (error?.code === "23514") return { ok: false, message: "That segment was deleted, or one of the records was. Try again." };
  console.error("[spector] Could not save a segment", error);
  return { ok: false, message: fallback };
}

/** A new fixed segment, empty until records are added. */
export async function createSegment(input: { object: EditableObject; name: string }): Promise<SegmentMade> {
  const object = Kind.safeParse(input.object);
  const name = Name.safeParse(input.name);
  if (!object.success) return { ok: false, message: "Choose clients, people or matters." };
  if (!name.success) return { ok: false, message: name.error.issues[0]!.message };
  // The database picks the id: members may insert only the columns a segment is made of.
  const { data, error } = await tryAsViewer((q, viewer) =>
    row<{ id: string }>(q, "insert into public.segments (workspace_id, object, name, kind) values ($1, $2, $3, 'fixed') returning id", [
      viewer.firm.id,
      object.data,
      name.data,
    ]),
  );
  if (error || !data) return failed(error, object.data, name.data, "Couldn't create the segment. Try again.");
  return { ok: true, id: data.id, name: name.data };
}

/**
 * A segment from filters: the More chips and Advanced filters' groups of `params` (see
 * clientSegmentParams), read as the index reads them, so nothing else is kept.
 */
export async function createFilterSegment(input: { object: EditableObject; name: string; params: string }): Promise<SegmentMade> {
  const object = Kind.safeParse(input.object);
  const name = Name.safeParse(input.name);
  if (!object.success || typeof input.params !== "string" || input.params.length > 4_000) return { ok: false, message: "Those filters can't be kept." };
  if (!name.success) return { ok: false, message: name.error.issues[0]!.message };
  const given = new URLSearchParams(input.params);
  const kept = new URLSearchParams();
  const chips = parseConditions(given.get("more"), PROPERTIES[object.data]);
  const groups = parseGroups(given.get("adv"), PROPERTIES[object.data]);
  const more = conditionsParam(chips);
  const adv = groupsParam(groups);
  if (more) kept.set("more", more);
  if (adv) kept.set("adv", adv);
  if (!more && !adv) return { ok: false, message: "Add a filter first: a segment from filters keeps them." };

  // A fixed segment can be inside; a deleted one, or another from filters, can't (segmentKeepProblem).
  const conditions = [...chips, ...groups.flat()];
  const named = [...new Set(conditions.flatMap((c) => (c.property === "segment" && typeof c.value === "string" ? [c.value] : [])))];
  const { data: saved, error } = await tryAsViewer(async (q, viewer): Promise<{ problem: string } | { id: string }> => {
    if (named.length) {
      const live = await rows<{ id: string; kind: "fixed" | "filter" }>(
        q,
        "select id, kind from public.segments where workspace_id = $1 and object = $2 and id = any($3::uuid[]) and deleted_at is null",
        [viewer.firm.id, object.data, named],
      );
      const problem = segmentKeepProblem(conditions, new Map(live.map((s) => [s.id, s])));
      if (problem) return { problem };
    }
    const made = await row<{ id: string }>(
      q,
      "insert into public.segments (workspace_id, object, name, kind, params) values ($1, $2, $3, 'filter', $4) returning id",
      [viewer.firm.id, object.data, name.data, kept.toString()],
    );
    return { id: made!.id };
  });
  if (error) return failed(error, object.data, name.data, "Couldn't save the segment. Try again.");
  if ("problem" in saved) return { ok: false, message: saved.problem };
  return { ok: true, id: saved.id, name: name.data };
}

/** Renames a segment: its creator or an admin. */
export async function renameSegment(input: { id: string; object: EditableObject; name: string }): Promise<SegmentDone> {
  const id = Id.safeParse(input.id);
  const object = Kind.safeParse(input.object);
  const name = Name.safeParse(input.name);
  if (!id.success || !object.success) return { ok: false, message: "That segment can't be renamed." };
  if (!name.success) return { ok: false, message: name.error.issues[0]!.message };
  const { data, error } = await tryAsViewer((q) =>
    rows<{ id: string }>(q, "update public.segments set name = $2 where id = $1 and deleted_at is null returning id", [id.data, name.data]),
  );
  if (error) return failed(error, object.data, name.data, "Couldn't rename the segment. Try again.");
  if (!data.length) return { ok: false, message: "Only the segment's creator or an admin can rename it." };
  return { ok: true };
}

/** Deletes a segment, or brings it back (Undo): its creator or an admin. It keeps its members either way. */
export async function setSegmentDeleted(input: { id: string; deleted: boolean }): Promise<SegmentDone> {
  const id = Id.safeParse(input.id);
  if (!id.success) return { ok: false, message: "That segment can't be changed." };
  const { data, error } = await tryAsViewer((q) =>
    rows<{ id: string }>(q, "update public.segments set deleted_at = case when $2 then now() end where id = $1 returning id", [id.data, input.deleted]),
  );
  if (error) {
    // Back from deletion, its name may have been taken meanwhile.
    if (error.code === "23505") return { ok: false, message: "Another segment has its name now. Rename that one first." };
    console.error("[spector] Could not delete or restore a segment", error);
    return { ok: false, message: input.deleted ? "Couldn't delete the segment. Try again." : "Couldn't restore the segment. Try again." };
  }
  if (!data.length) return { ok: false, message: "Only the segment's creator or an admin can delete it." };
  return { ok: true };
}

/** The records a target means now; People's individual clients belong in a people segment too. */
async function records(object: EditableObject, target: z.infer<typeof Target>): Promise<{ ok: true; ids: string[] } | { ok: false; message: string }> {
  if ("ids" in target) {
    if (object !== "person") return { ok: true, ids: target.ids };
    const kinds = await peopleByKind(target.ids);
    return { ok: true, ids: [...kinds.ids, ...kinds.clients] };
  }
  const found = await matchingRecords(object, target.params);
  if (!found.ok) {
    return {
      ok: false,
      message:
        found.reason === "view_missing"
          ? `That view was deleted. Select the ${MANY[object]} again.`
          : found.reason === "segment_missing"
            ? "A segment in these filters was deleted, so nothing was added."
            : `Segments take up to ${BULK_LIMIT.toLocaleString("en-US")} ${MANY[object]} at a time.`,
    };
  }
  // Every record the address matched must still be what matches: if the list grew or shrank, nothing is done.
  const count = found.ids.length + found.clients.length;
  if (count !== target.expected) {
    return { ok: false, message: `The list changed since you selected it: ${count.toLocaleString("en-US")} match now. Select them again.` };
  }
  return { ok: true, ids: [...found.ids, ...found.clients] };
}

/** Adds the target's records to a fixed segment, or to a new one by this name. */
export async function addToSegment(input: { object: EditableObject; segment: { id: string } | { name: string }; target: BulkTarget }): Promise<SegmentAdded> {
  const object = Kind.safeParse(input.object);
  const target = Target.safeParse(input.target);
  if (!object.success || !target.success) return { ok: false, message: "Those can't be added to a segment." };

  try {
    const found = await records(object.data, target.data);
    if (!found.ok) return found;
    let segment: { id: string; name: string; created: boolean };
    if ("name" in input.segment) {
      const made = await createSegment({ object: object.data, name: input.segment.name });
      if (!made.ok) return made;
      segment = { id: made.id, name: made.name, created: true };
    } else {
      const id = Id.safeParse(input.segment.id);
      if (!id.success) return { ok: false, message: "Choose a segment." };
      const { data, error } = await tryAsViewer((q) =>
        row<{ id: string; name: string; kind: "fixed" | "filter"; object: EditableObject }>(
          q,
          "select id, name, kind, object from public.segments where id = $1 and deleted_at is null",
          [id.data],
        ),
      );
      if (error) throw new Error(error.message);
      if (!data || data.object !== object.data) return { ok: false, message: "That segment was deleted. Choose another." };
      if (data.kind !== "fixed") return { ok: false, message: `${data.name} holds whatever its filters find: records can't be added to it.` };
      segment = { id: data.id, name: data.name, created: false };
    }

    const { data, error } = await tryAsViewer((q) => call<string[] | null>(q, "public.add_segment_members($1, $2::uuid[])", [segment.id, found.ids]));
    if (error) {
      if (segment.created) await setSegmentDeleted({ id: segment.id, deleted: true });
      return failed(error, object.data, segment.name, "Couldn't add them to the segment. Try again.");
    }
    const added = data ?? [];
    return { ok: true, segment, added, already: new Set(found.ids).size - added.length };
  } catch (error) {
    console.error("[spector] Could not add records to a segment", error);
    return { ok: false, message: "Couldn't add them to the segment. Try again." };
  }
}

/** Takes records out of a fixed segment; returns those it took out, for Undo. */
export async function removeFromSegment(input: { object: EditableObject; segment: string; target: BulkTarget }): Promise<SegmentRemoved> {
  const object = Kind.safeParse(input.object);
  const segment = Id.safeParse(input.segment);
  const target = Target.safeParse(input.target);
  if (!object.success || !segment.success || !target.success) return { ok: false, message: "Those can't be taken out of the segment." };
  try {
    const found = await records(object.data, target.data);
    if (!found.ok) return found;
    const { data, error } = await tryAsViewer((q) => call<string[] | null>(q, "public.remove_segment_members($1, $2::uuid[])", [segment.data, found.ids]));
    if (error) throw new Error(error.message);
    return { ok: true, removed: data ?? [] };
  } catch (error) {
    console.error("[spector] Could not remove records from a segment", error);
    return { ok: false, message: "Couldn't take them out of the segment. Try again." };
  }
}

/**
 * Undo for Add to segment and Remove: takes out the records that were added, deleting the segment too
 * if the add made it; or puts back the records that were taken out.
 */
export async function undoSegmentChange(input: { segment: string; ids: string[]; added: boolean; created?: boolean }): Promise<SegmentDone> {
  const segment = Id.safeParse(input.segment);
  const ids = Ids.safeParse(input.ids);
  if (!segment.success || !ids.success) return { ok: false, message: "That can't be undone." };
  const fn = input.added ? "public.remove_segment_members" : "public.add_segment_members";
  const { error } = await tryAsViewer((q) => call<string[] | null>(q, `${fn}($1, $2::uuid[])`, [segment.data, ids.data]));
  if (error) {
    console.error("[spector] Could not undo a segment change", error);
    return { ok: false, message: "Couldn't undo. Try again." };
  }
  if (input.added && input.created) return setSegmentDeleted({ id: segment.data, deleted: true });
  return { ok: true };
}
