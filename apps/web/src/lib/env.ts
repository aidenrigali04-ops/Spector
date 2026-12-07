import "server-only";
import { z } from "zod";

/**
 * Server environment, validated once. Every variable is optional in development so the app boots
 * without keys; production requirements are enforced by `assertProductionEnv`.
 */
const ServerEnv = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  SPECTER_ENV: z.enum(["development", "preview", "production"]).default("development"),
  NEXT_PUBLIC_SUPABASE_URL: z.string().url().optional(),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(1).optional(),
  SUPABASE_SECRET_KEY: z.string().min(1).optional(),
  ANTHROPIC_API_KEY: z.string().min(1).optional(),
  GEMINI_API_KEY: z.string().min(1).optional(),
  GEMINI_AUDITOR_MODEL: z.string().min(1).optional(),
  SPECTER_VERIFY_URL: z.string().url().optional(),
  SPECTER_VERIFY_KEY: z.string().min(16).optional(),
  COURTLISTENER_API_TOKEN: z.string().min(1).optional(),
});

export type ServerEnv = z.infer<typeof ServerEnv>;

let cached: ServerEnv | undefined;

export function serverEnv(): ServerEnv {
  cached ??= ServerEnv.parse(process.env);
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
