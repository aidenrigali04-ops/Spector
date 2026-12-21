import { unstable_rethrow } from "next/navigation";
import { calendarVersion } from "@/server/calendar/version";
import { PRIVATE, refuseVisitor } from "@/server/crm/route-guard";
import { asViewer } from "@/server/sql";

/**
 * M2 Calendar, slice 6: what an open calendar asks every so often. `version` changes whenever an event, a guest, an
 * answer or one of the person's tasks does, and says nothing of what. The app's own pages ask; another site gets
 * nothing.
 */
export async function GET(request: Request) {
  if (request.headers.get("sec-fetch-site") === "cross-site") return Response.json({ error: "forbidden" }, { status: 403, headers: PRIVATE });
  const refused = await refuseVisitor();
  if (refused) return refused;
  try {
    return Response.json({ version: await asViewer((q, viewer) => calendarVersion(q, viewer)) }, { headers: PRIVATE });
  } catch (error) {
    unstable_rethrow(error);
    console.error("[spector] Couldn't read the calendar's version", error);
    return Response.json({ error: "failed" }, { status: 500, headers: PRIVATE });
  }
}
