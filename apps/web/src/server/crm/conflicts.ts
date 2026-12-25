import "server-only";
import type { ClientStatus } from "@spector/core";
import { asViewer, rows } from "@/server/sql";

/** public.party_role. */
export type PartyRole =
  | "billing_contact"
  | "decision_maker"
  | "adverse_party"
  | "opposing_counsel"
  | "co_counsel"
  | "related_party"
  | "witness"
  | "expert"
  | "referral_source";

/** A name the conflict search found, and why it matters: a client's status, or a role on a matter. */
export interface ConflictHit {
  kind: "client" | "person" | "organization";
  /** The client's, person's or party's id. */
  id: string;
  name: string;
  /** The other name it was found by, or its other names in a matter's last search; none when its own name fits. */
  alias?: string | null;
  /** For a client: lead, client or former. */
  status: ClientStatus | null;
  /** The role it plays on a matter, when it's a party to one. */
  role: PartyRole | null;
  matter: { number: string; name: string } | null;
  /**
   * The client or person was deleted. They're still found: a lead that went nowhere is a prospective
   * client, and the firm owes them a conflict check like any other.
   */
  deleted: boolean;
  /** A party since removed from that matter: once on it, so still a possible conflict. */
  removed: boolean;
}

/** A name, not a document: longer queries are cut here. */
const MAX_QUERY = 200;

/**
 * The firm's clients, former clients, people and parties that share a word with `q` by any of their names, those
 * sharing the most first. Read as the signed-in person, in their current firm only.
 */
export async function searchConflicts(q: string): Promise<ConflictHit[]> {
  const query = q.trim().slice(0, MAX_QUERY);
  if (query.length < 2) return [];
  const data = await asViewer((q, viewer) => rows<ConflictRow>(q, "select * from public.conflict_search($1, $2)", [query, viewer.firm.id]));
  return data.map(toConflictHit);
}

/** A row of the database's conflict search, as the app shows it. */
export interface ConflictRow {
  kind: string;
  record_id: string;
  name: string;
  matter_name: string | null;
  matter_number: string | null;
  role: string | null;
  status: string | null;
  /** Absent from checks saved before deleted records were searched. */
  deleted?: boolean | null;
  /** Absent from checks saved before removed parties were marked. */
  removed?: boolean | null;
  /** Absent until 20261228000810_other_names_in_conflicts.sql has run. */
  alias?: string | null;
}

export function toConflictHit(h: ConflictRow): ConflictHit {
  return {
    kind: h.kind as ConflictHit["kind"],
    id: h.record_id,
    name: h.name,
    alias: h.alias ?? null,
    status: (h.status as ClientStatus | null) ?? null,
    role: (h.role as PartyRole | null) ?? null,
    matter: h.matter_number ? { number: h.matter_number, name: h.matter_name ?? "" } : null,
    deleted: h.deleted ?? false,
    removed: h.removed ?? false,
  };
}
