import { unstable_rethrow } from "next/navigation";
import { inbox, NOTICE_PAGE, unreadCount } from "@/server/notifications";

/** Private to the person who asked: no shared cache may keep it. */
const PRIVATE = { "Cache-Control": "private, no-store" };

/**
 * The rail's Notifications. With no `tab`, just the unread count, which the rail asks for as it goes.
 * With `tab=unread` or `tab=all`, a page of notices too (`before` for older ones) and whether there are more.
 */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const tab = params.get("tab");
  const before = params.get("before");
  if ((tab !== null && tab !== "unread" && tab !== "all") || (before !== null && Number.isNaN(Date.parse(before)))) {
    return Response.json({ error: "bad_request" }, { status: 400, headers: PRIVATE });
  }
  try {
    if (tab === null) return Response.json({ unread: await unreadCount() }, { headers: PRIVATE });
    const [page, unread] = await Promise.all([inbox({ unread: tab === "unread", before, limit: NOTICE_PAGE + 1 }), unreadCount()]);
    return Response.json({ notices: page.slice(0, NOTICE_PAGE), more: page.length > NOTICE_PAGE, unread }, { headers: PRIVATE });
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Could not read notifications", err);
    return Response.json({ error: "failed" }, { status: 500, headers: PRIVATE });
  }
}
