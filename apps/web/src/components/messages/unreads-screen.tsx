"use client";

import { compareMessages, groupMessages, inConversation, isNewsTo, type MessageRow } from "@spector/core/messages";
import { CheckCheck } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { SpectorMark } from "@/components/brand/logos";
import { useShell } from "@/components/shell/shell-context";
import { Button, EmptyState } from "@/components/ui";
import { readConversation, unreadEverything } from "@/server/messages/sidebar-actions";
import type { UnreadConversations, UnreadPlace } from "@/server/messages/unreads";
import { CatchUpCard, useCatchUp } from "./catch-up";
import { useGo } from "./connection";
import { useLeftAt } from "./left";
import { useLive } from "./live";
import { Message, useList } from "./message";
import { MessagesProvider } from "./messages-provider";
import { useReadAll } from "./read-all";
import { offline, useMessages, type Place } from "./use-messages";
import { ViewFrame } from "./view-frame";

export interface UnreadsScreenProps extends UnreadConversations {
  me: { id: string; name: string };
  canModerate: boolean;
  timeZone: string;
  now: string;
  /** Whether Spector can catch them up on it. */
  catchUp?: boolean;
}

/** What's new in each of your conversations, on one page, to read and mark as read. A fresh visit starts over. */
export function UnreadsScreen(props: UnreadsScreenProps) {
  const { bfcacheId } = useRouter();
  return <Screen key={bfcacheId} {...props} />;
}

/** A conversation as it's shown here. */
interface Shown {
  place: UnreadPlace;
  /** What's new in it, as the page last read it: from its first to its last. */
  first: MessageRow;
  last: MessageRow;
  /** Marked read, here or in another window. It stays in its place, so nothing moves under you. */
  read: "saving" | "read" | null;
}

/** What the page read now, over what's shown: conversations keep their places, and what's new since goes at the end. */
function shownFrom(held: readonly Shown[], { places, messages, more }: Pick<UnreadConversations, "places" | "messages" | "more">): Shown[] {
  const now = new Map(
    places.flatMap((place): [string, Shown][] => {
      const its = messages.filter((m) => m.channelId === place.id);
      return its.length ? [[place.id, { place, first: its[0]!, last: its.at(-1)!, read: null }]] : [];
    }),
  );
  return [
    ...held.map((h): Shown => {
      if (h.read === "saving") return h;
      // One that isn't among them has been read. With more than a page of them, it may only be further on.
      return now.get(h.place.id) ?? (more ? h : { ...h, read: "read" });
    }),
    ...[...now.values()].filter((n) => !held.some((h) => h.place.id === n.place.id)),
  ];
}

function Screen(props: UnreadsScreenProps) {
  const go = useGo();
  const [shown, setShown] = useState(() => shownFrom([], props));
  const [read, setRead] = useState(props.places);
  if (read !== props.places) {
    setRead(props.places);
    setShown((held) => shownFrom(held, props));
  }
  const places = useMemo(() => shown.map(({ place: p }): Place => ({ id: p.id, kind: p.kind, title: p.where, canPost: p.canPost, onlyView: p.onlyView, onHold: p.onHold, matterId: p.matterId })), [shown]);
  return (
    <MessagesProvider
      {...props}
      places={places}
      onOpenThread={(rootId, channelId) => go(`/messages/${channelId}?thread=${rootId}`)}
      onClosed={(gone) => setShown((all) => all.filter((s) => !gone.includes(s.place.id)))}
    >
      <List {...props} shown={shown} onMark={(id, to) => setShown((all) => all.map((s) => (s.place.id === id ? { ...s, read: to } : s)))} />
    </MessagesProvider>
  );
}

function List({ places, messages, authors, asOf, more, shown, onMark, catchUp }: UnreadsScreenProps & { shown: Shown[]; onMark: (id: string, to: Shown["read"]) => void }) {
  const { rows, learn } = useMessages();
  const { reload } = useLive();
  const readAll = useReadAll();
  const scroll = useLeftAt<HTMLDivElement>();
  // The page read again has the messages of conversations that weren't here.
  useEffect(() => learn(messages, authors), [learn, messages, authors]);
  // What comes in one of these is brought here alone, and the counts elsewhere are to have it too.
  const held = useRef(rows.length);
  useEffect(() => {
    if (rows.length === held.current) return;
    held.current = rows.length;
    reload();
  }, [rows.length, reload]);
  return (
    <ViewFrame
      title="Unreads"
      back
      action={
        places.length ? (
          <Button size="sm" onClick={() => void readAll(asOf)}>
            <CheckCheck aria-hidden />
            Mark all as read
          </Button>
        ) : null
      }
    >
      <div {...scroll} className="min-h-0 flex-1 overflow-y-auto">
        {catchUp ? <CatchMeUp offered={places.length > 0} /> : null}
        {shown.length ? (
          <ul className="mx-auto flex max-w-4xl flex-col gap-5 p-5">
            {shown.map((s) => (
              <Conversation key={s.place.id} shown={s} onMark={(to) => onMark(s.place.id, to)} />
            ))}
          </ul>
        ) : (
          <EmptyState title="You’re up to date">What’s new in your conversations is here, all on one page.</EmptyState>
        )}
        {more ? <p className="px-5 pb-6 text-center text-sm text-muted">There’s more in other conversations. It comes here as you mark these as read.</p> : null}
      </div>
    </ViewFrame>
  );
}

