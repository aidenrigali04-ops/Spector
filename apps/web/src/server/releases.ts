import "server-only";
import { isReleaseKind, type ReleaseKind, type ReleaseStatus } from "@spector/core";
import type { Queryable } from "@spector/db";
import { viewOnlyWords } from "./crm/view-only";
import { call, pgCode, row, rows } from "./sql";

/*
 * The case outbox (O: Firm operations, slice 1), read and written as the signed-in member: the matter's walls decide
 * what they see, and the database decides every step (who approves, whether an approval still holds, a version
 * handed off once). Each function takes the transaction, so the page, the actions and the tests share them.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === "string" && UUID.test(v);

export interface OutboxMatter {
  id: string;
  number: string | null;
  name: string;
  clientId: string;
  clientName: string;
}
export interface MatterDocument {
  id: string;
  title: string;
  revision: number;
}
export interface MatterFact {
  id: string;
  label: string;
  value: string;
}
export interface Approver {
  user_id: string;
  name: string;
  role: string;
}
export interface Release {
  id: string;
  kind: ReleaseKind;
  title: string;
  purpose: string;
  status: ReleaseStatus;
  round: number;
  document: MatterDocument & { deleted: boolean };
  recipients: { name: string; address: string }[];
  attachments: (MatterDocument & { deleted: boolean })[];
  facts: MatterFact[];
  requested_by_name: string | null;
  approver_id: string | null;
  approver_name: string | null;
  request_note: string | null;
  expires_at: string | null;
  decision: "approved" | "changes" | null;
  decided_by_name: string | null;
  decided_at: string | null;
  decision_note: string | null;
  handoff: { how: "copied" | "marked"; by: string | null; at: string; outcome_note: string | null } | null;
  updated_at: string;
  /** Live: the fingerprint to decide or hand off against, and whether an approval still holds. */
  state: { fingerprint: string; current: boolean; changed: string[]; expired: boolean; can_decide: boolean };
}

/** The matter, its documents (and its client's with no matter) and its facts; null when the reader can't see it. */
export async function outboxContextOn(
  q: Queryable,
  matterId: string,
): Promise<{ matter: OutboxMatter; documents: MatterDocument[]; facts: MatterFact[] } | null> {
  if (!isUuid(matterId)) return null;
  const matter = await row<OutboxMatter>(
    q,
    `select m.id, m.number, m.name, m.client_id as "clientId", c.name as "clientName"
     from public.matters m join public.clients c on c.id = m.client_id where m.id = $1`,
    [matterId],
  );
  if (!matter) return null;
  const [documents, facts] = await Promise.all([
    rows<MatterDocument>(
      q,
      `select d.id, d.title, d.revision from public.documents d
       where d.deleted_at is null and d.client_id = $2 and (d.matter_id = $1 or d.matter_id is null)
       order by d.matter_id is null, d.updated_at desc limit 200`,
      [matterId, matter.clientId],
    ),
    rows<MatterFact>(q, `select f.id, f.label, f.value from public.matter_facts f where f.matter_id = $1 and f.retired_at is null order by f.created_at`, [matterId]),
  ]);
  return { matter, documents, facts };
}

const label = (col: string) => `(select coalesce(nullif(p.display_name, ''), p.email) from public.profiles p where p.id = ${col})`;

