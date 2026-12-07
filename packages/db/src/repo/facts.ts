import type { SpectorDb } from "../types";
import { isUuid } from "./clients";
import { isRlsRefusal, pgCode, type Actor } from "./errors";

/**
 * A matter's fact sheet (C5). Every read and write runs as the member, with row-level security
 * (`can_read_matter`): a walled matter, a missing one and a fact on either all answer the same
 * (`[]` or `"not_allowed"`). The database writes the matter's activity lines.
 */

export const FACT_KINDS = ["party", "court", "jurisdiction", "key_date", "position", "other"] as const;
export type FactKind = (typeof FACT_KINDS)[number];

/** The database's limits on a fact's label and value. */
export const FACT_LABEL_MAX = 120;
export const FACT_VALUE_MAX = 1000;

export interface FactRow {
  id: string;
  matterId: string;
  kind: FactKind;
  label: string;
  value: string;
  /** The document text it came from, when a proposal was approved. */
  sourceQuote: string | null;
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
}

export type FactChange = "ok" | "not_allowed";

interface RawFact extends Omit<FactRow, "createdAt" | "updatedAt"> {
  createdAt: Date | string;
  updatedAt: Date | string | null;
}

const iso = (v: Date | string): string => (v instanceof Date ? v : new Date(v)).toISOString();

/** The matter's facts, oldest first. Empty when the member can't read the matter. */
export async function listFacts(db: SpectorDb, m: Actor, matterId: string): Promise<FactRow[]> {
  if (!isUuid(matterId)) return [];
  const r = await db.asMember(m.userId, (q) =>
    q.query<RawFact>(
      `select f.id::text as id, f.matter_id::text as "matterId", f.kind, f.label, f.value, f.source_quote as "sourceQuote",
              f.approved_by::text as "approvedById", coalesce(pa.display_name, '') as "approvedByName", f.created_at as "createdAt",
              f.updated_by::text as "updatedById", pu.display_name as "updatedByName", f.updated_at as "updatedAt"
       from public.matter_facts f
       left join public.profiles pa on pa.id = f.approved_by
       left join public.profiles pu on pu.id = f.updated_by
       where f.matter_id = $1 and f.workspace_id = $2
       order by f.created_at, f.id`,
      [matterId, m.firmId],
    ),
  );
  return r.rows.map((f) => ({
    ...f,
    createdAt: iso(f.createdAt),
    updatedAt: f.updatedAt === null ? null : iso(f.updatedAt),
    updatedByName: f.updatedById === null ? null : (f.updatedByName ?? ""),
  }));
}

/** A walled or missing matter (the trigger's one error) or a row-level security refusal. */
const refused = (err: unknown) => pgCode(err) === "23503" || isRlsRefusal(err);

/** Adds a fact the member approves. */
export async function addFact(db: SpectorDb, m: Actor, matterId: string, input: FactInput): Promise<FactChange> {
  if (!isUuid(matterId)) return "not_allowed";
  try {
    await db.asMember(m.userId, (q) =>
      q.query(
        `insert into public.matter_facts (matter_id, kind, label, value, source_quote, approved_by)
         select $1, $2, $3, $4, $5, $6 where exists (select 1 from public.matters where id = $1 and workspace_id = $7)`,
        [matterId, input.kind, input.label, input.value, input.sourceQuote ?? null, m.userId, m.firmId],
      ).then((r) => {
        if ((r.affectedRows ?? 0) === 0) throw Object.assign(new Error("matter not found"), { code: "23503" });
      }),
    );
    return "ok";
  } catch (err) {
    if (refused(err)) return "not_allowed";
    throw err;
  }
}

/** Changes a fact's kind, label and value. */
export async function updateFact(db: SpectorDb, m: Actor, id: string, input: Omit<FactInput, "sourceQuote">): Promise<FactChange> {
  if (!isUuid(id)) return "not_allowed";
  const r = await db.asMember(m.userId, (q) =>
    q.query(
      `update public.matter_facts
       set kind = $2, label = $3, value = $4, source_quote = case when value = $4 then source_quote else null end
       where id = $1 and workspace_id = $5`,
      [id, input.kind, input.label, input.value, m.firmId],
    ),
  );
  return (r.affectedRows ?? 0) > 0 ? "ok" : "not_allowed";
}

/** Deletes a fact. */
export async function deleteFact(db: SpectorDb, m: Actor, id: string): Promise<FactChange> {
  if (!isUuid(id)) return "not_allowed";
  const r = await db.asMember(m.userId, (q) =>
    q.query(`delete from public.matter_facts where id = $1 and workspace_id = $2`, [id, m.firmId]),
  );
  return (r.affectedRows ?? 0) > 0 ? "ok" : "not_allowed";
}
