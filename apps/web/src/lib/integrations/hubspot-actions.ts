"use server";

import type { HubspotRecord } from "@spector/core";
import { z } from "zod";
import { readRecords } from "./hubspot";
import { withHubspot, type HubspotTrouble } from "./hubspot-reader";

/** Pages of 100 read in one go: often enough to show how far it's got, seldom enough to be quick. */
const PAGES = 5;

const Ask = z.object({
  kind: z.enum(["companies", "contacts"]),
  properties: z.array(z.string().regex(/^[a-z0-9_]{1,250}$/i)).min(1).max(400),
  after: z.string().regex(/^[\w.-]{1,200}$/).nullable(),
});

/** The next records of a kind in the member's HubSpot, with these properties, and where to go on from. */
export async function readFromHubspot(ask: z.infer<typeof Ask>): Promise<{ ok: true; records: HubspotRecord[]; next: string | null } | { ok: false; why: HubspotTrouble }> {
  const parsed = Ask.safeParse(ask);
  if (!parsed.success) return { ok: false, why: "failed" };
  const { kind, properties, after } = parsed.data;
  const read = await withHubspot((deps) => readRecords(deps, kind, properties, after, PAGES));
  return read.ok ? { ok: true, ...read.data } : read;
}

/** Whether the member has HubSpot connected, for Import to offer it. Nothing is asked where HubSpot is off. */
export async function hubspotConnected(): Promise<boolean> {
  return (await withHubspot(async () => true)).ok;
}