/** The matter's packages, newest first. */
export async function listReleasesOn(q: Queryable, matterId: string): Promise<Release[]> {
  if (!isUuid(matterId)) return [];
  return rows<Release>(
    q,
    `select r.id, r.kind, r.title, r.purpose, r.status, r.round,
       (select json_build_object('id', d.id, 'title', d.title, 'revision', d.revision, 'deleted', d.deleted_at is not null)
        from public.documents d where d.id = r.document_id) as document,
       coalesce((select json_agg(json_build_object('name', x.name, 'address', x.address) order by x.position)
                 from public.release_recipients x where x.release_id = r.id), '[]') as recipients,
       coalesce((select json_agg(json_build_object('id', d.id, 'title', d.title, 'revision', d.revision, 'deleted', d.deleted_at is not null) order by d.title)
                 from public.release_attachments a join public.documents d on d.id = a.document_id where a.release_id = r.id), '[]') as attachments,
       coalesce((select json_agg(json_build_object('id', f.id, 'label', f.label, 'value', f.value) order by f.created_at)
                 from public.release_facts rf join public.matter_facts f on f.id = rf.fact_id where rf.release_id = r.id), '[]') as facts,
       ${label("r.requested_by")} as requested_by_name, r.approver_id, ${label("r.approver_id")} as approver_name,
       r.request_note, r.expires_at, r.decision, ${label("r.decided_by")} as decided_by_name, r.decided_at, r.decision_note,
       (select json_build_object('how', h.how, 'by', ${label("h.handed_off_by")}, 'at', h.handed_off_at, 'outcome_note', h.outcome_note)
        from public.release_handoffs h where h.release_id = r.id and h.round = r.round) as handoff,
       r.updated_at, public.release_state(r.id) as state
     from public.release_requests r where r.matter_id = $1
     order by r.updated_at desc, r.id limit 200`,
    [matterId],
  );
}

/** The lawyers who could approve a package: those who can open its matter, not the reader. */
export async function releaseApproversOn(q: Queryable, releaseId: string): Promise<Approver[]> {
  if (!isUuid(releaseId)) return [];
  return rows<Approver>(q, "select user_id, name, role from public.release_approvers($1)", [releaseId]);
}

// ───────────────────────────── writes ─────────────────────────────

export type ReleaseInput =
  | { op: "create"; matter_id: string; kind: string; title: string; purpose: string; document_id: string }
  | { op: "update"; release_id: string; title?: string; purpose?: string; document_id?: string; kind?: string }
  | { op: "recipients"; release_id: string; recipients: { name: string; address: string }[] }
  | { op: "attachments"; release_id: string; document_ids: string[] }
  | { op: "facts"; release_id: string; fact_ids: string[] }
  | { op: "request"; release_id: string; approver_id: string; note?: string | null; expires_at?: string | null }
  | { op: "decide"; release_id: string; approve: boolean; fingerprint: string; note?: string | null }
  | { op: "hand_off"; release_id: string; fingerprint: string; how: "copied" | "marked" }
  | { op: "outcome"; release_id: string; outcome: "confirmed" | "failed" | "delivery_unknown"; note?: string | null }
  | { op: "discard"; release_id: string };

export class ReleaseInvalid extends Error {}

const ids = (v: unknown, what: string): string[] => {
  if (!Array.isArray(v) || !v.every(isUuid)) throw new ReleaseInvalid(`Choose ${what} from the list.`);
  return v;
};
const text = (v: unknown, what: string, max: number): string => {
  if (typeof v !== "string" || !v.trim()) throw new ReleaseInvalid(`Add ${what}.`);
  if (v.length > max) throw new ReleaseInvalid(`Keep ${what} under ${max} characters.`);
  return v.trim();
};
const optText = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 1000) : null);
const need = (v: unknown): string => {
  if (!isUuid(v)) throw new ReleaseInvalid("That package isn't there.");
  return v;
};

