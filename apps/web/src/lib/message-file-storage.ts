import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { siteUrl } from "./env";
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
}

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
      const { data, error } = await bucket().createSignedUrl(checked(path), seconds, file.inline ? undefined : { download: file.name });
      if (error || !data) throw new Error("Couldn't sign a file read.", { cause: error });
      return data.signedUrl;
    },
  };
}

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
  const base = siteUrl(env) ?? `http://localhost:${env.PORT?.trim() || "3000"}`;
  params.set("op", op);
  params.set("expires", String(expires));
  params.set("sig", sig);
  return `${base}/api/messages/files/storage/${path}?${params.toString()}`;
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
  };
}
