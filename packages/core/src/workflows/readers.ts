import { z } from "zod";

/**
 * Scoped readers (F track, slice 1): what a workflow may read about one client or one matter. Every reader is
 * read-only, runs as the signed-in member, and answers rows that each name their source, its revision and when
 * they were read. Nothing found, a reader that could not answer and a scope the member cannot see are three
 * different results: a failed read never reads as "there is none".
 */
export const READER_NAMES = ["client", "matter", "activity", "tasks", "calendar", "agreements", "records", "docs"] as const;
export type ReaderName = (typeof READER_NAMES)[number];

/** One client (its client-wide records only) or one matter (its own records, plus what may cross). */
export type ReadScope = { clientId: string } | { matterId: string };

export const READ_LIMIT_DEFAULT = 25;
export const READ_LIMIT_MAX = 50;
/** The calendar reader looks this far ahead by default, and never further than the maximum. */
export const READ_CALENDAR_DAYS_DEFAULT = 14;
export const READ_CALENDAR_DAYS_MAX = 62;
/** A page-span read gives at most this many pages, each cut at this many characters. */
export const READ_PAGE_SPAN_MAX = 5;
export const READ_PAGE_TEXT_MAX = 4000;

/** Where a row came from: the kind of record, its id, and the screen that shows it (when there is one). */
export interface ReadSource {
  kind: "client" | "matter" | "note" | "activity" | "task" | "event" | "busy" | "agreement" | "record" | "record_page" | "doc";
  id: string;
  href: string | null;
}

export interface ReadRow<V = Record<string, unknown>> {
  source: ReadSource;
  /** The source's save counter where it has one, else the time it last changed. Null for a busy block. */
  revision: string | null;
  value: V;
}

/** Why a reader gave no answer. `off` is the operator's switch; `failed` is an error while reading. */
export type GapReason = "off" | "failed";
export interface ReadGap {
  reader: ReaderName;
  reason: GapReason;
}

export type ReaderResult<V = Record<string, unknown>> =
  /** `truncated`: rows were left out that no cursor reaches (a calendar with more busy blocks than one read lists). */
  | { status: "ok"; rows: ReadRow<V>[]; nextCursor: string | null; truncated: boolean; retrievedAt: string }
  | { status: "empty"; retrievedAt: string }
  | { status: "unavailable"; reason: GapReason; retrievedAt: string };

/**
 * A read across readers. `partial` carries what could be read and names each gap; `unavailable` means no reader
 * answered; `not_found` covers a scope that is missing, in another firm, or closed to this member, alike.
 */
export type ScopedRead =
  | { status: "not_found" }
  | {
      status: "ok" | "partial" | "unavailable";
      scope: { kind: "client" | "matter"; clientId: string; matterId: string | null };
      sections: Partial<Record<ReaderName, ReaderResult>>;
      gaps: ReadGap[];
      retrievedAt: string;
    };

/** The overall status the sections add up to. */
export function scopedStatus(sections: Partial<Record<ReaderName, ReaderResult>>): "ok" | "partial" | "unavailable" {
  const all = Object.values(sections);
  const down = all.filter((s) => s.status === "unavailable").length;
  if (down === 0) return "ok";
  return down === all.length ? "unavailable" : "partial";
}

const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(
    (d) => {
      const t = new Date(`${d}T00:00:00Z`);
      return !Number.isNaN(t.getTime()) && t.toISOString().startsWith(d);
    },
    { message: "That is not a day." },
  );

/** The query of `GET /api/workflows/read`: exactly one of `client` and `matter`; a cursor pages one reader. */
export const ReadQuery = z
  .object({
    client: uuid.optional(),
    matter: uuid.optional(),
    readers: z
      .string()
      .transform((s) => s.split(",").map((r) => r.trim()).filter(Boolean))
      .pipe(z.array(z.enum(READER_NAMES)).min(1).max(READER_NAMES.length))
      .optional(),
    cursor: z.string().min(1).max(400).optional(),
    limit: z.coerce.number().int().min(1).max(READ_LIMIT_MAX).optional(),
    from: day.optional(),
    days: z.coerce.number().int().min(1).max(READ_CALENDAR_DAYS_MAX).optional(),
  })
  .refine((q) => (q.client === undefined) !== (q.matter === undefined), { message: "Give a client or a matter." })
  .refine((q) => q.cursor === undefined || q.readers?.length === 1, { message: "A cursor pages one reader." });

/** The query of `GET /api/workflows/read/pages`: a short run of one record's pages, in one matter. */
export const ReadPagesQuery = z
  .object({
    matter: uuid,
    record: uuid,
    from: z.coerce.number().int().min(1).max(3000),
    to: z.coerce.number().int().min(1).max(3000).optional(),
  })
  .refine((q) => q.to === undefined || (q.to >= q.from && q.to - q.from < READ_PAGE_SPAN_MAX), {
    message: `Ask for at most ${READ_PAGE_SPAN_MAX} pages.`,
  });
