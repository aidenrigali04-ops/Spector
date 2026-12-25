import "server-only";
import { PostgresAttemptLimiter, serverQueryable, type AttemptLimit } from "@spector/db";
import { addressKey, authHash, normalEmail, type AttemptAnswer } from "@/lib/auth-limits";
import { firmDbFromEnv } from "@/lib/db";

/*
 * How often someone may try a firm's portal, counted as staff sign-ins are (lib/auth-limits.ts) and apart from them:
 * per visitor's address, and per email with that address at that firm's portal. Never per email alone, or a stranger's
 * wrong guesses would lock a client out. A link's own wrong addresses are counted by the database: five close it.
 */

type Env = Record<string, string | undefined>;

export const PORTAL_LIMITS = {
  passwordIp: { max: 30, windowSeconds: 900 },
  passwordEmailIp: { max: 10, windowSeconds: 900 },
  joinIp: { max: 30, windowSeconds: 900 },
} satisfies Record<string, AttemptLimit>;

const byIp = (env: Env, step: string, ip: string) => `${step}:ip:${authHash(env, `ip:${addressKey(ip)}`)}`;

/** Counts in each in turn; "limited" at the first that's full. When it can't count, nobody is let through. */
async function countAll(env: Env, buckets: [string, AttemptLimit][]): Promise<AttemptAnswer> {
  try {
    const limiter = new PostgresAttemptLimiter(serverQueryable(() => firmDbFromEnv(env)));
    for (const [bucket, limit] of buckets) if (!(await limiter.tryAttempt(bucket, limit))) return "limited";
    return "ok";
  } catch (err) {
    console.error("[spector] Couldn't count a portal sign-in", err);
    return "unavailable";
  }
}

export const countPortalPassword = (env: Env, address: string, email: string, ip: string): Promise<AttemptAnswer> =>
  countAll(env, [
    [byIp(env, "portal_password", ip), PORTAL_LIMITS.passwordIp],
    [`portal_password:email_ip:${authHash(env, `portal:${address}|${normalEmail(email)}|${addressKey(ip)}`)}`, PORTAL_LIMITS.passwordEmailIp],
  ]);

export const countPortalJoin = (env: Env, ip: string): Promise<AttemptAnswer> => countAll(env, [[byIp(env, "portal_join", ip), PORTAL_LIMITS.joinIp]]);
