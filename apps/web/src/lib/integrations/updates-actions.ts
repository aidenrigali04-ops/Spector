"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { checkHubspot, readUpdates, setUpdates, updatesMember } from "@/server/crm/hubspot-updates";
import { getViewer } from "@/server/viewer";
import type { KeepAnswer, KeepUpToDate } from "./tools";

/*
 * Keep up to date, as the signed-in member: how it stands, turning it on or off, and looking now. The browser says only
 * which; the account and what comes in are what they brought in before.
 */

export async function readHubspotUpdates(): Promise<KeepUpToDate | null> {
  return readUpdates(updatesMember(await getViewer()), { differing: true });
}

export async function keepHubspotUpdated(on: boolean): Promise<KeepAnswer> {
  return setUpdates(updatesMember(await getViewer()), on === true);
}

/** Looks now, unless it did in the last half a minute. Not ok when HubSpot didn't answer, or a colleague is importing. */
export async function lookAtHubspot(): Promise<KeepAnswer> {
  const member = updatesMember(await getViewer());
  const looked = await checkHubspot(member, true);
  if (looked === "failed") return { ok: false, keeper: null };
  if (typeof looked === "object" && looked.changed) revalidatePath("/clients", "layout");
  try {
    return { ok: true, now: await readUpdates(member, { differing: true }) };
  } catch (err) {
    unstable_rethrow(err);
    return { ok: false, keeper: null };
  }
}
