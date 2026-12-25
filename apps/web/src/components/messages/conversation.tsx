"use client";

import {
  groupMessages,
  MESSAGE_LIMIT,
  mergeMessages,
  messageFullTime,
  messageTime,
  newLinePosition,
  parseMarkup,
  quickReactions,
  reactionShortcut,
  toMarkup,
  unreadCount,
  type MentionPick,
  type MessageRow,
} from "@spector/core/messages";
import { Link2, MoreHorizontal, Pencil, Pin, PinOff, SmilePlus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Avatar, Button, Dialog, IconButton, Menu, MenuContent, MenuItem, MenuTrigger, Tip } from "@/components/ui";
import { cn } from "@/lib/cn";
import { scrollWithin } from "@/lib/scroll-within";
import {
  deleteMessage,
  editMessage,
  markRead,
  olderMessages,
  pin,
  postMessage,
  postWithFiles,
  react,
  rememberChannel,
  scheduleMessage,
  setTyping,
  type RecordPreview,
  type Result,
} from "@/server/messages/actions";
import type { ChannelView } from "@/server/messages/channel";
import type { Author, HistoryPage } from "@/server/messages/history";
import type { ComposerData } from "@/server/messages/panels";
import { ChannelIntro } from "./channel-intro";
import { Composer, type Outgoing } from "./composer";
import { EmojiPicker } from "./emoji-picker";
import { usedEmoji, useEmojiPrefs } from "./emoji-prefs";
import { typingLine, useLive, type LiveMessage } from "./live";
import { MessageBody } from "./message-body";
import { MessageFiles } from "./message-files";
import { dropUnsent, failUnsent, keepUnsent, readUnsent, settleUnsent } from "./outbox";
import { RecordCard, recordHrefs, useRecordPreviews } from "./record-previews";

export interface ConversationProps {
  channel: ChannelView;
  initial: HistoryPage;
  composer: ComposerData;
  /** The message a copied link names, shown highlighted. */
  target?: string | null;
  me: { id: string; name: string };
  /** Owners and admins may delete anyone's message. */
  canModerate: boolean;
  timeZone: string;
  now: string;
}

/**
 * One conversation: its history (newest at the bottom, older pages loading while scrolling up without the view
 * jumping), the New line above the first unread message, and the composer. Sends show at once and are kept once,
 * however the stored row arrives (mergeMessages).
 */
