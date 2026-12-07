import "server-only";
import { createSupabase } from "@/server/supabase";
import { getViewer } from "@/server/viewer";

/*
 * Recently deleted, as HubSpot's restore list: the firm's clients and people deleted in the last 90
 * days, newest first, read as the signed-in person. After 90 days a record is removed for good.
 */

export interface DeletedRecord {
  object: "client" | "person";
  id: string;
  name: string;
  deletedAt: string;
  /** Null when it can't be shown: someone who has since left the firm. */
  deletedByName: string | null;
  /** When it's removed for good. */
  purgeAfter: string;
}

/** The most the page lists at once. Past it, the page says so. */
export const DELETED_LIMIT = 500;

export async function listDeleted(): Promise<DeletedRecord[]> {
  const [viewer, supabase] = await Promise.all([getViewer(), createSupabase()]);
  const { data, error } = await supabase
    .from("deleted_records")
    .select("object, id, name, deleted_at, deleted_by_name, purge_after")
    .eq("workspace_id", viewer.firm.id)
    .order("deleted_at", { ascending: false })
    .limit(DELETED_LIMIT);
  if (error) throw error;
  // A view's columns all read as nullable; these never are.
  return data.flatMap((r) =>
    r.id && r.deleted_at && r.purge_after && (r.object === "client" || r.object === "person")
      ? [{ object: r.object, id: r.id, name: r.name ?? "", deletedAt: r.deleted_at, deletedByName: r.deleted_by_name, purgeAfter: r.purge_after }]
      : [],
  );
}
