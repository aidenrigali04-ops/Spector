import type { Queryable } from "../types";

/**
 * Connector links (`connector_links`, `connector_runs`, `connector_calls`; migrations 20261228000100, 20261228000330): the personal link a lawyer
 * adds to their AI assistant, and the checks started through it. Server-only tables. The link's secret is never
 * stored or read here: callers pass its SHA-256 (64 hex characters).
 */
export type ConnectorLinkKind = "demo" | "member";

export interface ConnectorLink {
  id: string;
  kind: ConnectorLinkKind;
  /** The member a member's link acts as; null for a demo link. */
  ownerId: string | null;
  /** The firm a member's link reads and saves in; null for a demo link. */
  firmId: string | null;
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
  firm_id: string | null;
  issued_at: string | Date;
  expires_at: string | Date | null;
  revoked_at: string | Date | null;
  last_used_at: string | Date | null;
}

// The firm is read off the row as JSON, not by its column's name, so a link still answers on a database that hasn't
// got the column yet (20261228000330): a merge is live before its migrations.
const COLUMNS = "id, kind, owner_id, to_jsonb(connector_links) ->> 'firm_id' as firm_id, issued_at, expires_at, revoked_at, last_used_at";
const date = (v: string | Date | null): Date | null => (v === null ? null : new Date(v));

function linkOf(r: Row): ConnectorLink {
  return {
    id: r.id,
    kind: r.kind,
    ownerId: r.owner_id,
    firmId: r.firm_id ?? null,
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

  async issue(l: { tokenHash: string; kind: ConnectorLinkKind; ownerId: string | null; firmId?: string | null; expiresAt: Date | null; issuedAt?: Date }): Promise<ConnectorLink> {
    // A demo link never names the firm column, so it is still made on a database without it.
    const member = l.firmId != null;
    const { rows } = await this.#q.query<Row>(
      `insert into public.connector_links (token_hash, kind, owner_id, expires_at, issued_at${member ? ", firm_id" : ""})
       values ($1, $2, $3, $4, coalesce($5::timestamptz, now())${member ? ", $6" : ""}) returning ${COLUMNS}`,
      [l.tokenHash, l.kind, l.ownerId, l.expiresAt?.toISOString() ?? null, l.issuedAt?.toISOString() ?? null, ...(member ? [l.firmId] : [])],
    );
    return linkOf(rows[0]!);
  }

  /** A member's links in one firm that were not turned off, newest first. */
  async listOwned(ownerId: string, firmId: string): Promise<ConnectorLink[]> {
    const { rows } = await this.#q.query<Row>(
      `select ${COLUMNS} from public.connector_links
       where kind = 'member' and owner_id = $1 and firm_id = $2 and revoked_at is null order by issued_at desc, id`,
      [ownerId, firmId],
    );
    return rows.map(linkOf);
  }

  /** Turns off one of the member's own links. False when it is not theirs (or not there): nothing changes. */
  async revokeOwned(id: string, ownerId: string, now: Date = new Date()): Promise<boolean> {
    const { rows } = await this.#q.query<{ id: string }>(
      "update public.connector_links set revoked_at = coalesce(revoked_at, $3) where id = $1 and kind = 'member' and owner_id = $2 returning id",
      [id, ownerId, now.toISOString()],
    );
    return rows.length > 0;
  }

  /** Which tool a link called and whether it answered. Never what was sent or given back. */
  async logCall(linkId: string, tool: string, ok: boolean, now: Date = new Date()): Promise<void> {
    await this.#q.query("insert into public.connector_calls (link_id, tool, ok, called_at) values ($1, $2, $3, $4)", [linkId, tool, ok, now.toISOString()]);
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
