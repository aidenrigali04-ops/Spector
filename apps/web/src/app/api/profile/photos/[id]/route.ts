import { connection } from "next/server";
import { currentMember } from "@/lib/member";
import { row, tryAsMember } from "@/server/sql";

/**
 * A person's profile photo (S3), read under the signed-in member's row-level security: their own, or a colleague's
 * at a firm they share. Anyone else, a visitor and an unknown id all get the same 404. A stored photo never changes
 * (a new one gets a new id), so it is cached for good. Published copies' photos are served to the public by S4.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const notFound = () => new Response("Not found", { status: 404 });

export async function GET(_request: Request, ctx: RouteContext<"/api/profile/photos/[id]">) {
  await connection();
  const { id } = await ctx.params;
  if (!UUID.test(id)) return notFound();
  const member = await currentMember();
  if (!member) return notFound();
  const { data } = await tryAsMember(member.userId, (q) =>
    row<{ type: string; data: string }>(q, "select content_type as type, encode(bytes, 'base64') as data from public.member_photos where id = $1", [id]),
  );
  if (!data) return notFound();
  return new Response(new Uint8Array(Buffer.from(data.data, "base64")), {
    headers: {
      "content-type": data.type,
      "cache-control": "private, max-age=31536000, immutable",
      "content-security-policy": "default-src 'none'; sandbox",
      "x-content-type-options": "nosniff",
    },
  });
}
