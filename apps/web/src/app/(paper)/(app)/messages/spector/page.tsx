import { listChats } from "@spector/db";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { NewSpectorChat, SpectorBar } from "@/components/messages/spector-chat";
import { MemberProvider } from "@/components/shell/member";
import { chatOn } from "@/lib/chat-server";
import { navFeatures } from "@/lib/checks-server";
import { firmDbFromEnv } from "@/lib/db";
import { errorSummary } from "@/lib/error-summary";
import { currentMember } from "@/lib/member";
import { HOME_PATH } from "@/lib/site-routing";
import { getViewer } from "@/server/viewer";

export const metadata: Metadata = { title: "Spector" };

/** A new chat with Spector, and the last few to go back to, with Messages around them. */
export default function SpectorPage() {
  return (
    <Suspense fallback={<SpectorBar>{null}</SpectorBar>}>
      <NewChat />
    </Suspense>
  );
}

async function NewChat() {
  await connection();
  const env = process.env;
  // Without chat, Spector is what it is elsewhere: Home.
  if (!chatOn(env)) redirect(HOME_PATH);
  const [viewer, member, db] = await Promise.all([getViewer(), currentMember(), firmDbFromEnv(env)]);
  if (!member || !db) redirect(HOME_PATH);
  // A new chat doesn't wait on the old ones being readable.
  const chats = await listChats(db, member, { limit: 5 }).catch((err: unknown) => {
    console.error("[spector] Could not read the recent chats", errorSummary(err));
    return [];
  });
  return (
    <MemberProvider member={{ name: member.name, role: member.role, firmName: member.firmName }}>
      <NewSpectorChat
        nav={navFeatures(env)}
        past={chats.map((c) => ({ id: c.id, title: c.title, about: c.matterName ?? c.clientName, at: c.updatedAt }))}
        timeZone={viewer.firm.timezone}
        now={new Date().toISOString()}
      />
    </MemberProvider>
  );
}
