import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { MAX_IMAGE_BYTES } from "@spector/core/docs";
import { localDbOn } from "@/lib/local-db";
import {
  imageTypeOfPath,
  localImageFile,
  localImageLinkValid,
  type LocalOp,
} from "@/server/docs/image-store";

/**
 * Documents' images on this computer (see server/docs/image-store.ts): GET reads and PUT writes one, each only
 * with a signed, unexpired link for that path and operation. Not found on a deployed server, where images are
 * kept in Supabase Storage.
 */

async function authorized(
  request: Request,
  params: Promise<{ path: string[] }>,
  op: LocalOp,
): Promise<string | null> {
  const env = process.env;
  if (!localDbOn(env)) return null;
  const path = (await params).path.join("/");
  const url = new URL(request.url);
  if (url.searchParams.get("op") !== op) return null;
  return (await localImageLinkValid(env, op, path, url.searchParams.get("expires"), url.searchParams.get("sig")))
    ? path
    : null;
}

const notFound = () => new Response("Not found", { status: 404 });

export async function GET(request: Request, ctx: RouteContext<"/api/docs/images/storage/[...path]">) {
  const path = await authorized(request, ctx.params, "get");
  if (!path) return notFound();
  try {
    const bytes = await readFile(localImageFile(process.env, path));
    return new Response(new Uint8Array(bytes), {
      headers: {
        "content-type": imageTypeOfPath(path),
        "x-content-type-options": "nosniff",
        "cache-control": "private, max-age=300",
      },
    });
  } catch {
    return notFound();
  }
}

export async function PUT(request: Request, ctx: RouteContext<"/api/docs/images/storage/[...path]">) {
  const path = await authorized(request, ctx.params, "put");
  if (!path) return notFound();
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_IMAGE_BYTES)
    return new Response("Bad size", { status: 413 });
  const file = localImageFile(process.env, path);
  // Written once, as in hosted storage: checked bytes can't be replaced.
  if (await access(file).then(() => true, () => false)) return new Response("Already exists", { status: 409 });
  await mkdir(dirname(file), { recursive: true });
  try {
    await writeFile(file, bytes, { flag: "wx" });
  } catch {
    return new Response("Already exists", { status: 409 });
  }
  return new Response(null, { status: 200 });
}
