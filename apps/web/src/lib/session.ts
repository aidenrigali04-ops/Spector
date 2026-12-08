import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * The local session: a stateless cookie, HMAC-SHA256 signed, 12 hours. Local only: with the hosted database,
 * Supabase Auth's session is used instead (`currentMember()`). The secret also signs the visitor cookie.
 */
export const SESSION_COOKIE = "spector_session";
export const SESSION_MAX_AGE_SECONDS = 12 * 60 * 60;

export const SESSION_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: "lax",
  path: "/",
  maxAge: SESSION_MAX_AGE_SECONDS,
} as const;

export interface SessionClaims {
  /** The person's user id. */
  uid: string;
  /** Their firm's workspace id. */
  fid: string;
  /** Issued and expiry times, in seconds. */
  iat: number;
  exp: number;
}

type Env = Record<string, string | undefined>;

const mac = (payload: string, secret: string) => createHmac("sha256", secret).update(payload).digest();

/** `base64url(json).base64url(hmac)`: the signed form every local cookie uses (session and visitor). */
export function signToken(claims: Record<string, unknown>, secret: string): string {
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  return `${payload}.${mac(payload, secret).toString("base64url")}`;
}

/** A signed token's claims, or null when it is missing, malformed or wrongly signed. Expiry is the caller's. */
export function openToken(token: string | undefined, secret: string): Record<string, unknown> | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payload, sig] = parts as [string, string];
  const expected = mac(payload, secret);
  const given = Buffer.from(sig, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const claims: unknown = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return claims && typeof claims === "object" && !Array.isArray(claims) ? (claims as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function signSession(c: SessionClaims, secret: string): string {
  return signToken({ uid: c.uid, fid: c.fid, iat: c.iat, exp: c.exp }, secret);
}

/** The claims, or null for a missing, malformed, wrongly signed or expired token. */
export function readSession(token: string | undefined, secret: string, nowSec: number): SessionClaims | null {
  const c = openToken(token, secret) as Partial<SessionClaims> | null;
  if (
    !c ||
    typeof c.uid !== "string" ||
    typeof c.fid !== "string" ||
    typeof c.iat !== "number" ||
    typeof c.exp !== "number" ||
    c.exp <= nowSec
  ) {
    return null;
  }
  return { uid: c.uid, fid: c.fid, iat: c.iat, exp: c.exp };
}

const SECRET_FILE = "session-secret";
const MIN_SECRET_LENGTH = 32;

/**
 * The signing secret: `SPECTOR_SESSION_SECRET` when it is at least 32 characters, else (on this computer only) a
 * random secret written once to `<dataDir>/session-secret` (mode 0600, in the ignored data folder) and read from
 * then on. A production server or Vercel never writes one: there the variable is required, and its absence throws.
 */
export function sessionSecret(env: Env, dataDir: string): string {
  const fromEnv = env.SPECTOR_SESSION_SECRET?.trim();
  if (fromEnv && fromEnv.length >= MIN_SECRET_LENGTH) return fromEnv;
  if (env.NODE_ENV === "production" || env.VERCEL) {
    throw new Error(`SPECTOR_SESSION_SECRET (at least ${MIN_SECRET_LENGTH} characters) is required on a server.`);
  }
  const file = join(dataDir, SECRET_FILE);
  mkdirSync(dataDir, { recursive: true });
  try {
    writeFileSync(file, randomBytes(32).toString("base64url"), { flag: "wx", mode: 0o600 });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
  }
  const secret = readFileSync(file, "utf8").trim();
  if (secret.length < MIN_SECRET_LENGTH) throw new Error(`${file} is too short to sign sessions. Delete it to make a new one.`);
  return secret;
}
