import type { Queryable } from "../types";

/**
 * Connector links (`connector_links`, `connector_runs`; migration 20261228000100): the personal link a lawyer
 * adds to their AI assistant, and the checks started through it. Server-only tables. The link's secret is never
 * stored or read here: callers pass its SHA-256 (64 hex characters).
 */
export type ConnectorLinkKind = "demo" | "member";

export interface ConnectorLink {
  id: string;
  kind: ConnectorLinkKind;
  /** The member a member's link acts as; null for a demo link. */
  ownerId: string | null;
  issuedAt: Date;
  /** Null: no expiry (a member's link). */
  expiresAt: Date | null;
  revokedAt: Date | null;
  lastUsedAt: Date | null;
}

interface Row {
  id: string;
  kind: ConnectorLinkKind;
  owner_id: string | null;
  issued_at: string | Date;
  expires_at: string | Date | null;
  revoked_at: string | Date | null;
  last_used_at: string | Date | null;
}

const COLUMNS = "id, kind, owner_id, issued_at, expires_at, revoked_at, last_used_at";
const date = (v: string | Date | null): Date | null => (v === null ? null : new Date(v));

function linkOf(r: Row): ConnectorLink {
  return {
    id: r.id,
    kind: r.kind,
    ownerId: r.owner_id,
    issuedAt: new Date(r.issued_at),
    expiresAt: date(r.expires_at),
    revokedAt: date(r.revoked_at),
    lastUsedAt: date(r.last_used_at),
  };
}

export class PostgresConnectorLinks {
  readonly #q: Queryable;

  constructor(q: Queryable) {
    this.#q = q;
  }

  async issue(l: { tokenHash: string; kind: ConnectorLinkKind; ownerId: string | null; expiresAt: Date | null; issuedAt?: Date }): Promise<ConnectorLink> {
    const { rows } = await this.#q.query<Row>(
      `insert into public.connector_links (token_hash, kind, owner_id, expires_at, issued_at)
       values ($1, $2, $3, $4, coalesce($5::timestamptz, now())) returning ${COLUMNS}`,
      [l.tokenHash, l.kind, l.ownerId, l.expiresAt?.toISOString() ?? null, l.issuedAt?.toISOString() ?? null],
    );
    return linkOf(rows[0]!);
  }

  async byTokenHash(tokenHash: string): Promise<ConnectorLink | null> {
    const { rows } = await this.#q.query<Row>(`select ${COLUMNS} from public.connector_links where token_hash = $1`, [tokenHash]);
    return rows[0] ? linkOf(rows[0]) : null;
  }

  async touch(id: string, now: Date = new Date()): Promise<void> {
    await this.#q.query("update public.connector_links set last_used_at = $2 where id = $1", [id, now.toISOString()]);
  }

  async revoke(id: string, now: Date = new Date()): Promise<void> {
    await this.#q.query("update public.connector_links set revoked_at = coalesce(revoked_at, $2) where id = $1", [id, now.toISOString()]);
  }

  async addRun(linkId: string, runId: string, now: Date = new Date()): Promise<void> {
    await this.#q.query("insert into public.connector_runs (run_id, link_id, started_at) values ($1, $2, $3)", [runId, linkId, now.toISOString()]);
  }

  async ownsRun(linkId: string, runId: string): Promise<boolean> {
    const { rows } = await this.#q.query<{ one: number }>("select 1 as one from public.connector_runs where run_id = $1 and link_id = $2", [runId, linkId]);
    return rows.length > 0;
  }

  /** Runs started before `cutoff`, oldest first: the ones whose saved data is past the retention window. */
  async runsStartedBefore(cutoff: Date, limit: number): Promise<{ linkId: string; runId: string }[]> {
    const { rows } = await this.#q.query<{ link_id: string; run_id: string }>(
      "select link_id, run_id from public.connector_runs where started_at < $1 order by started_at limit $2",
      [cutoff.toISOString(), limit],
    );
    return rows.map((r) => ({ linkId: r.link_id, runId: r.run_id }));
  }

  async removeRun(runId: string): Promise<void> {
    await this.#q.query("delete from public.connector_runs where run_id = $1", [runId]);
  }
}
