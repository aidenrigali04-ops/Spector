import { z } from "zod";
import { countVisit } from "@/server/visits";

const Visit = z.object({ slug: z.string().max(60), from: z.enum(["card", "signature", "website"]).nullable().catch(null) });

/**
 * A published page saying it was opened (components/directory/count-visit.tsx). The answer is always the same empty
 * one, so it says nothing about who has a page, or whether this one counted.
 */
export async function POST(request: Request) {
  const size = Number(request.headers.get("content-length") ?? Number.NaN);
  if (request.headers.get("sec-fetch-site") === "same-origin" && size <= 300) {
    const visit = Visit.safeParse(await request.json().catch(() => null));
    if (visit.success) await countVisit(request, visit.data.slug, visit.data.from ?? "other");
  }
  return new Response(null, { status: 204 });
}
