import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ChatView } from "@/components/chat/chat-view";
import { CHATS, chatById } from "@/lib/sample-data";

export function generateStaticParams() {
  return CHATS.map((c) => ({ chatId: c.id }));
}

export async function generateMetadata({ params }: PageProps<"/c/[chatId]">): Promise<Metadata> {
  const { chatId } = await params;
  return { title: chatById(chatId)?.railTitle ?? "Chat" };
}

/** The frame is shared by every chat, so only the conversation itself waits on the URL. */
export default function ChatPage({ params }: PageProps<"/c/[chatId]">) {
  return (
    <Suspense fallback={<div className="flex-1" />}>
      <Chat params={params} />
    </Suspense>
  );
}

async function Chat({ params }: Pick<PageProps<"/c/[chatId]">, "params">) {
  const { chatId } = await params;
  if (!chatById(chatId)) notFound();
  return <ChatView chatId={chatId} />;
}
