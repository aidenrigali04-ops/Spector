import { toIcs } from "@spector/core";
import { portalFirm } from "@/server/portal/client";
import { readPortalSession } from "@/server/portal/cookie";
import { portalMeeting } from "@/server/portal/meetings";

/**
 * A meeting as a calendar file, for the person it's shown to: its name for them, when it is, and how to join or where
 * it is when the firm said so. The same one each time, so a calendar that has it already moves it. Its times are in UTC:
 * theirs may be another zone than the firm's, and not every calendar knows a zone by its name.
 */
export async function GET(_request: Request, ctx: RouteContext<"/portal/[address]/meetings/[id]/calendar">) {
  const { address, id } = await ctx.params;
  const [firm, m] = await Promise.all([portalFirm(address), portalMeeting(address, await readPortalSession(), id)]);
  if (!firm || !m || m.state === "canceled") return new Response(null, { status: 303, headers: { Location: `/portal/${address}?meeting=gone`, "Cache-Control": "private, no-store" } });
  const file = toIcs(
    [
      {
        uid: `${m.id}@portal`,
        recurrenceId: null,
        allDay: m.days !== null,
        startsAt: m.starts_at,
        endsAt: m.ends_at,
        startDate: m.days?.from ?? null,
        endDate: m.days?.to ?? null,
        timeZone: "UTC",
        recurrence: null,
        exdates: [],
        title: `${m.title} (${firm.firm})`,
        location: m.location ?? m.video_url ?? "",
        description: m.location && m.video_url ? `Join the call: ${m.video_url}` : "",
        private: true,
      },
    ],
    { name: firm.firm, now: new Date().toISOString() },
  );
  return new Response(file, {
    headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'attachment; filename="meeting.ics"', "Cache-Control": "private, no-store" },
  });
}
