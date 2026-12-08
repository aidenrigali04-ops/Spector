import "server-only";
import { askedView, CLIENT_VIEWS, MATTER_VIEWS, openSavedView, PERSON_VIEWS, type ViewState } from "@spector/core";
import { cache } from "react";
import type { RecordObject } from "@/server/crm/filters";
import { firmMembers } from "@/server/crm/members";
import { asViewer, row, rows } from "@/server/sql";
import { administers, getViewer, type Viewer } from "@/server/viewer";

/** A saved view someone can see: their own, or one shared with the firm. */
export interface SavedView {
  id: string;
  name: string;
  visibility: "private" | "firm";
  ownerId: string;
  ownerName: string;
  /** What it keeps, as an address keeps it. */
  params: string;
  /** Theirs: Save view overwrites it, and they choose who sees it. */
  mine: boolean;
  /** They may rename or delete it: their own, or, for an admin, one shared with the firm. */
  manage: boolean;
}

export const BUILT_IN_VIEWS: Record<RecordObject, readonly string[]> = { client: CLIENT_VIEWS, person: PERSON_VIEWS, matter: MATTER_VIEWS };
/** The most tabs a person keeps above an index. */
export const MAX_TABS = 20;
export const SAVED_VIEW_COLUMNS = "id, name, visibility, owner_id, params";

export interface SavedViewRow {
  id: string;
  name: string;
  visibility: "private" | "firm";
  owner_id: string;
  params: string;
}

/** Saved views as the screen shows them: whose each is, and what the signed-in person may do with it. Call it outside a transaction. */
export async function describeViews(rows: readonly SavedViewRow[]): Promise<SavedView[]> {
  const [viewer, members] = await Promise.all([getViewer(), firmMembers()]);
  const names = new Map(members.map((m) => [m.id, m.name]));
  return rows.map((row) => describe(row, viewer, names));
}

function describe(row: SavedViewRow, viewer: Viewer, names: ReadonlyMap<string, string>): SavedView {
  const mine = row.owner_id === viewer.id;
  return {
    id: row.id,
    name: row.name,
    visibility: row.visibility,
    ownerId: row.owner_id,
    ownerName: names.get(row.owner_id) ?? "Former member",
    params: row.params,
    mine,
    manage: mine || (row.visibility === "firm" && administers(viewer.role)),
  };
}

/** The saved views of an index the signed-in person can see, by name. One read per request. */
export const viewsFor = cache(async (object: RecordObject): Promise<SavedView[]> => {
  const data = await asViewer((q, viewer) =>
    rows<SavedViewRow>(q, `select ${SAVED_VIEW_COLUMNS} from public.saved_views where workspace_id = $1 and object = $2 order by name`, [
      viewer.firm.id,
      object,
    ]),
  );
  return describeViews(data);
});

/**
 * A person's tabs as the bar shows them: All first, then the built-in views and the saved views
 * they can still see, once each, at most 20. Someone who never changed them has the built-in views.
 */
export function cleanTabs(object: RecordObject, stored: readonly string[] | null, visible: ReadonlySet<string>): string[] {
  const builtIns = BUILT_IN_VIEWS[object];
  if (!stored) return [...builtIns];
  const out = ["all"];
  for (const key of stored) {
    if (out.length === MAX_TABS) break;
    if (!out.includes(key) && (builtIns.includes(key) || visible.has(key))) out.push(key);
  }
  return out;
}

/** The signed-in person's tabs above an index. One read per request. */
export const tabsFor = cache(async (object: RecordObject): Promise<string[]> => {
  const views = await viewsFor(object);
  const data = await asViewer((q, viewer) =>
    row<{ tabs: string[] }>(q, "select tabs from public.view_tabs where workspace_id = $1 and user_id = $2 and object = $3", [
      viewer.firm.id,
      viewer.id,
      object,
    ]),
  );
  return cleanTabs(object, data?.tabs ?? null, new Set(views.map((v) => v.id)));
});

/**
 * The index's query from its address. A saved view the address asks for opens as it keeps it (see
 * openSavedView). One the person can't see, or that's gone, shows All, and `missing` says so.
 */
export async function resolveView<Q extends ViewState>(
  object: RecordObject,
  address: URLSearchParams,
  parse: (params: URLSearchParams) => Q,
): Promise<{ query: Q; missing: boolean }> {
  const asked = askedView(address);
  if (!asked) return { query: parse(address), missing: false };
  const view = (await viewsFor(object)).find((v) => v.id === asked.id);
  if (view) return { query: openSavedView(parse, view, address), missing: false };
  // Plain All: nothing of a view they can't see, only how many rows they like to see.
  const pageSize = address.get("pageSize");
  return { query: parse(new URLSearchParams(pageSize ? { pageSize } : {})), missing: true };
}
