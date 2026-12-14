import { connection } from "next/server";
import { currentMember } from "@/lib/member";
import { row, tryAsMember } from "@/server/sql";

/**
 * A firm's logo (Phase 1, Slice 2), read under the signed-in member's row-level security, so another firm's logo,
 * a visitor and an unknown id all get the same 404. A logo never changes once stored, so it is cached for good.
 * An SVG is a document: the sandboxing CSP and nosniff keep one opened on its own from running anything, and the
 * app only ever shows logos through <img>.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const notFound = () => new Response("Not found", { status: 404 });

export async function GET(_request: Request, ctx: RouteContext<"/api/brand/assets/[id]">) {
  await connection();
  const { id } = await ctx.params;
  if (!UUID.test(id)) return notFound();
  const member = await currentMember();
  if (!member) return notFound();
  const { data } = await tryAsMember(member.userId, (q) =>
    row<{ type: string; data: string }>(
      q,
      "select content_type as type, encode(bytes, 'base64') as data from public.brand_assets where id = $1",
      [id],
    ),
  );
  if (!data) return notFound();
  return new Response(new Uint8Array(Buffer.from(data.data, "base64")), {
    headers: {
      "content-type": data.type,
      "cache-control": "private, max-age=31536000, immutable",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      "x-content-type-options": "nosniff",
    },
  });
}
