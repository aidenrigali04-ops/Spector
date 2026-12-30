"use client";

import { compareMessages, firstUnreadReply, groupMessages, isAfter, isDirect, repliesLabel, type MessageRow, type Typed } from "@spector/core/messages";
import { Bell, BellOff, ChevronLeft, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type Ref, type RefObject } from "react";
import { Button, IconButton } from "@/components/ui";
import { cn } from "@/lib/cn";
import { scrollWithin } from "@/lib/scroll-within";
import type { ChannelView } from "@/server/messages/channel";
import type { ComposerData } from "@/server/messages/panels";
import type { ThreadPage } from "@/server/messages/threads";
import { earlierReplies, followThread, markUnread, openThread, readThread } from "@/server/messages/thread-actions";
import { ActionItemsCard, useActionItems } from "./action-items";
import { Composer, type ComposerHandle, type Outgoing } from "./composer";
import { useLive } from "./live";
import { Message, NewLine, useList } from "./message";
import { Closed } from "./goes-on";
import { NoComposer } from "./no-composer";
import { BACK } from "./phone";
import { SpectorCard, useSpector } from "./spector";
import { SpectorMenu } from "./spector-menu";
import { lookOnly, offline, useMessages } from "./use-messages";

/** A thread as it was read. */
interface Held {
  /** The first reply that's loaded, when there are others before it. */
  first: MessageRow | null;
  following: boolean;
  /** The first reply that was new. */
  news: string | null;
  /** Marked unread from here: being on screen doesn't read it again until you reply, or come back to it. */
  left: boolean;
}

export type ThreadStart = Pick<ThreadPage, "hasOlder" | "following" | "readAt">;

const heldFrom = (replies: readonly MessageRow[], { hasOlder, following, readAt }: ThreadStart): Held => ({
  first: hasOlder ? (replies[0] ?? null) : null,
  following,
  news: following ? firstUnreadReply(replies, readAt) : null,
  left: false,
});

/**
 * A thread's messages and what can be done with them, in its panel or in the Threads view. The rows are the screen's
 * own; this knows how far back the thread is loaded, whether you follow it and how far you've read.
 */
export function useThread(channelId: string, rootId: string, start: ThreadStart | null, box: RefObject<ComposerHandle | null>, toEnd: () => void) {
  const { rows, learn, say } = useMessages();
  const { reload } = useLive();
  const [held, setHeld] = useState(() => start && heldFrom(rows.filter((r) => r.threadParentId === rootId), start));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const readTo = useRef(start?.readAt ?? null);

  const first = held?.first ?? null;
  const root = rows.find((r) => r.id === rootId);
  const replies = useMemo(() => rows.filter((r) => r.threadParentId === rootId && (Boolean(r.pending) || !first || compareMessages(r, first) >= 0)), [rows, rootId, first]);
  const newest = replies.findLast((r) => !r.pending);
  const following = held?.following ?? false;
  const left = held?.left ?? false;

  /** Takes in the thread once it's read. */
  const begin = useCallback(
    (page: ThreadPage) => {
      learn(page.messages, page.authors);
      readTo.current = page.readAt;
      setProblem(null);
      setHeld(heldFrom(page.messages.slice(1), page));
    },
    [learn],
  );
  const showEarlier = async () => {
    if (!first) return;
    setBusy(true);
    const r = await earlierReplies(rootId, first.id).catch(offline("Earlier replies weren't loaded."));
    setBusy(false);
    setProblem(r.ok ? null : r.error);
    if (!r.ok) return;
    learn(r.data.messages, r.data.authors);
    setHeld((h) => h && { ...h, first: r.data.hasOlder ? (r.data.messages[0] ?? null) : null });
  };
  /** Its newest reply has been on screen. */
  const seen = useCallback(() => {
    if (!following || left || !newest || document.visibilityState !== "visible") return;
    const before = readTo.current;
    if (before && !isAfter(newest.createdAt, before)) return;
    readTo.current = newest.createdAt;
    // Offline, it isn't read yet: it is the next time it's looked at.
    void readThread(newest.id).then(reload).catch(() => void (readTo.current = before));
  }, [following, left, newest, reload]);
  const follow = async () => {
    const to = !following;
    const set = (on: boolean) => setHeld((h) => h && { ...h, following: on });
    set(to);
    const r = await followThread(rootId, to).catch(offline("Nothing changed."));
    setProblem(r.ok ? null : r.error);
    if (r.ok) reload();
    else set(!to);
  };

  const list = useList(useMemo(() => (root ? [root, ...replies] : replies), [root, replies]), {
    channelId,
    thread: rootId,
    toEnd,
    focus: () => box.current?.focus(),
    onUnread: (m) => {
      const unread = held && { ...held, following: true, news: m.id, left: true };
      setHeld(unread);
      void markUnread(m.id, true)
        .catch(offline("Nothing changed."))
        .then((r) => {
          say(m.id, r.ok ? null : r.error);
          if (r.ok) reload();
          else setHeld((h) => (h === unread ? held : h));
        });
    },
  });
  // Whoever replies follows the thread, and is reading it.
  const send = (m: Outgoing) => {
    setHeld((h) => h && { ...h, left: false });
    void list.send(m).then((stored) => {
      if (!stored) return;
      readTo.current = stored.createdAt;
      setHeld((h) => h && { ...h, following: true });
    });
  };
  return { root, replies, held, following, busy, problem, setProblem, begin, showEarlier, seen, follow, list, send };
}

