import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ChannelScreen } from "@/components/messages/channel-screen";
import { channelView } from "@/server/messages/channel";
import { messagesAround, messagesBefore, placeOf } from "@/server/messages/history";
import { composerData } from "@/server/messages/panels";
import { threadPage } from "@/server/messages/threads";
import { administers, getViewer } from "@/server/viewer";

export const metadata: Metadata = { title: "Messages" };

/** One conversation, at /messages/<channel id>: record channels rename with their records, so the address is the id. */
export default function ChannelPage({ params, searchParams }: PageProps<"/messages/[channel]">) {
  return (
    <Suspense fallback={<ChannelSkeleton />}>
      <Channel params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Channel({ params, searchParams }: PageProps<"/messages/[channel]">) {
  const [{ channel: id }, { m, thread: asked }] = await Promise.all([params, searchParams]);
  const [viewer, channel] = await Promise.all([getViewer(), channelView(id)]);
  if (!channel) notFound();
  // A copied link opens at its message, in its thread when it's a reply. `thread` opens one beside the latest messages.
  // What isn't here, or isn't the viewer's to read, leaves the conversation as it would open by itself.
  const linked = typeof m === "string" ? m : null;
  const place = linked ? await placeOf(channel.id, linked) : null;
  const [around, composer] = await Promise.all([place ? messagesAround(channel.id, place.at) : null, composerData(channel.id)]);
  const initial = around ?? (await messagesBefore(channel.id, null));
  // Read after the messages, so whatever changes in it meanwhile is the live stream's to bring.
  const rootId = place ? place.thread : typeof asked === "string" ? asked : null;
  const found = rootId ? await threadPage(rootId, linked) : null;
  const opened = { message: around && place ? { id: linked!, at: place.at } : null, thread: found?.channelId === channel.id ? found : null };
  // The clock is read after the session, so the page isn't prerendered around it.
  const now = new Date().toISOString();
  return (
    <ChannelScreen
      key={channel.id}
      channel={channel}
      initial={initial}
      composer={composer}
      opened={opened}
      me={{ id: viewer.id, name: viewer.name }}
      canModerate={administers(viewer.role)}
      timeZone={viewer.firm.timezone}
      now={now}
    />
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
