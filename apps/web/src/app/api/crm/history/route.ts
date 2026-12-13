import { customKey, isEditable, type PropertyValue } from "@spector/core";
import { unstable_rethrow } from "next/navigation";
import { firmProperties } from "@/server/crm/custom-properties";
import { firmMembers } from "@/server/crm/members";
import { recordExists, UUID, type RecordObject } from "@/server/crm/timeline";
import { asViewer, rows } from "@/server/sql";
import { PRIVATE, refuseVisitor } from "@/server/crm/route-guard";

export type ChangeSource = "app" | "import" | "merge" | "ai" | "system";

/** One change to a property, as its history lists it. */
export interface PropertyChange {
  from: PropertyValue;
  to: PropertyValue;
  /** Who made it, by the name they had then; null when Spector made it on its own. */
  by: string | null;
  at: string;
  source: ChangeSource;
}

/** The most changes a history shows. */
const LIMIT = 50;

/**
 * A property's history, newest first: each change, who made it, when, and where it came from.
 * Read as the signed-in person. A record they can't see is a plain 404 that names nothing.
 */
export async function GET(request: Request) {
  const refused = await refuseVisitor();
  if (refused) return refused;
  const params = new URL(request.url).searchParams;
  const object = params.get("object") as RecordObject;
  const id = params.get("id") ?? "";
  const property = params.get("property") ?? "";
  if ((object !== "client" && object !== "person" && object !== "matter") || !UUID.test(id)) return Response.json({ error: "not_found" }, { status: 404, headers: PRIVATE });
  if (!isEditable(object, property) && !customKey(property)) return Response.json({ error: "bad_property" }, { status: 400, headers: PRIVATE });

  try {
    // A firm's own property: one of this kind of record's, and live. An archived one's values aren't shown.
    const key = customKey(property);
    if (key && !(await firmProperties(object)).some((d) => d.key === key && !d.archived)) {
      return Response.json({ error: "bad_property" }, { status: 400, headers: PRIVATE });
    }
    if (!(await recordExists({ object, id }))) return Response.json({ error: "not_found" }, { status: 404, headers: PRIVATE });
    const [data, members] = await Promise.all([
      asViewer((q) =>
        rows<{ old_value: unknown; new_value: unknown; changed_by: string | null; changed_by_name: string | null; source: string; changed_at: string }>(
          q,
          `select old_value, new_value, changed_by, changed_by_name, source, changed_at from public.property_changes
           where object = $1 and record_id = $2 and property = $3 order by changed_at desc, id desc limit ${LIMIT}`,
          [object, id, property],
        ),
      ),
      firmMembers(),
    ]);
    const nameOf = new Map(members.map((m) => [m.id, m.name]));
    const changes: PropertyChange[] = data.map((c) => ({
      from: c.old_value as PropertyValue,
      to: c.new_value as PropertyValue,
      by: c.changed_by_name || (c.changed_by ? (nameOf.get(c.changed_by) ?? "Former member") : null),
      at: c.changed_at,
      source: c.source as ChangeSource,
    }));
    return Response.json({ changes }, { headers: PRIVATE });
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Could not read a property's history", err);
    return Response.json({ error: "unavailable" }, { status: 500, headers: PRIVATE });
  }
}
