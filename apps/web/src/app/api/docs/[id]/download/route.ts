import { attachmentHeader, LEFT_OUT_HEADER, leftOutHeader } from "@spector/core/docs";
import { unstable_rethrow } from "next/navigation";
import { currentMember } from "@/lib/member";
import { EXPORT_FORMATS, exportDocument, type ExportFormat } from "@/server/docs/export";
import { fromThisSite } from "@/server/docs/from-this-site";

/** Private to the person who asked: no shared cache may keep it. */
const PRIVATE = { "Cache-Control": "private, no-store" };
const answer = (body: unknown, status: number) => Response.json(body, { status, headers: PRIVATE });

/** Made from Word and PDF converters that can take a while on a long document. */
export const maxDuration = 60;

/**
 * File > Download (server/docs/export.ts): GET ?format=docx|pdf answers the document, from its last save, as a file
 * named after its title.
 *
 * - 200: the file, with Content-Disposition: attachment. What it couldn't hold is named in LEFT_OUT_HEADER.
 * - 404 { error: "not_found" }: no such document for this person (missing, behind a wall, or out of the trash for
 *   good), or nobody signed in.
 * - 400 bad_format: not docx or pdf. 403: another site asked. 500: failed, worth trying again.
 */
export async function GET(request: Request, ctx: RouteContext<"/api/docs/[id]/download">) {
  if (!fromThisSite(request)) return answer({ error: "forbidden" }, 403);
  const format = new URL(request.url).searchParams.get("format") ?? "";
  if (!EXPORT_FORMATS.includes(format as ExportFormat)) return answer({ error: "bad_format" }, 400);
  try {
    const member = await currentMember();
    if (!member) return answer({ error: "not_found" }, 404);
    const { id } = await ctx.params;
    const result = await exportDocument(member, id, format as ExportFormat);
    if ("error" in result)
      return answer({ error: result.error === "missing" ? "not_found" : "failed" }, result.error === "missing" ? 404 : 500);
    const leftOut = leftOutHeader(result.leftOut);
    return new Response(result.bytes as BodyInit, {
      status: 200,
      headers: {
        ...PRIVATE,
        "Content-Type": result.type,
        "Content-Disposition": attachmentHeader(result.fileName),
        "Content-Length": String(result.bytes.byteLength),
        "X-Content-Type-Options": "nosniff",
        ...(leftOut ? { [LEFT_OUT_HEADER]: leftOut } : {}),
      },
    });
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Could not download a document", err);
    return answer({ error: "failed" }, 500);
  }
}
