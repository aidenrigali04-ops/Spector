import "server-only";
import { latestAgreementChat } from "@spector/db";
import { unstable_rethrow } from "next/navigation";
import { chatOn } from "@/lib/chat-server";
import type { StoredMessage } from "@/lib/chat-turns";
import { firmDbFromEnv } from "@/lib/db";
import type { PagesNow } from "@/lib/defense-report";
import { errorSummary } from "@/lib/error-summary";
import { currentMember } from "@/lib/member";
import { pagesNow } from "@/lib/record-readings-server";

/** The reader's own chat beside an agreement, as the agreement's panel opens with it. */
export interface AgreementChat {
  id: string;
  messages: StoredMessage[];
  /** The record pages its answers quote from, as they read now. */
  pages?: PagesNow;
}

/**
 * Their latest chat on the agreement, or null: none yet, the firm's chat is off, or it can't be read just now. It never
 * fails, so it never stops the agreement opening.
 */
export async function agreementChat(agreementId: string): Promise<AgreementChat | null> {
  if (!chatOn(process.env)) return null;
  try {
    const [member, db] = await Promise.all([currentMember(), firmDbFromEnv(process.env)]);
    if (!member || !db) return null;
    const chat = await latestAgreementChat(db, member, agreementId);
    if (!chat) return null;
    const pages = await pagesNow(db, member, chat.messages.filter((m) => m.role === "assistant").map((m) => m.content));
    return {
      id: chat.id,
      messages: chat.messages.map((m) => (m.role === "user" ? { id: m.id, role: m.role, content: m.content } : { id: m.id, role: m.role, content: m.content })),
      ...(pages === undefined ? {} : { pages }),
    };
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Could not read an agreement's chat", errorSummary(err));
    return null;
  }
}
