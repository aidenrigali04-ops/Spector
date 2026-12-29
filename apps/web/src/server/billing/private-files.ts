import "server-only";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { localDataDir, localDbOn } from "@/lib/local-db";
import { supabaseAdmin } from "@/lib/supabase-auth";

/*
 * Files Invoicing keeps in a private bucket (expense receipts, what goes to a bank with a dispute): local mode keeps them
 * under the data folder, hosted in the bucket. The server reads and writes them after the database has checked who asks.
 */

type Env = Record<string, string | undefined>;
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

export interface PrivateFiles {
  store(path: string, bytes: Buffer, type: string, env?: Env): Promise<void>;
  /** Takes back a file stored for a save the database then refused. Best effort: a leftover file is harmless. */
  remove(path: string, env?: Env): Promise<void>;
  read(path: string, env?: Env): Promise<Buffer | null>;
}

/** The files in one bucket, at <firm>/<record>/<digits, and dashes>.<one of `extensions`>. Any other path is refused. */
export function privateFiles(bucket: string, extensions: readonly string[]): PrivateFiles {
  const PATH = new RegExp(`^${UUID}/${UUID}/[\\d-]+\\.(${extensions.join("|")})$`);
  return {
    async store(path, bytes, type, env = process.env) {
      if (!PATH.test(path)) throw new Error(`Not a path in ${bucket}.`);
      if (localDbOn(env)) {
        const file = join(localDataDir(env), bucket, path);
        await mkdir(dirname(file), { recursive: true });
        await writeFile(file, bytes);
        return;
      }
      const admin = supabaseAdmin(env);
      if (!admin) throw new Error(`No storage for ${bucket}.`);
      const { error } = await admin.storage.from(bucket).upload(path, bytes, { contentType: type, upsert: true });
      if (error) throw new Error(`Couldn't store a file in ${bucket}.`, { cause: error });
    },
    async remove(path, env = process.env) {
      if (!PATH.test(path)) return;
      if (localDbOn(env)) {
        await rm(join(localDataDir(env), bucket, path), { force: true });
        return;
      }
      await supabaseAdmin(env)?.storage.from(bucket).remove([path]);
    },
    async read(path, env = process.env) {
      if (!PATH.test(path)) return null;
      if (localDbOn(env)) {
        try {
          return await readFile(join(localDataDir(env), bucket, path));
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
          throw err;
        }
      }
      const { data, error } = (await supabaseAdmin(env)?.storage.from(bucket).download(path)) ?? { data: null, error: null };
      return data && !error ? Buffer.from(await data.arrayBuffer()) : null;
    },
  };
}
