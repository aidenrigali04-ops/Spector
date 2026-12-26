"use client";

import { mergeMessages } from "@spector/core/messages";
import { useRouter } from "next/navigation";
import { Tabs as RadixTabs } from "radix-ui";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { useFileDrop } from "@/components/composer/composer-parts";
import { useShell } from "@/components/shell/shell-context";
import { TabPanel, Tabs } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { ChannelView } from "@/server/messages/channel";
import type { HistoryPage } from "@/server/messages/history";
import type { ComposerData } from "@/server/messages/panels";
import type { ThreadPage } from "@/server/messages/threads";
import { ChannelHeader } from "./channel-header";
import { FilesPanel, PinsPanel } from "./channel-panels";
import type { ComposerHandle } from "./composer";
import { Conversation } from "./conversation";
import { HoldBanner } from "./legal-hold";
import { MessagesProvider } from "./messages-provider";
import { useStep, useTouch } from "./phone";
import { Thread } from "./thread";

type Tab = "messages" | "files" | "pins";

/** What a link opens a conversation at. */
export interface Opened {
  /** The message it names, and where that is in the conversation: its thread's first message, for a reply kept to the thread. */
  message: { id: string; at: string } | null;
  /** The thread it opens with. */
  thread: ThreadPage | null;
}

export interface ChannelScreenProps {
  channel: ChannelView;
  initial: HistoryPage;
  composer: ComposerData;
  opened: Opened;
  me: { id: string; name: string };
  /** Owners and admins may delete anyone's message. */
  canModerate: boolean;
  timeZone: string;
  now: string;
}

/**
 * A conversation as it's opened. A fresh visit (the sidebar, a link: a new bfcacheId) starts over from its newest
 * messages, with the New line above the first unread one, and so does a link to another of its messages or threads.
 * Back and Forward find it as it was left, its thread open too, unless the page refreshed since (the sidebar does for
 * each new message): that's a fresh visit too.
 */
export function ChannelScreen(props: ChannelScreenProps) {
  const { bfcacheId } = useRouter();
  const { message, thread } = props.opened;
  return <Screen key={`${bfcacheId}:${message?.id ?? ""}:${thread?.rootId ?? ""}`} {...props} />;
}

