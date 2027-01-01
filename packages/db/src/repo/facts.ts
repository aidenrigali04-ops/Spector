import type { SpectorDb } from "../types";
import { isUuid } from "./clients";
import { isRlsRefusal, isViewOnly, pgCode, type Actor } from "./errors";

/**
 * A matter's fact sheet (C5). Every read and write runs as the member, with row-level security
 * (`can_read_matter`): a walled matter, a missing one and a fact on either all answer the same
 * (`[]` or `"not_allowed"`). The database writes the matter's activity lines.
 */

export const FACT_KINDS = [
  "party",
  "court",
  "jurisdiction",
  "key_date",
  "position",
  "other",
] as const;
export type FactKind = (typeof FACT_KINDS)[number];

/** The database's limits on a fact's label and value. */
export const FACT_LABEL_MAX = 120;
export const FACT_VALUE_MAX = 1000;

/** Where a fact added with "Add to client context" came from: a case or opinion, a check run, or a chat answer. */
export const FACT_SOURCE_KINDS = ["case", "check", "chat"] as const;
/** `record`: a passage of the matter's records, linked to a fact that's already there (`setFactSource`). */
export type FactSourceKind = (typeof FACT_SOURCE_KINDS)[number] | "record";
export const FACT_SOURCE_REF_MAX = 2000;
export const FACT_SOURCE_TITLE_MAX = 300;

export interface FactSource {
  kind: FactSourceKind;
  /** The opinion's link, the check's or chat's page, or the passage's place in the Records viewer. */
  ref: string;
  /** The case, check or chat as the person saw it; for a passage, its file's name. */
  title: string;
}

/** What kind of statement a fact is (D, Slice 4). Only `verified` was checked against a source. */
export const FACT_CLASSIFICATIONS = ["verified", "client_reported", "attorney_interpretation", "unresolved"] as const;
export type FactClassification = (typeof FACT_CLASSIFICATIONS)[number];
/** The longest reason a change to a fact keeps. */
export const FACT_REASON_MAX = 300;

export interface FactRow {
  id: string;
  matterId: string;
  /** The fact's newest version: what a change must name, so two people can't overwrite each other. */
  versionId: string;
  classification: FactClassification;
  /** ISO time it was retired; null while it is on the fact sheet. */
  retiredAt: string | null;
  kind: FactKind;
  label: string;
  value: string;
  /** The document text it came from, when a proposal was approved; or the words of the passage it's linked to. */
  sourceQuote: string | null;
  /** Where it was added from, or the passage it's linked to; null for facts typed in or approved from a proposal. */
  source: FactSource | null;
  approvedById: string;
  approvedByName: string;
  /** ISO time. */
  createdAt: string;
  updatedById: string | null;
  updatedByName: string | null;
  updatedAt: string | null;
}

export interface FactInput {
  kind: FactKind;
  label: string;
  value: string;
  /** Kept on add only. A changed value drops its quote, which no longer backs it. */
  sourceQuote?: string | null;
  /** Kept on add only. A record's passage is linked once the fact is there. */
  source?: (FactSource & { kind: (typeof FACT_SOURCE_KINDS)[number] }) | null;
  /** On add only, and never `verified`: that is a later decision. Unresolved when left out. */
  classification?: Exclude<FactClassification, "verified">;
}

export type FactChange = "ok" | "not_allowed";

/** The three columns of a source: all there, or none. */
interface RawSource {
  sourceKind: FactSourceKind | null;
  sourceRef: string | null;
  sourceTitle: string | null;
}
const sourceOf = ({ sourceKind, sourceRef, sourceTitle }: RawSource): FactSource | null =>
  sourceKind && sourceRef && sourceTitle ? { kind: sourceKind, ref: sourceRef, title: sourceTitle } : null;

interface RawFact extends Omit<FactRow, "createdAt" | "updatedAt" | "source" | "retiredAt">, RawSource {
  retiredAt: Date | string | null;
  createdAt: Date | string;
  updatedAt: Date | string | null;
}

const iso = (v: Date | string): string => (v instanceof Date ? v : new Date(v)).toISOString();

/**
 * The matter's facts, oldest first. Empty when the member can't read the matter. Retired facts are left out
 * unless asked for: they are off the fact sheet and out of chat, and kept for the answers that used them.
 */
