import "server-only";
import { createHmac } from "node:crypto";
import { PostgresAttemptLimiter, serverQueryable, type AttemptLimit, type AuthAttemptStep } from "@spector/db";
import { firmDbFromEnv } from "./db";
import { localDataDir } from "./local-db";
import { sessionSecret } from "./session";

type Env = Record<string, string | undefined>;

/**
 * Spector's own limits on sign-in attempts, per client address and per email, kept in Postgres
 * (`auth_attempt_counts`) so every server instance shares them. They sit in front of Supabase Auth's limits, which
 * see the server's address unless the client's is forwarded (`supabaseAuthCall`). Every attempt is counted before
 * Supabase is asked, whether or not the email has an account, so a limit says nothing about accounts.
 */
export const AUTH_LIMITS: Record<AuthAttemptStep, { ip: AttemptLimit; email: AttemptLimit }> = {
  password: { ip: { max: 30, windowSeconds: 900 }, email: { max: 10, windowSeconds: 900 } },
  code: { ip: { max: 30, windowSeconds: 900 }, email: { max: 10, windowSeconds: 900 } },
  send: { ip: { max: 20, windowSeconds: 3600 }, email: { max: 6, windowSeconds: 3600 } },
};

/**
 * Minimum answer times, so a step's timing doesn't tell accounts apart: a wrong password, an unknown email and a
 * person with no password all answer after `passwordMs`; asking for a code (which emails an account, and answers an
 * unknown email at once) after `sendMs`. Tests set them to 0.
 */
export const AUTH_TIMING = { passwordMs: 1000, sendMs: 1500 };

/** Runs `fn`, then waits until at least `ms` have passed since the start. */
export async function atLeast<T>(ms: number, fn: () => Promise<T>): Promise<T> {
  const start = Date.now();
  try {
    return await fn();
  } finally {
    const left = ms - (Date.now() - start);
    if (left > 0) await new Promise((resolve) => setTimeout(resolve, left));
  }
}

const IP = /^[0-9a-fA-F:.]{2,45}$/;

/**
 * The visitor's address. On Vercel, `x-real-ip`, which Vercel sets from the connection (a client can't choose it);
 * `x-forwarded-for`'s first entry only if that is missing (Vercel overwrites it too). Anywhere else the headers
 * could be typed by anyone, so the address is "local": every request shares one bucket.
 */
export function clientIp(headers: Headers, env: Env): string {
  if (!env.VERCEL) return "local";
  const ip = headers.get("x-real-ip")?.trim() || headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "";
  return IP.test(ip) ? ip : "unknown";
}

/** A keyed hash of an email or address, so the attempts table never holds either (nor a plain hash of one). */
export function authHash(env: Env, value: string): string {
  return createHmac("sha256", sessionSecret(env, localDataDir(env))).update(value).digest("hex");
}

export type AttemptAnswer = "ok" | "limited" | "unavailable";

/**
 * Counts one attempt at `step` for this address and this email (both, so one visitor can't spread guesses over many
 * emails, nor many visitors gang up on one). "unavailable" when the store can't be reached: the attempt is refused,
 * never let through.
 */
export async function countAttempt(env: Env, step: AuthAttemptStep, ip: string, email: string): Promise<AttemptAnswer> {
  try {
    const limiter = new PostgresAttemptLimiter(serverQueryable(() => firmDbFromEnv(env)));
    const limits = AUTH_LIMITS[step];
    const byIp = await limiter.tryAttempt(`${step}:ip:${authHash(env, `ip:${ip}`)}`, limits.ip);
    const byEmail = await limiter.tryAttempt(`${step}:email:${authHash(env, `email:${email}`)}`, limits.email);
    return byIp && byEmail ? "ok" : "limited";
  } catch {
    return "unavailable";
  }
}
