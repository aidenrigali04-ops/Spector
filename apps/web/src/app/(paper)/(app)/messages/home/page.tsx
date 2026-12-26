import type { Metadata } from "next";
import { Suspense } from "react";
import { OpenWhenWide } from "@/components/messages/phone";
import { lastConversation, NoConversations } from "../landing";

export const metadata: Metadata = { title: "Messages" };

/** On a phone, the list of conversations. That's the sidebar, which the layout has: this page only stands in until it's here. */
export default function HomePage() {
  return (
    <>
      <div aria-hidden className="flex flex-1 flex-col gap-6 px-5 py-6 md:hidden">
        {Array.from({ length: 9 }, (_, i) => (
          <span key={i} className="h-5 shrink-0 rounded bg-surface" style={{ width: `${45 + ((i * 17) % 40)}%` }} />
        ))}
      </div>
      <Suspense fallback={null}>
        <Beside />
      </Suspense>
    </>
  );
}

async function Beside() {
  const last = await lastConversation();
  return last ? <OpenWhenWide channelId={last} /> : <NoConversations />;
}
