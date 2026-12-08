import "server-only";
import { createHmac } from "node:crypto";
import { PostgresAttemptLimiter, serverQueryable, type AttemptLimit } from "@spector/db";
import { firmDbFromEnv } from "./db";
import { localDataDir } from "./local-db";
import { sessionSecret } from "./session";

type Env = Record<string, string | undefined>;

/**
 * Spector's own limits on sign-in attempts, kept in Postgres (`auth_attempt_counts`) so every server instance shares
 * them. They sit in front of Supabase Auth's limits, which see the server's address unless the client's is forwarded
 * (`supabaseAuthCall`). Every attempt is counted before Supabase is asked, whether or not the email has an account,
 * so a limit says nothing about accounts. An address is an IPv4 address or an IPv6 /64 (`addressKey`).
 *
 * Built so a stranger can't lock a person out (review I1) and can't guess a code through the reset page (I2):
 * - Passwords: per address, and per email and address together (`passwordEmailIp`), never per email alone. A
 *   stranger's wrong guesses then lock out only the stranger's address for that email. Spreading guesses over many
 *   addresses is bounded by the per-address limit (every email counts), Supabase's own per-address limit (with
 *   forwarding), the 12-character minimum with leaked-password protection, and the emailed code still needed after.
 * - Codes: the sign-in code step is reached only with the password, so its per-email count (wrong codes only) can't
 *   be filled by a stranger. The reset page needs no password, so there wrong codes are capped per email: 5 since the
 *   last code was sent (any new code starts again), and 20 a day.
 * - Sends: the code after a correct password has its own per-email budget, apart from set-or-reset requests, so
 *   strangers asking for reset codes can't stop the person getting a sign-in code.
 */
export const AUTH_LIMITS = {
  passwordIp: { max: 30, windowSeconds: 900 },
  passwordEmailIp: { max: 10, windowSeconds: 900 },
  codeIp: { max: 30, windowSeconds: 900 },
  /** Wrong sign-in codes per email (only someone who passed the password gets here). */
  signinCodeEmail: { max: 10, windowSeconds: 900 },
  /** Wrong reset codes per email since the last code was sent (cleared by any send). */
  resetCodeSinceSend: { max: 5, windowSeconds: 86_400 },
  /** Wrong reset codes per email per day. */
  resetCodeDay: { max: 20, windowSeconds: 86_400 },
  sendIp: { max: 20, windowSeconds: 3600 },
  signinSendEmail: { max: 10, windowSeconds: 3600 },
  resetSendEmail: { max: 6, windowSeconds: 3600 },
} satisfies Record<string, AttemptLimit>;

/**
 * Minimum answer times, so a step's timing doesn't tell accounts apart: a wrong password, an unknown email and a
 * person with no password all answer after `passwordMs`; asking for a code (which emails an account, and answers an
 * unknown email at once) after `sendMs`; checking a code (unknown email or wrong code) after `codeMs`. Tests set them
 * to 0.
 */
export const AUTH_TIMING = { passwordMs: 1000, sendMs: 1500, codeMs: 700 };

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
 * could be typed by anyone, so the address is "local": every request shares one bucket. Production is Vercel only;
 * a self-hosted production server would put every visitor in that one bucket (30 password tries in 15 minutes for
 * the whole site), so it would need its own trusted header here first.
 */
export function clientIp(headers: Headers, env: Env): string {
  if (!env.VERCEL) return "local";
  const ip = headers.get("x-real-ip")?.trim() || headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "";
  return IP.test(ip) ? ip : "unknown";
}

/**
 * The address a limit counts: an IPv4 address as it is, an IPv6 address by its /64 (one household or server is
 * usually given a whole /64, so counting single IPv6 addresses would let one visitor rotate through billions).
 * An IPv4 address written as IPv6 (`::ffff:203.0.113.7`) counts as the IPv4 one.
 */
