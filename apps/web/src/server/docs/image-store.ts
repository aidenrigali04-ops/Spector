import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { access, copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { localDataDir, localDbOn } from "@/lib/local-db";
import { supabaseAdmin } from "@/lib/supabase-auth";

type Env = Record<string, string | undefined>;

/**
 * Where documents' images are kept (supabase/migrations/20261224004240_document_images.sql). The database picks
 * every path (`<workspace>/<document>/<image>.<png|jpg|gif|webp>`); nothing here takes a path from a browser
 * without checking it against that shape. The bytes never pass through a server action: the browser PUTs them to
 * a short-lived signed URL, and the page reads them from one, after /api/docs/images/<id> checked the wall.
 *
 * Hosted: the private Supabase Storage bucket `document-images`. On this computer (the local database): files
 * under `<SPECTOR_DATA_DIR>/document-images`, served by /api/docs/images/storage with an HMAC-signed link.
 */
export interface ImageStore {
  /** A URL to PUT the bytes of `path` to, once: a second PUT is refused, so checked bytes can't be replaced. */
  signUpload(path: string): Promise<string>;
  /** A URL to read `path`, valid for `seconds`. */
  signRead(path: string, seconds: number): Promise<string>;
  /** The bytes of `path`, or null when nothing is there. */
  read(path: string): Promise<Uint8Array | null>;
  /** Copies the file at `from` to `to`. */
  copy(from: string, to: string): Promise<void>;
  /** Deletes these paths; a missing one is not an error. */
  remove(paths: string[]): Promise<void>;
}

export const IMAGE_BUCKET = "document-images";
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const STORED_PATH = new RegExp(`^${UUID}/${UUID}/${UUID}\\.(?:png|jpg|gif|webp)$`);

/** True for a path the database could have picked for an image. */
export function isImagePath(path: string): boolean {
  return STORED_PATH.test(path);
}

/** The content type a stored image's path says it is. `path` must already be checked. */
export function imageTypeOfPath(path: string): string {
  const ext = path.slice(path.lastIndexOf(".") + 1);
  return ext === "jpg" ? "image/jpeg" : `image/${ext}`;
}

function checked(path: string): string {
  if (!isImagePath(path)) throw new Error("Not an image path.");
  return path;
}

/** The store for this deployment, or null when none is set up (hosted without the Supabase secret key). */
export function imageStore(env: Env = process.env): ImageStore | null {
  if (localDbOn(env)) return localStore(env);
  const admin = supabaseAdmin(env);
  if (!admin) return null;
  const bucket = () => admin.storage.from(IMAGE_BUCKET);
  return {
    async signUpload(path) {
      const { data, error } = await bucket().createSignedUploadUrl(checked(path));
      if (error || !data) throw new Error("Couldn't sign an image upload.", { cause: error });
      return data.signedUrl;
    },
    async signRead(path, seconds) {
      const { data, error } = await bucket().createSignedUrl(checked(path), seconds);
      if (error || !data) throw new Error("Couldn't sign an image read.", { cause: error });
      return data.signedUrl;
    },
    async read(path) {
      const { data, error } = await bucket().download(checked(path));
      if (error || !data) return null;
      return new Uint8Array(await data.arrayBuffer());
    },
    async copy(from, to) {
      const { error } = await bucket().copy(checked(from), checked(to));
      if (error) throw new Error("Couldn't copy an image.", { cause: error });
    },
    async remove(paths) {
      if (paths.length === 0) return;
      const { error } = await bucket().remove(paths.map(checked));
      if (error) throw new Error("Couldn't remove images.", { cause: error });
    },
  };
}

// ───────────────────────────── this computer ─────────────────────────────

export type LocalOp = "get" | "put";

const UPLOAD_SECONDS = 600;

function localRoot(env: Env): string {
  return join(localDataDir(env), "document-images");
}

const keys = new Map<string, Promise<Buffer>>();

/** A signing key kept beside the files, made on first use, so links survive a restart of the dev server. */
function signingKey(env: Env): Promise<Buffer> {
  const root = localRoot(env);
  let key = keys.get(root);
  if (!key) {
    key = (async () => {
      const file = join(root, ".signing-key");
      try {
        return Buffer.from((await readFile(file, "utf8")).trim(), "hex");
      } catch {
        const made = randomBytes(32);
        await mkdir(dirname(file), { recursive: true });
        await writeFile(file, made.toString("hex"), { mode: 0o600 });
        return made;
      }
    })();
    keys.set(root, key);
  }
  return key;
}

const signature = (key: Buffer, op: LocalOp, path: string, expires: number) =>
  createHmac("sha256", key).update(`image\n${op}\n${path}\n${expires}`).digest("hex");

async function localLink(env: Env, op: LocalOp, path: string, seconds: number): Promise<string> {
  const expires = Math.floor(Date.now() / 1000) + seconds;
  const sig = signature(await signingKey(env), op, checked(path), expires);
  // On the page's own origin: only the page uses these, an upload by its fetch and a read by an image it shows.
  return `/api/docs/images/storage/${path}?op=${op}&expires=${expires}&sig=${sig}`;
}

/** True when a local link's signature is good for `op` on `path` and it hasn't expired. */
export async function localImageLinkValid(
  env: Env,
  op: LocalOp,
  path: string,
  expires: string | null,
  sig: string | null,
): Promise<boolean> {
  if (!isImagePath(path) || !expires || !sig || !/^\d{1,12}$/.test(expires) || !/^[0-9a-f]{64}$/.test(sig))
    return false;
  if (Number(expires) < Math.floor(Date.now() / 1000)) return false;
  const want = Buffer.from(signature(await signingKey(env), op, path, Number(expires)), "hex");
  return timingSafeEqual(want, Buffer.from(sig, "hex"));
}

/** The file a local path is kept in. */
export function localImageFile(env: Env, path: string): string {
  return join(localRoot(env), checked(path));
}

const exists = (file: string) =>
  access(file).then(
    () => true,
    () => false,
  );

function localStore(env: Env): ImageStore {
  return {
    signUpload: (path) => localLink(env, "put", path, UPLOAD_SECONDS),
    signRead: (path, seconds) => localLink(env, "get", path, seconds),
    async read(path) {
      try {
        return new Uint8Array(await readFile(localImageFile(env, path)));
      } catch {
        return null;
      }
    },
    async copy(from, to) {
      const target = localImageFile(env, to);
      if (await exists(target)) throw new Error("Couldn't copy an image: one is already there.");
      await mkdir(dirname(target), { recursive: true });
      await copyFile(localImageFile(env, from), target);
    },
    async remove(paths) {
      await Promise.all(paths.map((p) => rm(localImageFile(env, p), { force: true })));
    },
  };
}
