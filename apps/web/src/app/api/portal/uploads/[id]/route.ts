import { unstable_rethrow } from "next/navigation";
import { sentFileLink } from "@/server/portal/asks";

/** Private to the person who asked, and the link it leads to works for two minutes. */
const PRIVATE = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
const says = (words: string, status: number) => new Response(words, { status, headers: { ...PRIVATE, "Content-Type": "text/plain; charset=utf-8" } });

/** A file a client sent, opened from the matter it's for, by whoever can open that matter. */
export async function GET(_request: Request, ctx: RouteContext<"/api/portal/uploads/[id]">) {
  const { id } = await ctx.params;
  try {
    const link = await sentFileLink(id);
    return link ? new Response(null, { status: 303, headers: { ...PRIVATE, Location: link } }) : says("That file isn't there any more.", 404);
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Could not open a file a client sent", err);
    return says("That file couldn't be opened. Try again.", 500);
  }
}
