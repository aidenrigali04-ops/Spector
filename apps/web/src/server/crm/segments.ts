import "server-only";
import { DEFAULT_CLIENT_QUERY, DEFAULT_MATTER_QUERY, DEFAULT_PERSON_QUERY } from "@spector/core";
import { asViewer, rows } from "@/server/sql";
import { administers, getViewer } from "@/server/viewer";
import { narrowClients } from "./clients";
import type { RecordObject } from "./filters";
import { narrowMatters } from "./matters";
import { firmMembers } from "./members";
import { narrowPeople } from "./people";
import { countOf, Where } from "./query";

/*
 * Segments, the firm's lists of clients, people or matters: each with how many records it holds now,
 * read as its index reads it, so the number is what opening it shows.
 */

export interface SegmentRow {
  id: string;
  name: string;
  object: RecordObject;
  kind: "fixed" | "filter";
  /** How many records it holds now; null when that couldn't be counted. */
  members: number | null;
  createdBy: string;
  updatedAt: string;
  /** Its creator or an admin: who renames and deletes it. */
  canManage: boolean;
}

/** How many records the index shows for the segment. */
function countIn(object: RecordObject, id: string): Promise<number> {
  const by = { more: [{ property: "segment", op: "in" as const, value: id }], adv: [] };
  return asViewer(async (q, viewer) => {
    if (object === "client") return countOf(q, "public.client_index", await narrowClients(q, new Where(), { ...DEFAULT_CLIENT_QUERY, ...by }, viewer));
    if (object === "person") return countOf(q, "public.person_index", await narrowPeople(q, new Where(), { ...DEFAULT_PERSON_QUERY, ...by }, viewer));
    return countOf(q, "public.matter_index", await narrowMatters(q, new Where(), { ...DEFAULT_MATTER_QUERY, ...by }, viewer));
  });
}

/** The firm's live segments, by kind of record and name. */
export async function listSegments(): Promise<SegmentRow[]> {
  const [viewer, members] = await Promise.all([getViewer(), firmMembers()]);
  const data = await asViewer((q) =>
    rows<{ id: string; name: string; object: RecordObject; kind: "fixed" | "filter"; created_by: string; updated_at: string }>(
      q,
      // Dated by its own edits and the additions this reader can see: walled members leave no trace.
      `select s.id, s.name, s.object, s.kind, s.created_by,
              greatest(s.updated_at, (select max(m.added_at) from public.segment_members m where m.segment_id = s.id)) as updated_at
       from public.segments s where s.workspace_id = $1 and s.deleted_at is null order by s.object, s.name`,
      [viewer.firm.id],
    ),
  );
  const names = new Map(members.map((m) => [m.id, m.name]));
  const admin = administers(viewer.role);
  // One segment that can't be counted says so in its row; the rest still list.
  const counts = await Promise.allSettled(data.map((s) => countIn(s.object, s.id)));
  return data.map((s, i) => {
    const counted = counts[i]!;
    if (counted.status === "rejected") console.error("[spector] Could not count a segment", s.id, counted.reason);
    return {
      id: s.id,
      name: s.name,
      object: s.object,
      kind: s.kind,
      members: counted.status === "fulfilled" ? counted.value : null,
      createdBy: names.get(s.created_by) ?? "Former member",
      updatedAt: s.updated_at,
      canManage: admin || s.created_by === viewer.id,
    };
  });
}
