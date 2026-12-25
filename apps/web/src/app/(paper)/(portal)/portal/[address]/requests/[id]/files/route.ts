import { z } from "zod";
import { readPortalSession } from "@/server/portal/cookie";
import { startUpload } from "@/server/portal/requests";

/*
 * A place for one file a client is sending for what the firm asked, and a link to put it there with. A route, not an
 * action: a page runs its actions one at a time, and several files go at once. Who's asking is the session in their
 * browser, which no other site's page can send with it.
 */
const File = z.object({ name: z.string().max(1000), sha256: z.string(), bytes: z.int() });

export async function POST(request: Request, ctx: RouteContext<"/portal/[address]/requests/[id]/files">) {
  const { address, id } = await ctx.params;
  const file = File.safeParse(await request.json().catch(() => null));
  if (!file.success) return new Response("Bad request", { status: 400 });
  return Response.json(await startUpload(address, await readPortalSession(), id, file.data));
}
