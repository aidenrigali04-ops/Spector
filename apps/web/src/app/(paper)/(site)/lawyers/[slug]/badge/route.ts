import { connection } from "next/server";
import { stateList } from "@/components/directory/person";
import { badgeLine, badgeSvg, NO_BADGE } from "@/lib/bar-badge";
import { profileAt } from "@/server/directory";

/**
 * The badge a lawyer puts on their firm's website: the states where Spector has checked their admission. It's asked
 * for again each hour, so it's gone soon after the page or the admission is.
 */
export async function GET(_request: Request, ctx: RouteContext<"/lawyers/[slug]/badge">) {
  await connection();
  const p = await profileAt("lawyer", (await ctx.params).slug);
  const states = p?.admissions.map((a) => a.state) ?? [];
  return new Response(states.length > 0 ? badgeSvg(badgeLine(states, stateList)) : NO_BADGE, {
    headers: {
      "content-type": "image/svg+xml; charset=utf-8",
      "cache-control": "public, max-age=3600",
      "content-security-policy": "default-src 'none'; sandbox",
      "x-content-type-options": "nosniff",
    },
  });
}
