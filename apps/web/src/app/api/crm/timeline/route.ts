import { unstable_rethrow } from "next/navigation";
import { getTimeline, recordExists, TIMELINE_KINDS, UUID, type RecordObject, type TimelineKind } from "@/server/crm/timeline";
import { PRIVATE, refuseVisitor } from "@/server/crm/route-guard";

const OBJECTS: readonly RecordObject[] = ["client", "person", "matter"];

/**
 * A page of a client's, person's or matter's timeline, read as the signed-in person: the first page for a
 * filter, or the next older one (`before`). Anything they can't see, or an address that names no
 * record, is a plain 404 that names nothing.
 */
export async function GET(request: Request) {
  const refused = await refuseVisitor();
  if (refused) return refused;
  const params = new URL(request.url).searchParams;
  const object = params.get("object") as RecordObject;
  const id = params.get("id") ?? "";
  const kind = params.get("kind");
  const by = params.get("by");
  const notFound = () => Response.json({ error: "not_found" }, { status: 404, headers: PRIVATE });
  if (!OBJECTS.includes(object) || !UUID.test(id)) return notFound();
  if (kind && !TIMELINE_KINDS.includes(kind as TimelineKind)) return Response.json({ error: "bad_kind" }, { status: 400, headers: PRIVATE });
  if (by && !UUID.test(by)) return Response.json({ error: "bad_colleague" }, { status: 400, headers: PRIVATE });

  try {
    if (!(await recordExists({ object, id }))) return notFound();
    const page = await getTimeline({ object, id }, { kind: (kind as TimelineKind) || undefined, by: by || undefined }, params.get("before"));
    return Response.json(page, { headers: PRIVATE });
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Could not read a timeline", err);
    return Response.json({ error: "unavailable" }, { status: 500, headers: PRIVATE });
  }
}
