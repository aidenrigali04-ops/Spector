"use client";

import { CATCH_UP_FROM, channelLine, compareMessages, groupMessages, inConversation, isAfter, isDirect, isNewsTo, messageFullTime, messageTime, sinceWhen, untilText, type MessageRow } from "@spector/core/messages";
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Button } from "@/components/ui";
import { scrollWithin } from "@/lib/scroll-within";
import { markRead, olderMessages, rememberChannel, scheduleMessage } from "@/server/messages/actions";
import type { ChannelView } from "@/server/messages/channel";
import type { HistoryPage, Unread } from "@/server/messages/history";
import type { ComposerData } from "@/server/messages/panels";
import type { Reading } from "@/server/messages/prefs";
import { markUnread } from "@/server/messages/thread-actions";
import { ActionItemsCard, useActionItems } from "./action-items";
import { CatchUpCard, useCatchUp } from "./catch-up";
import { ChannelIntro } from "./channel-intro";
import { Composer, type ComposerHandle, type Outgoing } from "./composer";
import { useGo } from "./connection";
import { BackInFirm, Closed } from "./goes-on";
import { JoinBar } from "./join-bar";
import { typingLine, useLive } from "./live";
import { Message, NewLine, useList } from "./message";
import { NoComposer } from "./no-composer";
import { usePersonState } from "./presence";
import { SpectorCard, useSpector } from "./spector";
import { useCommands } from "./use-commands";
import { lookOnly, offline, useMessages } from "./use-messages";

/** A conversation at its newest message, for someone who otherwise starts where they left off. */
export const latestOf = (channelId: string) => `/messages/${channelId}?at=latest`;

export interface ConversationProps {
  channel: ChannelView;
  /** The page of history it opens with. Its messages are in the screen's store. */
  initial: HistoryPage;
  /** What the viewer hadn't read when it opened. */
  unread: Unread | null;
  /** The first message that was new, when it opens there and not at its newest. */
  start: string | null;
  /** What being here reads, as the viewer chose. */
  reading: Reading;
  /** Whether a screen reader says messages as they come. */
  announce: boolean;
  composer: ComposerData;
  /** The message a copied link leads to here, shown highlighted. */
  target: string | null;
  /** Goes up by one to show that message again. */
  again: number;
  /** False under another tab: nothing here is on screen. */
  shown: boolean;
  /** A thread or its details are open beside it, or over it on a narrow screen. */
  beside: boolean;
  box: RefObject<ComposerHandle | null>;
  /** Whether typing starts here, and not in a thread that opened with the conversation. */
  autoFocus: boolean;
  onFocus: () => void;
}

/** What's new to the viewer here. */
interface News {
  /** Its first message, and when that came. */
  id: string | null;
  at: string | null;
  count: number;
  /** The newest message when they were counted. */
  upTo: MessageRow | null;
  /** They've been read, so nothing is said of them; the New line stays. */
  dismissed: boolean;
  /** Marked unread from here, so being on screen doesn't read them again until you post, or come back. */
  left: boolean;
}

/**
 * One conversation: its history (newest at the bottom, older pages loading while scrolling up without the view
 * jumping), the New line above the first unread message, and the composer. Replies kept to a thread aren't here: their
 * first message says how many there are.
 */
