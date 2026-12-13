import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { localDataDir, localDbOn } from "./local-db";
import { siteUrl } from "./env";
import { supabaseAdmin } from "./supabase-auth";

type Env = Record<string, string | undefined>;

/**
 * Where a matter's records and their page images are kept. The database picks every path
 * (`<workspace>/<matter>/<file>.pdf`, its pages at `<workspace>/<matter>/<file>/p<n>.png`); nothing here
 * takes a path from a browser without checking it against that shape. Bytes never pass through a server
 * action: the browser and the verify service PUT them to short-lived signed URLs.
 *
 * Hosted: the private Supabase Storage bucket `evidence`. On this computer (the local database): files under
 * `<SPECTOR_DATA_DIR>/evidence`, served by /api/records/storage with an HMAC-signed link.
 */
export interface EvidenceStore {
  /**
   * A URL to PUT the bytes of `path` to. An original is written once (a second PUT is refused), so it can't be
   * replaced after its hash was checked; a page image may be written again, for a retried batch.
   */
  signUpload(path: string): Promise<string>;
  /** A URL to read `path`, valid for `seconds`. */
  signRead(path: string, seconds: number): Promise<string>;
  /** The bytes of `path`, base64. */
  readBase64(path: string): Promise<string>;
  /** Deletes these paths; a missing one is not an error. */
  remove(paths: string[]): Promise<void>;
}

export const EVIDENCE_BUCKET = "evidence";
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const STORED_PATH = new RegExp(`^${UUID}/${UUID}/${UUID}(?:\\.pdf|/p[1-9][0-9]{0,3}\\.png)$`);

/** True for a path the database could have picked: a record or one of its page images. */
export function isEvidencePath(path: string): boolean {
  return STORED_PATH.test(path);
}

function checked(path: string): string {
  if (!isEvidencePath(path)) throw new Error("Not a record path.");
  return path;
}

/** The store for this deployment, or null when none is set up (hosted without the Supabase secret key). */
export function evidenceStore(env: Env = process.env): EvidenceStore | null {
  if (localDbOn(env)) return localStore(env);
  const admin = supabaseAdmin(env);
  if (!admin) return null;
  const bucket = () => admin.storage.from(EVIDENCE_BUCKET);
  return {
    async signUpload(path) {
      const { data, error } = await bucket().createSignedUploadUrl(checked(path), { upsert: path.endsWith(".png") });
      if (error || !data) throw new Error("Couldn't sign a record upload.", { cause: error });
      return data.signedUrl;
    },
    async signRead(path, seconds) {
      const { data, error } = await bucket().createSignedUrl(checked(path), seconds);
      if (error || !data) throw new Error("Couldn't sign a record read.", { cause: error });
      return data.signedUrl;
    },
    async readBase64(path) {
      const { data, error } = await bucket().download(checked(path));
      if (error || !data) throw new Error("Couldn't read a stored record file.", { cause: error });
      return Buffer.from(await data.arrayBuffer()).toString("base64");
    },
    async remove(paths) {
      if (paths.length === 0) return;
      const { error } = await bucket().remove(paths.map(checked));
      if (error) throw new Error("Couldn't remove stored record files.", { cause: error });
    },
  };
}

// ───────────────────────────── this computer ─────────────────────────────

export type LocalOp = "get" | "put";

const UPLOAD_SECONDS = 600;

function localRoot(env: Env): string {
  return join(localDataDir(env), "evidence");
}

let localKey: Promise<Buffer> | undefined;

/** A signing key kept beside the files, made on first use, so links survive a restart of the dev server. */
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

const signature = (key: Buffer, op: LocalOp, path: string, expires: number) =>
  createHmac("sha256", key).update(`${op}\n${path}\n${expires}`).digest("hex");

async function localLink(env: Env, op: LocalOp, path: string, seconds: number): Promise<string> {
  const expires = Math.floor(Date.now() / 1000) + seconds;
  const sig = signature(await signingKey(env), op, checked(path), expires);
  const base = siteUrl(env) ?? `http://localhost:${env.PORT?.trim() || "3000"}`;
  return `${base}/api/records/storage/${path}?op=${op}&expires=${expires}&sig=${sig}`;
}

/** True when a local link's signature is good for `op` on `path` and it hasn't expired. */
export async function localLinkValid(
  env: Env,
  op: LocalOp,
  path: string,
  expires: string | null,
  sig: string | null,
): Promise<boolean> {
  if (!isEvidencePath(path) || !expires || !sig || !/^\d{1,12}$/.test(expires) || !/^[0-9a-f]{64}$/.test(sig)) return false;
  if (Number(expires) < Math.floor(Date.now() / 1000)) return false;
  const want = Buffer.from(signature(await signingKey(env), op, path, Number(expires)), "hex");
  return timingSafeEqual(want, Buffer.from(sig, "hex"));
}

/** The file a local path is kept in. `path` must already be checked. */
export function localFile(env: Env, path: string): string {
  return join(localRoot(env), checked(path));
}

function localStore(env: Env): EvidenceStore {
  return {
    signUpload: (path) => localLink(env, "put", path, UPLOAD_SECONDS),
    signRead: (path, seconds) => localLink(env, "get", path, seconds),
    readBase64: async (path) => (await readFile(localFile(env, path))).toString("base64"),
    async remove(paths) {
      await Promise.all(paths.map((p) => rm(localFile(env, p), { force: true })));
    },
  };
}
