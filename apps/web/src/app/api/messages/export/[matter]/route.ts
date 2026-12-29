import { unstable_rethrow } from "next/navigation";
import { nameInHeader } from "@/lib/message-file-storage";
import { exportMatter } from "@/server/messages/export";
import { isId } from "@/server/messages/write";
import { PRIVATE, refuseVisitor } from "@/server/crm/route-guard";

/** Files go out as they're read from storage, so a channel with many takes a while. */
export const maxDuration = 300;

/** A matter's channel as a ZIP, for an owner or admin who can open the matter. The audit log has it first. */
export async function POST(request: Request, { params }: RouteContext<"/api/messages/export/[matter]">) {
  const refused = await refuseVisitor();
  if (refused) return refused;
  const no = (message: string, status: number) => Response.json({ message }, { status, headers: PRIVATE });
  // A form on another site can't send JSON without asking first: only the app's own fetch gets here.
  if (!request.headers.get("content-type")?.startsWith("application/json")) return no("That export can't be made.", 415);
  const { matter } = await params;
  if (!isId(matter)) return no("That matter isn't open to you.", 404);
  try {
    const made = await exportMatter(matter);
    if (!made.ok) return no(made.error, 403);
    return new Response(made.zip, {
      headers: {
        ...PRIVATE,
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="messages.zip"; ${nameInHeader(made.name)}`,
        "X-Export-Messages": String(made.messages),
        "X-Export-Files": String(made.files),
      },
    });
  } catch (error) {
    unstable_rethrow(error);
    console.error("[spector] Could not export a matter's messages", error);
    return no("Couldn't export. Try again.", 500);
  }
}
