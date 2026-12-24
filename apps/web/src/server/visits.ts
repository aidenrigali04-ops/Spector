import "server-only";
import { countProfileVisit, type VisitKind } from "@spector/db";
import { firmDbFromEnv } from "@/lib/db";
import { currentMember } from "@/lib/member";
import { countsNow, isRobot } from "@/lib/visit-once";
import { isPageAddress } from "./directory";

/**
 * Adds one to a page's numbers (S25), for its owner's Share tab. Robots, reloads and the owner aren't visits. It never
 * throws: a number that's off by one is better than a page that fails.
 */
export async function countVisit(request: Request, slug: string, kind: VisitKind): Promise<void> {
  try {
    if (!isPageAddress(slug) || isRobot(request.headers.get("user-agent"))) return;
    if (!countsNow(request.headers, `${kind === "saved" ? "saved" : "opened"}:${slug}`)) return;
    const db = await firmDbFromEnv();
    if (db) await countProfileVisit(db, slug, kind, (await currentMember())?.userId ?? null);
  } catch (error) {
    console.error("[visits] a visit wasn't counted:", error instanceof Error ? error.message : "unknown");
  }
}
