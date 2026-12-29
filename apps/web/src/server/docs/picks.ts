import "server-only";
import type { ReadScope } from "@spector/core";
import { aroundBlanks, aroundFigures, CHECKED_RECORDS, WRITE_PICKS_MAX, type DocBlank, type DocPassage } from "@spector/core/docs";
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

type Filed = { id: string; client: { id: string }; matter: { id: string } | null };
type Member = NonNullable<Awaited<ReturnType<typeof currentMember>>>;
const scopeOf = (doc: Filed): ReadScope => (doc.matter ? { matterId: doc.matter.id } : { clientId: doc.client.id });

/**
 * The records a document's own amounts, dates and names are checked against: those of its client and matter alone. A
 * name in the document looks nobody up: the other side may be another client of the firm's.
 */
export const recordsToCheck = (doc: Filed, member: Member, passages: readonly DocPassage[]) => recordsBearingOn(doc, member, aroundFigures(passages));
/** The records a document's blanks are filled from: the same ones, for the same reason. */
export const recordsToFill = (doc: Filed, member: Member, blanks: readonly DocBlank[]) => recordsBearingOn(doc, member, aroundBlanks(blanks));

async function recordsBearingOn(doc: Filed, member: Member, bearOn: string): Promise<FirmRecords | undefined> {
  const db = await firmDbFromEnv(process.env);
  if (!db) return undefined;
  return firmRecords(db, member, { scopes: [scopeOf(doc)], words: "", bearOn, kinds: CHECKED_RECORDS, except: doc.id });
}

/**
 * The firm's records for a request made in a document (server/ai/records.ts), read as the person asking: on its own
 * client and matter, on those the words name, and on what was brought in. Undefined without a database.
 */
export async function recordsFor(
  doc: Filed,
  member: Member,
  { words, earlier, picks }: { words: string; earlier?: string[]; picks: Picks },
): Promise<FirmRecords | undefined> {
  const db = await firmDbFromEnv(process.env);
  if (!db) return undefined;
  return firmRecords(db, member, {
    scopes: [scopeOf(doc)],
    picks: picks.filter((p) => p.kind !== "document").map((p): ReadScope => (p.kind === "client" ? { clientId: p.id } : { matterId: p.id })),
    documents: picks.flatMap((p) => (p.kind === "document" ? [p.id] : [])),
    words,
    ...(earlier ? { earlier } : {}),
    except: doc.id,
  });
}
