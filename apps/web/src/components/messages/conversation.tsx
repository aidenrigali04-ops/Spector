"use client";

import { compareMessages, groupMessages, inConversation, messageTime, newLinePosition, unreadCount } from "@spector/core/messages";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, type RefObject } from "react";
import { Button } from "@/components/ui";
import { scrollWithin } from "@/lib/scroll-within";
import { markRead, olderMessages, rememberChannel, scheduleMessage } from "@/server/messages/actions";
import type { ChannelView } from "@/server/messages/channel";
import type { HistoryPage } from "@/server/messages/history";
import type { ComposerData } from "@/server/messages/panels";
import { markUnread } from "@/server/messages/thread-actions";
import { ChannelIntro } from "./channel-intro";
import { Composer, type ComposerHandle, type Outgoing } from "./composer";
import { useGo } from "./connection";
import { typingLine, useLive } from "./live";
import { Message, NewLine, useList } from "./message";
import { offline, useMessages } from "./use-messages";

export interface ConversationProps {
  channel: ChannelView;
  /** The page of history it opens with. Its messages are in the screen's store. */
  initial: HistoryPage;
  composer: ComposerData;
  /** The message a copied link leads to here, shown highlighted. */
  target: string | null;
  /** Goes up by one to show that message again. */
  again: number;
  /** False under another tab: nothing here is on screen. */
  shown: boolean;
  /** A thread is open beside it, or over it on a narrow screen. */
  beside: boolean;
  box: RefObject<ComposerHandle | null>;
  /** Whether typing starts here, and not in a thread that opened with the conversation. */
  autoFocus: boolean;
  onFocus: () => void;
}

/**
 * One conversation: its history (newest at the bottom, older pages loading while scrolling up without the view
 * jumping), the New line above the first unread message, and the composer. Replies kept to a thread aren't here: their
 * first message says how many there are.
 */
