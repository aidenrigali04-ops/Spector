import "server-only";
import { databaseTarget } from "@spector/db/connection-url";
import { z } from "zod";

/** An empty value (`NAME=` copied from .env.example) means unset, so the default applies. */
const unsetIfBlank = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);

/**
 * The one reading of an on/off setting: "true" in any case, spaces ignored, is on. Anything else, even
 * "1" or "yes", is off, and an odd value never makes parsing throw.
 */
export function flagOn(value: unknown): boolean {
  return typeof value === "string" && value.trim().toLowerCase() === "true";
}

const flag = z
  .string()
  .optional()
  .catch(undefined)
  .transform((v): "true" | "false" => (flagOn(v) ? "true" : "false"));
/** A whole number in range, else the default: an odd value never breaks `serverEnv()` or /api/health. */
const count = (min: number, max: number, fallback: number) =>
  z
    .preprocess(unsetIfBlank, z.coerce.number().int().min(min).max(max).default(fallback))
    .catch(fallback);

/**
 * The Spector connector (the personal link a lawyer adds to their AI assistant). Off unless SPECTOR_CONNECTOR is
 * exactly "true" and checks are on (lib/connector/settings' `connectorOn`).
 */
export const ConnectorEnv = z.object({
  SPECTOR_CONNECTOR: flag,
  /** Checks one demo link may start per day, on top of the site's daily cap. */
  SPECTOR_CONNECTOR_DEMO_DAILY_RUNS: count(0, 1000, 5),
  /** Checks one member's link may start per day, on top of the site's daily cap. */
  SPECTOR_CONNECTOR_MEMBER_DAILY_RUNS: count(0, 1000, 50),
  /** How long `check_draft` waits for a check before answering with what is done so far. Assistants time out slow tools. */
  SPECTOR_CONNECTOR_WAIT_SECONDS: count(1, 45, 40),
  /** Checks all demo links together may start per day: below SPECTOR_DAILY_RUN_CAP, so a demo never uses up members' checks. */
  SPECTOR_CONNECTOR_DEMO_TOTAL_DAILY_RUNS: count(0, 100_000, 20),
  /** The review panel inside an assistant: `off`, `on`, or `test` (only a link whose address ends `?panel=1`). */
  SPECTOR_CONNECTOR_PANEL: z.enum(["off", "test", "on"]).default("test").catch("test"),
});
export type ConnectorEnv = z.infer<typeof ConnectorEnv>;

/**
 * Members connecting their own tools (HubSpot first), through WorkOS Pipes. WorkOS has nothing to do with signing in
 * to Spector. Off unless there is a key and the tool is named in SPECTOR_INTEGRATIONS (lib/integrations/settings).
 */
export const IntegrationsEnv = z.object({
  WORKOS_API_KEY: z.string().trim().optional(),
  /** The tools members can connect, by their id in components/integrations/integrations.ts, separated by commas. */
  SPECTOR_INTEGRATIONS: z.string().trim().optional(),
});

/**
 * Cite-check settings (Task 11). Checks are off by default: the routes answer 404 and the UI keeps the
 * sample run. They also stay off in a production deployment until a durable run counter exists (Task 15;
 * see `checksEnabled`). Fixture mode (development only) runs checks on the eval fixtures and the fixture
 * model, so no model is paid for and no live source is asked.
 */
