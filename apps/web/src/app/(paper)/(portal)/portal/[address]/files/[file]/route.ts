import { readPortalSession } from "@/server/portal/cookie";
import { checkUpload, removeUpload } from "@/server/portal/requests";

type Context = RouteContext<"/portal/[address]/files/[file]">;

/** A file a client put in has arrived: it's looked at, and what was found comes back. */
export async function POST(_request: Request, ctx: Context) {
  const { address, file } = await ctx.params;
  return Response.json(await checkUpload(address, await readPortalSession(), file));
}

/** They took it out. */
export async function DELETE(_request: Request, ctx: Context) {
  const { address, file } = await ctx.params;
  return Response.json({ ok: await removeUpload(address, await readPortalSession(), file) });
}
