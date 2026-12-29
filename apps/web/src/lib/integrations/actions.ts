"use server";

import { cookies, headers } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import { authCookieOptions } from "@/lib/auth-cookies";
import { originOf } from "@/lib/connector/settings";
import { readUpdates, setUpdates, updatesMember } from "@/server/crm/hubspot-updates";
import { getViewer } from "@/server/viewer";
import { newVerifier, PENDING_COOKIE, PENDING_SECONDS, writePending } from "./pending";
import { endConnection, pipesFromEnv, readConnection, startConnection, type Member } from "./pipes";
import { CALLBACK_PATH, connectableTool, PIPES_PROVIDERS, type ConnectableTool } from "./settings";
import type { ToolStatus } from "./tools";

/*
 * A member's own connections to their tools. Whose they are is always the signed-in member (`getViewer`), never
 * anything the browser sends; the browser only names the tool, and only one that is turned on is acted on.
 */

const me = async (): Promise<Member> => {
  const viewer = await getViewer();
  return { userId: viewer.id, firmId: viewer.firm.id };
};

const log = (what: string, err: unknown) => console.error(`[spector] Could not ${what}`, err instanceof Error ? `${err.name}: ${err.name === "PipesError" ? err.message : ""}` : "error");

/** Every tool that is turned on here, by id, with the member's connection to it. */
export async function toolStatuses(): Promise<Record<string, ToolStatus>> {
  const on = Object.keys(PIPES_PROVIDERS).flatMap((id) => connectableTool(id, process.env) ?? []);
  return Object.fromEntries(await Promise.all(on.map(async (tool) => [tool, await statusOf(tool)] as const)));
}

async function statusOf(tool: ConnectableTool): Promise<ToolStatus> {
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
    const viewer = await getViewer();
    const end = () => endConnection(pipesFromEnv(), { userId: viewer.id, firmId: viewer.firm.id }, tool);
    if (tool !== "hubspot") {
      await end();
      return { ok: true };
    }
    // What came in stays, and nothing more does. Updates go off first: a check that found the connection gone would tell them
    // it had stopped, when it was they who ended it.
    const member = updatesMember(viewer);
    const wasOn = (await readUpdates(member))?.on;
    if (!(await setUpdates(member, false)).ok) return { ok: false };
    try {
      await end();
    } catch (err) {
      if (wasOn) await setUpdates(member, true);
      throw err;
    }
    return { ok: true };
  } catch (err) {
    unstable_rethrow(err);
    log("end a connection", err);
    return { ok: false };
  }
}
