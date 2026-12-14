import { parseDocsHomeQuery } from "@spector/core/docs";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { currentMember } from "@/lib/member";
import { listRecentDocuments } from "@/server/docs/queries";
import { filingLabel } from "@/components/docs/filing";

/** Private to the person who asked: no shared cache may keep it. */
const PRIVATE = { "Cache-Control": "private, no-store" };
const answer = (body: unknown, status = 200) => Response.json(body, { status, headers: PRIVATE });

/** What File > Open lists at most. */
const OPEN_LIMIT = 20;

const Body = z.object({ q: z.string().max(200) });

/** A document File > Open lists: its title, where it's filed, and when it was last opened or changed. */
export interface OpenDoc {
  id: string;
  title: string;
  filing: string;
  when: string;
}

/**
 * File > Open (⌘O) in a document: { q } in, { docs } out. The documents the person can open, as the
 * Docs home lists them (the ones they opened last first; nothing behind a wall, deleted or in the
 * trash), whose title, text or filing holds `q`. A POST, so what someone is looking for stays out of
 * addresses and logs. The app's own pages ask; another site gets nothing, and a visitor finds nothing
 * here.
 */
export async function POST(request: Request) {
  if (request.headers.get("sec-fetch-site") === "cross-site")
    return answer({ error: "forbidden" }, 403);
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return answer({ error: "bad_request" }, 400);
  try {
    if (!(await currentMember())) return answer({ error: "not_found" }, 404);
    const { docs } = await listRecentDocuments(
      parseDocsHomeQuery(new URLSearchParams({ q: body.data.q })),
    );
    return answer({
      docs: docs.slice(0, OPEN_LIMIT).map((d): OpenDoc => ({
        id: d.id,
        title: d.title,
        filing: filingLabel(d.filing),
        when: d.when,
      })),
    });
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] File > Open's document list failed", err);
    return answer({ error: "unavailable" }, 500);
  }
}
