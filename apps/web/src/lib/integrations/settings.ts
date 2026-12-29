import { IntegrationsEnv } from "@/lib/env";

type Env = Record<string, string | undefined>;

/** The tools a member can connect once they are turned on, and each one's name at WorkOS Pipes. */
export const PIPES_PROVIDERS = { hubspot: "hubspot" } as const;
export type ConnectableTool = keyof typeof PIPES_PROVIDERS;

const isConnectable = (id: string): id is ConnectableTool => Object.hasOwn(PIPES_PROVIDERS, id);

/** The tool, when it can be connected here: there is a WorkOS key and SPECTOR_INTEGRATIONS names it. Else null. */
export function connectableTool(id: unknown, env: Env): ConnectableTool | null {
  if (typeof id !== "string" || !isConnectable(id)) return null;
  const parsed = IntegrationsEnv.parse(env);
  const on = (parsed.SPECTOR_INTEGRATIONS ?? "").split(",").map((t) => t.trim());
  return parsed.WORKOS_API_KEY && on.includes(id) ? id : null;
}

/** Where WorkOS sends the member back. Registered there exactly as written, so nothing may be added to it. */
export const CALLBACK_PATH = "/api/integrations/callback";
