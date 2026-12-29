import "server-only";
import type { ReadScope } from "@spector/core";
import { aroundBlanks, type DocBlank } from "@spector/core/docs";
import { firmDbFromEnv } from "@/lib/db";
import type { currentMember } from "@/lib/member";
import { firmRecords, type FirmRecords } from "@/server/ai/records";
import type { Picks } from "@/server/docs/picks";
import type { AgreementDetail } from "./queries";

/**
 * The firm's records an agreement may be written from (server/ai/records.ts), read as the person asking. Its client reads
 * the agreement, so it's their own records and no one else's, and none of the firm's notes, meetings, offers or drafts:
 * what may not go in is never read. Undefined without a database.
 */
export async function recordsToWriteFrom(
  agreement: Pick<AgreementDetail, "id" | "client_id" | "matter_id">,
  member: NonNullable<Awaited<ReturnType<typeof currentMember>>>,
  { words, picks }: { words: string; picks: Picks },
): Promise<FirmRecords | undefined> {
  const db = await firmDbFromEnv(process.env);
  if (!db) return undefined;
  return firmRecords(db, member, {
    clientReads: agreement.client_id,
    scopes: [agreement.matter_id ? { matterId: agreement.matter_id } : { clientId: agreement.client_id }],
    picks: picks.filter((p) => p.kind !== "document").map((p): ReadScope => (p.kind === "client" ? { clientId: p.id } : { matterId: p.id })),
    documents: picks.flatMap((p) => (p.kind === "document" ? [p.id] : [])),
    words,
    except: agreement.id,
  });
}

/** Those a draft's blanks are filled from: what's so now, of its own client's and matter's, and only what they may be told. */
export async function recordsToFillFrom(agreement: Pick<AgreementDetail, "id" | "client_id" | "matter_id">, member: NonNullable<Awaited<ReturnType<typeof currentMember>>>, blanks: readonly DocBlank[]): Promise<FirmRecords | undefined> {
  const db = await firmDbFromEnv(process.env);
  if (!db) return undefined;
  return firmRecords(db, member, {
    clientReads: agreement.client_id,
    scopes: [agreement.matter_id ? { matterId: agreement.matter_id } : { clientId: agreement.client_id }],
    words: "",
    bearOn: aroundBlanks(blanks),
    except: agreement.id,
  });
}
