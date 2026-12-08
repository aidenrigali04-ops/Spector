import { unstable_rethrow } from "next/navigation";
import { cursorOf, inbox, keyOfCursor, NOTICE_PAGE, unreadCount } from "@/server/notifications";

/** Private to the person who asked: no shared cache may keep it. */
const PRIVATE = { "Cache-Control": "private, no-store" };
const answer = (body: unknown, status = 200) => Response.json(body, { status, headers: PRIVATE });

/**
 * The rail's Notifications. With no `tab`, just the unread count, which the rail asks for as it goes.
 * With `tab=unread` or `tab=all`, a page of notices too, and `next`: the cursor for the page after it, or null.
 * The app's own pages ask; another site gets nothing.
 */
export async function GET(request: Request) {
  if (request.headers.get("sec-fetch-site") === "cross-site") return answer({ error: "forbidden" }, 403);
  const params = new URL(request.url).searchParams;
  const tab = params.get("tab");
  const cursor = params.get("cursor");
  const after = cursor === null ? null : keyOfCursor(cursor);
  if ((tab !== null && tab !== "unread" && tab !== "all") || (cursor !== null && !after)) return answer({ error: "bad_request" }, 400);
  try {
    if (tab === null) return answer({ unread: await unreadCount() });
    const [page, unread] = await Promise.all([inbox({ unread: tab === "unread", after, limit: NOTICE_PAGE + 1 }), unreadCount()]);
    const notices = page.slice(0, NOTICE_PAGE);
    const last = notices.at(-1);
    return answer({ notices, next: page.length > NOTICE_PAGE && last ? cursorOf(last.key) : null, unread });
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Could not read notifications", err);
    return answer({ error: "failed" }, 500);
  }
}
