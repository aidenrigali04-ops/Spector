import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { HOME } from "@/components/messages/places";
import { lastConversation, NoConversations } from "./landing";

export const metadata: Metadata = { title: "Messages" };

/** Messages opens on the conversation you had open last, never on the chat. On a phone it opens on the list of them. */
export default function MessagesPage() {
  return (
    <Suspense fallback={<div className="flex-1" aria-busy="true" />}>
      <Landing />
    </Suspense>
  );
}

async function Landing() {
  const [last, asked] = await Promise.all([lastConversation(), headers()]);
  if (!last) return <NoConversations />;
  // Every phone's browser says "Mobi" somewhere in its name. A narrow window that doesn't has the way back to the list.
  redirect(asked.get("user-agent")?.includes("Mobi") ? HOME : `/messages/${last}`);
}
