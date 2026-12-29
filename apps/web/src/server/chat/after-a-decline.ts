import "server-only";
import { after } from "next/server";
import { chatFileStore, removeFilesFromBeforeADecline } from "@/lib/chat-server";
import { firmDbFromEnv } from "@/lib/db";
import { errorSummary } from "@/lib/error-summary";

/**
 * Once a client's AI use is saved as Declined, the files kept with the firm's chats from before then are taken out. It runs
 * after the answer, so saving never waits for it, and does the same however often it runs.
 */
export function takeOutFilesAfterADecline(firmId: string): void {
  after(async () => {
    try {
      const db = await firmDbFromEnv(process.env);
      if (db) await removeFilesFromBeforeADecline(db, firmId, chatFileStore(process.env));
    } catch (err) {
      console.error("Taking out the files kept from before a client's choice failed", errorSummary(err));
    }
  });
}
