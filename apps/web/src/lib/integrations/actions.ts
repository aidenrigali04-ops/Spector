"use server";

import { cookies, headers } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import { authCookieOptions } from "@/lib/auth-cookies";
import { originOf } from "@/lib/connector/settings";
import { getViewer } from "@/server/viewer";
import { newVerifier, PENDING_COOKIE, PENDING_SECONDS, writePending } from "./pending";
import { endConnection, pipesFromEnv, readConnection, startConnection, type Connection, type Member } from "./pipes";
import { CALLBACK_PATH, connectableTool } from "./settings";

/*
 * A member's own connections to their tools. Whose they are is always the signed-in member (`getViewer`), never
 * anything the browser sends; the browser only names the tool, and only one that is turned on is acted on.
 */

export type ToolStatus = { on: false } | { on: true; connection: Connection | null } | { on: true; failed: true };

const me = async (): Promise<Member> => {
  const viewer = await getViewer();
  return { userId: viewer.id, firmId: viewer.firm.id };
};

const log = (what: string, err: unknown) => console.error(`[spector] Could not ${what}`, err instanceof Error ? `${err.name}: ${err.name === "PipesError" ? err.message : ""}` : "error");

/** Whether a tool can be connected here, and the member's connection to it. */
export async function toolStatus(id: string): Promise<ToolStatus> {
  const tool = connectableTool(id, process.env);
  if (!tool) return { on: false };
  try {
    return { on: true, connection: await readConnection(pipesFromEnv(), await me(), tool) };
  } catch (err) {
    unstable_rethrow(err);
    log("read a connection", err);
    return { on: true, failed: true };
  }
}

/** Starts connecting a tool: the address of its own consent screen, for the browser to go to. */
export async function connectTool(id: string): Promise<{ ok: true; url: string } | { ok: false }> {
  const tool = connectableTool(id, process.env);
  if (!tool) return { ok: false };
  try {
    const member = await me();
    const { verifier, challenge } = newVerifier();
    const returnTo = `${originOf(await headers(), process.env)}${CALLBACK_PATH}`;
    const { url, state } = await startConnection(pipesFromEnv(), member, tool, { challenge, returnTo });
    (await cookies()).set(PENDING_COOKIE, writePending({ tool, ...member, state, verifier }), {
      ...authCookieOptions(process.env),
      path: CALLBACK_PATH,
      maxAge: PENDING_SECONDS,
    });
    return { ok: true, url };
  } catch (err) {
    unstable_rethrow(err);
    log("start a connection", err);
    return { ok: false };
  }
}

/** Ends the member's connection to a tool. */
export async function disconnectTool(id: string): Promise<{ ok: boolean }> {
  const tool = connectableTool(id, process.env);
  if (!tool) return { ok: false };
  try {
    await endConnection(pipesFromEnv(), await me(), tool);
    return { ok: true };
  } catch (err) {
    unstable_rethrow(err);
    log("end a connection", err);
    return { ok: false };
  }
}
