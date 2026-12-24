import { connection } from "next/server";
import { publicPhoto } from "@/server/directory";

/**
 * A published page's photo (S4), for anyone. Only while a live page shows it: once the page changes or comes down the
 * same address is a 404, so it's cached for five minutes, not for good.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function GET(_request: Request, ctx: RouteContext<"/api/directory/photos/[id]">) {
  await connection();
  const { id } = await ctx.params;
  const photo = UUID.test(id) ? await publicPhoto(id) : null;
  if (!photo) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(Buffer.from(photo.data, "base64")), {
    headers: {
      "content-type": photo.type,
      "cache-control": "public, max-age=300",
      "content-security-policy": "default-src 'none'; sandbox",
      "x-content-type-options": "nosniff",
    },
  });
}
