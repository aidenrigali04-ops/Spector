import "server-only";
import { asViewer, rows } from "@/server/sql";

/*
 * Recently deleted, as HubSpot's restore list: the firm's clients, people and matters deleted in the last 90
 * days, newest first, read as the signed-in person. After 90 days a record is removed for good.
 */

export interface DeletedRecord {
  object: "client" | "person" | "matter";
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
  const data = await asViewer((q, viewer) =>
    rows<{ object: string | null; id: string | null; name: string | null; deleted_at: string | null; deleted_by_name: string | null; purge_after: string | null }>(
      q,
      `select object, id, name, deleted_at, deleted_by_name, purge_after from public.deleted_records
       where workspace_id = $1 order by deleted_at desc limit ${DELETED_LIMIT}`,
      [viewer.firm.id],
    ),
  );
  // A view's columns all read as nullable; these never are.
  return data.flatMap((r) =>
    r.id && r.deleted_at && r.purge_after && (r.object === "client" || r.object === "person" || r.object === "matter")
      ? [{ object: r.object, id: r.id, name: r.name ?? "", deletedAt: r.deleted_at, deletedByName: r.deleted_by_name, purgeAfter: r.purge_after }]
      : [],
  );
}
