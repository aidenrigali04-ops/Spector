import { connection } from "next/server";
import { publicFirmLogo } from "@/server/firm-page";

/** The logo on a firm's public page (S11), only while the page is public. An SVG opened by itself can't run anything. */
export async function GET(_request: Request, ctx: RouteContext<"/api/directory/logos/[slug]">) {
  await connection();
  const logo = await publicFirmLogo((await ctx.params).slug);
  if (!logo) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(Buffer.from(logo.data, "base64")), {
    headers: {
      "content-type": logo.type,
      "cache-control": "public, max-age=300",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      "x-content-type-options": "nosniff",
    },
  });
}
