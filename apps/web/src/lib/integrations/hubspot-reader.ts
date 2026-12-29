import "server-only";
import { unstable_rethrow } from "next/navigation";
import { getViewer } from "@/server/viewer";
import { HubspotError, type HubspotDeps } from "./hubspot";
import { accessToken, pipesFromEnv } from "./pipes";
import { connectableTool } from "./settings";

/** Why HubSpot can't be read: it's off here, this member hasn't connected it, HubSpot stopped accepting it, or it didn't answer. */
export type HubspotTrouble = "off" | "not_connected" | "expired" | "failed";

/** Reads HubSpot with the signed-in member's own connection, never one the browser names. */
export async function withHubspot<T>(read: (deps: HubspotDeps) => Promise<T>): Promise<{ ok: true; data: T } | { ok: false; why: HubspotTrouble }> {
  const tool = connectableTool("hubspot", process.env);
  if (!tool) return { ok: false, why: "off" };
  try {
    const viewer = await getViewer();
    const key = await accessToken(pipesFromEnv(), { userId: viewer.id, firmId: viewer.firm.id }, tool);
    if (key.token === null) return { ok: false, why: key.why };
    return { ok: true, data: await read({ fetch, token: key.token }) };
  } catch (err) {
    unstable_rethrow(err);
    if (err instanceof HubspotError && err.status === 401) return { ok: false, why: "expired" };
    // The step and the status alone: an answer may hold a client's details.
    const said = err instanceof Error && (err.name === "HubspotError" || err.name === "PipesError") ? err.message : err instanceof Error ? err.name : "error";
    console.error("[spector] Could not read HubSpot", said);
    return { ok: false, why: "failed" };
  }
}
