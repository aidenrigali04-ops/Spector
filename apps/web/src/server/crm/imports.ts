import "server-only";
import { buildRows, IMPORT_LIMITS, importFields, mappingProblem, PASTED_FILE, type CustomProperty, type ImportMember, type ImportObject } from "@spector/core";
import type { Queryable } from "@spector/db";
import { z } from "zod";
import { asViewer, call, row, rows, tryAsMember, type DbError } from "@/server/sql";
import { canPaste } from "./paste";

/*
 * Import (Tasks 30 to 32): a file's rows read as the firm's properties and sent to import_records, as the person
 * importing. The browser sends the file's header and cells, never values of its own: the server reads each cell
 * against the firm's live properties and people, so what's checked is what's saved, and the database checks it
 * all again. A dry run is the run, rolled back.
 */

/** A file wider than this is refused before it's read: no one maps 200 columns. */
export const MAX_IMPORT_COLUMNS = 200;

/** What a HubSpot import is called in Import history. */
export const HUBSPOT_FILE = { companies: "HubSpot companies", contacts: "HubSpot contacts" } as const;
/** And one that keeps them up to date. */
export const HUBSPOT_CHANGES_FILE = { companies: "HubSpot company changes", contacts: "HubSpot contact changes" } as const;

const Mapping = z.record(z.string().max(200), z.string().max(60).nullable());

const ImportRequest = z.object({
  object: z.enum(["client", "person"]),
  fileName: z.string().trim().min(1).max(255),
  onMatch: z.enum(["skip", "update"]),
  mapping: Mapping,
  headers: z.array(z.string().min(1).max(200)).min(1).max(MAX_IMPORT_COLUMNS),
  rows: z
    .array(z.object({ n: z.number().int().min(2).max(999_999), cells: z.array(z.string()) }))
    .min(1)
    .max(IMPORT_LIMITS.rows),
  dry: z.boolean(),
});
export type ImportRequest = z.infer<typeof ImportRequest>;

export type ImportOutcomeKind = "created" | "updated" | "skipped" | "refused";

/** A row's outcome as import_records gives it. */
export interface ImportOutcome {
  n: number;
  outcome: ImportOutcomeKind;
  record_id: string | null;
  /** A duplicate's record, by name as the importer may see it: Review says who a row matches. */
  record_name: string | null;
  reason: string | null;
  column: string | null;
  detail: string | null;
  changes: Record<string, { before: unknown; after: unknown }> | null;
}

export interface ImportCounts {
  created: number;
  updated: number;
  skipped: number;
  refused: number;
}

/** What a run did, or a dry run would do (no run, and no id for what it would create). */
export interface ImportResult {
  run: string | null;
  counts: ImportCounts;
  rows: ImportOutcome[];
}

export type ImportAnswer = { ok: true; result: ImportResult } | { ok: false; status: 400 | 403 | 413 | 500; message: string };

/** The firm's live properties of a kind, as import reads cells against them. */
export function liveProperties(q: Queryable, firm: string, object: ImportObject): Promise<CustomProperty[]> {
  return rows<CustomProperty>(
    q,
    `select d.id, d.object, d.key, d.label, d.type, d.options, d.group_name as "group", d.description, d.position, false as archived
     from public.property_definitions d
     where d.workspace_id = $1 and d.object = $2 and d.archived_at is null
     order by d.group_name = 'Custom properties' desc, d.group_name, d.position, lower(d.label)`,
    [firm, object],
  );
}

/** The names of the records a file's duplicate rows match, as the importer may read them (a walled one stays unnamed). */
export async function duplicateNames(q: Queryable, object: ImportObject, outcomes: { reason: string | null; record_id: string | null }[]): Promise<Map<string, string>> {
  const ids = [...new Set(outcomes.flatMap((r) => (r.reason === "duplicate" && r.record_id ? [r.record_id] : [])))];
  if (ids.length === 0) return new Map();
  const found = await rows<{ id: string; name: string }>(
    q,
    object === "client"
      ? "select id, name from public.clients where id = any($1::uuid[])"
      : "select id, coalesce(nullif(concat_ws(' ', first_name, last_name), ''), email) as name from public.people where id = any($1::uuid[])",
    [ids],
  );
  return new Map(found.map((r) => [r.id, r.name]));
}