/** Its header, and Messages, Files and Pins, with the open thread beside them. The messages stay in place under the other tabs. */
function Screen({ channel, initial, composer, opened, me, canModerate, timeZone, now }: ChannelScreenProps) {
  const router = useRouter();
  const { preview, closePreview } = useShell();
  const [tab, setTab] = useState<Tab>("messages");
  const [again, setAgain] = useState(0);
  const [thread, setThread] = useState(opened.thread?.rootId ?? null);
  const lastThread = useRef(thread);
  const box = useRef<ComposerHandle>(null);
  const threadBox = useRef<ComposerHandle>(null);
  const touch = useTouch();
  /** The composer someone typed in last, of the two: a dropped file is for it. */
  const [writing, setWriting] = useState<"conversation" | "thread">(thread ? "thread" : "conversation");
  const conversation = useRef<HTMLDivElement>(null);

  const openThread = (rootId: string) => {
    // One panel at a time beside the conversation.
    closePreview();
    step.take();
    lastThread.current = rootId;
    setThread(rootId);
    setWriting("thread");
    // The same thread again: its composer is there already.
    if (rootId === thread) threadBox.current?.focus();
  };
  const showConversation = () => {
    const from = conversation.current?.querySelector<HTMLElement>(`[data-message-id="${thread}"]`);
    setThread(null);
    setWriting("conversation");
    // Back to the message it's from. On a narrow screen that's only there once the thread has gone.
    requestAnimationFrame(() => (from ? from.focus({ preventScroll: true }) : box.current?.focus()));
  };
  const step = useStep(showConversation);
  const closeThread = () => {
    if (!step.leave()) showConversation();
  };

  // ⌘. closes the thread, or opens the one that was open last. With neither it's the shell's, for the preview: its
  // listener comes after this one, which stops what it takes.
  const onToggle = useEffectEvent((e: KeyboardEvent) => {
    if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || e.key !== ".") return;
    if (thread) closeThread();
    else if (!preview.open && lastThread.current) openThread(lastThread.current);
    else return;
    e.preventDefault();
    e.stopPropagation();
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => onToggle(e);
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  // A link to the message this page is already at changes nothing in the address, so it's shown again from here.
  const onGo = (id: string) => {
    if (id !== opened.message?.id) return;
    setTab("messages");
    if (opened.thread) setThread(opened.thread.rootId);
    setAgain((n) => n + 1);
  };
  const [messages] = useState(() => mergeMessages(initial.messages, opened.thread?.messages ?? []));
  const authors = [...initial.authors, ...(opened.thread?.authors ?? [])];
  const clock = useMemo(() => new Date(now), [now]);
  const panel = { channelId: channel.id, me: me.id, timeZone, now: clock };
  return (
    <MessagesProvider
      me={me}
      canModerate={canModerate}
      timeZone={timeZone}
      now={now}
      places={[{ ...channel, onHold: channel.hold !== null }]}
      channels={composer.channels}
      messages={messages}
      authors={authors}
      asOf={initial.asOf}
      onOpenThread={openThread}
      // Sent from an old message's view: the latest is where it is.
      onSent={(m) => initial.hasNewer && (!m.threadParentId || m.alsoInChannel) && router.push(`/messages/${channel.id}`)}
    >
      <div className="@container flex min-h-0 flex-1">
        <div ref={conversation} className={cn("flex min-w-0 flex-1 flex-col", thread && "@max-[46rem]:hidden")}>
          <ChannelHeader channel={channel} />
          {channel.hold && channel.record ? <HoldBanner hold={channel.hold} matterId={channel.record.id} manage={canModerate} /> : null}
          <Tabs<Tab>
            aria-label="Conversation views"
            value={tab}
            onValueChange={setTab}
            className="flex min-h-0 flex-1 flex-col [&>[role=tablist]]:px-4"
            tabs={[
              { value: "messages", label: "Messages" },
              { value: "files", label: "Files" },
              { value: "pins", label: "Pins" },
            ]}
          >
            <RadixTabs.Content forceMount value="messages" tabIndex={-1} className="flex min-h-0 flex-1 flex-col outline-none data-[state=inactive]:hidden">
              <Conversation
                channel={channel}
                initial={initial}
                composer={composer}
                target={opened.message?.at ?? null}
                again={again}
                shown={tab === "messages"}
                beside={thread !== null}
                box={box}
                autoFocus={!opened.thread && !touch}
                onFocus={() => setWriting("conversation")}
              />
            </RadixTabs.Content>
            <TabPanel value="files" className="flex min-h-0 flex-1 flex-col">
              <FilesPanel {...panel} />
            </TabPanel>
            <TabPanel value="pins" className="flex min-h-0 flex-1 flex-col">
              <PinsPanel {...panel} onGo={onGo} />
            </TabPanel>
          </Tabs>
        </div>
        {thread ? (
          <Thread
            key={thread}
            channel={channel}
            data={composer}
            rootId={thread}
            page={opened.thread?.rootId === thread ? opened.thread : null}
            marked={opened.message?.id ?? null}
            again={again}
            box={threadBox}
            autoFocus={!touch}
            onFocus={() => setWriting("thread")}
            onClose={closeThread}
          />
        ) : null}
      </div>
      {channel.canPost ? (
        <FileDrop
          to={writing === "thread" ? "the thread" : channel.title}
          onFiles={(files) => {
            if (writing === "conversation") setTab("messages");
            (writing === "thread" ? threadBox : box).current?.attach(files);
          }}
        />
      ) : null}
    </MessagesProvider>
  );
}

/** The whole window takes dropped files, for one of the composers in it. */
export function FileDrop({ to, onFiles }: { to: string; onFiles: (files: File[]) => void }) {
  const dragging = useFileDrop(onFiles);
  return dragging ? (
    <div aria-hidden className="pointer-events-none fixed inset-3 z-[var(--z-toast)] flex items-center justify-center rounded-2xl border-2 border-dashed border-cta bg-paper/90">
      <p className="text-lg font-medium text-ink">Drop to attach to {to}</p>
    </div>
  ) : null;
}
