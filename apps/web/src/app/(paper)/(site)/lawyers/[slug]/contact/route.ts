import { connection } from "next/server";
import { siteUrl } from "@/lib/site-url";
import { vcard } from "@/lib/vcard";
import { profileAt } from "@/server/directory";

/** "Save contact": a lawyer's published details as a contact card (vCard 3.0), only what their page shows. */
export async function GET(_request: Request, ctx: RouteContext<"/lawyers/[slug]/contact">) {
  await connection();
  const { slug } = await ctx.params;
  const p = await profileAt("lawyer", slug);
  if (!p) return new Response("Not found", { status: 404 });
  return new Response(vcard(p.content, new URL(`/lawyers/${p.slug}`, siteUrl()).toString()), {
    headers: { "content-type": "text/vcard; charset=utf-8", "content-disposition": `attachment; filename="${p.slug}.vcf"`, "cache-control": "no-store" },
  });
}
