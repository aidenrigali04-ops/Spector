"use client";

import { isAfter, peopleLine, threadIn } from "@spector/core/messages";
import { Bell, BellOff } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Button, EmptyState, IconButton } from "@/components/ui";
import { scrollWithin } from "@/lib/scroll-within";
import type { ComposerData } from "@/server/messages/panels";
import { composerFor, moreThreads } from "@/server/messages/thread-actions";
import type { FollowedThread, FollowedThreads } from "@/server/messages/threads";
import { Composer, type ComposerHandle } from "./composer";
import { heldDraft } from "./drafts";
import { useLeftAt } from "./left";
import { Message } from "./message";
import { MessagesProvider } from "./messages-provider";
import { SpectorCard, useSpector } from "./spector";
import { Replies, useThread, type ThreadApi } from "./thread";
import { hasFiles } from "./uploads";
import { offline, useMessages, type Place } from "./use-messages";

export interface ThreadsScreenProps extends FollowedThreads {
  me: { id: string; name: string };
  canModerate: boolean;
  timeZone: string;
  now: string;
}

/** The threads you follow, the latest reply first: what's new in each, and a place to answer. A fresh visit starts over. */
export function ThreadsScreen(props: ThreadsScreenProps) {
  const { bfcacheId } = useRouter();
  return <Screen key={bfcacheId} {...props} />;
}

const placeOf = (t: FollowedThread): Place => ({ id: t.channelId, kind: t.kind, title: t.where, canPost: t.canPost, onlyView: t.onlyView, onHold: t.onHold, matterId: t.matterId });

function Screen(props: ThreadsScreenProps) {
  // The order holds while you're here, so nothing moves under you.
  const [shown, setShown] = useState(props.threads);
  const places = useMemo(() => [...new Map(shown.map((t) => [t.channelId, placeOf(t)])).values()], [shown]);
  return (
    <MessagesProvider {...props} places={places} onOpenThread={() => undefined} onClosed={(gone) => setShown((all) => all.filter((t) => !gone.includes(t.channelId)))}>
      <List {...props} shown={shown} onShow={setShown} />
    </MessagesProvider>
  );
}

