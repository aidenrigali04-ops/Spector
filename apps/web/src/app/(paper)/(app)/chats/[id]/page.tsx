import type { Metadata } from "next";
import { Suspense } from "react";
import { ChatScreen } from "@/components/chat/chat-screen";

export const metadata: Metadata = { title: "Chat" };

/** One chat at its own address: its stored questions and answers, and the composer to ask the next one. */
export default function ChatPage({ params }: PageProps<"/chats/[id]">) {
  return (
    <Suspense fallback={null}>
      <ChatScreen id={params.then((p) => p.id)} />
    </Suspense>
  );
}
