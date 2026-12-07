import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { BrainError } from "../providers/types";

/** live: Claude answers. replay: recorded responses are played back, at no charge. */
export type AiMode = "live" | "replay";

export interface AiModeChoice {
  mode: AiMode;
  /** Why, in a few words, for the settings screen. Names variables, never their values. */
  why: string;
}

type Env = Readonly<Record<string, string | undefined>>;

/**
 * Whether `ant auth login` has signed this machine in. Only checks that a credentials file exists:
 * it never opens one. The Anthropic SDK reads the sign-in itself.
 */
export function hasAntSignIn(env: Env, platform: NodeJS.Platform = process.platform): boolean {
  const dir =
    env.ANTHROPIC_CONFIG_DIR ||
    (platform === "win32" && env.APPDATA ? join(env.APPDATA, "Anthropic") : join(homedir(), ".config", "anthropic"));
  const credentials = join(dir, "credentials");
  const profile = env.ANTHROPIC_PROFILE;
  if (profile) return /^[\w.-]+$/.test(profile) && existsSync(join(credentials, `${profile}.json`));
  try {
    return readdirSync(credentials).some((name) => name.endsWith(".json"));
  } catch {
    return false;
  }
}

/**
 * Picks live or replay. Production always calls Claude and refuses to replay. Elsewhere,
 * SPECTER_AI_MODE decides when set; otherwise Specter goes live when it finds credentials (an API
 * key, an auth token or an `ant auth login` sign-in) and replays when it finds none.
 */
export function resolveAiMode(env: Env, signedIn: (env: Env) => boolean = hasAntSignIn): AiModeChoice {
  const asked = env.SPECTER_AI_MODE?.trim().toLowerCase() || undefined;
  if (asked !== undefined && asked !== "live" && asked !== "replay")
    throw new BrainError("SPECTER_AI_MODE must be live or replay", "config");

  if (env.SPECTER_ENV === "production") {
    if (asked === "replay") throw new BrainError("Production never replays recorded responses", "config");
    return { mode: "live", why: "Production always calls Claude" };
  }
  if (asked === "live") return { mode: "live", why: "SPECTER_AI_MODE is live" };
  if (asked === "replay") return { mode: "replay", why: "SPECTER_AI_MODE is replay" };
  if (env.ANTHROPIC_API_KEY) return { mode: "live", why: "ANTHROPIC_API_KEY is set" };
  if (env.ANTHROPIC_AUTH_TOKEN) return { mode: "live", why: "ANTHROPIC_AUTH_TOKEN is set" };
  if (signedIn(env)) return { mode: "live", why: "Signed in with ant auth login" };
  return { mode: "replay", why: "No Claude credentials found" };
}
