import "server-only";
import { memberOf, type MemberRow, type SpectorDb } from "@spector/db";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { localDataDir, localDbFromEnv, localDbOn } from "./local-db";
import { readSession, SESSION_COOKIE, sessionSecret } from "./session";

type Env = Record<string, string | undefined>;

/** The signed-in person. Phase B's Supabase Auth returns the same shape. */
export type Member = MemberRow;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The foundation (local firm database, sign-in, clients and matters) is on exactly when the local
 * database is. A2 N4's `navFeatures(env).foundation` should read this.
 */
export function foundationOn(env: Env): boolean {
  return localDbOn(env);
}

/** The member a session cookie names, or null: bad or expired cookie, or a person no longer in the firm. */
export async function memberFromToken(
  db: SpectorDb,
  token: string | undefined,
  secret: string,
  nowSec: number,
): Promise<Member | null> {
  const claims = readSession(token, secret, nowSec);
  if (!claims || !UUID.test(claims.uid) || !UUID.test(claims.fid)) return null;
  return memberOf(db, claims.uid, claims.fid);
}

/** The signed-in member, or null (signed out, or the local database is off). */
export async function currentMember(): Promise<Member | null> {
  const env = process.env;
  if (!localDbOn(env)) return null;
  // The cookie first: it makes the caller request-time, so the database is never opened while prerendering.
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  // Request-only from here: the session secret may be made with randomBytes, which cacheComponents
  // refuses while prerendering ("Blocking Route" in the dev overlay).
  await connection();
  const db = await localDbFromEnv(env);
  if (!db) return null;
  return memberFromToken(db, token, sessionSecret(env, localDataDir(env)), Math.floor(Date.now() / 1000));
}

/** The signed-in member; sends anyone else to /sign-in. */
export async function requireMember(): Promise<Member> {
  const member = await currentMember();
  if (!member) redirect("/sign-in");
  return member;
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** The host header's name, without the port. */
function hostName(host: string): string {
  const h = host.trim().toLowerCase();
  if (h.startsWith("[")) return h.slice(0, h.indexOf("]") + 1);
  return h.split(":")[0] ?? "";
}

/**
 * "Sign in as" works only with the local database on (the development server, never `next start`), and, as a
 * second layer, only when the Host is this computer. The dev server also listens on 127.0.0.1 only.
 */
export function localSignInAllowed(env: Env, host: string | null): boolean {
  if (!localDbOn(env) || !host) return false;
  return LOCAL_HOSTS.has(hostName(host));
}
