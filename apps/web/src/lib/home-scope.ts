import "server-only";
import { getClient, getMatter, isUuid } from "@spector/db";
import { UNFILED, type ChatScope } from "./chat-scope";
import { firmDbFromEnv } from "./db";
import { currentMember } from "./member";

/**
 * The client or matter Home's address names (`?matter=<id>`, else `?client=<id>`), read as the signed-in member: what
 * a reload or Back starts the composer with (D1). Unfiled for a visitor, a malformed id, or a record the member can't
 * read, which reads the same as an unknown one: nothing about it is shown.
 */
export async function homeScope(params: Record<string, string | string[] | undefined>): Promise<ChatScope> {
  const one = (v: string | string[] | undefined) => (typeof v === "string" && isUuid(v) ? v : null);
  const matterId = one(params.matter);
  const clientId = matterId ? null : one(params.client);
  if (!matterId && !clientId) return UNFILED;
  const member = await currentMember();
  if (!member) return UNFILED;
  const db = await firmDbFromEnv(process.env);
  if (!db) return UNFILED;
  try {
    if (matterId) {
      const matter = await getMatter(db, member, matterId);
      return matter ? { kind: "matter", matter: { id: matter.id, name: matter.name }, clientId: matter.clientId } : UNFILED;
    }
    const client = await getClient(db, member, clientId!);
    return client ? { kind: "client", client: { id: client.id, name: client.name } } : UNFILED;
  } catch {
    return UNFILED;
  }
}
