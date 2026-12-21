import { unstable_rethrow } from "next/navigation";
import { currentMember } from "@/lib/member";
import { fromThisSite } from "@/server/docs/from-this-site";
import { imageReadUrl, READ_SECONDS } from "@/server/docs/images";

const NO_STORE = { "Cache-Control": "private, no-store" };

/**
 * An image in a document, for the page that shows it: a redirect to a short-lived signed read, after the
 * database checked the person can read the image's document. Missing, behind a wall, not finished uploading or
 * nobody signed in all answer 404 alike; another site's page gets 403. The redirect may be kept by this browser
 * only, for less time than the signed read lasts.
 */
export async function GET(request: Request, ctx: RouteContext<"/api/docs/images/[id]">) {
  if (!fromThisSite(request)) return new Response("Forbidden", { status: 403, headers: NO_STORE });
  try {
    const member = await currentMember();
    if (!member) return new Response("Not found", { status: 404, headers: NO_STORE });
    const { id } = await ctx.params;
    const read = await imageReadUrl(member, id);
    if ("error" in read)
      return new Response(read.error === "failed" ? "Unavailable" : "Not found", {
        status: read.error === "failed" ? 500 : 404,
        headers: NO_STORE,
      });
    return new Response(null, {
      status: 302,
      headers: {
        Location: read.url,
        "Cache-Control": `private, max-age=${Math.floor(READ_SECONDS / 2)}`,
        Vary: "Cookie",
      },
    });
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Could not read an image", err);
    return new Response("Unavailable", { status: 500, headers: NO_STORE });
  }
}
