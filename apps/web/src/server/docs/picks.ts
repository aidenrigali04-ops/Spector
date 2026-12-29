import "server-only";
import type { ReadScope } from "@spector/core";
import { WRITE_PICKS_MAX } from "@spector/core/docs";
import { z } from "zod";
import { firmDbFromEnv } from "@/lib/db";
import type { currentMember } from "@/lib/member";
import { firmRecords, type FirmRecords } from "@/server/ai/records";

/** Clients, matters and documents someone brought into a request with @, as the browser sends them. */
export const Picks = z
  .array(z.object({ kind: z.enum(["client", "matter", "document"]), id: z.uuid() }).strict())
  .max(WRITE_PICKS_MAX)
  .default([]);
export type Picks = z.infer<typeof Picks>;

/**
 * The firm's records for a request made in a document (server/ai/records.ts), read as the person asking: on its own
 * client and matter, on those the words name, and on what was brought in. Undefined without a database.
 */
export async function recordsFor(
  doc: { id: string; client: { id: string }; matter: { id: string } | null },
  member: NonNullable<Awaited<ReturnType<typeof currentMember>>>,
  { words, earlier, picks }: { words: string; earlier?: string[]; picks: Picks },
): Promise<FirmRecords | undefined> {
  const db = await firmDbFromEnv(process.env);
  if (!db) return undefined;
  return firmRecords(db, member, {
    scopes: [doc.matter ? { matterId: doc.matter.id } : { clientId: doc.client.id }],
    picks: picks.filter((p) => p.kind !== "document").map((p): ReadScope => (p.kind === "client" ? { clientId: p.id } : { matterId: p.id })),
    documents: picks.flatMap((p) => (p.kind === "document" ? [p.id] : [])),
    words,
    ...(earlier ? { earlier } : {}),
    except: doc.id,
  });
}
