import "server-only";
import { z } from "zod";

/**
 * Server environment, validated once. Every variable is optional in development so the app boots
 * without keys; production requirements are enforced by `missingProductionEnv`.
 */
const ServerEnv = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  SPECTER_ENV: z.enum(["development", "preview", "production"]).default("development"),
  NEXT_PUBLIC_SUPABASE_URL: z.string().url().optional(),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(1).optional(),
  SUPABASE_SECRET_KEY: z.string().min(1).optional(),
  ANTHROPIC_API_KEY: z.string().min(1).optional(),
  /** A bearer token instead of a key (rare). An `ant auth login` sign-in needs neither. */
  ANTHROPIC_AUTH_TOKEN: z.string().min(1).optional(),
  /** live or replay; unset picks live when Claude credentials exist. Production is always live. */
  SPECTER_AI_MODE: z.enum(["live", "replay"]).optional(),
  /** "1" saves each successful live run for replay (development only). */
  SPECTER_AI_RECORD: z.enum(["0", "1"]).optional(),
  /** Development only: skip signing in and be this seeded person (lib/dev-sign-in.ts). */
  SPECTER_DEV_SIGN_IN_AS: z.email().optional(),
  /** Where local email lands (Supabase's Mailpit), linked from sign-in in development. */
  SPECTER_DEV_MAILBOX_URL: z.string().url().default("http://127.0.0.1:54324"),
  GEMINI_API_KEY: z.string().min(1).optional(),
  GEMINI_AUDITOR_MODEL: z.string().min(1).optional(),
  SPECTER_VERIFY_URL: z.string().url().optional(),
  SPECTER_VERIFY_KEY: z.string().min(16).optional(),
  COURTLISTENER_API_TOKEN: z.string().min(1).optional(),
});

export type ServerEnv = z.infer<typeof ServerEnv>;

let cached: ServerEnv | undefined;

export function serverEnv(): ServerEnv {
  // An empty value (`NAME=` copied from .env.example) means unset.
  cached ??= ServerEnv.parse(Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== "")));
  return cached;
}

const REQUIRED_IN_PRODUCTION = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "SUPABASE_SECRET_KEY",
  "ANTHROPIC_API_KEY",
  "GEMINI_API_KEY",
  "GEMINI_AUDITOR_MODEL",
  "SPECTER_VERIFY_URL",
  "SPECTER_VERIFY_KEY",
] as const satisfies ReadonlyArray<keyof ServerEnv>;

/** Names (never values) of required variables that are missing in production. */
export function missingProductionEnv(env: ServerEnv = serverEnv()): string[] {
  if (env.SPECTER_ENV !== "production") return [];
  return REQUIRED_IN_PRODUCTION.filter((k) => !env[k]);
}
