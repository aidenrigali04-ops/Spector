import { noticesSince } from "@/server/messages/notices";
import { getViewerOrNull } from "@/server/viewer";
import { connection } from "next/server";

/*
 * What to tell the signed-in person of outside the page since `since`, and how much waits for them: one of their
 * browser's tabs asks every little while, on any page of Spector. It starts a few seconds before that time, because a
 * message stamped before another can be stored after it; the browser knows what it has told of already. `due` is the
 * same for their reminders: further back, after a pause.
 */

const OVERLAP_MS = 5_000;

export async function GET(request: Request) {
  await connection();
  if (!(await getViewerOrNull())) return new Response(null, { status: 401 });
  const { searchParams } = new URL(request.url);
  const from = (name: string) => {
    const at = Date.parse(searchParams.get(name) ?? "");
    return Number.isNaN(at) ? null : new Date(at - OVERLAP_MS).toISOString();
  };
  const since = from("since");
  try {
    return Response.json(await noticesSince(since, from("due") ?? since), { headers: { "cache-control": "no-store" } });
  } catch {
    return new Response(null, { status: 503 });
  }
}
