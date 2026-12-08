import "server-only";
import { parseClientQuery, parseMatterQuery, parsePersonQuery } from "@spector/core";
import type { Queryable } from "@spector/db";
import { asViewer, rows } from "@/server/sql";
import type { Viewer } from "@/server/viewer";
import { narrowClients } from "./clients";
import { namesDeletedSegment, type RecordObject } from "./filters";
import { narrowMatters } from "./matters";
import { narrowPeople } from "./people";
import { Where } from "./query";
import { resolveView } from "./views";

/*
 * Which records a bulk change is for. A selection of rows is its ids; "all N" is the address the
 * person was looking at, read again as the change runs, exactly as the index reads it. People lists
 * individual clients too: those are clients, and a change to people leaves them be.
 */

/** The most records one bulk change touches; the database holds to the same. */
export const BULK_LIMIT = 10_000;

/** The records found, by kind: People's individual clients come back as `clients`. */
export type Matched = { ok: true; ids: string[]; clients: string[] } | { ok: false; reason: "view_missing" | "segment_missing" | "too_many" };

type Found = { id: string; record?: string };

/** Up to one past the limit of the index's ids that `where` matches, in id order. */
const idsIn = (q: Queryable, view: string, where: Where, withRecord = false) =>
  rows<Found>(q, `select id${withRecord ? ", record" : ""} from public.${view} ${where} order by id limit ${BULK_LIMIT + 1}`, where.params);

/**
 * Every record the address's view, search and filters match now. A saved view deleted since the
 * person selected is refused: read as All, it would be every record in the firm. So is a segment
 * deleted since, which holds no one: the change would quietly do nothing.
 */
export async function matchingRecords(object: RecordObject, params: string): Promise<Matched> {
  const address = new URLSearchParams(params);
  // Each kind reads its index as its table does.
  let read: (q: Queryable, viewer: Viewer) => Promise<Found[] | "segment_missing">;
  if (object === "client") {
    const { query, missing } = await resolveView(object, address, parseClientQuery);
    if (missing) return { ok: false, reason: "view_missing" };
    read = async (q, viewer) =>
      (await namesDeletedSegment(q, viewer, object, query)) ? "segment_missing" : idsIn(q, "client_index", await narrowClients(q, new Where(), query, viewer));
  } else if (object === "person") {
    const { query, missing } = await resolveView(object, address, parsePersonQuery);
    if (missing) return { ok: false, reason: "view_missing" };
    read = async (q, viewer) =>
      (await namesDeletedSegment(q, viewer, object, query)) ? "segment_missing" : idsIn(q, "person_index", await narrowPeople(q, new Where(), query, viewer), true);
  } else {
    const { query, missing } = await resolveView(object, address, parseMatterQuery);
    if (missing) return { ok: false, reason: "view_missing" };
    read = async (q, viewer) =>
      (await namesDeletedSegment(q, viewer, object, query)) ? "segment_missing" : idsIn(q, "matter_index", await narrowMatters(q, new Where(), query, viewer));
  }

  const found = await asViewer(read);
  if (found === "segment_missing") return { ok: false, reason: "segment_missing" };
  if (found.length > BULK_LIMIT) return { ok: false, reason: "too_many" };
  const ids: string[] = [];
  const clients: string[] = [];
  for (const r of found) (r.record === "client" ? clients : ids).push(r.id);
  return { ok: true, ids, clients };
}

/** Selected rows of People, by kind: which are people, and which individual clients. */
export async function peopleByKind(ids: string[]): Promise<{ ids: string[]; clients: string[] }> {
  const found = await asViewer((q, viewer) =>
    rows<Found>(q, "select id, record from public.person_index where workspace_id = $1 and id = any($2::uuid[])", [viewer.firm.id, ids]),
  );
  const out = { ids: [] as string[], clients: [] as string[] };
  for (const r of found) (r.record === "client" ? out.clients : out.ids).push(r.id);
  return out;
}
