import { noticesSince } from "@/server/messages/notices";
import { getViewerOrNull } from "@/server/viewer";
import { connection } from "next/server";

/*
 * What to tell the signed-in person of outside the page since `since`, and how much waits for them: one of their
 * browser's tabs asks every little while, on any page of Spector. It starts a few seconds before that time, because a
 * message stamped before another can be stored after it; the browser knows what it has told of already.
 */

const OVERLAP_MS = 5_000;

export async function GET(request: Request) {
  await connection();
  if (!(await getViewerOrNull())) return new Response(null, { status: 401 });
  const since = Date.parse(new URL(request.url).searchParams.get("since") ?? "");
  try {
    return Response.json(await noticesSince(Number.isNaN(since) ? null : new Date(since - OVERLAP_MS).toISOString()), { headers: { "cache-control": "no-store" } });
  } catch {
    return new Response(null, { status: 503 });
  }
}
