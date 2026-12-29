import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { connectableTool, type ConnectableTool } from "./settings";

/**
 * A connection the member has started and not come back from, kept in their own browser as an httpOnly cookie: the
 * return is finished only with the verifier in it, and only for the member who started it.
 */
export const PENDING_COOKIE = "spector-connecting";
export const PENDING_SECONDS = 15 * 60;

const Pending = z.object({ tool: z.string(), userId: z.string(), firmId: z.string(), state: z.string().min(1), verifier: z.string().min(43) });
export type Pending = Omit<z.infer<typeof Pending>, "tool"> & { tool: ConnectableTool };

export function newVerifier(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
}

export const writePending = (p: Pending): string => Buffer.from(JSON.stringify(p)).toString("base64url");

export function readPending(cookie: string | undefined, env: Record<string, string | undefined>): Pending | null {
  if (!cookie) return null;
  try {
    const p = Pending.parse(JSON.parse(Buffer.from(cookie, "base64url").toString("utf8")));
    const tool = connectableTool(p.tool, env);
    return tool ? { ...p, tool } : null;
  } catch {
    return null;
  }
}