export const ChecksEnv = z.object({
  SPECTOR_CHECKS_ENABLED: flag,
  /** Case citations checked per run (the rest are shown as unchecked). At most 150. */
  SPECTOR_MAX_CITATIONS_PER_RUN: count(1, 150, 150),
  /** Runs started per day. Until accounts exist (Task 15) this counts per server instance. */
  SPECTOR_DAILY_RUN_CAP: count(0, 1_000_000, 50),
  /** How long a run waits, in total, for a rate-limited treatment check. */
  SPECTOR_TREATMENT_WAIT_CAP_SECONDS: count(0, 86_400, 600),
  /** Cases per run that get the treatment check, the first by position; the rest say it wasn't checked. */
  SPECTOR_TREATMENT_MAX_CASES: count(0, 150, 3),
  /** CourtListener requests the treatment check may make per clock hour, so the other checks keep theirs. */
  SPECTOR_TREATMENT_HOURLY_REQUESTS: count(0, 100_000, 20),
  /** CourtListener requests the treatment check may make per clock minute (its free tier allows 5). */
  SPECTOR_TREATMENT_MINUTE_REQUESTS: count(0, 10_000, 2),
  SPECTOR_FIXTURE_MODE: flag,
  /** Fixture mode only: how long each step of a run waits, in ms, so Stop can be tried in a browser. Ignored elsewhere. */
  SPECTOR_FIXTURE_DELAY_MS: count(0, 5000, 0),
});

export type ChecksEnv = z.infer<typeof ChecksEnv>;

/**
 * Chat settings. Live answers (paid) also need SPECTOR_CHAT_LIVE=true, the hosted database and its spend ledger
 * with a cap (checks-server's `chatLiveConfigured`).
 */
export const ChatEnv = z.object({
  /** Questions one member may ask per UTC day, counted in the firm database before any model call. 0 stops them. */
  SPECTOR_CHAT_DAILY_TURNS: count(0, 1_000_000, 200),
});

export type ChatEnv = z.infer<typeof ChatEnv>;

/** A postgres:// or postgresql:// URL (the hosted firm database). Never a NEXT_PUBLIC_ variable: it holds a password. */
const DatabaseUrl = z
  .string()
  .trim()
  .refine((v) => usableDatabaseUrl(v));

/** A URL postgres.js will connect to where it says: one host, no `?host=`/`?port=`, no plaintext off this computer. */
function usableDatabaseUrl(v: string): boolean {
  try {
    databaseTarget(v);
    return true;
  } catch {
    return false;
  }
}

/** SPECTOR_DATABASE_URL is set (not blank). Set, the hosted database is the firm database and the local one is off. */
export function hostedDbAsked(env: Record<string, string | undefined>): boolean {
  return Boolean(env.SPECTOR_DATABASE_URL?.trim());
}

/**
 * The hosted firm database's URL, or null when SPECTOR_DATABASE_URL is unset. A value that is not a usable postgres URL
 * throws (never a quiet fall back to the local database); the message never repeats the value.
 */
export function hostedDatabaseUrl(env: Record<string, string | undefined>): string | null {
  if (!hostedDbAsked(env)) return null;
  const parsed = DatabaseUrl.safeParse(env.SPECTOR_DATABASE_URL);
  if (!parsed.success) {
    // The reason, never the value (it holds a password).
    try {
      databaseTarget(env.SPECTOR_DATABASE_URL ?? "");
    } catch (err) {
      throw new Error(`SPECTOR_DATABASE_URL is not usable: ${(err as Error).message}`);
    }
    throw new Error("SPECTOR_DATABASE_URL is not usable.");
  }
  return parsed.data;
}

const LOCAL_SITE_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * This site's address (SPECTOR_SITE_URL), for the link in a sign-in email: https, or http on this computer in development;
 * its origin, without a path. Null when unset or unusable: never taken from a request's headers.
 */
export function siteUrl(env: Record<string, string | undefined>): string | null {
  const raw = env.SPECTOR_SITE_URL?.trim();
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  // http only on this computer, and never on a deployed server (where the link must be https).
  const deployed =
    env.NODE_ENV === "production" || Boolean(env.VERCEL) || env.SPECTOR_ENV === "production";
  const local = LOCAL_SITE_HOSTS.has(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local && !deployed)) return null;
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    (url.pathname !== "/" && url.pathname !== "")
  )
    return null;
  return url.origin;
}

/** The host a firm's portal is on (`<this>/portal/smith-law`), as shown: this site's own, else this computer's development address. */
export function portalDomain(env: Record<string, string | undefined>): string {
  const site = siteUrl(env);
  return site ? new URL(site).host : "localhost:3000";
}