function List({ threads, messages, authors, hasMore, asOf, shown, onShow }: ThreadsScreenProps & { shown: FollowedThread[]; onShow: (threads: FollowedThread[]) => void }) {
  const { learn } = useMessages();
  const { ref: scroller, onScroll } = useLeftAt<HTMLDivElement>();
  const [since] = useState(asOf);
  const [more, setMore] = useState(hasMore);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const missing = (list: FollowedThread[]) => list.filter((t) => !shown.some((s) => s.rootId === t.rootId));
  const waiting = missing(threads).filter((t) => isAfter(t.lastReplyAt, since));
  const showWaiting = () => {
    learn(messages, authors);
    onShow([...waiting, ...shown]);
    scroller.current?.scrollTo({ top: 0 });
  };
  const showMore = async () => {
    setBusy(true);
    const r = await moreThreads(shown.at(-1)!.lastReplyAt).catch(offline("More threads weren't loaded."));
    setBusy(false);
    setProblem(r.ok ? null : r.error);
    if (!r.ok) return;
    learn(r.data.messages, r.data.authors);
    onShow([...shown, ...missing(r.data.threads)]);
    setMore(r.data.hasMore);
  };
  return (
    <div ref={scroller} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto">
      {waiting.length ? (
        <div role="status" className="sticky top-0 z-20 flex justify-center py-2">
          <Button size="sm" onClick={showWaiting}>
            {waiting.length === 1 ? "1 more thread has new replies" : `${waiting.length} more threads have new replies`}
          </Button>
        </div>
      ) : null}
      {shown.length ? (
        <ul className="mx-auto flex max-w-4xl flex-col gap-5 p-5">
          {shown.map((t) => (
            <ThreadCard key={t.rootId} thread={t} scroller={scroller} />
          ))}
        </ul>
      ) : waiting.length ? null : (
        <EmptyState title="No threads yet">A thread you start, reply in or are mentioned in stays here, with what’s new in it.</EmptyState>
      )}
      {more && shown.length ? (
        <div className="flex flex-col items-center gap-2 pb-6">
          <Button loading={busy} onClick={() => void showMore()}>
            Show more threads
          </Button>
          {problem ? (
            <p role="alert" className="text-sm text-danger">
              {problem}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** One thread: where it is and who's in it, its first message, what's new, and a reply. */
function ThreadCard({ thread: t, scroller }: { thread: FollowedThread; scroller: RefObject<HTMLDivElement | null> }) {
  const { me, names } = useMessages();
  const box = useRef<ComposerHandle>(null);
  const end = useRef<HTMLDivElement>(null);
  const thread = useThread(t.channelId, t.rootId, t, box, () => requestAnimationFrame(() => scrollWithin(end.current, { block: "nearest" })));
  const { root, replies, following, problem, follow, list, seen } = thread;

  // Read when its end is on screen, as replies arrive and when the tab comes back.
  const [ended, setEnded] = useState(false);
  useEffect(() => {
    const el = end.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setEnded(Boolean(e?.isIntersecting)), { root: scroller.current });
    io.observe(el);
    return () => io.disconnect();
  }, [scroller]);
  const look = useCallback(() => {
    if (ended) seen();
  }, [ended, seen]);
  useEffect(() => {
    look();
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, [look]);

  const people = [root, ...replies].flatMap((r) => (r?.authorId ? [r.authorId] : []));
  const name = threadIn(t.where);
  return (
    <li className="rounded-lg border border-line bg-paper">
      <header className="flex items-center gap-2 border-b border-line py-2 pr-3 pl-5">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[15px] font-semibold text-ink">
            <Link href={`/messages/${t.channelId}?thread=${t.rootId}`} aria-label={name} className="rounded-sm outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
              {t.where === "You" ? "Yourself" : t.where}
            </Link>
          </h2>
          <p className="truncate text-xs text-muted">{peopleLine([...people, ...(root?.replyAuthors ?? [])], names, me.id)}</p>
        </div>
        <IconButton label={following ? "Turn off notifications for replies" : "Get notified about new replies"} onClick={() => void follow()}>
          {following ? <Bell /> : <BellOff />}
        </IconButton>
      </header>
      <div role="log" aria-label={name} onKeyDown={list.onKeyDown} className="py-2">
        {root ? <Message message={root} startsGroup item={list.item(root)} inThread /> : null}
        <Replies thread={thread} />
      </div>
      {problem ? (
        <p role="alert" className="px-5 pb-2 text-sm text-danger">
          {problem}
        </p>
      ) : null}
      {t.canPost ? <Reply thread={t} api={thread} box={box} /> : null}
      <div ref={end} className="h-px" />
    </li>
  );
}

/** A thread's reply field: a line until it's used, or open when something was left in it. */
function Reply({ thread: t, api, box }: { thread: FollowedThread; api: ThreadApi; box: RefObject<ComposerHandle | null> }) {
  const { timeZone, me, learn } = useMessages();
  const spector = useSpector(me.id, t.channelId, t.rootId);
  const [open, setOpen] = useState<"used" | "left" | null>(() => (t.draft?.text || heldDraft(t.rootId).text || hasFiles(t.rootId) ? "left" : null));
  // Typing starts at once; whom @ offers arrives a moment later.
  const [loaded, setData] = useState<ComposerData | null>(null);
  useEffect(() => {
    if (!open) return;
    let here = true;
    void composerFor(t.channelId)
      .then((r) => here && r.ok && setData({ ...r.data, draft: t.draft }))
      .catch(() => undefined);
    return () => {
      here = false;
    };
  }, [open, t.channelId, t.draft]);
  if (!open)
    return (
      <div className="px-4 pb-4">
        <button
          type="button"
          onClick={() => setOpen("used")}
          aria-label={`Reply to the t${threadIn(t.where).slice(1)}`}
          className="h-9 w-full rounded-md border border-line-strong bg-card px-3 text-left text-[15px] text-muted shadow-button outline-none hover:bg-surface focus-visible:ring-2 focus-visible:ring-ring"
        >
          Reply…
        </button>
      </div>
    );
  return (
    <>
      <SpectorCard
        spector={spector}
        channelId={t.channelId}
        thread={t.rootId}
        canPost={t.canPost}
        rows={[...(api.root ? [api.root] : []), ...api.replies]}
        onShared={(m) => learn([m], [])}
        onDone={() => box.current?.focus()}
        className="max-h-96"
      />
      <Composer
        ref={box}
        channel={{ id: t.channelId, kind: t.kind, title: t.where, memberCount: t.memberCount }}
        thread={t.rootId}
        data={loaded ?? { people: [], draft: t.draft }}
        timeZone={timeZone}
        autoFocus={open === "used"}
        onSend={api.send}
        // Until it's known whether Spector can be asked, a message to it is a question: never a reply that everyone sees.
        onAsk={!loaded || loaded.spector ? (question, namesRecord) => void spector.ask(question, namesRecord) : undefined}
        onEditLast={api.list.editLast}
      />
    </>
  );
}
