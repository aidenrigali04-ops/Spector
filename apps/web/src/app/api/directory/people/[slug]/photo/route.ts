import { connection } from "next/server";
import { photoAt } from "@/server/directory";

/** One see-through dot, so an old email shows nothing where a photo used to be, not a broken picture. */
const NOTHING = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

/**
 * The photo on someone's published page, by the page's address: what their email signature shows. Changing the photo
 * on the page changes it in the signature too, and taking the page down takes the photo out of it.
 */
export async function GET(_request: Request, ctx: RouteContext<"/api/directory/people/[slug]/photo">) {
  await connection();
  const photo = await photoAt((await ctx.params).slug);
  return new Response(new Uint8Array(photo ? Buffer.from(photo.data, "base64") : NOTHING), {
    headers: {
      "content-type": photo?.type ?? "image/png",
      "cache-control": "public, max-age=3600",
      "content-security-policy": "default-src 'none'; sandbox",
      "x-content-type-options": "nosniff",
    },
  });
}
