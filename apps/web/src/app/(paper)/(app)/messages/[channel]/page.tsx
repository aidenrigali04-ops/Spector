import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ChannelHeader } from "@/components/messages/channel-header";
import { ConversationVisit } from "@/components/messages/conversation";
import { channelView } from "@/server/messages/channel";
import { messagesBefore } from "@/server/messages/history";
import { administers, getViewer } from "@/server/viewer";

export const metadata: Metadata = { title: "Messages" };

/** One conversation, at /messages/<channel id>: record channels rename with their records, so the address is the id. */
export default function ChannelPage({ params }: PageProps<"/messages/[channel]">) {
  return (
    <Suspense fallback={<ChannelSkeleton />}>
      <Channel params={params} />
    </Suspense>
  );
}

async function Channel({ params }: { params: PageProps<"/messages/[channel]">["params"] }) {
  const { channel: id } = await params;
  const [viewer, channel] = await Promise.all([getViewer(), channelView(id)]);
  if (!channel) notFound();
  const initial = await messagesBefore(channel.id, null);
  // The clock is read after the session, so the page isn't prerendered around it.
  const now = new Date().toISOString();
  return (
    <>
      <ChannelHeader channel={channel} />
      <ConversationVisit
        key={channel.id}
        channel={channel}
        initial={initial}
        me={{ id: viewer.id, name: viewer.name }}
        canModerate={administers(viewer.role)}
        timeZone={viewer.firm.timezone}
        now={now}
      />
    </>
  );
}

function ChannelSkeleton() {
  return (
    <div className="flex min-h-0 flex-1 flex-col" aria-busy="true">
      <div className="h-[53px] shrink-0 border-b border-line" />
      <div className="flex-1" />
      <div className="m-4 h-[72px] rounded-md border border-line-strong" />
    </div>
  );
}
