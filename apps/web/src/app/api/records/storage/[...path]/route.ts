import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { localDbOn } from "@/lib/local-db";
import { isEvidencePath, isPageImage, localFile, localLinkValid, type LocalOp } from "@/lib/evidence-storage";

/**
 * Record storage on this computer (see evidence-storage.ts): GET reads and PUT writes a record or a page
 * image, each only with a signed, unexpired link for that path and operation. Not found on a deployed server,
 * where records are kept in Supabase Storage.
 */

const MAX_BYTES = 200 * 1024 * 1024;
const TYPES: Record<string, string> = { pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", tif: "image/tiff" };

async function authorized(request: Request, params: Promise<{ path: string[] }>, op: LocalOp): Promise<string | null> {
  const env = process.env;
  if (!localDbOn(env)) return null;
  const path = (await params).path.join("/");
  const url = new URL(request.url);
  if (url.searchParams.get("op") !== op) return null;
  return (await localLinkValid(env, op, path, url.searchParams.get("expires"), url.searchParams.get("sig"))) ? path : null;
}

const notFound = () => new Response("Not found", { status: 404 });

/** A name in a header (RFC 5987). A browser passes over one with a bare ' ( ) or *, and saves the file under its id. */
const named = (name: string) => encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

export async function GET(request: Request, ctx: RouteContext<"/api/records/storage/[...path]">) {
  const path = await authorized(request, ctx.params, "get");
  if (!path) return notFound();
  try {
    const bytes = await readFile(localFile(process.env, path));
    const saveAs = new URL(request.url).searchParams.get("download");
    return new Response(new Uint8Array(bytes), {
      headers: {
        "content-type": TYPES[path.slice(path.lastIndexOf(".") + 1)] ?? "application/octet-stream",
        "cache-control": "private, no-store",
        ...(saveAs ? { "content-disposition": `attachment; filename*=UTF-8''${named(saveAs)}` } : {}),
      },
    });
  } catch {
    return notFound();
  }
}

export async function PUT(request: Request, ctx: RouteContext<"/api/records/storage/[...path]">) {
  const path = await authorized(request, ctx.params, "put");
  if (!path || !isEvidencePath(path)) return notFound();
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_BYTES) return new Response("Bad size", { status: 413 });
  const file = localFile(process.env, path);
  // An original is written once, as in hosted storage; a page image may be written again.
  if (!isPageImage(path) && (await access(file).then(() => true, () => false))) return new Response("Already exists", { status: 409 });
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, bytes);
  return new Response(null, { status: 200 });
}