/** Asks Spector what's in all of it. What it said stays until it's dismissed, read or not. */
function CatchMeUp({ offered }: { offered: boolean }) {
  const { me, rows, timeZone } = useMessages();
  const catchUp = useCatchUp(me.id, null);
  const ask = useRef<HTMLButtonElement>(null);
  if (!offered && !catchUp.asked) return null;
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-3 px-5 pt-5">
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
        <Button ref={ask} size="sm" onClick={() => void catchUp.ask(null)}>
          <SpectorMark size={14} />
          Catch me up
        </Button>
        What was asked of you, decided and changed. Nothing is marked as read.
      </p>
      <CatchUpCard catchUp={catchUp} rows={rows} timeZone={timeZone} onDone={() => ask.current?.focus()} />
    </div>
  );
}

/** One conversation: what's new in it, and a way to mark it read. */
function Conversation({ shown: { place: p, first, last, read }, onMark }: { shown: Shown; onMark: (to: Shown["read"]) => void }) {
  const { me, rows, timeZone, now } = useMessages();
  const { notify } = useShell();
  const { reload } = useLive();
  // What comes while you're here joins the end, unless some of what came before it isn't here. The first may be a message
  // of your own, that you marked it unread from.
  const news = useMemo(
    () => rows.filter((r) => r.channelId === p.id && inConversation(r) && (isNewsTo(me.id)(r) || r.id === first.id) && compareMessages(r, first) >= 0 && (!p.hasMore || compareMessages(r, last) <= 0)),
    [rows, p, me.id, first, last],
  );
  const days = useMemo(() => groupMessages(news, { timeZone, now }), [news, timeZone, now]);
  const list = useList(news, { channelId: p.id, toEnd: () => undefined, focus: () => undefined, onUnread: () => undefined });
  const count = p.hasMore ? p.unread : news.length;

  const mark = async () => {
    onMark("saving");
    // As far as what's been here to read, and with more in it than that, as it was when the page was read.
    const upTo = [last, ...news].toSorted(compareMessages).at(-1)!;
    const r = await readConversation(p.id, { message: p.hasMore ? p.newest : upTo.id }).catch(offline("Nothing was marked as read."));
    onMark(r.ok ? "read" : null);
    if (r.ok) reload();
    else notify(r.error, { tone: "danger" });
  };
  const undo = async () => {
    onMark("saving");
    const r = await unreadEverything({ places: [{ id: p.id, was: p.was }], threads: [] }).catch(offline("It’s still marked as read."));
    onMark(r.ok ? null : "read");
    if (r.ok) reload();
    else notify(r.error, { tone: "danger" });
  };
  return (
    <li className="rounded-lg border border-line bg-paper">
      <header className="flex items-center gap-3 py-2 pr-3 pl-5">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[15px] font-semibold text-ink">
            <Link href={`/messages/${p.id}?new=${first.id}`} className="rounded-sm outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
              {p.where}
            </Link>
          </h2>
          <p role="status" className="truncate text-xs text-muted">
            {read ? "Marked as read" : `${count} new ${count === 1 ? "message" : "messages"}`}
          </p>
        </div>
        {/* One button, so the keyboard stays on it. */}
        <Button variant={read ? "ghost" : "secondary"} size="sm" onClick={() => void (read ? undo() : mark())}>
          {read ? "Undo" : "Mark as read"}
          <span className="sr-only">: {p.where}</span>
        </Button>
      </header>
      {read ? null : (
        <div role="log" aria-label={`New in ${p.where}`} onKeyDown={list.onKeyDown} className="border-t border-line py-2">
          {days.map((day) => (
            <div key={day.key}>
              {day.label === "Today" ? null : <p className="px-5 pt-2 text-xs font-medium text-muted">{day.label}</p>}
              {day.messages.map(({ message: m, startsGroup }) => (
                <Message key={m.id} message={m} startsGroup={startsGroup} item={{ ...list.item(m), onUnread: undefined }} />
              ))}
            </div>
          ))}
          {p.hasMore ? (
            <Link href={`/messages/${p.id}?new=${first.id}`} className="mx-5 my-2 inline-block rounded-sm text-sm text-cta-ink outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
              See all {p.unread.toLocaleString("en-US")} in {p.where}
            </Link>
          ) : null}
        </div>
      )}
    </li>
  );
}
