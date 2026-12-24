import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { documentOf, openArticles } from "@/components/site/blog/library";

const TYPES: Record<string, string> = { pdf: "application/pdf", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" };

/** A limit nothing else has, so Vercel gives this route a function of its own. No other address should wait for 20 MB of downloads to load. */
export const maxDuration = 20;

/** A template's Word or PDF file. It goes out when its article does, and not before. */
export async function GET(_: Request, { params }: { params: Promise<{ file: string }> }) {
  const [, slug, type] = /^([a-z0-9-]+)\.(docx|pdf)$/.exec((await params).file) ?? [];
  if (!slug || !type || !(await openArticles()).all.some((a) => a.slug === slug) || !documentOf(slug)) return new Response("Not found", { status: 404 });
  const file = await readFile(join(process.cwd(), "content/downloads", `${slug}.${type}`));
  return new Response(new Uint8Array(file), { headers: { "content-type": TYPES[type]!, "content-disposition": `attachment; filename="${slug}.${type}"`, "cache-control": "public, max-age=3600" } });
}