export function addressKey(ip: string): string {
  if (!ip.includes(":")) return ip;
  const lower = ip.toLowerCase();
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(lower);
  if (mapped) return mapped[1]!;
  const [head = "", tail] = lower.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = tail === undefined ? left : [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return `${groups
    .slice(0, 4)
    .map((g) => g.replace(/^0+(?=.)/, ""))
    .join(":")}::/64`;
}

/** A keyed hash of an email or address, so the attempts table never holds either (nor a plain hash of one). */
export function authHash(env: Env, value: string): string {
  return createHmac("sha256", sessionSecret(env, localDataDir(env))).update(value).digest("hex");
}

export type AttemptAnswer = "ok" | "limited" | "unavailable";

/** The limiter, or a reason it can't be used (then the attempt is refused, never let through). */
function limiterFor(env: Env): PostgresAttemptLimiter {
  return new PostgresAttemptLimiter(serverQueryable(() => firmDbFromEnv(env)));
}

const ipBucket = (env: Env, step: string, ip: string) => `${step}:ip:${authHash(env, `ip:${addressKey(ip)}`)}`;
/**
 * The one form of an email for every limit and every Supabase call (trimmed, lower case), so case variants of an
 * email share its buckets. The sign-in actions normalise with this too, including emails carried in client state.
 */
export function normalEmail(email: string): string {
  return email.trim().toLowerCase();
}

const emailBucket = (env: Env, step: string, email: string) => `${step}:email:${authHash(env, `email:${normalEmail(email)}`)}`;
const emailIpBucket = (env: Env, step: string, email: string, ip: string) =>
  `${step}:email_ip:${authHash(env, `email_ip:${normalEmail(email)}|${addressKey(ip)}`)}`;

/** Counts in each bucket in turn; "limited" at the first that is full (later ones aren't counted). */
async function countAll(env: Env, buckets: [string, AttemptLimit][]): Promise<AttemptAnswer> {
  try {
    const limiter = limiterFor(env);
    for (const [bucket, limit] of buckets) if (!(await limiter.tryAttempt(bucket, limit))) return "limited";
    return "ok";
  } catch {
    return "unavailable";
  }
}

/**
 * Team invites (the decided design, 2026-12-07): a firm sends at most 50 a day, one inviter 20 an hour, and an
 * invite is sent again at most 3 times a day per person. Counted before Supabase is asked, whether or not the email
 * has an account.
 */
export const TEAM_LIMITS = {
  inviteFirm: { max: 50, windowSeconds: 86_400 },
  inviteMember: { max: 20, windowSeconds: 3600 },
  resendPerson: { max: 3, windowSeconds: 86_400 },
} satisfies Record<string, AttemptLimit>;

const firmBucket = (env: Env, step: string, firmId: string) => `${step}:firm:${authHash(env, `firm:${firmId}`)}`;
const memberBucket = (env: Env, step: string, firmId: string, userId: string) => `${step}:member:${authHash(env, `member:${firmId}|${userId}`)}`;

/** An invite: per firm (a day) and per inviter (an hour). */
export function countInvite(env: Env, firmId: string, inviterId: string): Promise<AttemptAnswer> {
  return countAll(env, [
    [firmBucket(env, "invite", firmId), TEAM_LIMITS.inviteFirm],
    [memberBucket(env, "invite", firmId, inviterId), TEAM_LIMITS.inviteMember],
  ]);
}

/** An invite sent again: per invited person (a day). */
export function countResend(env: Env, firmId: string, userId: string): Promise<AttemptAnswer> {
  return countAll(env, [[memberBucket(env, "invite_resend", firmId, userId), TEAM_LIMITS.resendPerson]]);
}

/** A password attempt: per address, and per email with address (never per email alone; see AUTH_LIMITS). */
export function countPasswordAttempt(env: Env, ip: string, email: string): Promise<AttemptAnswer> {
  return countAll(env, [
    [ipBucket(env, "password", ip), AUTH_LIMITS.passwordIp],
    [emailIpBucket(env, "password", email, ip), AUTH_LIMITS.passwordEmailIp],
  ]);
}

/** Asking for a code: per address, and per email in the flow's own budget (a correct password's, or set-or-reset). */
export function countSend(env: Env, flow: "signin" | "reset", ip: string, email: string): Promise<AttemptAnswer> {
  return countAll(env, [
    [ipBucket(env, "send", ip), AUTH_LIMITS.sendIp],
    [emailBucket(env, `${flow}_send`, email), flow === "signin" ? AUTH_LIMITS.signinSendEmail : AUTH_LIMITS.resetSendEmail],
  ]);
}

/**
 * A send Spector accepted: the reset page's wrong codes "since the last code" start again, whatever Supabase then
 * answers (sent, no such account, or its own cooldown), so the count says nothing about accounts. The daily cap
 * still bounds guesses at a code Supabase didn't replace.
 */
export async function codeSent(env: Env, email: string): Promise<void> {
  await limiterFor(env)
    .clear(emailBucket(env, "reset_code", email))
    .catch(() => undefined);
}

/** Which code limit was full: the address's, the sign-in email's, or the reset page's (since the last code, or today). */
export type CodeLimit = "ip" | "email" | "since_send" | "day";

/**
 * A code attempt: counted per address (every try) and per email in the flow's wrong-code buckets. Those count only
 * wrong codes: `settle("right")` (or "other": Supabase refused for a reason that isn't the code) gives them back.
 */
export async function startCodeAttempt(
  env: Env,
  flow: "signin" | "reset",
  ip: string,
  email: string,
): Promise<{ answer: AttemptAnswer; full?: CodeLimit; settle: (outcome: "wrong" | "right" | "other") => Promise<void> }> {
  const wrongOnly: [string, AttemptLimit, CodeLimit][] =
    flow === "signin"
      ? [[emailBucket(env, "signin_code", email), AUTH_LIMITS.signinCodeEmail, "email"]]
      : [
          [emailBucket(env, "reset_code_day", email), AUTH_LIMITS.resetCodeDay, "day"],
          [emailBucket(env, "reset_code", email), AUTH_LIMITS.resetCodeSinceSend, "since_send"],
        ];
  const counted: [string, AttemptLimit][] = [];
  const nothing = async () => {};
  try {
    const limiter = limiterFor(env);
    const now = new Date();
    if (!(await limiter.tryAttempt(ipBucket(env, "code", ip), AUTH_LIMITS.codeIp, now))) return { answer: "limited", full: "ip", settle: nothing };
    for (const [bucket, limit, which] of wrongOnly) {
      if (!(await limiter.tryAttempt(bucket, limit, now))) {
        for (const [b, l] of counted) await limiter.refund(b, l, now);
        return { answer: "limited", full: which, settle: nothing };
      }
      counted.push([bucket, limit]);
    }
    return {
      answer: "ok",
      settle: async (outcome) => {
        if (outcome === "wrong") return;
        for (const [b, l] of counted) await limiter.refund(b, l, now).catch(() => undefined);
      },
    };
  } catch {
    return { answer: "unavailable", settle: nothing };
  }
}
