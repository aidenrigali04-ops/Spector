"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import type { RecordObject } from "@/server/crm/filters";
import { BUILT_IN_VIEWS, describeViews, MAX_TABS, SAVED_VIEW_COLUMNS, type SavedView, type SavedViewRow } from "@/server/crm/views";
import { row, rows, tryAsViewer, type DbError } from "@/server/sql";

/*
 * Saved views and each person's tabs, for every index. The database decides who may do what (see
 * saved_views' policies): anyone saves their own views, their owner changes or deletes one, and an
 * admin renames or deletes a view shared with the firm.
 */

export type ViewFailure = { ok: false; reason: "taken" | "forbidden" | "failed" };
export type ViewResult = { ok: true; view: SavedView } | ViewFailure;

const RecordObjectSchema = z.enum(["client", "person", "matter"]);
const Name = z.string().trim().min(1).max(80);
const Visibility = z.enum(["private", "firm"]);
/** As an address keeps it; read forgivingly whenever the view opens, so only its length is checked. */
const Params = z.string().max(4000);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function failure(error: DbError, what: string): ViewFailure {
  if (error.code === "23505") return { ok: false, reason: "taken" };
  if (error.code === "42501") return { ok: false, reason: "forbidden" };
  console.error(`[spector] Couldn't ${what}`, error);
  return { ok: false, reason: "failed" };
}

/** Saves a new view of an index, as the signed-in person's: private, or shared with the firm. */
export async function saveView(input: { object: RecordObject; name: string; visibility: "private" | "firm"; params: string }): Promise<ViewResult> {
  const parsed = z.object({ object: RecordObjectSchema, name: Name, visibility: Visibility, params: Params }).safeParse(input);
  if (!parsed.success) return { ok: false, reason: "failed" };
  const v = parsed.data;
  const { data, error } = await tryAsViewer((q, viewer) =>
    row<SavedViewRow>(
      q,
      `insert into public.saved_views (workspace_id, object, name, visibility, params) values ($1, $2, $3, $4, $5) returning ${SAVED_VIEW_COLUMNS}`,
      [viewer.firm.id, v.object, v.name, v.visibility, v.params],
    ),
  );
  if (error) return failure(error, "save a view");
  if (!data) return { ok: false, reason: "forbidden" };
  refresh();
  const [view] = await describeViews([data]);
  return { ok: true, view: view! };
}

/** Renames a view, changes who sees it, or keeps new filters in it. */
export async function updateView(input: { id: string; name?: string; visibility?: "private" | "firm"; params?: string }): Promise<ViewResult> {
  const parsed = z
    .object({ id: z.uuid(), name: Name.optional(), visibility: Visibility.optional(), params: Params.optional() })
    .safeParse(input);
  if (!parsed.success) return { ok: false, reason: "failed" };
  const { id, ...patch } = parsed.data;
  if (patch.name === undefined && patch.visibility === undefined && patch.params === undefined) return { ok: false, reason: "failed" };
  // The columns come from the schema above, never from the caller.
  const params: unknown[] = [id];
  const sets = Object.entries(patch)
    .filter(([, value]) => value !== undefined)
    .map(([column, value]) => `${column} = $${params.push(value)}`);
  const { data, error } = await tryAsViewer((q) =>
    rows<SavedViewRow>(q, `update public.saved_views set ${sets.join(", ")} where id = $1 returning ${SAVED_VIEW_COLUMNS}`, params),
  );
  if (error) return failure(error, "change a view");
  // Nothing changed: the view is gone, or isn't one this person may change.
  if (!data.length) return { ok: false, reason: "forbidden" };
  refresh();
  const [view] = await describeViews(data);
  return { ok: true, view: view! };
}

/** Deletes a view, for everyone who had it. Returns it as it was, so Undo can save it again. */
export async function deleteView(id: string): Promise<ViewResult> {
  if (!z.uuid().safeParse(id).success) return { ok: false, reason: "failed" };
  const { data, error } = await tryAsViewer((q) =>
    rows<SavedViewRow>(q, `delete from public.saved_views where id = $1 returning ${SAVED_VIEW_COLUMNS}`, [id]),
  );
  if (error) return failure(error, "delete a view");
  if (!data.length) return { ok: false, reason: "forbidden" };
  refresh();
  const [view] = await describeViews(data);
  return { ok: true, view: view! };
}

/**
 * Keeps the signed-in person's tabs above an index, in order: All first, then built-in views and
 * saved views by id, once each, at most 20. Views they can't see are left out when tabs are read.
 */
export async function setTabs(object: RecordObject, tabs: string[]): Promise<{ ok: true } | ViewFailure> {
  const parsed = z
    .object({ object: RecordObjectSchema, tabs: z.array(z.string().max(36)).max(MAX_TABS) })
    .safeParse({ object, tabs });
  if (!parsed.success) return { ok: false, reason: "failed" };
  const builtIns = BUILT_IN_VIEWS[parsed.data.object];
  const kept = ["all"];
  for (const key of parsed.data.tabs) {
    const k = key.toLowerCase();
    if (!kept.includes(k) && (builtIns.includes(k) || UUID.test(k)) && kept.length < MAX_TABS) kept.push(k);
  }

  // One write: a second window keeping this person's tabs at the same moment leaves the newer ones.
  const { error } = await tryAsViewer((q, viewer) =>
    q.query(
      `insert into public.view_tabs (workspace_id, object, tabs) values ($1, $2, $3)
       on conflict (workspace_id, user_id, object) do update set tabs = excluded.tabs`,
      [viewer.firm.id, parsed.data.object, kept],
    ),
  );
  return error ? failure(error, "keep tabs") : { ok: true };
}
