import type { SpectorDb } from "../types";
import { isRlsRefusal, pgCode, type Actor } from "./errors";

export type ClientKind = "person" | "organization";

export interface ClientRow {
  id: string;
  name: string;
  kind: ClientKind;
  /** Matters of this client the person can read. */
  matterCount: number;
}

const CLIENT_SELECT = `
  select c.id::text as id, c.name, c.kind::text as kind,
         (select count(*) from public.matters x where x.client_id = c.id)::int as "matterCount"
  from public.clients c`;

/** The firm's clients the person can read, by name. */
export async function listClients(db: SpectorDb, m: Actor): Promise<ClientRow[]> {
  const r = await db.asMember(m.userId, (q) =>
    q.query<ClientRow>(`${CLIENT_SELECT} where c.workspace_id = $1 order by lower(c.name), c.id`, [m.firmId]),
  );
  return r.rows;
}

/** One client, or null when it doesn't exist or the person can't read it (the same answer). */
export async function getClient(db: SpectorDb, m: Actor, id: string): Promise<ClientRow | null> {
  if (!isUuid(id)) return null;
  const r = await db.asMember(m.userId, (q) =>
    q.query<ClientRow>(`${CLIENT_SELECT} where c.id = $1 and c.workspace_id = $2`, [id, m.firmId]),
  );
  return r.rows[0] ?? null;
}

/**
 * Creates a client. Owners, admins and attorneys only. A name is unique, whatever its case, among the clients
 * the person can read: a same-named client behind a wall neither blocks nor confirms anything.
 */
export async function createClient(
  db: SpectorDb,
  m: Actor,
  input: { name: string; kind: ClientKind },
): Promise<{ id: string } | { error: "name_taken" | "not_allowed" }> {
  const id = crypto.randomUUID();
  try {
    await db.asMember(m.userId, (q) =>
      q.query("insert into public.clients (id, workspace_id, name, kind, created_by) values ($1, $2, $3, $4, $5)", [
        id,
        m.firmId,
        input.name.trim(),
        input.kind,
        m.userId,
      ]),
    );
  } catch (err) {
    if (isRlsRefusal(err)) return { error: "not_allowed" };
    if (pgCode(err) === "23505") return { error: "name_taken" };
    throw err;
  }
  return { id };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Ids come from URLs: anything that isn't a uuid is simply not found. */
export function isUuid(id: string): boolean {
  return UUID.test(id);
}