export function Conversation({ channel, initial, composer: data, target, me, canModerate, timeZone, now }: ConversationProps) {
  const router = useRouter();
  const [rows, setRows] = useState<MessageRow[]>(initial.messages);
  const [authors, setAuthors] = useState(() => new Map(initial.authors.map((a) => [a.id, a.name])));
  const [hasOlder, setHasOlder] = useState(initial.hasOlder);
  const [editing, setEditing] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const scroller = useRef<HTMLDivElement>(null);
  const composer = useRef<{ focus: () => void }>(null);
  const newLineRef = useRef<HTMLDivElement>(null);
  const sentinel = useRef<HTMLDivElement>(null);
  const loadingOlder = useRef(false);
  const retryOlder = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [olderRetries, setOlderRetries] = useState(0);
  const lastMarked = useRef<string | null>(channel.lastReadMessageId);

  // The New line stays where it was when the conversation opened, until you leave it.
  const [newLine] = useState(() => newLinePosition(initial.messages, channel.lastReadMessageId, me.id));
  const [newCount] = useState(() => unreadCount(initial.messages, channel.lastReadMessageId, me.id));
  const [newLineVisible, setNewLineVisible] = useState(true);
  const [bannerGone, setBannerGone] = useState(false);

  // Opened at an old message, with newer ones below what's loaded: nothing joins the end until you go to the latest.
  const behind = Boolean(initial.hasNewer);
  const channels = useMemo(() => new Map(data.channels.map((c) => [c.name, c.id])), [data.channels]);
  const previews = useRecordPreviews(rows);
  const { recent } = useEmojiPrefs();
  const quick = useMemo(() => quickReactions(recent), [recent]);

  const clock = useMemo(() => new Date(now), [now]);
  const items = useMemo(() => groupMessages(rows, { timeZone, now: clock }), [rows, timeZone, clock]);

  const learnAuthors = useCallback((list: Author[]) => {
    if (!list.length) return;
    setAuthors((m) => {
      const next = new Map(m);
      for (const a of list) next.set(a.id, a.name);
      return next;
    });
  }, []);

  useEffect(() => {
    void rememberChannel(channel.id).catch(() => undefined);
  }, [channel.id]);

  // Live: rows for this conversation merge in place, once each, in order. The stream starts from when this page was
  // read, and from where it got to when the conversation is on screen again.
  const { follow, typing } = useLive();
  const upTo = useRef(initial.asOf);
  const onLive = useEffectEvent(({ message, people }: LiveMessage) => {
    if (message.channelId !== channel.id) return;
    learnAuthors(people);
    setRows((held) => {
      // A change to a message from before the loaded pages belongs to a page not asked for yet; placing it
      // here would leave a gap above it. It arrives with its page.
      const oldest = held.find((r) => !r.pending);
      const known = held.some((r) => r.id === message.id);
      if (behind && !known) return held;
      if (hasOlder && !known && oldest && Date.parse(message.createdAt) < Date.parse(oldest.createdAt)) return held;
      return mergeMessages(held, [message]);
    });
  });
  useEffect(() => follow(channel.id, upTo, (m) => onLive(m)), [follow, channel.id]);

  // Read when seen: settling at the bottom marks the newest message read.
  const newest = [...rows].reverse().find((r) => !r.pending);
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
  const markIfAtBottom = useCallback(() => {
    const el = scroller.current;
    if (!el || behind || document.visibilityState !== "visible") return;
    if (Math.abs(el.scrollTop) < 8) readUpTo(newest?.id);
  }, [newest?.id, readUpTo, behind]);
  useEffect(markIfAtBottom, [markIfAtBottom]);

  // Older pages while scrolling up. The list is laid out bottom first, so adding above never moves the view.
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !hasOlder) return;
    const io = new IntersectionObserver(
      async ([entry]) => {
        if (!entry?.isIntersecting || loadingOlder.current) return;
        const oldest = rows.find((r) => !r.pending);
        if (!oldest) return;
        loadingOlder.current = true;
        const r = await olderMessages(channel.id, oldest.id).catch(() => null);
        loadingOlder.current = false;
        if (!r?.ok) {
          // A page that didn't arrive is asked for again, if its place is still in view by then.
          clearTimeout(retryOlder.current);
          retryOlder.current = setTimeout(() => setOlderRetries((n) => n + 1), 1_500);
          return;
        }
        learnAuthors(r.data.authors);
        setRows((held) => mergeMessages(held, r.data.messages));
        setHasOlder(r.data.hasOlder);
      },
      { root: scroller.current, rootMargin: "600px 0px 0px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [hasOlder, rows, channel.id, learnAuthors, olderRetries]);
  useEffect(() => () => clearTimeout(retryOlder.current), []);

  useEffect(() => {
    const el = newLineRef.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setNewLineVisible(Boolean(e?.isIntersecting)), { root: scroller.current });
    io.observe(el);
    return () => io.disconnect();
  }, [newLine]);

  // A copied link opens at its message, in the middle of the view.
  const targetRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (target) scrollWithin(targetRef.current, { block: "center" });
  }, [target]);

  // Esc marks the conversation read (when nothing else is using it).
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || e.shiftKey || e.defaultPrevented || editing || deleting) return;
      readUpTo(newest?.id);
      setBannerGone(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editing, deleting, newest?.id, readUpTo]);

  /** Sends a row (new, or one that failed) and keeps it on screen, and in this tab, until the server has it. */
  const deliver = useCallback(
    async (from: MessageRow) => {
      const row: MessageRow = { ...from, createdAt: new Date().toISOString(), pending: "sending" };
      const clientMsgId = row.clientMsgId!;
      setRows((held) => mergeMessages(held.filter((r) => r.id !== row.id), [row]));
      keepUnsent(me.id, row);
      void setTyping(channel.id, false).catch(() => undefined);
      scroller.current?.scrollTo({ top: 0 });
      let r: Result<MessageRow>;
      try {
        r = row.files?.length
          ? await postWithFiles(channel.id, row.body, row.bodyText, clientMsgId, row.files.map((f) => f.id))
          : await postMessage(channel.id, row.body, row.bodyText, clientMsgId);
      } catch {
        r = { ok: false, error: "You're offline. The message wasn't sent." };
      }
      if (r.ok) {
        const stored = r.data;
        dropUnsent(me.id, channel.id, clientMsgId);
        setRows((held) => mergeMessages(held, [stored]));
        setErrors((e) => {
          const next = { ...e };
          delete next[row.id];
          return next;
        });
        // Sent from an old message's view: the latest is where it is.
        if (behind) router.push(`/messages/${channel.id}`);
      } else {
        const error = r.error;
        failUnsent(me.id, row, error);
        setRows((held) => held.map((m) => (m.id === row.id ? { ...m, pending: "failed" } : m)));
        setErrors((e) => ({ ...e, [row.id]: error }));
      }
    },
    [channel.id, me.id, behind, router],
  );

  // A message the server has is let go, however its row got here: a dropped connection can lose the answer alone.
  useEffect(() => settleUnsent(me.id, channel.id, rows), [me.id, channel.id, rows]);

  /** Shows a change at once, and puts the message back as it was if it's refused. */
  const change = async (before: MessageRow, after: MessageRow, write: () => Promise<Result<MessageRow>>) => {
    setRows((held) => held.map((m) => (m.id === before.id ? after : m)));
    const r = await write().catch((): Result<MessageRow> => ({ ok: false, error: "You're offline. That wasn't saved." }));
    setRows((held) => (r.ok ? mergeMessages(held, [r.data]) : held.map((m) => (m.id === before.id ? before : m))));
    setErrors((e) => {
      const next = { ...e };
      if (r.ok) delete next[before.id];
      else next[before.id] = r.error;
      return next;
    });
  };
  const toggleReaction = (m: MessageRow, emoji: string) => {
    const on = !m.reactions?.some((x) => x.emoji === emoji && x.users.includes(me.id));
    if (on) usedEmoji(emoji);
    const had = m.reactions ?? [];
    const reactions = on
      ? had.some((x) => x.emoji === emoji)
        ? had.map((x) => (x.emoji === emoji ? { ...x, users: [...x.users, me.id] } : x))
        : [...had, { emoji, users: [me.id] }]
      : had.map((x) => (x.emoji === emoji ? { ...x, users: x.users.filter((u) => u !== me.id) } : x)).filter((x) => x.users.length);
    void change(m, { ...m, reactions }, () => react(m.id, emoji, on));
  };
  const togglePin = (m: MessageRow) => void change(m, { ...m, pinned: !m.pinned }, () => pin(m.id, !m.pinned));

  const send = ({ text, mentions, files }: Outgoing) => {
    // "+:eyes:" alone reacts to the last message instead of sending.
    const reaction = files.length ? null : reactionShortcut(text);
    const last = [...rows].reverse().find((r) => r.kind === "message" && !r.deletedAt && !r.pending);
    if (reaction && last) {
      if (!last.reactions?.some((x) => x.emoji === reaction.char && x.users.includes(me.id))) toggleReaction(last, reaction.char);
      return;
    }
    const clientMsgId = crypto.randomUUID();
    void deliver({
      id: `pending-${clientMsgId}`,
      channelId: channel.id,
      authorId: me.id,
      authorKind: "member",
      kind: "message",
      body: parseMarkup(text, mentions),
      bodyText: text,
      clientMsgId,
      createdAt: "",
      editedAt: null,
      deletedAt: null,
      files,
    });
  };
  const schedule = async ({ text, mentions }: Outgoing, at: string) => {
    const r = await scheduleMessage(channel.id, parseMarkup(text, mentions), text, at).catch(() => null);
    return r ? (r.ok ? null : r.error) : "You're offline. The message wasn't scheduled.";
  };

  // What the page went away with comes back: a send it cut off goes out again, a failed one waits for Retry.
  useEffect(() => {
    const restore = setTimeout(() => {
      for (const { row, error } of readUnsent(me.id, channel.id)) {
        if (row.pending === "sending" && row.clientMsgId) {
          void deliver(row);
          continue;
        }
        setRows((held) => mergeMessages(held, [row]));
        if (error) setErrors((e) => ({ ...e, [row.id]: error }));
      }
    }, 0);
    return () => clearTimeout(restore);
  }, [me.id, channel.id, deliver]);

  const editLast = () => {
    const mine = [...rows].reverse().find((r) => r.authorId === me.id && r.kind === "message" && !r.deletedAt && !r.pending);
    if (mine) setEditing(mine.id);
  };

  const saveEdit = async (id: string, text: string, mentions: MentionPick[]) => {
    const r = await editMessage(id, parseMarkup(text, mentions), text).catch((): Result<MessageRow> => ({ ok: false, error: "You're offline. The edit wasn't saved." }));
    if (r.ok) {
      setRows((held) => mergeMessages(held, [r.data]));
      setEditing(null);
      composer.current?.focus();
    } else {
      setErrors((e) => ({ ...e, [id]: r.error }));
    }
  };

  const confirmDelete = async () => {
    const id = deleting;
    if (!id) return;
    if (id.startsWith("pending-")) {
      dropUnsent(me.id, channel.id, id.slice("pending-".length));
      setRows((held) => held.filter((r) => r.id !== id));
      setDeleting(null);
      return;
    }
    const r = await deleteMessage(id);
    setDeleting(null);
    if (r.ok) {
      const at = new Date().toISOString();
      setRows((held) => held.map((m) => (m.id === id ? { ...m, body: { type: "doc", content: [] }, bodyText: "", deletedAt: at } : m)));
    } else {
      setErrors((e) => ({ ...e, [id]: r.error }));
    }
    composer.current?.focus();
  };

  const firstNew = rows.find((r) => r.id === newLine);
  const showBanner = Boolean(newLine && firstNew && !newLineVisible && !bannerGone && newCount > 0);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {showBanner ? (
        <div className="flex shrink-0 items-center gap-3 border-b border-line bg-cta-soft px-4 py-1.5 text-sm text-cta-ink" role="status">
          <span className="font-medium">
            {newCount} new {newCount === 1 ? "message" : "messages"} since {messageTime(firstNew!.createdAt, timeZone)}
          </span>
          <Button variant="link" size="sm" onClick={() => scrollWithin(newLineRef.current, { block: "center" })}>
            Jump to unread
          </Button>
          <Button
            variant="link"
            size="sm"
            className="ml-auto"
            onClick={() => {
              readUpTo(newest?.id);
              setBannerGone(true);
            }}
          >
            Mark as read
          </Button>
        </div>
      ) : null}
      {behind ? (
        <div className="flex shrink-0 items-center gap-3 border-b border-line bg-surface px-4 py-1.5 text-sm text-ink-2" role="status">
          You’re looking at older messages.
          <Button variant="link" size="sm" className="ml-auto" onClick={() => router.push(`/messages/${channel.id}`)}>
            Go to the latest
          </Button>
        </div>
      ) : null}
      <div ref={scroller} onScroll={markIfAtBottom} className="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto [overflow-anchor:none]">
        <div role="log" aria-label={`Messages in ${channel.title}`} className="pb-2">
          {hasOlder ? <div ref={sentinel} className="h-px" /> : <ChannelIntro channel={channel} timeZone={timeZone} now={clock} />}
          {items.map((item) =>
            item.type === "divider" ? (
              <div key={item.key} className="sticky top-0 z-10 flex items-center px-5 py-1" role="separator" aria-label={item.label}>
                <span className="mx-auto rounded-full border border-line bg-paper px-3 py-0.5 text-xs font-medium text-ink-2 shadow-button">
                  {item.label}
                </span>
              </div>
            ) : (
              <div key={item.key} ref={item.message.id === target ? targetRef : undefined}>
                {item.message.id === newLine ? (
                  <div ref={newLineRef} className="flex items-center gap-2 px-5 py-1" role="separator" aria-label="New messages">
                    <span className="h-px flex-1 bg-danger" />
                    <span className="text-xs font-semibold text-danger">New</span>
                  </div>
                ) : null}
                <Message
                  message={item.message}
                  startsGroup={item.startsGroup}
                  author={item.message.authorId ? (authors.get(item.message.authorId) ?? "Former member") : "Spector"}
                  me={me.id}
                  timeZone={timeZone}
                  now={clock}
                  editing={editing === item.message.id}
                  error={errors[item.message.id]}
                  canEdit={item.message.authorId === me.id}
                  canDelete={item.message.authorId === me.id || canModerate}
                  onEdit={() => setEditing(item.message.id)}
                  onCancelEdit={() => {
                    setEditing(null);
                    composer.current?.focus();
                  }}
                  onSaveEdit={(text, mentions) => saveEdit(item.message.id, text, mentions)}
                  onDelete={() => setDeleting(item.message.id)}
                  onRetry={() => void deliver(item.message)}
                  highlighted={item.message.id === target}
                  people={authors}
                  channels={channels}
                  previews={previews}
                  quick={quick}
                  canAct={channel.canPost}
                  onReact={(emoji) => toggleReaction(item.message, emoji)}
                  onPin={() => togglePin(item.message)}
                />
              </div>
            ),
          )}
        </div>
      </div>
      <p className="h-5 shrink-0 px-5 text-xs text-muted" aria-live="polite">
        {typingLine(typing.channel === channel.id ? typing.people.filter((t) => t.id !== me.id) : [])}
      </p>
      {channel.canPost ? (
        <Composer key={channel.id} ref={composer} channel={channel} data={data} timeZone={timeZone} onSend={send} onSchedule={schedule} onEditLast={editLast} />
      ) : (
        <p className="m-4 mt-0 rounded-md border border-line bg-surface px-4 py-3 text-sm text-muted" role="status">
          {channel.archivedAt ? "This channel is archived. Its history stays, and no one can post in it." : "You can't post in this conversation."}
        </p>
      )}
      <Dialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="Delete message?"
        description="A record of it stays with the firm."
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeleting(null)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={confirmDelete}>
              Delete
            </Button>
          </>
        }
      />
    </div>
  );
}

