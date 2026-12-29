import "server-only";
import { unstable_rethrow } from "next/navigation";
import { getViewer } from "@/server/viewer";
import { HubspotError, type HubspotDeps } from "./hubspot";
import { accessToken, pipesFromEnv, type Member } from "./pipes";
import { connectableTool } from "./settings";

/** Why HubSpot can't be read: it's off here, this member hasn't connected it, HubSpot stopped accepting it, or it didn't answer. */
export type HubspotTrouble = "off" | "not_connected" | "expired" | "failed";

/** Reads HubSpot with the signed-in member's own connection, never one the browser names. */
export async function withHubspot<T>(read: (deps: HubspotDeps) => Promise<T>): Promise<{ ok: true; data: T } | { ok: false; why: HubspotTrouble }> {
  // Nobody is asked who they are where HubSpot is off.
  if (!connectableTool("hubspot", process.env)) return { ok: false, why: "off" };
  let viewer;
  try {
    viewer = await getViewer();
  } catch (err) {
    return failed(err);
  }
  return withHubspotOf({ userId: viewer.id, firmId: viewer.firm.id }, read);
}

/** The same, for a member who was signed in when the work was started: it goes on after their page has been sent. */
export async function withHubspotOf<T>(member: Member, read: (deps: HubspotDeps) => Promise<T>): Promise<{ ok: true; data: T } | { ok: false; why: HubspotTrouble }> {
  const tool = connectableTool("hubspot", process.env);
  if (!tool) return { ok: false, why: "off" };
  try {
    const key = await accessToken(pipesFromEnv(), member, tool);
    if (key.token === null) return { ok: false, why: key.why };
    return { ok: true, data: await read({ fetch, token: key.token }) };
  } catch (err) {
    if (err instanceof HubspotError && err.status === 401) return { ok: false, why: "expired" };
    return failed(err);
  }
}

function failed(err: unknown): { ok: false; why: "failed" } {
  unstable_rethrow(err);
  // The step and the status alone: an answer may hold a client's details.
  const said = err instanceof Error && (err.name === "HubspotError" || err.name === "PipesError") ? err.message : err instanceof Error ? err.name : "error";
  console.error("[spector] Could not read HubSpot", said);
  return { ok: false, why: "failed" };
}