export function Conversation({ channel, initial, composer: data, target, again, shown, beside, box, autoFocus, onFocus }: ConversationProps) {
  const router = useRouter();
  const go = useGo();
  const { me, rows, timeZone, now, learn, say } = useMessages();
  const { typing } = useLive();
  const scroller = useRef<HTMLDivElement>(null);
  const newLineRef = useRef<HTMLDivElement>(null);
  const sentinel = useRef<HTMLDivElement>(null);
  const loadingOlder = useRef(false);
  const retryOlder = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [olderRetries, setOlderRetries] = useState(0);
  const lastMarked = useRef<string | null>(channel.lastReadMessageId);

  // What's loaded reaches from `from` (the start of the conversation when it's null). The screen may hold a message
  // from before it, an old one that changed or a thread's first: here it would stand above a gap, so it waits for its page.
  const [from, setFrom] = useState(() => (initial.hasOlder ? initial.messages[0]! : null));
  // Opened at an old message, with newer ones below what's loaded: nothing joins the end until you go to the latest.
  const to = initial.hasNewer ? initial.messages.at(-1)! : null;
  const behind = to !== null;
  const here = useMemo(() => {
    const own = rows.filter((r) => r.channelId === channel.id);
    const list = own.filter((r) => inConversation(r) && (Boolean(r.pending) || ((!from || compareMessages(r, from) >= 0) && (!to || compareMessages(r, to) <= 0))));
    // A reply that wasn't sent is told of on its thread's first message, or here itself when that is further back.
    const lost = own.filter((r) => r.pending === "failed" && !inConversation(r) && !list.some((x) => x.id === r.threadParentId));
    return lost.length ? [...list, ...lost].sort(compareMessages) : list;
  }, [rows, channel.id, from, to]);
  const days = useMemo(() => groupMessages(here, { timeZone, now }), [here, timeZone, now]);

  // The New line stays where it was when the conversation opened, until you leave it or mark a message unread. `left`:
  // marked unread from here, so being on screen doesn't read it again until you post, or come back to it.
  const [news, setNews] = useState(() => ({
    id: newLinePosition(initial.messages, channel.lastReadMessageId, me.id),
    count: unreadCount(initial.messages, channel.lastReadMessageId, me.id),
    dismissed: false,
    left: false,
  }));
  const { left } = news;
  const [newLineVisible, setNewLineVisible] = useState(true);

  useEffect(() => {
    void rememberChannel(channel.id).catch(() => undefined);
  }, [channel.id]);

  // Read when seen: settling at the bottom marks the newest message read.
  const newest = here.findLast((r) => !r.pending);
  const readUpTo = useCallback(
    (id: string | undefined) => {
      if (!id || id === lastMarked.current) return;
      lastMarked.current = id;
      // Offline, neither goes through: the marker moves the next time a message is read.
      void markRead(channel.id, id)
        .then(() => navigator.onLine && router.refresh())
        .catch(() => undefined);
    },
    [channel.id, router],
  );
  const markAllRead = () => {
    setNews((n) => ({ ...n, dismissed: true, left: false }));
    readUpTo(newest?.id);
  };
  const markIfAtBottom = useCallback(() => {
    const el = scroller.current;
    // A thread may cover the conversation, on a narrow screen: then nothing here is seen.
    if (!el || !shown || behind || left || document.visibilityState !== "visible" || el.checkVisibility?.() === false) return;
    if (Math.abs(el.scrollTop) < 8) readUpTo(newest?.id);
  }, [newest?.id, readUpTo, behind, shown, left]);
  // As messages arrive, and when the tab they arrived under comes back or the thread that covered them closes.
  useEffect(() => {
    markIfAtBottom();
    document.addEventListener("visibilitychange", markIfAtBottom);
    return () => document.removeEventListener("visibilitychange", markIfAtBottom);
  }, [markIfAtBottom, beside]);

  // Older pages while scrolling up. The list is laid out bottom first, so adding above never moves the view.
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !from) return;
    const io = new IntersectionObserver(
      async ([entry]) => {
        if (!entry?.isIntersecting || loadingOlder.current) return;
        loadingOlder.current = true;
        const r = await olderMessages(channel.id, from.id).catch(() => null);
        loadingOlder.current = false;
        if (!r?.ok) {
          // A page that didn't arrive is asked for again, if its place is still in view by then.
          clearTimeout(retryOlder.current);
          retryOlder.current = setTimeout(() => setOlderRetries((n) => n + 1), 1_500);
          return;
        }
        learn(r.data.messages, r.data.authors);
        setFrom(r.data.hasOlder ? r.data.messages[0]! : null);
      },
      { root: scroller.current, rootMargin: "600px 0px 0px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [from, channel.id, learn, olderRetries]);
  useEffect(() => () => clearTimeout(retryOlder.current), []);

  useEffect(() => {
    const el = newLineRef.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setNewLineVisible(Boolean(e?.isIntersecting)), { root: scroller.current });
    io.observe(el);
    return () => io.disconnect();
  }, [news.id]);

  // A copied link opens at its message, in the middle of the view.
  const targetRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (target) scrollWithin(targetRef.current, { block: "center" });
  }, [target, again]);

  const list = useList(here, {
    channelId: channel.id,
    toEnd: () => scroller.current?.scrollTo({ top: 0 }),
    focus: () => box.current?.focus(),
    onUnread: (m) => {
      const read = lastMarked.current;
      const unread = { id: m.id, count: here.slice(here.findIndex((r) => r.id === m.id)).filter((r) => r.kind === "message" && r.authorId !== me.id && !r.deletedAt).length, dismissed: false, left: true };
      setNews(unread);
      lastMarked.current = null;
      void markUnread(m.id, false)
        .catch(offline("Nothing changed."))
        .then((r) => {
          say(m.id, r.ok ? null : r.error);
          if (r.ok) return void (navigator.onLine && router.refresh());
          lastMarked.current ??= read;
          setNews((n) => (n === unread ? news : n));
        });
    },
  });

  // Esc marks the conversation read (when nothing else is using it).
  const onEscape = useEffectEvent(markAllRead);
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape" && !e.shiftKey && !e.defaultPrevented) onEscape();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const schedule = async ({ typed }: Outgoing, at: string) => {
    const r = await scheduleMessage(channel.id, typed, at).catch(() => null);
    return r ? (r.ok ? null : r.error) : "You're offline. The message wasn't scheduled.";
  };

  const firstNew = here.find((r) => r.id === news.id);
  const showBanner = Boolean(firstNew && !newLineVisible && !news.dismissed && news.count > 0);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {showBanner ? (
        <div className="flex shrink-0 items-center gap-3 border-b border-line bg-cta-soft px-4 py-1.5 text-sm text-cta-ink" role="status">
          <span className="font-medium">
            {news.count} new {news.count === 1 ? "message" : "messages"} since {messageTime(firstNew!.createdAt, timeZone)}
          </span>
          <Button variant="link" size="sm" onClick={() => scrollWithin(newLineRef.current, { block: "center" })}>
            Jump to unread
          </Button>
          <Button
            variant="link"
            size="sm"
            className="ml-auto"
            onClick={markAllRead}
          >
            Mark as read
          </Button>
        </div>
      ) : null}
      {behind ? (
        <div className="flex shrink-0 items-center gap-3 border-b border-line bg-surface px-4 py-1.5 text-sm text-ink-2" role="status">
          You’re looking at older messages.
          <Button variant="link" size="sm" className="ml-auto" onClick={() => go(`/messages/${channel.id}`)}>
            Go to the latest
          </Button>
        </div>
      ) : null}
      <div ref={scroller} onScroll={markIfAtBottom} className="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto [overflow-anchor:none]">
        <div role="log" aria-label={`Messages in ${channel.title}`} onKeyDown={list.onKeyDown} className="pb-2">
          {from ? <div ref={sentinel} className="h-px" /> : <ChannelIntro channel={channel} timeZone={timeZone} now={now} />}
          {days.map((day) => (
            // Its label stays at the top while the day is in view, and leaves with it.
            <div key={day.key}>
              <div className="sticky top-0 z-10 flex items-center px-5 py-1" role="separator" aria-label={day.label}>
                <span className="mx-auto rounded-full border border-line bg-paper px-3 py-0.5 text-xs font-medium text-ink-2 shadow-button">
                  {day.label}
                </span>
              </div>
              {day.messages.map(({ message: m, startsGroup }) => (
                <div key={m.id} ref={m.id === target ? targetRef : undefined}>
                  {m.id === news.id ? <NewLine ref={newLineRef} /> : null}
                  <Message message={m} startsGroup={startsGroup} item={list.item(m)} highlighted={m.id === target} />
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
      <p className="h-5 shrink-0 px-5 text-xs text-muted" aria-live="polite">
        {typingLine(typing.channel === channel.id ? typing.people.filter((t) => t.id !== me.id) : [])}
      </p>
      {channel.canPost ? (
        <Composer
          key={channel.id}
          ref={box}
          channel={channel}
          data={data}
          timeZone={timeZone}
          autoFocus={autoFocus}
          onSend={(m) => {
            setNews((n) => ({ ...n, left: false }));
            void list.send(m);
          }}
          onSchedule={schedule}
          onEditLast={list.editLast}
          onFocus={onFocus}
        />
      ) : (
        <p className="m-4 mt-0 rounded-md border border-line bg-surface px-4 py-3 text-sm text-muted" role="status">
          {channel.archivedAt ? "This channel is archived. Its history stays, and no one can post in it." : "You can't post in this conversation."}
        </p>
      )}
    </div>
  );
}
