import "server-only";
import { firmDbFromEnv } from "@/lib/db";
import { messageFileStore } from "@/lib/message-file-storage";
import { rows } from "@/server/sql";
import { recordsReady } from "./rows";

/*
 * What Messages needs done now and then, by the server and for every firm: deleting what's past a firm's limit (hosted,
 * pg_cron does it too), and taking the files of messages that are gone out of storage, which only the app can reach.
 */

const EVERY_MS = 10 * 60_000;
const FILES_AT_ONCE = 100;
let last = 0;

/** Every open Messages page asks for this; it's done once in ten minutes, and nobody waits for it. */
export function upkeep(): void {
  if (Date.now() - last < EVERY_MS) return;
  last = Date.now();
  void tidy().catch((error) => console.error("[spector] Messages' upkeep didn't finish", error));
}

export async function tidy(): Promise<void> {
  const db = await firmDbFromEnv();
  if (!db || !(await db.asServer(recordsReady))) return;
  await db.asServer((q) => q.query("select public.message_sweep()"));
  const store = messageFileStore();
  if (!store) return;
  let more = true;
  while (more) {
    // A file and its place in this list go together: if storage fails, both are still there for the next time.
    more = await db.asServer(async (q) => {
      const gone = (await rows<{ path: string }>(q, `select r.storage_path as path from public.message_file_removals r order by r.queued_at limit ${FILES_AT_ONCE} for update skip locked`)).map((r) => r.path);
      if (gone.length) {
        await store.remove(gone);
        await q.query("delete from public.message_file_removals r where r.storage_path = any($1::text[])", [gone]);
      }
      return gone.length === FILES_AT_ONCE;
    });
  }
}