/** The firm's people, whom a cell names by their name or email. */
export function firmPeople(q: Queryable, firm: string): Promise<ImportMember[]> {
  return rows<ImportMember>(
    q,
    `select m.user_id as id, coalesce(nullif(p.display_name, ''), p.email, '') as name, p.email
     from public.workspace_members m left join public.profiles p on p.id = m.user_id
     where m.workspace_id = $1`,
    [firm],
  );
}

export function importRefusal(error: DbError): Extract<ImportAnswer, { ok: false }> {
  if (error.code === "42501") return { ok: false, status: 403, message: "Only the firm's owners, admins and attorneys import clients and people." };
  if (error.code === "22023") return { ok: false, status: 400, message: error.message };
  // The database stopped it at its time limit, and with it everything it had done.
  if (error.code === "57014") return { ok: false, status: 413, message: "That's too much to import at once, so nothing was saved. Split it, then import each part." };
  console.error("[spector] An import failed", error);
  return { ok: false, status: 500, message: "The import didn't run. Try again." };
}

/** Reads the file's rows as the firm's properties and runs import_records, dry or for real, as this member. */
export async function importFile(input: unknown, member: { userId: string; firmId: string }): Promise<ImportAnswer> {
  const parsed = ImportRequest.safeParse(input);
  if (!parsed.success) return { ok: false, status: 400, message: "This file can't be imported as sent. Choose it again." };
  const req = parsed.data;
  const width = req.headers.length;
  if (new Set(req.headers.map((h) => h.toLowerCase())).size !== width || req.rows.some((r) => r.cells.length !== width)) {
    return { ok: false, status: 400, message: "This file can't be imported as sent. Choose it again." };
  }
  // Each character is at least a byte, so a file within the limit has no more characters than this.
  if (req.rows.reduce((n, r) => n + r.cells.reduce((m, c) => m + c.length, 0), 0) > IMPORT_LIMITS.bytes) {
    return { ok: false, status: 400, message: "This file is over 5 MB. Split it, then import each part." };
  }
  // Only the file's own columns, each to a property it can be imported as.
  const mapping = Object.fromEntries(req.headers.map((h) => [h, req.mapping[h] ?? null]));
  const problem = mappingProblem(req.object, mapping);
  if (problem) return { ok: false, status: 400, message: problem };

  const done = await tryAsMember(member.userId, async (q) => {
    const [defs, members] = await Promise.all([liveProperties(q, member.firmId, req.object), firmPeople(q, member.firmId)]);
    const fields = importFields(req.object, defs);
    const known = new Set(fields.map((f) => f.key));
    const kept = Object.fromEntries(Object.entries(mapping).filter((e): e is [string, string] => e[1] !== null && known.has(e[1])));
    const fileRows = buildRows({ headers: req.headers, rows: req.rows }, kept, fields, members);
    const result = await call<Omit<ImportResult, "rows"> & { rows: Omit<ImportOutcome, "record_name">[] }>(
      q,
      "public.import_records($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, $8::jsonb)",
      [req.object, member.firmId, req.fileName, req.onMatch, JSON.stringify(kept), JSON.stringify(fileRows), req.dry, JSON.stringify(req.headers)],
    );
    const names = await duplicateNames(q, req.object, result.rows);
    return { ...result, rows: result.rows.map((r) => ({ ...r, record_name: (r.reason === "duplicate" && r.record_id && names.get(r.record_id)) || null })) };
  });
  return done.error ? importRefusal(done.error) : { ok: true, result: done.data };
}

