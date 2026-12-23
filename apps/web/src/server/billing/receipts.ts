import "server-only";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { localDataDir, localDbOn } from "@/lib/local-db";
import { supabaseAdmin } from "@/lib/supabase-auth";

/*
 * Expense receipts (M5, Slice 2a): local mode keeps them under the data folder, hosted in the private "receipts"
 * bucket. The server reads and writes them after the database has checked who asks.
 */

type Env = Record<string, string | undefined>;
const BUCKET = "receipts";
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const PATH = new RegExp(`^${UUID}/${UUID}/\\d+\\.(pdf|png|jpg|heic|webp)$`);

const EXT: Record<string, string> = { "application/pdf": "pdf", "image/png": "png", "image/jpeg": "jpg", "image/heic": "heic", "image/webp": "webp" };
export const RECEIPT_TYPES: Record<string, string> = { pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", heic: "image/heic", webp: "image/webp" };

/** Where a new receipt for an expense goes: a fresh name each upload, so a replaced receipt never overwrites. */
export function receiptPath(firmId: string, expenseId: string, _name: string, type: string): string {
  return `${firmId}/${expenseId}/${Date.now()}.${EXT[type] ?? "pdf"}`;
}

export async function storeReceipt(path: string, bytes: Buffer, type: string, env: Env = process.env): Promise<void> {
  if (!PATH.test(path)) throw new Error("Not a receipt's path.");
  if (localDbOn(env)) {
    const file = join(localDataDir(env), BUCKET, path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, bytes);
    return;
  }
  const admin = supabaseAdmin(env);
  if (!admin) throw new Error("No storage for receipts.");
  const { error } = await admin.storage.from(BUCKET).upload(path, bytes, { contentType: type, upsert: true });
  if (error) throw new Error("Couldn't store a receipt.", { cause: error });
}

/** Takes back a receipt stored for a save the database then refused. Best effort: a leftover file is harmless. */
export async function removeReceipt(path: string, env: Env = process.env): Promise<void> {
  if (!PATH.test(path)) return;
  if (localDbOn(env)) {
    await rm(join(localDataDir(env), BUCKET, path), { force: true });
    return;
  }
  await supabaseAdmin(env)?.storage.from(BUCKET).remove([path]);
}

export async function readReceipt(path: string, env: Env = process.env): Promise<Buffer | null> {
  if (!PATH.test(path)) return null;
  if (localDbOn(env)) {
    try {
      return await readFile(join(localDataDir(env), BUCKET, path));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw err;
    }
  }
  const admin = supabaseAdmin(env);
  if (!admin) return null;
  const { data, error } = await admin.storage.from(BUCKET).download(path);
  if (error) return null;
  return data ? Buffer.from(await data.arrayBuffer()) : null;
}