function Message(props: {
  message: MessageRow;
  startsGroup: boolean;
  author: string;
  me: string;
  timeZone: string;
  now: Date;
  editing: boolean;
  error?: string;
  canEdit: boolean;
  canDelete: boolean;
  onEdit: () => void;
  onCancelEdit: () => void;
  onSaveEdit: (text: string, mentions: MentionPick[]) => void;
  onDelete: () => void;
  onRetry: () => void;
  highlighted: boolean;
  people: ReadonlyMap<string, string>;
  channels: ReadonlyMap<string, string>;
  previews: ReadonlyMap<string, RecordPreview>;
  /** Three reactions a click away. */
  quick: string[];
  /** Reacting and pinning need a conversation that's open to posts. */
  canAct: boolean;
  onReact: (emoji: string) => void;
  onPin: () => void;
}) {
  const { message: m, startsGroup, author, timeZone, now } = props;
  const time = messageTime(m.createdAt, timeZone);
  const full = messageFullTime(m.createdAt, now, timeZone);
  const [slow, setSlow] = useState(false);
  // The tools stay while one of their menus is open.
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (m.pending !== "sending") return;
    const t = setTimeout(() => setSlow(true), 2000);
    return () => clearTimeout(t);
  }, [m.pending]);

  if (m.kind !== "message") {
    return (
      <div className="px-5 py-1 text-sm text-muted">
        <span className="font-medium text-ink-2">{m.authorKind === "system" ? "Spector" : author}</span> {m.bodyText}{" "}
        <time dateTime={m.createdAt} title={full} className="text-xs">
          {time}
        </time>
      </div>
    );
  }

  const deleted = Boolean(m.deletedAt);
  const showTools = !deleted && !m.pending && !props.editing;
  const copyLink = () => void navigator.clipboard?.writeText(`${location.origin}/messages/${m.channelId}?m=${m.id}`).catch(() => undefined);
  const nameOf = (id: string) => (id === props.me ? "You" : (props.people.get(id) ?? "Former member"));
  return (
    <div
      role="article"
      aria-label={`${author}, ${time}`}
      data-message-id={m.id}
      className={cn("group relative flex gap-2 px-5 hover:bg-surface focus-within:bg-surface", startsGroup ? "mt-2 pt-1" : "", m.pending === "failed" && "bg-danger-soft/40", props.highlighted && "bg-warn-soft")}
      data-highlighted={props.highlighted || undefined}
    >
      <div className="w-9 shrink-0">
        {startsGroup ? (
          <Avatar name={author} size="lg" />
        ) : (
          <time dateTime={m.createdAt} title={full} className="invisible block pt-0.5 text-right text-[11px] text-muted group-hover:visible group-focus-within:visible">
            {time.replace(/ [AP]M$/, "")}
          </time>
        )}
      </div>
      <div className="min-w-0 flex-1 pb-0.5">
        {startsGroup ? (
          <div className="flex items-baseline gap-2">
            <span className="text-[15px] font-semibold text-ink">{author}</span>
            <time dateTime={m.createdAt} title={full} className="text-xs text-muted">
              {time}
            </time>
          </div>
        ) : null}
        {deleted ? (
          <p className="text-[15px] text-muted italic">This message was deleted.</p>
        ) : props.editing ? (
          <EditBox message={m} onSave={props.onSaveEdit} onCancel={props.onCancelEdit} />
        ) : (
          <div className={cn(m.pending && "text-muted")}>
            {m.pinned ? (
              <p className="flex items-center gap-1 text-xs text-muted">
                <Pin aria-hidden className="size-3" />
                Pinned
              </p>
            ) : null}
            <MessageBody body={m.body} me={props.me} channels={props.channels} />
            {m.editedAt ? <span className="text-xs text-muted"> (edited)</span> : null}
            {recordHrefs(m.bodyText).map((h) => {
              const p = props.previews.get(h);
              return p ? <RecordCard key={h} preview={p} /> : null;
            })}
            {m.files?.length ? <MessageFiles files={m.files} /> : null}
          </div>
        )}
        {!deleted && m.reactions?.length ? (
          <ul aria-label="Reactions" className="mt-1 flex flex-wrap gap-1">
            {m.reactions.map((x) => {
              const mine = x.users.includes(props.me);
              const who = x.users.map(nameOf).join(", ");
              return (
                <li key={x.emoji}>
                  <Tip label={who} side="top">
                    <button
                      type="button"
                      aria-pressed={mine}
                      aria-label={`${x.emoji} ${x.users.length}, ${who}`}
                      disabled={!props.canAct}
                      onClick={() => props.onReact(x.emoji)}
                      className={cn(
                        "inline-flex h-6 items-center gap-1 rounded-full border px-2 text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        mine ? "border-cta-line bg-cta-soft text-cta-ink" : "border-line bg-surface text-ink-2 hover:border-line-strong",
                      )}
                    >
                      <span aria-hidden>{x.emoji}</span>
                      {x.users.length}
                    </button>
                  </Tip>
                </li>
              );
            })}
          </ul>
        ) : null}
        {m.pending === "sending" && slow ? <p className="text-xs text-muted">Sending…</p> : null}
        {m.pending === "failed" ? (
          <p className="flex items-center gap-2 text-xs text-danger" role="alert">
            Not sent{props.error ? `: ${props.error}` : "."}
            <Button variant="link" size="xs" onClick={props.onRetry}>
              Retry
            </Button>
            <Button variant="link" size="xs" onClick={props.onDelete}>
              Delete
            </Button>
          </p>
        ) : props.error ? (
          <p className="text-xs text-danger" role="alert">
            {props.error}
          </p>
        ) : null}
      </div>
      {showTools ? (
        <div
          role="toolbar"
          aria-label="Message actions"
          className={cn("absolute -top-3 right-4 z-10 gap-0.5 rounded-md border border-line bg-card p-0.5 shadow-float group-hover:flex group-focus-within:flex", busy ? "flex" : "hidden")}
        >
          {props.canAct ? (
            <>
              {props.quick.map((e) => (
                <IconButton key={e} label={`React with ${e}`} size="sm" side="top" onClick={() => props.onReact(e)}>
                  <span aria-hidden>{e}</span>
                </IconButton>
              ))}
              <EmojiPicker
                onPick={props.onReact}
                onOpenChange={setBusy}
                trigger={
                  <button type="button" aria-label="Add reaction" className="inline-flex size-7 items-center justify-center rounded-md text-icon outline-none hover:bg-surface hover:text-ink focus-visible:ring-2 focus-visible:ring-ring">
                    <SmilePlus aria-hidden className="size-4" />
                  </button>
                }
              />
            </>
          ) : null}
          {props.canEdit ? (
            <IconButton label="Edit message" size="sm" onClick={props.onEdit}>
              <Pencil />
            </IconButton>
          ) : null}
          {props.canDelete ? (
            <IconButton label="Delete message" size="sm" onClick={props.onDelete}>
              <Trash2 />
            </IconButton>
          ) : null}
          <Menu onOpenChange={setBusy}>
            <MenuTrigger asChild>
              <button type="button" aria-label="More actions" className="inline-flex size-7 items-center justify-center rounded-md text-icon outline-none hover:bg-surface hover:text-ink focus-visible:ring-2 focus-visible:ring-ring">
                <MoreHorizontal aria-hidden className="size-4" />
              </button>
            </MenuTrigger>
            <MenuContent align="end">
              <MenuItem onSelect={copyLink}>
                <Link2 aria-hidden />
                Copy link
              </MenuItem>
              {props.canAct ? (
                <MenuItem onSelect={props.onPin}>
                  {m.pinned ? <PinOff aria-hidden /> : <Pin aria-hidden />}
                  {m.pinned ? "Unpin" : "Pin to this conversation"}
                </MenuItem>
              ) : null}
            </MenuContent>
          </Menu>
        </div>
      ) : null}
    </div>
  );
}

function EditBox({ message, onSave, onCancel }: { message: MessageRow; onSave: (text: string, mentions: MentionPick[]) => void; onCancel: () => void }) {
  const [{ text: initial, mentions }] = useState(() => toMarkup(message.body));
  const [text, setText] = useState(initial);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onCancel();
    } else if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (text.trim() && text.length <= MESSAGE_LIMIT) onSave(text, mentions);
    }
  };
  return (
    <div className="mt-1 rounded-md border border-line-strong bg-card p-2">
      <textarea
        ref={ref}
        aria-label="Edit message"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKeyDown}
        rows={Math.min(8, text.split("\n").length)}
        className="w-full resize-none bg-transparent text-[15px] text-ink outline-none"
      />
      <p className="mt-1 text-xs text-muted">Enter to save, Esc to cancel</p>
    </div>
  );
}
