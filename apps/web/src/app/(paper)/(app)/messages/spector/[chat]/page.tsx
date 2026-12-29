import type { Metadata } from "next";
import { Suspense } from "react";
import { ChatScreen } from "@/components/chat/chat-screen";
import { SpectorBar } from "@/components/messages/spector-chat";
import { SPECTOR } from "@/components/messages/places";

export const metadata: Metadata = { title: "Spector" };

/** One chat with Spector, with Messages around it: what `/chats/<id>` shows, for whoever may open it there. */
export default function SpectorChatPage({ params }: PageProps<"/messages/spector/[chat]">) {
  return (
    <SpectorBar onNew="link">
      <Suspense fallback={null}>
        <ChatScreen id={params.then((p) => p.chat)} home={SPECTOR} />
      </Suspense>
    </SpectorBar>
  );
}
