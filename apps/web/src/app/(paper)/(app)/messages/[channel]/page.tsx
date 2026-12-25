import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { ChannelScreen } from "@/components/messages/channel-screen";
import { channelView } from "@/server/messages/channel";
import { movedTo } from "@/server/messages/channels";
import { messagesAround, messagesBefore, placeOf, unreadIn } from "@/server/messages/history";
import { composerData } from "@/server/messages/panels";
import { messagePrefs } from "@/server/messages/prefs";
import { mySections } from "@/server/messages/sidebar";
import { threadPage } from "@/server/messages/threads";
import { isId } from "@/server/messages/write";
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
  const [{ channel: id }, { m, thread: asked, new: since, at }] = await Promise.all([params, searchParams]);
  const linked = typeof m === "string" ? m : null;
  const [viewer, channel, prefs, sections] = await Promise.all([getViewer(), channelView(id), messagePrefs(), mySections()]);
  if (!channel) {
    // A merged client's messages went to another's channel: a link to its old one leads on to them.
    const to = await movedTo(id);
    if (!to) notFound();
    const query = new URLSearchParams({ ...(linked && { m: linked }), ...(typeof asked === "string" && { thread: asked }) });
    redirect(`/messages/${to}${query.size ? `?${query}` : ""}`);
  }
  // A copied link opens at its message, in its thread when it's a reply. `new` opens it at what was new, and so does the
  // preference to start where you left off, unless the latest is asked for. `thread` opens one beside the messages.
  // What isn't here, or isn't the viewer's to read, leaves the conversation as it would open by itself.
  const from = typeof since === "string" && isId(since) ? since : null;
  const leftOff = prefs.reading === "left_off" && at !== "latest";
  const [place, unread, composer, latest] = await Promise.all([
    linked ? placeOf(channel.id, linked) : null,
    unreadIn(channel.id),
    composerData(channel.id),
    // The end of it, where nothing says to open it elsewhere.
    linked || from || leftOff ? null : messagesBefore(channel.id, null),
  ]);
  const start = place ? null : (from ?? (leftOff ? (unread?.id ?? null) : null));
  const opensAt = place?.at ?? start;
  const around = opensAt ? await messagesAround(channel.id, opensAt) : null;
  const initial = around ?? latest ?? (await messagesBefore(channel.id, null));
  // Read after the messages, so whatever changes in it meanwhile is the live stream's to bring.
  const rootId = place ? place.thread : typeof asked === "string" ? asked : null;
  const found = rootId ? await threadPage(rootId, linked) : null;
  const opened = {
    message: around && place ? { id: linked!, at: place.at } : null,
    start: around && start,
    thread: found?.channelId === channel.id ? found : null,
  };
  // The clock is read after the session, so the page isn't prerendered around it.
  const now = new Date().toISOString();
  return (
    <ChannelScreen
      key={channel.id}
      channel={channel}
      initial={initial}
      composer={composer}
      opened={opened}
      unread={unread}
      me={{ id: viewer.id, name: viewer.name }}
      canModerate={administers(viewer.role)}
      prefs={prefs}
      sections={sections}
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