export type ThreadApi = ReturnType<typeof useThread>;

/** A thread's replies, under how many there are. `spot` is where it opens: the reply a link leads to, or the New line. */
export function Replies({ thread: { root, replies, held, busy, showEarlier, list }, marked = null, spot }: { thread: ThreadApi; marked?: string | null; spot?: Ref<HTMLDivElement> }) {
  const { timeZone, now } = useMessages();
  const grouped = useMemo(() => groupMessages(replies, { timeZone, now }).flatMap((d) => d.messages), [replies, timeZone, now]);
  if (!replies.length) return null;
  const at = marked && replies.some((r) => r.id === marked) ? marked : (held?.news ?? null);
  return (
    <>
      <div className="flex items-center gap-2 px-5 pt-2 text-xs text-muted">
        {root?.replyCount ? repliesLabel(root.replyCount) : null}
        <span aria-hidden className="h-px flex-1 bg-line" />
      </div>
      {held?.first ? (
        <Button variant="link" size="sm" className="mx-5 mt-1" loading={busy} onClick={() => void showEarlier()}>
          Show earlier replies
        </Button>
      ) : null}
      {grouped.map(({ message: m, startsGroup }) => (
        <div key={m.id} ref={m.id === at ? spot : undefined}>
          {m.id === held?.news ? <NewLine /> : null}
          <Message message={m} startsGroup={startsGroup} item={list.item(m)} highlighted={m.id === marked} inThread />
        </div>
      ))}
    </>
  );
}

