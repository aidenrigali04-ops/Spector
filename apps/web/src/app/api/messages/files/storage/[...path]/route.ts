import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { localDbOn } from "@/lib/local-db";
import { localFile, localLinkValid, type LocalOp } from "@/lib/message-file-storage";

/**
 * Message attachments on this computer (see message-file-storage.ts): GET reads and PUT writes a file, each only
 * with a signed, unexpired link for that path and operation. Not found on a deployed server.
 */

const MAX_BYTES = 50 * 1024 * 1024;
const SAFE_INLINE = /^(image\/(png|jpeg|gif|webp)|application\/pdf)$/;

async function authorized(request: Request, params: Promise<{ path: string[] }>, op: LocalOp): Promise<{ path: string; url: URL } | null> {
  if (!localDbOn(process.env)) return null;
  const path = (await params).path.join("/");
  const url = new URL(request.url);
  if (url.searchParams.get("op") !== op) return null;
  return (await localLinkValid(process.env, op, path, url)) ? { path, url } : null;
}

const notFound = () => new Response("Not found", { status: 404 });

export async function GET(request: Request, ctx: RouteContext<"/api/messages/files/storage/[...path]">) {
  const ok = await authorized(request, ctx.params, "get");
  if (!ok) return notFound();
  try {
    const bytes = await readFile(localFile(process.env, ok.path));
    const type = ok.url.searchParams.get("type") ?? "application/octet-stream";
    const name = ok.url.searchParams.get("name") ?? "file";
    // Only images and PDFs show in the page; anything else downloads, so a file never runs as a page of ours.
    const inline = ok.url.searchParams.get("inline") === "1" && SAFE_INLINE.test(type);
    return new Response(new Uint8Array(bytes), {
      headers: {
        "content-type": inline ? type : "application/octet-stream",
        "content-disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(name)}`,
        "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
        "cache-control": "private, max-age=300",
      },
    });
  } catch {
    return notFound();
  }
}

export async function PUT(request: Request, ctx: RouteContext<"/api/messages/files/storage/[...path]">) {
  const ok = await authorized(request, ctx.params, "put");
  if (!ok) return notFound();
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_BYTES) return new Response("Bad size", { status: 413 });
  const file = localFile(process.env, ok.path);
  if (await access(file).then(() => true, () => false)) return new Response("Already exists", { status: 409 });
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, bytes);
  return new Response(null, { status: 200 });
}
