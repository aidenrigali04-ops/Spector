import "server-only";
import type { Queryable } from "@spector/db";
import { cache } from "react";
import { asViewer, row } from "@/server/sql";
import type { Viewer } from "@/server/viewer";
import type { RecordObject } from "./filters";

/** How the firm laid out a kind of record's About card: its own properties' keys in order, and who saved it last. */
export interface RecordLayout {
  properties: string[];
  /** Exactly as the database keeps it, to the microsecond: a save says which version it replaces. */
  updatedAt: string;
  updatedBy: string | null;
}

/** The firm's layout for one kind of record; null while it has none, and About shows every property. */
export function layoutIn(q: Queryable, viewer: Viewer, object: RecordObject): Promise<RecordLayout | null> {
  return row<RecordLayout>(
    q,
    `select l.properties, l.updated_at::text as "updatedAt", coalesce(nullif(p.display_name, ''), p.email) as "updatedBy"
     from public.record_layouts l left join public.profiles p on p.id = l.updated_by
     where l.workspace_id = $1 and l.object = $2`,
    [viewer.firm.id, object],
  );
}

/** The same for a page: a record and Settings read it once a request. */
export const recordLayout = cache(async (object: RecordObject): Promise<RecordLayout | null> => asViewer((q, viewer) => layoutIn(q, viewer, object)));
