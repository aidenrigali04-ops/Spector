import { connectableTool } from "@/lib/integrations/settings";
import { importFromHubspot } from "@/server/crm/hubspot-import";
import { importRoute } from "@/server/crm/import-route";

/** As a file's. One go is as many new clients as hubspotClientsAtOnce says, and up to 10,000 people. */
export const maxDuration = 300;

/** Check (everything the import does, taken back) and Bring in: the records the browser read from HubSpot, as rows. */
export const POST = importRoute(
  {
    signIn: "Sign in again, then bring them in from HubSpot.",
    asSent: "That can't be brought in as sent. Reload the page and try again.",
    tooBig: "That's too much for one go. Untick some properties, or leave out a stage.",
  },
  async (body, member) => (connectableTool("hubspot", process.env) ? importFromHubspot(body, member) : { ok: false, status: 404, message: "HubSpot can't be used here." }),
);