/** The open thread, beside its conversation: the first message, the replies, and a composer for yours. */
export function Thread({
  channel,
  data,
  rootId,
  page,
  marked,
  again,
  announce,
  box,
  autoFocus,
  onFocus,
  onClose,
}: {
  channel: ChannelView;
  data: ComposerData;
  rootId: string;
  /** The thread as the page read it, when a link opened it. Otherwise it's read now. */
  page: ThreadPage | null;
  /** The reply a link leads to, shown highlighted. */
  marked: string | null;
  /** Goes up by one to show that reply again. */
  again: number;
  /** Whether a screen reader says replies as they come. */
  announce: boolean;
  box: RefObject<ComposerHandle | null>;
  autoFocus: boolean;
  onFocus: () => void;
  onClose: () => void;
}) {
  const { timeZone, me, learn, rows } = useMessages();
  const spector = useSpector(me.id, channel.id, rootId);
  const todo = useActionItems(me.id, channel.id, rootId);
  const scroller = useRef<HTMLDivElement>(null);
  const spot = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<Typed | null | undefined>(page?.draft);
  const [tries, setTries] = useState(0);
  const thread = useThread(channel.id, rootId, page, box, () => scroller.current?.scrollTo({ top: 0 }));
  const { root, replies, held, following, problem, setProblem, begin, seen, follow, list, send } = thread;
  const loaded = held !== null;

  useEffect(() => {
    if (loaded) return;
    let here = true;
    void openThread(rootId)
      .catch(offline("The thread wasn't opened."))
      .then((r) => {
        if (!here) return;
        if (!r.ok) return setProblem(r.error);
        setDraft(r.data.draft);
        begin(r.data);
      });
    return () => {
      here = false;
    };
  }, [loaded, rootId, tries, begin, setProblem]);

  useEffect(() => {
    if (loaded) scrollWithin(spot.current, { block: "center" });
  }, [loaded, again]);
  // Read when seen: at the bottom, as replies arrive and when the tab comes back.
  const seenAtBottom = useCallback(() => {
    if (loaded && scroller.current && Math.abs(scroller.current.scrollTop) < 8) seen();
  }, [loaded, seen]);
  useEffect(() => {
    seenAtBottom();
    document.addEventListener("visibilitychange", seenAtBottom);
    return () => document.removeEventListener("visibilitychange", seenAtBottom);
  }, [seenAtBottom]);

  return (
    <aside
      aria-label="Thread"
      onKeyDown={(e) => {
        if (e.key !== "Escape" || e.shiftKey || e.defaultPrevented) return;
        e.preventDefault();
        onClose();
      }}
      className="flex min-h-0 w-[min(25rem,45cqw)] shrink-0 flex-col border-l border-line bg-paper @max-[46rem]:w-full @max-[46rem]:border-l-0"
    >
      <header className="flex h-[53px] shrink-0 items-center gap-1 border-b border-line pr-3 pl-5">
        {/* Over the conversation it has the way back to it, and beside it a way to close. */}
        <button type="button" aria-label="Back to the conversation" onClick={onClose} className={cn(BACK, "hidden @max-[46rem]:inline-flex")}>
          <ChevronLeft aria-hidden />
        </button>
        <h2 className="shrink-0 text-[17px] font-semibold text-ink">Thread</h2>
        <p className="min-w-0 flex-1 truncate pl-1 text-sm text-muted">{channel.title}</p>
        {replies.length ? (
          <SpectorMenu
            choices={[
              ...(data.spector ? [{ name: "Summarize this thread", does: () => void spector.ask(null) }] : []),
              ...(data.tasks && !isDirect(channel.kind) ? [{ name: "Find action items", does: () => void todo.ask() }] : []),
            ]}
          />
        ) : null}
        {held ? (
          <IconButton label={following ? "Turn off notifications for replies" : "Get notified about new replies"} onClick={() => void follow()}>
            {following ? <Bell /> : <BellOff />}
          </IconButton>
        ) : null}
        <IconButton label="Close thread" shortcut="⌘." onClick={onClose} className="@max-[46rem]:hidden">
          <X />
        </IconButton>
      </header>
      {/* Laid out from its foot, like the conversation. A short thread starts at the top. */}
      <div ref={scroller} onScroll={seenAtBottom} className="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto [overflow-anchor:none]">
        <div role="log" aria-label="Messages in the thread" aria-live={announce ? "polite" : "off"} onKeyDown={list.onKeyDown} className="mb-auto pt-2 pb-4">
          {root ? <Message message={root} startsGroup item={list.item(root)} inThread /> : null}
          {loaded ? <Replies thread={thread} marked={marked} spot={spot} /> : problem ? null : <p className="px-5 py-3 text-sm text-muted">Loading replies…</p>}
          {problem ? (
            <p role="alert" className="flex items-center gap-2 px-5 py-3 text-sm text-danger">
              {problem}
              {loaded ? null : (
                <Button
                  variant="link"
                  size="sm"
                  onClick={() => {
                    setProblem(null);
                    setTries((n) => n + 1);
                  }}
                >
                  Try again
                </Button>
              )}
            </p>
          ) : null}
        </div>
      </div>
      <SpectorCard spector={spector} channelId={channel.id} thread={rootId} canPost={channel.canPost} rows={rows} onShared={(m) => learn([m], [])} onDone={() => box.current?.focus()} />
      <ActionItemsCard todo={todo} thread={rootId} onDone={() => box.current?.focus()} />
      {channel.canPost ? (
        <Composer ref={box} channel={channel} thread={rootId} data={{ ...data, draft }} timeZone={timeZone} autoFocus={autoFocus} onSend={send} onAsk={data.spector ? (question, namesRecord) => void spector.ask(question, namesRecord) : undefined} onEditLast={list.editLast} onFocus={onFocus} />
      ) : (
        <NoComposer ref={box} onAsk={data.spector ? (question) => void spector.ask(question) : undefined}>
          {channel.archivedAt ? <Closed channel={channel} what="reply" /> : channel.onlyView ? lookOnly(channel.onlyView, "reply in it") : "You can't reply in this conversation."}
        </NoComposer>
      )}
    </aside>
  );
}
