import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { LAST_CHANNEL_COOKIE, landingChannel } from "@/server/messages/channel";

export const metadata: Metadata = { title: "Messages" };

/** Messages opens on the channel you had open last, or on #firm-general. Never on the chat. */
export default function MessagesPage() {
  return (
    <Suspense fallback={<div className="flex-1" aria-busy="true" />}>
      <Landing />
    </Suspense>
  );
}

async function Landing() {
  const last = (await cookies()).get(LAST_CHANNEL_COOKIE)?.value;
  const id = await landingChannel(last);
  if (id) redirect(`/messages/${id}`);
  return (
    <div className="flex flex-1 items-center justify-center p-8 text-center">
      <div>
        <h1 className="text-lg font-semibold text-ink">No conversations yet</h1>
        <p className="mt-1 text-sm text-muted">Messages is for firms. A personal workspace has no colleagues to talk to.</p>
      </div>
    </div>
  );
}
