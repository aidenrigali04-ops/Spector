import { isCalendarId, toIcs } from "@spector/core";
import { unstable_rethrow } from "next/navigation";
import { exportCalendar } from "@/server/calendar/ics";
import { PRIVATE, refuseVisitor } from "@/server/crm/route-guard";
import { asViewer } from "@/server/sql";

/** A file name in a header: plain ASCII for older browsers, and the real one in UTF-8 (RFC 6266). */
function disposition(name: string): string {
  const ascii = name
    .replace(/[–—]/g, "-")
    .replace(/[^\x20-\x7e]/g, "_")
    .replace(/["\\/]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

/**
 * M2 Calendar, slice 5d: Export in the calendar list's menu. `?calendar=` names the person's own calendar, Deadlines
 * or a matter's (`matter:<id>`), and the answer is that calendar's events as a file (.ics) to save, read through the
 * person's own access.
 */
export async function GET(request: Request) {
  const refused = await refuseVisitor();
  if (refused) return refused;
  const calendar = new URL(request.url).searchParams.get("calendar");
  if (!isCalendarId(calendar)) return Response.json({ message: "That calendar can't be exported." }, { status: 400, headers: PRIVATE });
  try {
    const file = await asViewer(async (q, viewer) => {
      const got = await exportCalendar(q, viewer, calendar);
      return got && { name: got.name, text: toIcs(got.events, { name: got.name, now: new Date().toISOString() }) };
    });
    if (!file) return Response.json({ message: "That calendar can't be exported." }, { status: 404, headers: PRIVATE });
    return new Response(file.text, {
      headers: { ...PRIVATE, "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": disposition(`${file.name}.ics`) },
    });
  } catch (error) {
    unstable_rethrow(error);
    console.error("[spector] Couldn't export a calendar", error);
    return Response.json({ message: "Couldn't export. Try again." }, { status: 500, headers: PRIVATE });
  }
}
