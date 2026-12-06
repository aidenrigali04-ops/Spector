import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { buildChatContext, getConversation, isUuid } from "@spector/db";
import { ChatThread } from "@/components/chat/chat-thread";
import { SIDEBAR_BOOT_SCRIPT } from "@/components/shell/layout-constants";
import { MemberProvider } from "@/components/shell/member-block";
import { chatOn } from "@/lib/chat-server";
import { navFeatures } from "@/lib/checks-server";
import { localDbFromEnv } from "@/lib/local-db";
import { requireMember } from "@/lib/member";

export const metadata: Metadata = { title: "Chat" };

/** One chat at its own address: its stored questions and answers, and the composer to ask the next one. */
export default function ChatPage({ params }: PageProps<"/chats/[id]">) {
  return (
    <>
      {/* Applies a collapsed sidebar before the first paint, so it never draws open and then shuts. */}
      <script dangerouslySetInnerHTML={{ __html: SIDEBAR_BOOT_SCRIPT }} />
      <Suspense fallback={null}>
        <ChatScreen params={params} />
      </Suspense>
    </>
  );
}

/**
 * Request-time: chat must be on, then sign-in, then the chat as this member may read it. An unknown id,
 * another member's chat and a chat on a matter behind a wall all read the same: not found.
 */
async function ChatScreen({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const env = process.env;
  if (!chatOn(env)) notFound();
  const member = await requireMember();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const db = await localDbFromEnv(env);
  if (!db) notFound();
  const chat = await getConversation(db, member, id);
  if (!chat) notFound();
  const context = chat.matterId ? await buildChatContext(db, member, id, []) : null;
  const { name, role, firmName } = member;
  return (
    <MemberProvider member={{ name, role, firmName }}>
      <ChatThread
        chatId={id}
        title={chat.title}
        messages={chat.messages.map((m) => (m.role === "user" ? { id: m.id, role: m.role, content: m.content } : { id: m.id, role: m.role, content: m.content }))}
        matter={chat.matterId && chat.matterName ? { id: chat.matterId, name: chat.matterName } : null}
        filedChecks={context?.checks.length ?? 0}
        nav={navFeatures(env)}
      />
    </MemberProvider>
  );
}