/** The hosted database is configured with a usable URL. */
export function hostedDbConfigured(env: Record<string, string | undefined>): boolean {
  try {
    return hostedDatabaseUrl(env) !== null;
  } catch {
    return false;
  }
}

/**
 * Server environment, validated once. Every variable is optional in development so the app boots
 * without keys; production requirements are enforced by `assertProductionEnv`.
 */
const ServerEnv = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  SPECTOR_ENV: z.enum(["development", "preview", "production"]).default("development"),
  NEXT_PUBLIC_SUPABASE_URL: z.string().url().optional(),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(1).optional(),
  SUPABASE_SECRET_KEY: z.string().min(1).optional(),
  ANTHROPIC_API_KEY: z.string().min(1).optional(),
  GEMINI_API_KEY: z.string().min(1).optional(),
  GEMINI_AUDITOR_MODEL: z.string().min(1).optional(),
  SPECTOR_VERIFY_URL: z.string().url().optional(),
  SPECTOR_VERIFY_KEY: z.string().min(16).optional(),
  COURTLISTENER_API_TOKEN: z.string().min(1).optional(),
  /** The hosted firm database (Supabase's transaction pooler, port 6543). Server only. */
  // An unusable value reads as unset (so /api/health names it missing, never fails); hostedDatabaseUrl and
  // sessionSecret refuse it where it is used.
  SPECTOR_DATABASE_URL: z.preprocess(unsetIfBlank, DatabaseUrl.optional()).catch(undefined),
  /** Signs the visitor cookie (and the local session). Required on a server: no secret file is written there. */
  SPECTOR_SESSION_SECRET: z
    .preprocess(unsetIfBlank, z.string().trim().min(32).optional())
    .catch(undefined),
  /** This site's https address, for the sign-in email's link (`siteUrl`). */
  // Checked with the rest of the environment in readServerEnv (`siteUrl`).
  SPECTOR_SITE_URL: z.preprocess(unsetIfBlank, z.string().optional()).catch(undefined),
  /** The hosted database's disk, in GB (8 when unset): /api/health is degraded once the database and its log fill 80% of it. */
  SPECTOR_DB_DISK_GB: z.preprocess(unsetIfBlank, z.coerce.number().positive().optional()).catch(undefined),
  ...ChecksEnv.shape,
  ...ChatEnv.shape,
});

export type ServerEnv = z.infer<typeof ServerEnv>;

let cached: ServerEnv | undefined;

/** `env` read as the server's settings; an odd value reads as unset where that is safe, so it never throws for one. */
export function readServerEnv(env: Record<string, string | undefined>): ServerEnv {
  return { ...ServerEnv.parse(env), SPECTOR_SITE_URL: siteUrl(env) ?? undefined };
}

export function serverEnv(): ServerEnv {
  cached ??= readServerEnv(process.env);
  return cached;
}

const REQUIRED_IN_PRODUCTION = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "SUPABASE_SECRET_KEY",
  "ANTHROPIC_API_KEY",
  // The auditor runs on Claude since 2026-12-08; bound back to the second family, its AUDITOR_ENV_KEYS
  // (GEMINI_API_KEY, GEMINI_AUDITOR_MODEL) go here again (env.test.ts checks).
  "SPECTOR_VERIFY_URL",
  "SPECTOR_VERIFY_KEY",
  "SPECTOR_DATABASE_URL",
  "SPECTOR_SESSION_SECRET",
  "SPECTOR_SITE_URL",
] as const satisfies ReadonlyArray<keyof ServerEnv>;

/** Names (never values) of required variables that are missing in production. */
export function missingProductionEnv(env: ServerEnv = serverEnv()): string[] {
  if (env.SPECTOR_ENV !== "production") return [];
  return REQUIRED_IN_PRODUCTION.filter((k) => !env[k]);
}
