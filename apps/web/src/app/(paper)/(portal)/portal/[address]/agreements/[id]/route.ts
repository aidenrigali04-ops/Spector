import { isPortalAddress } from "@/server/intake";
import { portalAgreementPath } from "@/server/portal/client";
import { readPortalSession } from "@/server/portal/cookie";

/**
 * To one of a signed-in client's agreements: their own link to it, found as it's asked for, so the portal's page never
 * holds one. When it isn't theirs any more, or nobody is signed in, back to the portal, which says so or asks them to
 * sign in. Kept by no cache, and named to no other site.
 */
export async function GET(_request: Request, ctx: RouteContext<"/portal/[address]/agreements/[id]">) {
  const { address, id } = await ctx.params;
  if (!isPortalAddress(address)) return new Response("Not found", { status: 404 });
  const path = await portalAgreementPath(address, await readPortalSession(), id);
  return new Response(null, {
    status: 303,
    headers: {
      Location: path ? `${path}?from=portal` : `/portal/${address}?agreement=gone`,
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}
