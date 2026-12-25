import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { localDataDir, localDbOn } from "./local-db";
import { supabaseAdmin } from "./supabase-auth";

type Env = Record<string, string | undefined>;

/**
 * Where Messages' attachments are kept. The database picks every path (`<workspace>/<channel>/<file>`); nothing
 * here takes a path from a browser without checking its shape, and the server signs an upload or a read only after
 * reading the file's row as the viewer (row-level security through private.can_read_channel).
 *
 * Hosted: the private Supabase Storage bucket `message-files`. On this computer: files under
 * `<SPECTOR_DATA_DIR>/message-files`, served by /api/messages/files/storage with an HMAC-signed link.
 */
export interface MessageFileStore {
  signUpload(path: string): Promise<string>;
  signRead(path: string, seconds: number, file: { name: string; mime: string; inline: boolean }): Promise<string>;
  /** What was uploaded to a path: its size and type, each null when the store doesn't say. Null when nothing was. */
  arrived(path: string): Promise<{ size: number | null; mime: string | null } | null>;
  /** The whole file, for the server itself. It throws when the file isn't there. */
  read(path: string): Promise<Uint8Array>;
  remove(paths: string[]): Promise<void>;
}

/** A database transaction waits for a removal, so it can't take long. */
const REMOVE_WITHIN_MS = 5_000;

export const MESSAGE_FILES_BUCKET = "message-files";
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const STORED_PATH = new RegExp(`^${UUID}/${UUID}/${UUID}$`);

export function isMessageFilePath(path: string): boolean {
  return STORED_PATH.test(path);
}

function checked(path: string): string {
  if (!isMessageFilePath(path)) throw new Error("Not a message file path.");
  return path;
}

export function messageFileStore(env: Env = process.env): MessageFileStore | null {
  if (localDbOn(env)) return localStore(env);
  const admin = supabaseAdmin(env);
  if (!admin) return null;
  const bucket = () => admin.storage.from(MESSAGE_FILES_BUCKET);
  return {
    async signUpload(path) {
      const { data, error } = await bucket().createSignedUploadUrl(checked(path));
      if (error || !data) throw new Error("Couldn't sign a file upload.", { cause: error });
      return data.signedUrl;
    },
    async signRead(path, seconds, file) {
      const { data, error } = await bucket().createSignedUrl(checked(path), seconds);
      if (error || !data) throw new Error("Couldn't sign a file read.", { cause: error });
      const url = new URL(data.signedUrl);
      // Added here: the library encodes a name twice, and "Motion (final).docx" would save as "Motion %28final%29.docx".
      if (!file.inline) url.searchParams.set("download", file.name);
      return url.toString();
    },
    async arrived(path) {
      const { data } = await bucket().info(checked(path));
      return data ? { size: data.size ?? null, mime: data.contentType?.split(";")[0]!.trim().toLowerCase() || null } : null;
    },
    async read(path) {
      const { data, error } = await bucket().download(checked(path));
      if (error || !data) throw new Error("Couldn't read a file.", { cause: error });
      return new Uint8Array(await data.arrayBuffer());
    },
    async remove(paths) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const late = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error("Removing files took too long.")), REMOVE_WITHIN_MS)));
      try {
        const { error } = await Promise.race([bucket().remove(paths.map(checked)), late]);
        if (error) throw new Error("Couldn't remove files.", { cause: error });
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

/** A download's name in its header (RFC 5987). `encodeURIComponent` leaves '()* as they are, and a browser then drops the whole name. */
export const nameInHeader = (name: string) => `filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`;

// ───────────────────────────── this computer ─────────────────────────────

export type LocalOp = "get" | "put";

function localRoot(env: Env): string {
  return join(localDataDir(env), "message-files");
}

let localKey: Promise<Buffer> | undefined;

function signingKey(env: Env): Promise<Buffer> {
  return (localKey ??= (async () => {
    const file = join(localRoot(env), ".signing-key");
    try {
      return Buffer.from((await readFile(file, "utf8")).trim(), "hex");
    } catch {
      const key = randomBytes(32);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, key.toString("hex"), { mode: 0o600 });
      return key;
    }
  })());
}

const signature = (key: Buffer, op: LocalOp, path: string, expires: number, extra: string) =>
  createHmac("sha256", key).update(`${op}\n${path}\n${expires}\n${extra}`).digest("hex");

async function localLink(env: Env, op: LocalOp, path: string, seconds: number, extra: Record<string, string> = {}): Promise<string> {
  const expires = Math.floor(Date.now() / 1000) + seconds;
  const params = new URLSearchParams(extra);
  params.sort();
  const sig = signature(await signingKey(env), op, checked(path), expires, params.toString());
  params.set("op", op);
  params.set("expires", String(expires));
  params.set("sig", sig);
  return `/api/messages/files/storage/${path}?${params.toString()}`;
}

/** True when a local link is signed for `op` on `path` with these extra parameters and hasn't expired. */
export async function localLinkValid(env: Env, op: LocalOp, path: string, url: URL): Promise<boolean> {
  const expires = url.searchParams.get("expires");
  const sig = url.searchParams.get("sig");
  if (!isMessageFilePath(path) || !expires || !sig || !/^\d{1,12}$/.test(expires) || !/^[0-9a-f]{64}$/.test(sig)) return false;
  if (Number(expires) < Math.floor(Date.now() / 1000)) return false;
  const extra = new URLSearchParams(url.searchParams);
  for (const k of ["op", "expires", "sig"]) extra.delete(k);
  extra.sort();
  const want = Buffer.from(signature(await signingKey(env), op, path, Number(expires), extra.toString()), "hex");
  return timingSafeEqual(want, Buffer.from(sig, "hex"));
}

export function localFile(env: Env, path: string): string {
  return join(localRoot(env), checked(path));
}

function localStore(env: Env): MessageFileStore {
  return {
    signUpload: (path) => localLink(env, "put", path, 600),
    signRead: (path, seconds, file) => localLink(env, "get", path, seconds, { name: file.name, type: file.mime, inline: file.inline ? "1" : "0" }),
    arrived: (path) => stat(localFile(env, path)).then(({ size }) => ({ size, mime: null }), () => null),
    read: (path) => readFile(localFile(env, path)),
    remove: async (paths) => void (await Promise.all(paths.map((p) => rm(localFile(env, p), { force: true })))),
  };
}
