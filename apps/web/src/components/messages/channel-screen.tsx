"use client";

import { isDirect, mergeMessages } from "@spector/core/messages";
import { useRouter } from "next/navigation";
import { Tabs as RadixTabs } from "radix-ui";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { useFileDrop } from "@/components/composer/composer-parts";
import { useShell } from "@/components/shell/shell-context";
import { TabPanel, Tabs } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { ChannelView } from "@/server/messages/channel";
import type { HistoryPage, Unread } from "@/server/messages/history";
import type { ComposerData } from "@/server/messages/panels";
import type { MessagePrefs } from "@/server/messages/prefs";
import type { ThreadPage } from "@/server/messages/threads";
import { useAsk } from "./ask";
import { useActionItems } from "./action-items";
import { ChannelDetails, type DetailsTab } from "./channel-details";
import { ChannelHeader } from "./channel-header";
import { FilesPanel, PinsPanel } from "./channel-panels";
import type { ComposerHandle } from "./composer";
import { Conversation, latestOf } from "./conversation";
import { HoldBanner } from "./legal-hold";
import { MessagesProvider } from "./messages-provider";
import { useStep, useTouch } from "./phone";
import { Thread } from "./thread";

type Tab = "messages" | "files" | "pins";

/** Where a conversation opens, when that isn't at its newest message. */
export interface Opened {
  /** The message a link names, and where that is in the conversation: its thread's first message, for a reply kept to the thread. */
  message: { id: string; at: string } | null;
  /** The first message that was new: the New line above it is at the top of the view. */
  start: string | null;
  /** The thread it opens with. */
  thread: ThreadPage | null;
}

export interface ChannelScreenProps {
  channel: ChannelView;
  initial: HistoryPage;
  composer: ComposerData;
  opened: Opened;
  /** What the viewer hadn't read when it opened. */
  unread: Unread | null;
  me: { id: string; name: string };
  /** Owners and admins may delete anyone's message. */
  canModerate: boolean;
  prefs: MessagePrefs;
  /** The viewer's own sections in the sidebar. */
  sections: { id: string; name: string }[];
  timeZone: string;
  now: string;
}

/** What's open beside the conversation: one of the two. */
type Beside = { thread: string } | { details: DetailsTab };

/**
 * A conversation as it's opened. A fresh visit (the sidebar, a link: a new bfcacheId) starts over from its newest
 * messages, with the New line above the first unread one, and so does a link to another of its messages or threads.
 * Back and Forward find it as it was left, its thread open too, unless the page refreshed since (the sidebar does for
 * each new message): that's a fresh visit too. And it starts over when another client's messages have joined its own.
 */
export function ChannelScreen(props: ChannelScreenProps) {
  const { bfcacheId } = useRouter();
  const { message, thread } = props.opened;
  return <Screen key={`${bfcacheId}:${message?.id ?? ""}:${thread?.rootId ?? ""}:${props.channel.mergedLine ?? ""}`} {...props} />;
}

