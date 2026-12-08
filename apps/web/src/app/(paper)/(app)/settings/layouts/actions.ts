"use server";

import { layoutToSave } from "@spector/core";
import type { Queryable } from "@spector/db";
import { refresh } from "next/cache";
import { z } from "zod";
import { propertiesIn } from "@/server/crm/custom-properties";
import type { RecordObject } from "@/server/crm/filters";
import { layoutIn, type RecordLayout } from "@/server/crm/layouts";
import { row, tryAsViewer, type DbError } from "@/server/sql";
import type { Viewer } from "@/server/viewer";

/*
 * Settings, Record layouts: which of the firm's own properties a record's About card shows, in order. The
 * database decides who may (record_layouts' policies: owners and admins) and holds what a layout may name
 * (20261223001000_record_layouts); these say why something was refused, and save only over the version
 * the admin opened.
 */

export type LayoutResult =
  | { ok: true; layout: RecordLayout | null }
  | { ok: false; reason: "invalid" | "forbidden" | "failed"; message: string }
  | { ok: false; reason: "changed"; by: string; message: string };

const FORBIDDEN: LayoutResult = { ok: false, reason: "forbidden", message: "Only owners and admins change the firm's record layouts." };
const FAILED: LayoutResult = { ok: false, reason: "failed", message: "Couldn't save the layout. Try again." };
const invalid = (message: string): LayoutResult => ({ ok: false, reason: "invalid", message });

const ObjectSchema = z.enum(["client", "person", "matter"]);
/** The database's own check on a key; anything else names no property of the firm's. */
const Key = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/, "The layout names a property the firm doesn't have.");
/** The version the admin opened: null when the firm had no layout. */
const Seen = z.string().min(1).max(64).nullable();

function failure(error: DbError, what: string): LayoutResult {
  if (error.code === "42501") return FORBIDDEN;
  // The database's own words: a property named twice, or one the firm doesn't have.
  if (error.code === "23514" && !error.constraint) return invalid(error.message);
  console.error(`[spector] Couldn't ${what}`, error);
  return FAILED;
}

/** Why a save or a reset changed nothing: someone saved first, or the reader may not change it. */
async function stale(q: Queryable, viewer: Viewer, object: RecordObject, seen: string | null): Promise<LayoutResult> {
  const now = await layoutIn(q, viewer, object);
  // The same version: the layout was there to change, so the policy refused it.
  if ((now?.updatedAt ?? null) === seen) return FORBIDDEN;
  const by = now?.updatedBy ?? "Someone";
  return { ok: false, reason: "changed", by, message: `${by} changed this layout after you opened it, so your change wasn't saved. Open it again to see theirs.` };
}

/**
 * Saves a kind of record's About card as the properties chosen, in order. An archived property the layout
 * already holds keeps its place, for when it's restored.
 */
export async function saveLayout(input: { object: RecordObject; properties: string[]; seen: string | null }): Promise<LayoutResult> {
  const parsed = z
    .object({ object: ObjectSchema, properties: z.array(Key).max(100, "A layout holds at most 100 properties."), seen: Seen })
    .safeParse(input);
  if (!parsed.success) return invalid(parsed.error.issues[0]?.message ?? "Check the layout.");
  const { object, properties, seen } = parsed.data;

  const { data, error } = await tryAsViewer(async (q, viewer): Promise<LayoutResult> => {
    const [current, defs] = await Promise.all([layoutIn(q, viewer, object), propertiesIn(q, viewer, object)]);
    const keys = layoutToSave(
      current?.properties ?? null,
      properties,
      defs.filter((d) => d.archived).map((d) => d.key),
    );
    // Written only over the version the admin opened: none, or the one they saw.
    const saved =
      seen === null
        ? await row(
            q,
            `insert into public.record_layouts (workspace_id, object, properties) values ($1, $2, $3)
             on conflict (workspace_id, object) do nothing returning object`,
            [viewer.firm.id, object, keys],
          )
        : await row(
            q,
            `update public.record_layouts set properties = $3
             where workspace_id = $1 and object = $2 and updated_at = $4::timestamptz returning object`,
            [viewer.firm.id, object, keys, seen],
          );
    if (!saved) return stale(q, viewer, object, seen);
    return { ok: true, layout: await layoutIn(q, viewer, object) };
  });
  if (error) return failure(error, "save a record layout");
  if (data.ok) refresh();
  return data;
}

/** Puts the default back: About shows every property, in its group's order. */
export async function resetLayout(input: { object: RecordObject; seen: string | null }): Promise<LayoutResult> {
  const parsed = z.object({ object: ObjectSchema, seen: Seen }).safeParse(input);
  if (!parsed.success) return FAILED;
  const { object, seen } = parsed.data;
  const { data, error } = await tryAsViewer(async (q, viewer): Promise<LayoutResult> => {
    if (seen === null) return (await layoutIn(q, viewer, object)) ? stale(q, viewer, object, seen) : { ok: true, layout: null };
    const gone = await row(q, "delete from public.record_layouts where workspace_id = $1 and object = $2 and updated_at = $3::timestamptz returning object", [
      viewer.firm.id,
      object,
      seen,
    ]);
    return gone ? { ok: true, layout: null } : stale(q, viewer, object, seen);
  });
  if (error) return failure(error, "put back a record layout");
  if (data.ok) refresh();
  return data;
}
