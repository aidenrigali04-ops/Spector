import "server-only";
import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { visitorOwnerId } from "./check-store/owner";
import { localDataDir } from "./local-db";
import { openToken, sessionSecret, signToken } from "./session";

type Env = Record<string, string | undefined>;

/**
 * A signed-out visitor's identity (owner, 2026-12-06: the dashboard is free; accounts come in when people
 * create one): a random id in an httpOnly, SameSite=Lax cookie, signed with the session's secret, 30 days.
 * Set when their first check starts; their checks are owned by `visitor:<id>`. The id never reaches a
 * response body, a run event, a log or the workflow's input.
 */
export const VISITOR_COOKIE = "spector_visitor";
export const VISITOR_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

export const VISITOR_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: "lax",
  path: "/",
  maxAge: VISITOR_MAX_AGE_SECONDS,
} as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KIND = "visitor";

/** The visitor's signed token. `typ` keeps it from ever reading as a session token, and the reverse. */
export function signVisitor(vid: string, secret: string, nowSec: number): string {
  return signToken({ typ: KIND, vid, iat: nowSec, exp: nowSec + VISITOR_MAX_AGE_SECONDS }, secret);
}

/** The visitor id, or null for a missing, forged, wrongly signed or expired token. */
export function readVisitor(token: string | undefined, secret: string, nowSec: number): string | null {
  const c = openToken(token, secret);
  if (!c || c.typ !== KIND || typeof c.vid !== "string" || !UUID.test(c.vid) || typeof c.exp !== "number" || c.exp <= nowSec) {
    return null;
  }
  return c.vid;
}

const secretFor = (env: Env) => sessionSecret(env, localDataDir(env));
const nowSec = () => Math.floor(Date.now() / 1000);

/** This browser's visitor owner id (`visitor:<id>`), or null: no cookie, or a forged or expired one. */
export async function currentVisitor(env: Env = process.env): Promise<string | null> {
  const token = (await cookies()).get(VISITOR_COOKIE)?.value;
  if (!token) return null;
  // Request-only from here, as in `currentMember`: the secret may be made with randomBytes.
  await connection();
  const vid = readVisitor(token, secretFor(env), nowSec());
  return vid ? visitorOwnerId(vid) : null;
}

/** A new visitor for this browser: sets the cookie and answers its owner id. */
export async function startVisitor(env: Env = process.env): Promise<string> {
  await connection();
  const vid = randomUUID();
  (await cookies()).set(VISITOR_COOKIE, signVisitor(vid, secretFor(env), nowSec()), VISITOR_COOKIE_OPTIONS);
  return visitorOwnerId(vid);
}

/** Forgets the visitor (after sign-in has moved their checks to the member). */
export async function clearVisitor(): Promise<void> {
  (await cookies()).delete(VISITOR_COOKIE);
}