export async function listFacts(db: SpectorDb, m: Actor, matterId: string, opts: { retired?: boolean } = {}): Promise<FactRow[]> {
  if (!isUuid(matterId)) return [];
  const r = await db.asMember(m.userId, (q) =>
    q.query<RawFact>(
      `select f.id::text as id, f.matter_id::text as "matterId", f.current_version_id::text as "versionId", f.classification,
              f.retired_at as "retiredAt", f.kind, f.label, f.value, f.source_quote as "sourceQuote",
              f.source_kind as "sourceKind", f.source_ref as "sourceRef", f.source_title as "sourceTitle",
              f.approved_by::text as "approvedById", coalesce(pa.display_name, '') as "approvedByName", f.created_at as "createdAt",
              f.updated_by::text as "updatedById", pu.display_name as "updatedByName", f.updated_at as "updatedAt"
       from public.matter_facts f
       left join public.profiles pa on pa.id = f.approved_by
       left join public.profiles pu on pu.id = f.updated_by
       where f.matter_id = $1 and f.workspace_id = $2 and ($3 or f.retired_at is null)
       order by f.created_at, f.id`,
      [matterId, m.firmId, opts.retired === true],
    ),
  );
  return r.rows.map(({ sourceKind, sourceRef, sourceTitle, ...f }) => ({
    ...f,
    source: sourceOf({ sourceKind, sourceRef, sourceTitle }),
    createdAt: iso(f.createdAt),
    retiredAt: f.retiredAt === null ? null : iso(f.retiredAt),
    updatedAt: f.updatedAt === null ? null : iso(f.updatedAt),
    updatedByName: f.updatedById === null ? null : (f.updatedByName ?? ""),
  }));
}

/** A walled or missing matter (the trigger's one error) or a row-level security refusal. One they can only look at is thrown: the database's words say so. */
const refused = (err: unknown) => !isViewOnly(err) && (pgCode(err) === "23503" || isRlsRefusal(err));

/** Adds a fact the member approves. */
export async function addFact(
  db: SpectorDb,
  m: Actor,
  matterId: string,
  input: FactInput,
): Promise<FactChange> {
  if (!isUuid(matterId)) return "not_allowed";
  try {
    await db.asMember(m.userId, (q) =>
      q
        .query(
          `insert into public.matter_facts (matter_id, kind, label, value, source_quote, approved_by, source_kind, source_ref, source_title, classification)
         select $1, $2, $3, $4, $5, $6, $8, $9, $10, $11 where exists (select 1 from public.matters where id = $1 and workspace_id = $7)`,
          [
            matterId,
            input.kind,
            input.label,
            input.value,
            input.sourceQuote ?? null,
            m.userId,
            m.firmId,
            input.source?.kind ?? null,
            input.source?.ref ?? null,
            input.source?.title ?? null,
            input.classification ?? "unresolved",
          ],
        )
        .then((r) => {
          if ((r.affectedRows ?? 0) === 0)
            throw Object.assign(new Error("matter not found"), { code: "23503" });
        }),
    );
    return "ok";
  } catch (err) {
    if (refused(err)) return "not_allowed";
    throw err;
  }
}

/**
 * What a change to a fact answered. `conflict`: someone else changed the fact after the member opened it, and
 * nothing of theirs was saved. `needs_attorney` and `needs_source`: why it can't be marked verified.
 */
export type FactVersionResult = "saved" | "conflict" | "invalid" | "needs_attorney" | "needs_source" | "not_allowed";

const VERSION_RESULT: Record<string, FactVersionResult> = {
  saved: "saved",
  conflict: "conflict",
  invalid: "invalid",
  needs_attorney: "needs_attorney",
  needs_source: "needs_source",
  not_found: "not_allowed",
};

const okReason = (reason: string) => reason.trim().length > 0 && reason.trim().length <= FACT_REASON_MAX;

async function changeFact(db: SpectorDb, m: Actor, sql: string, params: unknown[]): Promise<FactVersionResult> {
  const r = await db.asMember(m.userId, (q) => q.query<{ result: string }>(sql, params));
  return VERSION_RESULT[r.rows[0]?.result ?? ""] ?? "not_allowed";
}

/**
 * Corrects a fact's kind, label or value as a new version. `expectedVersion` is the version the member was
 * looking at. A changed value drops the source that backed the old one, and a verified fact becomes unresolved.
 */
export async function correctFact(
  db: SpectorDb,
  m: Actor,
  id: string,
  input: { expectedVersion: string; kind: FactKind; label: string; value: string; reason: string },
): Promise<FactVersionResult> {
  if (!isUuid(id)) return "not_allowed";
  if (!isUuid(input.expectedVersion) || !okReason(input.reason)) return "invalid";
  return changeFact(db, m, `select public.fact_correct($1, $2, $3, $4, $5, $6) as result`, [
    id,
    input.expectedVersion,
    input.kind,
    input.label,
    input.value,
    input.reason.trim(),
  ]);
}

/** Decides what kind of statement a fact is. Verified needs an owner, admin or attorney and a source that isn't a chat. */
export async function classifyFact(
  db: SpectorDb,
  m: Actor,
  id: string,
  input: { expectedVersion: string; classification: FactClassification; reason: string },
): Promise<FactVersionResult> {
  if (!isUuid(id)) return "not_allowed";
  if (!isUuid(input.expectedVersion) || !okReason(input.reason) || !FACT_CLASSIFICATIONS.includes(input.classification)) return "invalid";
  return changeFact(db, m, `select public.fact_classify($1, $2, $3, $4) as result`, [id, input.expectedVersion, input.classification, input.reason.trim()]);
}