/** One write, checked for shape here and for everything else by the database. Returns what the function did. */
export async function releaseWriteOn(q: Queryable, input: ReleaseInput): Promise<unknown> {
  switch (input.op) {
    case "create": {
      if (!isReleaseKind(input.kind)) throw new ReleaseInvalid("Say what it is.");
      if (!isUuid(input.document_id)) throw new ReleaseInvalid("Choose the document it sends.");
      return call(q, "public.create_release($1, $2, $3, $4, $5)", [
        need(input.matter_id),
        input.kind,
        text(input.title, "a title", 200),
        text(input.purpose, "its purpose", 1000),
        input.document_id,
      ]);
    }
    case "update":
      if (input.kind !== undefined && !isReleaseKind(input.kind)) throw new ReleaseInvalid("Say what it is.");
      if (input.document_id !== undefined && !isUuid(input.document_id)) throw new ReleaseInvalid("Choose the document it sends.");
      return call(q, "public.update_release($1, $2, $3, $4, $5)", [
        need(input.release_id),
        input.title === undefined ? null : text(input.title, "a title", 200),
        input.purpose === undefined ? null : text(input.purpose, "its purpose", 1000),
        input.document_id ?? null,
        input.kind ?? null,
      ]);
    case "recipients": {
      if (!Array.isArray(input.recipients) || input.recipients.length > 50) throw new ReleaseInvalid("List up to 50 recipients.");
      const list = input.recipients.map((r) => ({ name: text(r?.name, "each recipient's name", 200), address: text(r?.address, "where it goes", 320) }));
      return call(q, "public.set_release_recipients($1, $2::jsonb)", [need(input.release_id), JSON.stringify(list)]);
    }
    case "attachments":
      return call(q, "public.set_release_attachments($1, $2::uuid[])", [need(input.release_id), ids(input.document_ids, "documents")]);
    case "facts":
      return call(q, "public.set_release_facts($1, $2::uuid[])", [need(input.release_id), ids(input.fact_ids, "facts")]);
    case "request": {
      const until = input.expires_at ? new Date(input.expires_at) : null;
      if (until && Number.isNaN(until.getTime())) throw new ReleaseInvalid("Choose when the approval runs out.");
      if (!isUuid(input.approver_id)) throw new ReleaseInvalid("Choose who approves it.");
      return call(q, "public.request_release_approval($1, $2, $3, $4)", [
        need(input.release_id),
        input.approver_id,
        optText(input.note),
        until?.toISOString() ?? null,
      ]);
    }
    case "decide":
      if (typeof input.approve !== "boolean" || typeof input.fingerprint !== "string") throw new ReleaseInvalid("Approve it, or ask for changes.");
      return call(q, "public.decide_release($1, $2, $3, $4)", [need(input.release_id), input.approve, input.fingerprint, optText(input.note)]);
    case "hand_off":
      if (input.how !== "copied" && input.how !== "marked") throw new ReleaseInvalid("Copy it, or mark it handed off.");
      if (typeof input.fingerprint !== "string") throw new ReleaseInvalid("Have another look first.");
      return call(q, "public.hand_off_release($1, $2, $3)", [need(input.release_id), input.fingerprint, input.how]);
    case "outcome":
      if (!["confirmed", "failed", "delivery_unknown"].includes(input.outcome)) throw new ReleaseInvalid("Say what became of it.");
      return call(q, "public.record_release_outcome($1, $2, $3)", [need(input.release_id), input.outcome, optText(input.note)]);
    case "discard":
      return call(q, "public.discard_release($1)", [need(input.release_id)]);
    default:
      throw new ReleaseInvalid("No such step.");
  }
}

export type ReleaseRefusal = { error: "invalid" | "conflict" | "not_found" | "forbidden" | "failed"; message: string };

const CONFLICTS = new Set([
  "release_out",
  "release_not_draft",
  "release_not_pending",
  "release_not_yours",
  "release_changed",
  "release_expired",
  "release_already_out",
  "release_not_approved",
  "release_approver_gone",
  "release_stale",
  "release_not_out",
  "release_internal",
  "release_current",
]);
const INVALID = new Set(["release_document", "release_recipient", "release_fact", "release_self", "release_approver", "release_expiry", "release_note_needed"]);

/** A refusal as the page words it: the database's own sentence where it wrote one for people. */
export function releaseRefusal(err: unknown): ReleaseRefusal {
  if (err instanceof ReleaseInvalid) return { error: "invalid", message: err.message };
  const hint = (err as { hint?: unknown } | null)?.hint;
  const message = (err as Error | null)?.message ?? "";
  if (hint === "release_not_found") return { error: "not_found", message: "That package isn't there, or is behind a wall." };
  if (typeof hint === "string" && CONFLICTS.has(hint)) return { error: "conflict", message };
  if (typeof hint === "string" && INVALID.has(hint)) return { error: "invalid", message };
  const code = pgCode(err);
  if (code === "22023" || code === "23514" || code === "22P02") return { error: "invalid", message };
  if (code === "23503") return { error: "not_found", message: "That document or fact isn't there, or is behind a wall." };
  if (code === "42501") return { error: "forbidden", message: viewOnlyWords(err) ?? "You can't do that." };
  return { error: "failed", message: "Something went wrong. Try again." };
}
