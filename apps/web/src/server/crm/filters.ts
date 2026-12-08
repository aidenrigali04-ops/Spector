import "server-only";
import { customFilterProperties, customKey, filterToSql, namedSegments, type Condition, type FilterProperty, type Segment } from "@spector/core";
import type { Queryable } from "@spector/db";
import { cache } from "react";
import { asViewer, rows } from "@/server/sql";
import type { Viewer } from "@/server/viewer";
import { propertiesIn } from "./custom-properties";
import type { Where } from "./query";

export type RecordObject = "client" | "person" | "matter";

/** How an export reads an index: only these records (a page's selection), and how many rows a page holds. */
export interface IndexRead {
  ids?: readonly string[];
  pageSize?: number;
}

/** A segment as filters use it, with its name for the Segment property's list. */
export interface SegmentChoice extends Segment {
  name: string;
}

type Filters = { more: Condition[]; adv: Condition[][] };

/** The firm's live segments of one kind, by name, read in `q`'s transaction. */
export function segmentsIn(q: Queryable, viewer: Viewer, object: RecordObject): Promise<SegmentChoice[]> {
  return rows<SegmentChoice>(
    q,
    "select id, name, kind, params from public.segments where workspace_id = $1 and object = $2 and deleted_at is null order by name",
    [viewer.firm.id, object],
  );
}

/** The same for a page: the Segment property's choices. */
export const firmSegments = cache(async (object: RecordObject): Promise<SegmentChoice[]> => asViewer((q, viewer) => segmentsIn(q, viewer, object)));

const namesASegment = (filters: Filters) => [...filters.more, ...filters.adv.flat()].some((c) => c.property === "segment");
const namesCustom = (filters: Filters) => [...filters.more, ...filters.adv.flat()].some((c) => customKey(c.property) !== null);

/**
 * The address's More chips and groups as one SQL condition over the index view, its values bound
 * into `where`; null when they narrow nothing. "Me" is the reader, and days are the firm's. `properties`
 * are the index's own; the firm's own properties are read here when a filter names one.
 */
export async function filterSql(
  q: Queryable,
  viewer: Viewer,
  object: RecordObject,
  filters: Filters,
  properties: readonly FilterProperty[],
  where: Where,
): Promise<string | null> {
  if (!filters.more.length && !filters.adv.length) return null;
  const segments = namesASegment(filters) ? await segmentsIn(q, viewer, object) : [];
  // A filter on one of the firm's own properties narrows only once its live property checks it; a segment from
  // filters may hold one too. An archived one's filter narrows nothing.
  const custom = namesCustom(filters) || segments.some((s) => s.kind === "filter") ? customFilterProperties(await propertiesIn(q, viewer, object)) : [];
  return filterToSql(
    filters,
    [...properties, ...custom],
    { now: new Date(), timeZone: viewer.firm.timezone, me: viewer.id, segments: new Map(segments.map((s) => [s.id, s])) },
    (value) => where.p(value),
  );
}

/**
 * Whether the list's chips or groups name a segment that was deleted (or isn't the firm's). The list
 * reads it as holding no one, so a bulk change or an export says why rather than doing nothing.
 */
export async function namesDeletedSegment(q: Queryable, viewer: Viewer, object: RecordObject, filters: Filters): Promise<boolean> {
  if (!namesASegment(filters)) return false;
  const live = await segmentsIn(q, viewer, object);
  return namedSegments([...filters.more, ...filters.adv.flat()], new Map(live.map((s) => [s.id, s]))).deleted;
}

/** The same, read on its own: for an export, before it reads the list a page at a time. */
export const segmentGone = (object: RecordObject, filters: Filters): Promise<boolean> =>
  asViewer((q, viewer) => namesDeletedSegment(q, viewer, object, filters));