/** Retires a fact (off the fact sheet and out of chat, never deleted), or brings a retired one back. */
export async function setFactRetired(
  db: SpectorDb,
  m: Actor,
  id: string,
  input: { expectedVersion: string; retired: boolean; reason: string },
): Promise<FactVersionResult> {
  if (!isUuid(id)) return "not_allowed";
  if (!isUuid(input.expectedVersion) || !okReason(input.reason)) return "invalid";
  return changeFact(db, m, `select public.fact_set_retired($1, $2, $3, $4) as result`, [id, input.expectedVersion, input.retired, input.reason.trim()]);
}

/**
 * What linking a passage answered. `has_source`: the fact came with a source, which stays. `no_page`: the page is another
 * matter's, its record was removed, or it has no text of its own. `moved`: those words aren't at that place on the page now.
 */
export type FactSourceResult = "saved" | "conflict" | "invalid" | "has_source" | "no_page" | "moved" | "not_allowed";

const SOURCE_RESULT: Record<string, FactSourceResult> = {
  saved: "saved",
  conflict: "conflict",
  invalid: "invalid",
  has_source: "has_source",
  no_page: "no_page",
  moved: "moved",
  not_found: "not_allowed",
};

/** The longest passage a fact is linked to: as long as a fact's own words. */
export const FACT_PASSAGE_MAX = 1000;

/** A passage of a record's page: where it starts and ends in the page's text, and its words as the member saw them. */
export interface FactPassage {
  pageId: string;
  start: number;
  end: number;
  quote: string;
}

/**
 * Links a typed-in fact to a passage of its matter's records, or takes the link off (null), as a new version. The
 * database checks the words against the page, and a verified fact becomes unresolved: it was checked against another source.
 */
export async function setFactSource(
  db: SpectorDb,
  m: Actor,
  id: string,
  input: { expectedVersion: string; passage: FactPassage | null },
): Promise<FactSourceResult> {
  if (!isUuid(id)) return "not_allowed";
  const p = input.passage;
  if (!isUuid(input.expectedVersion) || (p && !(isUuid(p.pageId) && Number.isInteger(p.start) && Number.isInteger(p.end)))) return "invalid";
  const r = await db.asMember(m.userId, (q) =>
    q.query<{ result: string }>(`select public.fact_set_source($1, $2, $3, $4, $5, $6) as result`, [
      id,
      input.expectedVersion,
      p?.pageId ?? null,
      p?.start ?? null,
      p?.end ?? null,
      p?.quote ?? null,
    ]),
  );
  return SOURCE_RESULT[r.rows[0]?.result ?? ""] ?? "not_allowed";
}

export type FactVersionCause = "created" | "corrected" | "classified" | "retired" | "restored" | "baseline" | "sourced" | "unsourced";

export interface FactVersionRow {
  id: string;
  factId: string;
  seq: number;
  kind: FactKind;
  label: string;
  value: string;
  classification: FactClassification;
  cause: FactVersionCause;
  reason: string | null;
  retired: boolean;
  /** What backed it, as this version has it. */
  source: FactSource | null;
  /** Who made it; null for a baseline, which nobody made. */
  byName: string | null;
  /** ISO time. */
  at: string;
}

/**
 * Every version of the matter's facts (retired ones included), each fact's oldest first. Empty when the member
 * can't read the matter.
 */
export async function listFactVersions(db: SpectorDb, m: Actor, matterId: string): Promise<FactVersionRow[]> {
  if (!isUuid(matterId)) return [];
  const r = await db.asMember(m.userId, (q) =>
    q.query<Omit<FactVersionRow, "at" | "source"> & RawSource & { at: Date | string }>(
      `select v.id::text as id, v.fact_id::text as "factId", v.seq, v.kind, v.label, v.value, v.classification, v.cause,
              v.reason, v.retired, v.source_kind as "sourceKind", v.source_ref as "sourceRef", v.source_title as "sourceTitle", case when v.actor_id is null then null else coalesce(p.display_name, '') end as "byName",
              v.created_at as at
       from public.fact_versions v
       left join public.profiles p on p.id = v.actor_id
       where v.matter_id = $1 and v.workspace_id = $2
       order by v.fact_id, v.seq`,
      [matterId, m.firmId],
    ),
  );
  return r.rows.map(({ sourceKind, sourceRef, sourceTitle, ...v }) => ({ ...v, source: sourceOf({ sourceKind, sourceRef, sourceTitle }), at: iso(v.at) }));
}
