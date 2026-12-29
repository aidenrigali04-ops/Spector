import "server-only";
import { after } from "next/server";
import { chatFileStore, removeFilesFromBeforeADecline } from "@/lib/chat-server";
import { firmDbFromEnv } from "@/lib/db";
import { errorSummary } from "@/lib/error-summary";

const failed = (err: unknown) => console.error("Taking out the files kept from before a client's choice failed", errorSummary(err));

/**
 * Once a client's AI use is saved as Declined, the files kept with the firm's chats from before then are taken out. It runs
 * after the answer, so saving never waits for it, and does the same however often it runs. When it can't be scheduled,
 * what it follows still stands.
 */
export function takeOutFilesAfterADecline(firmId: string): void {
  try {
    after(async () => {
      try {
        const db = await firmDbFromEnv(process.env);
        if (db) await removeFilesFromBeforeADecline(db, firmId, chatFileStore(process.env));
      } catch (err) {
        failed(err);
      }
    });
  } catch (err) {
    failed(err);
  }
}
