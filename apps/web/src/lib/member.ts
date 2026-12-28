import "server-only";
import { firmsOf, memberOf, type MemberRow, type SpectorDb } from "@spector/db";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";
import { firmDbFromEnv, firmDbOn } from "./db";
import { localDataDir, localDbFromEnv, localDbOn } from "./local-db";
import { readSession, SESSION_COOKIE, sessionSecret } from "./session";
import { signedInUserId, supabaseAuthOn } from "./supabase-auth";

type Env = Record<string, string | undefined>;

/** The signed-in person, at their firm. */
export type Member = MemberRow;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The foundation (firm database, sign-in, clients and matters) is on exactly when there is a firm database: the
 * hosted one (with real sign-in) or the local one (with "Sign in as"). `navFeatures(env).foundation` matches it.
 */
export function foundationOn(env: Env): boolean {
  return firmDbOn(env);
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

/**
 * Who is signed in with real sign-in: nobody, a person with no firm (they see only "Ask your firm's owner to add
 * you"), or a member at their firm (their oldest membership, when they have several).
 */
export type SignedIn = { kind: "signed-out" } | { kind: "no-firm" } | { kind: "member"; member: Member };

/** Real sign-in's answer (Supabase Auth, mapped to a firm membership in the hosted database), read afresh. */
async function readSignedIn(env: Env): Promise<SignedIn> {
  // Request-time before any answer (see `currentMember`).
  await connection();
  if (!supabaseAuthOn(env)) return { kind: "signed-out" };
  const userId = await signedInUserId(env);
  if (!userId) return { kind: "signed-out" };
  const db = await firmDbFromEnv(env);
  if (!db) return { kind: "signed-out" };
  const [member] = await firmsOf(db, userId);
  return member ? { kind: "member", member } : { kind: "no-firm" };
}

const signedInOnce = cache(readSignedIn);

/**
 * Real sign-in's answer for this request. One read per request, however many layouts, pages and data reads ask:
 * each read is a token check and a database transaction, and every page asked several times over.
 */
export function signedIn(env: Env = process.env): Promise<SignedIn> {
  return signedInOnce(env);
}

/** The signed-in member, or null (signed out, no firm, or no firm database). One read per request (see `signedIn`). */
export const currentMember = cache(readCurrentMember);

async function readCurrentMember(): Promise<Member | null> {
  const env = process.env;
  // Request-time before any answer, even "nobody": decided while prerendering (where the build may lack the
  // database settings), a "nobody" was baked into the page as a fixed redirect to /sign-in that the CDN then served
  // to signed-in members (production /matters and /clients, 2026-12-14).
  await connection();
  if (supabaseAuthOn(env)) {
    const state = await signedIn(env);
    return state.kind === "member" ? state.member : null;
  }
  if (!localDbOn(env)) return null;
  // The cookie first: it makes the caller request-time, so the database is never opened while prerendering.
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  // Request-only already (the connection() above): the session secret may be made with randomBytes, which
  // cacheComponents refuses while prerendering ("Blocking Route" in the dev overlay).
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
 * "Sign in as" works only with the local database on (never with the hosted one, so never with real sign-in) (the development server, never `next start`), and, as a
 * second layer, only when the Host is this computer. The dev server also listens on 127.0.0.1 only.
 */
export function localSignInAllowed(env: Env, host: string | null): boolean {
  if (!localDbOn(env) || !host) return false;
  return LOCAL_HOSTS.has(hostName(host));
}