export function Conversation({ channel, initial, unread, start, reading, announce, composer: data, target, again, shown, beside, box, autoFocus, onFocus }: ConversationProps) {
  const go = useGo();
  const { me, rows, timeZone, now, learn, say } = useMessages();
  const spector = useSpector(me.id, channel.id, null);
  const catchUp = useCatchUp(me.id, channel.id);
  const todo = useActionItems(me.id, channel.id, null);
  const { typing, reload } = useLive();
  const scroller = useRef<HTMLDivElement>(null);
  const newLineRef = useRef<HTMLDivElement>(null);
  const sentinel = useRef<HTMLDivElement>(null);
  const loadingOlder = useRef(false);
  const retryOlder = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [olderRetries, setOlderRetries] = useState(0);
  const lastMarked = useRef<string | null>(channel.lastReadMessageId);
  /** What was marked unread here last, until the page has it too. */
  const putOff = useRef<string | null>(null);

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

  // The New line stays where it was when the conversation opened, until you leave it or mark a message unread. For
  // someone who marks things read themselves (`keeps`), nothing on screen is read by being there: what comes meanwhile
  // is new too, and the line goes when they say so.
  const keeps = reading === "newest_unread" && channel.joined;
  const [news, setNews] = useState<News>(() => ({
    id: start ?? unread?.id ?? null,
    at: unread?.at ?? null,
    // Opened at what was new, after it was read: the line says enough.
    count: start && start !== unread?.id ? 0 : (unread?.count ?? 0),
    upTo: initial.messages.at(-1) ?? null,
    dismissed: false,
    left: false,
  }));
  const { left, upTo } = news;
  const later = useMemo(() => (keeps ? here.filter((r) => isNewsTo(me.id)(r) && (!upTo || compareMessages(r, upTo) > 0)) : []), [keeps, here, upTo, me.id]);
  const first = news.id ?? later[0]?.id ?? null;
  const since = news.at ?? later[0]?.createdAt ?? null;
  const count = news.count + later.length;
  /** Whether the line is among what's loaded, and in view. */
  const lineHere = here.some((r) => r.id === first);
  const [lineSeen, setLineSeen] = useState(true);
  // A few new messages are quicker read. Spector reads a direct message only when it's asked in it.
  const lineAt = here.find((r) => r.id === first);
  const catchesUp = Boolean(data.catchUp && lineAt && !isDirect(channel.kind) && here.filter((r) => isNewsTo(me.id)(r) && compareMessages(r, lineAt) >= 0).length >= CATCH_UP_FROM);

  // A copied link opens at its message, in the middle of the view; where you left off is at the top. It's there before
  // the first look at what's on screen, so nothing below it is read by that.
  const targetRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (target) scrollWithin(targetRef.current, { block: "center" });
    else if (start) scrollWithin(newLineRef.current);
  }, [target, again, start]);

  useEffect(() => {
    void rememberChannel(channel.id).catch(() => undefined);
  }, [channel.id]);

  // What the channel says about itself changes what's around the messages: its name, who's in it, whether it's archived.
  const line = rows.findLast((r) => r.channelId === channel.id && r.kind !== "message")?.id;
  const lastLine = useRef(line);
  useEffect(() => {
    if (line === lastLine.current) return;
    lastLine.current = line;
    reload();
  }, [line, reload]);
  // Another client's messages have joined these, somewhere above: nothing is read until the page has them too.
  const joining = here.some(
    (r) => r.kind === "merged" && r.id !== channel.mergedLine && !initial.messages.some((m) => m.id === r.id) && (!initial.messages[0] || compareMessages(r, initial.messages[0]) > 0),
  );

  // Read when seen: settling at the bottom marks the newest message read.
  const newest = here.findLast((r) => !r.pending);
  const readUpTo = useCallback(
    (id: string | undefined) => {
      if (!id || joining || id === lastMarked.current) return;
      lastMarked.current = id;
      // Offline, neither goes through: the marker moves the next time a message is read.
      void markRead(channel.id, id)
        .then(reload)
        .catch(() => undefined);
    },
    [channel.id, reload, joining],
  );
  /** What was new isn't, from here on. */
  const settle = (n: News): News => (keeps ? { id: null, at: null, count: 0, upTo: newest ?? null, dismissed: false, left: false } : { ...n, dismissed: true, left: false });
  const markAllRead = () => {
    setNews(settle);
    readUpTo(newest?.id);
  };
  const markIfAtBottom = useCallback(() => {
    const el = scroller.current;
    // A thread may cover the conversation, on a narrow screen: then nothing here is seen.
    if (!el || !shown || behind || left || keeps || document.visibilityState !== "visible" || el.checkVisibility?.() === false) return;
    if (Math.abs(el.scrollTop) < 8) readUpTo(newest?.id);
  }, [newest?.id, readUpTo, behind, shown, left, keeps]);
  // As messages arrive, and when the tab they arrived under comes back or the thread that covered them closes.
  useEffect(() => {
    markIfAtBottom();
    document.addEventListener("visibilitychange", markIfAtBottom);
    return () => document.removeEventListener("visibilitychange", markIfAtBottom);
  }, [markIfAtBottom, beside]);

  // Marked unread in another of your windows, it's unread here too, as if it had been done here.
  const takeIn = useEffectEvent((was: string | null) => {
    const read = rows.find((r) => r.id === was);
    if (!unread || !read || isAfter(unread.at, read.createdAt)) return;
    if (unread.id === putOff.current) return void (putOff.current = null);
    lastMarked.current = null;
    setNews({ ...unread, upTo: initial.messages.at(-1) ?? null, dismissed: false, left: true });
  });
  const marker = useRef(channel.lastReadMessageId);
  useEffect(() => {
    const was = marker.current;
    marker.current = channel.lastReadMessageId;
    if (was !== marker.current) takeIn(was);
  }, [channel.lastReadMessageId]);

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
    const io = new IntersectionObserver(([e]) => setLineSeen(Boolean(e?.isIntersecting)), { root: scroller.current });
    io.observe(el);
    return () => io.disconnect();
  }, [first, lineHere]);

  const list = useList(here, {
    channelId: channel.id,
    toEnd: () => scroller.current?.scrollTo({ top: 0 }),
    focus: () => box.current?.focus(),
    onUnread: (m) => {
      const read = lastMarked.current;
      const from = here.slice(here.findIndex((r) => r.id === m.id));
      // One of your own counts, when there's nothing newer: it's what you marked.
      const unread: News = { id: m.id, at: m.createdAt, count: Math.max(from.filter(isNewsTo(me.id)).length, 1), upTo: newest ?? null, dismissed: false, left: true };
      setNews(unread);
      lastMarked.current = null;
      putOff.current = m.id;
      void markUnread(m.id, false)
        .catch(offline("Nothing changed."))
        .then((r) => {
          say(m.id, r.ok ? null : r.error);
          if (r.ok) return reload();
          lastMarked.current ??= read;
          putOff.current = null;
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

  // Said over the composer in a direct message, unless they're typing.
  const peer = channel.kind === "dm" ? channel.members.find((m) => m.id !== me.id) : undefined;
  const { pausedUntil } = usePersonState(peer?.id);
  const paused = peer && pausedUntil ? `${peer.name} has notifications paused ${untilText(pausedUntil, now, timeZone)}.` : null;

  const commands = useCommands(channel, (e) => {
    e.preventDefault();
    box.current?.focus();
  });

  // Said while the line is out of view, and to someone who marks things read themselves for as long as anything is new.
  const inView = lineHere && lineSeen;
  const said = first !== null && since !== null && count > 0 && !news.dismissed && (keeps || !inView);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {said ? (
        <div className="flex shrink-0 items-center gap-3 border-b border-line bg-cta-soft px-4 py-1.5 text-sm text-cta-ink" role="status">
          <span className="min-w-0 font-medium">
            {count.toLocaleString("en-US")} new {count === 1 ? "message" : "messages"} since {sinceWhen(since, now, timeZone)}
          </span>
          {inView ? null : (
            <Button variant="link" size="sm" onClick={() => (lineHere ? scrollWithin(newLineRef.current, { block: "center" }) : go(`/messages/${channel.id}?new=${first}`))}>
              Jump to unread
            </Button>
          )}
          <Button variant="link" size="sm" className="ml-auto" onClick={markAllRead}>
            Mark as read
          </Button>
        </div>
      ) : null}
      {behind ? (
        <div className="flex shrink-0 items-center gap-3 border-b border-line bg-surface px-4 py-1.5 text-sm text-ink-2" role="status">
          You’re looking at older messages.
          <Button variant="link" size="sm" className="ml-auto" onClick={() => go(latestOf(channel.id))}>
            Go to the latest
          </Button>
        </div>
      ) : null}
      <div ref={scroller} onScroll={markIfAtBottom} className="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto [overflow-anchor:none]">
        <div role="log" aria-label={`Messages in ${channel.title}`} aria-live={announce ? "polite" : "off"} onKeyDown={list.onKeyDown} className="pb-2">
          {from ? <div ref={sentinel} className="h-px" /> : <ChannelIntro channel={channel} timeZone={timeZone} now={now} />}
          {days.map((day) => (
            // Its label stays at the top while the day is in view, and leaves with it.
            <div key={day.key}>
              <div className="sticky top-0 z-10 flex items-center px-5 py-1" role="separator" aria-label={day.label}>
                <span className="mx-auto rounded-full border border-line bg-paper px-3 py-0.5 text-xs font-medium text-ink-2 shadow-button">
                  {day.label}
                </span>
              </div>
              {day.messages.map(({ message: m, startsGroup, run }) => (
                <div key={m.id} ref={m.id === target ? targetRef : undefined}>
                  {m.id === first ? (
                    <NewLine ref={newLineRef}>
                      {catchesUp ? (
                        <Button
                          variant="link"
                          size="sm"
                          onClick={() => {
                            // One card at a time over the composer.
                            void catchUp.ask(m.id);
                          }}
                        >
                          Catch me up
                        </Button>
                      ) : null}
                    </NewLine>
                  ) : null}
                  {m.kind === "message" ? <Message message={m} startsGroup={startsGroup} item={list.item(m)} highlighted={m.id === target} /> : <ChannelLine rows={run ?? [m]} />}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
      <p className="h-5 shrink-0 truncate px-5 text-xs text-muted" aria-live={announce ? "polite" : "off"}>
        {typingLine(typing.channel === channel.id ? typing.people.filter((t) => t.id !== me.id) : []) ?? paused}
      </p>
      {channel.canPost && !channel.joined && !isDirect(channel.kind) ? <JoinBar channel={channel} onJoined={() => box.current?.focus()} /> : null}
      <BackInFirm channel={channel} onDone={() => box.current?.focus()} />
      <SpectorCard spector={spector} channelId={channel.id} thread={null} canPost={channel.canPost} rows={rows} onShared={(m) => learn([m], [])} onDone={() => box.current?.focus()} />
      <ActionItemsCard todo={todo} thread={null} onDone={() => box.current?.focus()} />
      <CatchUpCard catchUp={catchUp} inChannel rows={rows} timeZone={timeZone} onDone={() => box.current?.focus()} className="mx-4 mb-2 max-h-[min(24rem,50%)]" />
      {channel.canPost ? (
        <Composer
          key={channel.id}
          ref={box}
          channel={channel}
          data={data}
          timeZone={timeZone}
          autoFocus={autoFocus}
          onSend={(m) => {
            // Posting reads what came before.
            setNews((n) => (keeps ? settle(n) : { ...n, left: false }));
            void list.send(m);
          }}
          onSchedule={schedule}
          onCommand={commands.run}
          onAsk={
            data.spector
              ? (question, namesRecord) => {
                  void spector.ask(question, namesRecord);
                }
              : undefined
          }
          onEditLast={list.editLast}
          onFocus={onFocus}
        />
      ) : (
        <NoComposer key={channel.id} ref={box} onAsk={data.spector ? (question) => void spector.ask(question) : undefined}>
          {channel.archivedAt ? <Closed channel={channel} what="post" /> : channel.onlyView ? lookOnly(channel.onlyView, "post in it") : "You can't post in this conversation."}
        </NoComposer>
      )}
      {commands.dialogs}
    </div>
  );
}

/** What the channel says about itself: who came or went, a new topic. A run of people is one line, which names them all when asked. */
function ChannelLine({ rows }: { rows: MessageRow[] }) {
  const { me, names, now, timeZone } = useMessages();
  const [all, setAll] = useState(false);
  const { who, text, everyone } = channelLine(rows, names, me.id);
  const at = rows.at(-1)!.createdAt;
  return (
    <p className="px-5 py-1 text-sm text-muted [overflow-wrap:anywhere]">
      {everyone && !all ? (
        <button
          type="button"
          title="Show everyone"
          onClick={() => setAll(true)}
          className="rounded-sm font-medium text-ink-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
        >
          {who}
        </button>
      ) : who ? (
        <span className="font-medium text-ink-2">{everyone ? everyone.join(", ") : who}</span>
      ) : null}{" "}
      {text}{" "}
      <time dateTime={at} title={messageFullTime(at, now, timeZone)} className="text-xs">
        {messageTime(at, timeZone)}
      </time>
    </p>
  );
}