/** Its header, and Messages, Files and Pins, with the open thread or its details beside them. The messages stay in place under the other tabs. */
function Screen({ channel, initial, composer, opened, unread, me, canModerate, prefs, sections, timeZone, now }: ChannelScreenProps) {
  const router = useRouter();
  // What it opened with, and where. The page refreshes as messages are read, and by then "what's new" is elsewhere.
  const [page] = useState(initial);
  const [start] = useState(opened.start);
  const { preview, closePreview } = useShell();
  const [tab, setTab] = useState<Tab>("messages");
  const [again, setAgain] = useState(0);
  const [beside, setBeside] = useState<Beside | null>(opened.thread && { thread: opened.thread.rootId });
  const thread = beside && "thread" in beside ? beside.thread : null;
  const details = beside && "details" in beside ? beside.details : null;
  const lastThread = useRef(thread);
  /** What the details were opened from. */
  const opener = useRef<Element | null>(null);
  const box = useRef<ComposerHandle>(null);
  const threadBox = useRef<ComposerHandle>(null);
  /** The frame that gives the keyboard back after closing. What opens before it has come keeps the keyboard. */
  const giving = useRef(0);
  const touch = useTouch();
  /** The composer someone typed in last, of the two: a dropped file is for it. */
  const [writing, setWriting] = useState<"conversation" | "thread">(thread ? "thread" : "conversation");
  const conversation = useRef<HTMLDivElement>(null);

  const openThread = (rootId: string) => {
    // One panel at a time beside the conversation.
    closePreview();
    cancelAnimationFrame(giving.current);
    step.take();
    lastThread.current = rootId;
    setBeside({ thread: rootId });
    setWriting("thread");
    // The same thread again: its composer is there already.
    if (rootId === thread) threadBox.current?.focus();
  };
  const openDetails = (at: DetailsTab) => {
    closePreview();
    cancelAnimationFrame(giving.current);
    step.take();
    if (!details) opener.current = document.activeElement;
    setBeside({ details: at });
    setWriting("conversation");
  };
  const showConversation = () => {
    const from = thread ? conversation.current?.querySelector(`[data-message-id="${thread}"]`) : opener.current;
    setBeside(null);
    setWriting("conversation");
    // Back to the message the thread is from, or to what opened the details. On a narrow screen those are only there
    // once the panel has gone.
    giving.current = requestAnimationFrame(() => (from instanceof HTMLElement && from !== document.body && from.isConnected ? from.focus({ preventScroll: true }) : box.current?.focus()));
  };
  const step = useStep(showConversation);
  const closeBeside = () => {
    if (!step.leave()) showConversation();
  };

  /** What they open with: the people of a direct message, and what a channel is about. */
  const firstDetails: DetailsTab = isDirect(channel.kind) ? "members" : "about";
  // Asked for from the sidebar's menu, or by a command.
  const { asked, close: answered } = useAsk();
  const wanted = asked?.what === "details" && asked.id === channel.id;
  const onWanted = useEffectEvent(() => {
    openDetails(firstDetails);
    answered();
  });
  useEffect(() => {
    if (!wanted) return;
    const t = setTimeout(onWanted);
    return () => clearTimeout(t);
  }, [wanted]);

  // ⌘. closes what's beside, or opens the thread that was open last. With neither it's the shell's, for the preview: its
  // listener comes after this one, which stops what it takes. ⌘⇧I opens the details, and closes them.
  const onToggle = useEffectEvent((e: KeyboardEvent) => {
    if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
    if (e.shiftKey && e.key.toLowerCase() === "i") {
      if (details) closeBeside();
      else openDetails(firstDetails);
    } else if (e.shiftKey || e.key !== ".") return;
    else if (beside) closeBeside();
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
    if (opened.thread) setBeside({ thread: opened.thread.rootId });
    setAgain((n) => n + 1);
  };
  const todo = useActionItems(me.id, channel.id, null);
  const [messages] = useState(() => mergeMessages(page.messages, opened.thread?.messages ?? []));
  const authors = [...page.authors, ...(opened.thread?.authors ?? [])];
  const clock = useMemo(() => new Date(now), [now]);
  const panel = { channelId: channel.id, me: me.id, timeZone, now: clock };
  return (
    <MessagesProvider
      me={me}
      canModerate={canModerate}
      timeZone={timeZone}
      now={now}
      places={[{ ...channel, onHold: channel.hold !== null, matterId: channel.record?.kind === "matter" ? channel.record.id : null }]}
      messages={messages}
      authors={authors}
      asOf={page.asOf}
      onOpenThread={openThread}
      // Sent from an old message's view: the latest is where it is.
      onSent={(m) => page.hasNewer && (!m.threadParentId || m.alsoInChannel) && router.push(latestOf(channel.id))}
    >
      <div className="@container flex min-h-0 flex-1">
        <div ref={conversation} className={cn("flex min-w-0 flex-1 flex-col", beside && "@max-[46rem]:hidden")}>
          <ChannelHeader
            channel={channel}
            onDetails={openDetails}
            onActionItems={
              composer.tasks && !isDirect(channel.kind)
                ? () => {
                    setTab("messages");
                    void todo.ask();
                  }
                : undefined
            }
          />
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
                initial={page}
                unread={unread}
                start={start}
                reading={prefs.reading}
                announce={prefs.announce}
                composer={composer}
                target={opened.message?.at ?? null}
                again={again}
                shown={tab === "messages"}
                beside={beside !== null}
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
            announce={prefs.announce}
            box={threadBox}
            autoFocus={!touch}
            onFocus={() => setWriting("thread")}
            onClose={closeBeside}
          />
        ) : null}
        {details ? <ChannelDetails channel={channel} tab={details} onTab={(at) => setBeside({ details: at })} usual={prefs.notify} sections={sections} onClose={closeBeside} /> : null}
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