/** The Import sheet's setup: the firm's live properties of a kind, and the person's own last mapping for it. */
export async function importSetup(object: ImportObject): Promise<{ defs: CustomProperty[]; remembered: Record<string, string> | null; paste: boolean }> {
  return asViewer(async (q, viewer) => {
    const [defs, last] = await Promise.all([
      liveProperties(q, viewer.firm.id, object),
      row<{ mapping: Record<string, string> }>(
        q,
        `select r.mapping from public.import_runs r
         where r.workspace_id = $1 and r.object = $2 and r.created_by = $3 and r.file_name <> all ($4::text[])
         order by r.created_at desc limit 1`,
        [viewer.firm.id, object, viewer.id, [...Object.values(HUBSPOT_FILE), ...Object.values(HUBSPOT_CHANGES_FILE), PASTED_FILE]],
      ),
    ]);
    return { defs, remembered: last?.mapping ?? null, paste: canPaste() };
  });
}

/** One run in Import history. */
export interface ImportRun {
  id: string;
  object: ImportObject;
  fileName: string;
  /** It came from HubSpot, so there was no file and its rows have no numbers anyone knows. */
  hubspot: boolean;
  onMatch: "skip" | "update";
  /** The file's columns in their order, which a row's cells follow. */
  headers: string[];
  rowCount: number;
  counts: ImportCounts;
  createdAt: string;
  createdBy: string;
  createdById: string;
  undoneAt: string | null;
  undoneBy: string | null;
  undo: { deleted: number; kept: { id: string; reason: string }[]; reverted: number; unchanged: number } | null;
}

const FROM_HUBSPOT = [...Object.values(HUBSPOT_FILE), ...Object.values(HUBSPOT_CHANGES_FILE)].map((name) => `'${name}'`).join(", ");
const RUN = `r.id, r.object, r.file_name as "fileName", r.file_name in (${FROM_HUBSPOT}) as hubspot, r.on_match as "onMatch", r.headers, r.row_count as "rowCount",
  json_build_object('created', r.created_count, 'updated', r.updated_count, 'skipped', r.skipped_count, 'refused', r.refused_count) as counts,
  r.created_at as "createdAt", coalesce(nullif(a.display_name, ''), a.email, 'Former member') as "createdBy", r.created_by as "createdById",
  r.undone_at as "undoneAt", coalesce(nullif(b.display_name, ''), b.email) as "undoneBy", r.undo_result as undo`;
const RUN_FROM = `public.import_runs r
  left join public.profiles a on a.id = r.created_by
  left join public.profiles b on b.id = r.undone_by`;

/** Import history: a person's own runs, or every run in the firm for its owners and admins; newest first. */
export function importHistory(): Promise<ImportRun[]> {
  return asViewer((q, viewer) => rows<ImportRun>(q, `select ${RUN} from ${RUN_FROM} where r.workspace_id = $1 order by r.created_at desc limit 200`, [viewer.firm.id]));
}

/** A run's row, naming its record while the reader can see it. */
export interface ImportRunRow {
  n: number;
  outcome: ImportOutcomeKind;
  recordId: string | null;
  recordName: string | null;
  reason: string | null;
  column: string | null;
  detail: string | null;
  cells: string[] | null;
}

/** A run and its rows, or null when the reader can't see the run. */
export async function importRun(id: string): Promise<{ run: ImportRun; rows: ImportRunRow[] } | null> {
  if (!z.uuid().safeParse(id).success) return null;
  return asViewer(async (q, viewer) => {
    const run = await row<ImportRun>(q, `select ${RUN} from ${RUN_FROM} where r.id = $1 and r.workspace_id = $2`, [id, viewer.firm.id]);
    if (!run) return null;
    const lines = await rows<ImportRunRow>(
      q,
      `select x.row_number as n, x.outcome, x.record_id as "recordId",
              coalesce(c.name, concat_ws(' ', p.first_name, p.last_name)) as "recordName",
              x.reason, x.file_column as "column", x.detail, x.cells
       from public.import_rows x
       left join public.clients c on x.object = 'client' and c.id = x.record_id
       left join public.people p on x.object = 'person' and p.id = x.record_id
       where x.run_id = $1 order by x.row_number`,
      [id],
    );
    return { run, rows: lines.map((l) => ({ ...l, recordName: l.recordName || null })) };
  });
}
