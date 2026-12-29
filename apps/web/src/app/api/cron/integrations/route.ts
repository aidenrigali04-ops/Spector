import { connection } from "next/server";
import { checkHubspotForAll } from "@/server/crm/hubspot-updates";
import { fromSchedule } from "@/server/cron";

const NO_STORE = { "Cache-Control": "no-store" };

export const maxDuration = 300;
/** When it stops starting checks: the last one still has as long again to read HubSpot and save. */
const STARTS_FOR_MS = 150_000;

/**
 * Keep up to date while nobody has Spector open (docs/phases/integrations.md): checks HubSpot for each member who's due.
 * Refused without the schedule's secret; with none set, nothing runs. It answers with counts, never whose.
 */
export async function GET(request: Request) {
  await connection();
  if (!fromSchedule(request)) return Response.json({ message: "Not allowed." }, { status: 401, headers: NO_STORE });
  try {
    return Response.json({ hubspot: await checkHubspotForAll(Date.now() + STARTS_FOR_MS) }, { headers: NO_STORE });
  } catch (err) {
    // The name alone: a message may hold a client's details.
    console.error("[spector] Checking the connected tools on schedule failed", err instanceof Error ? err.name : "error");
    return Response.json({ message: "Failed." }, { status: 500, headers: NO_STORE });
  }
}
