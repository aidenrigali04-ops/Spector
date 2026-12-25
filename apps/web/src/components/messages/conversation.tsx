"use client";

import {
  groupMessages,
  MESSAGE_LIMIT,
  MESSAGE_TOO_LONG,
  mergeMessages,
  messageFullTime,
  messageTime,
  newLinePosition,
  textBody,
  unreadCount,
  type MessageRow,
} from "@spector/core/messages";
import { Pencil, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Avatar, Button, Dialog, IconButton } from "@/components/ui";
import { cn } from "@/lib/cn";
import { scrollWithin } from "@/lib/scroll-within";
import { deleteMessage, editMessage, markRead, olderMessages, postMessage, rememberChannel, setTyping } from "@/server/messages/actions";
import type { ChannelView } from "@/server/messages/channel";
import type { Author, HistoryPage } from "@/server/messages/history";
import { ChannelIntro } from "./channel-intro";
import { typingLine, useLive, type LiveMessage } from "./live";
import { MessageBody } from "./message-body";
import { dropUnsent, failUnsent, keepUnsent, readUnsent, settleUnsent } from "./outbox";

/** Drafts survive switching conversations (not a reload, until Slice 2 stores them). */
const drafts = new Map<string, string>();

export interface ConversationProps {
  channel: ChannelView;
  initial: HistoryPage;
  me: { id: string; name: string };
  /** Owners and admins may delete anyone's message. */
  canModerate: boolean;
  timeZone: string;
  now: string;
}

/**
 * A conversation as it's opened. A fresh visit (the sidebar, a link: a new bfcacheId) starts over from its newest
 * messages, with the New line above the first unread one. Back and Forward find it as it was left, unless the page
 * refreshed since (the sidebar does for each new message): that's a fresh visit too.
 */
export function ConversationVisit(props: ConversationProps) {
  const { bfcacheId } = useRouter();
  return <Conversation key={bfcacheId} {...props} />;
}

/**
 * One conversation: its history (newest at the bottom, older pages loading while scrolling up without the view
 * jumping), the New line above the first unread message, and the composer. Sends show at once and are kept once,
 * however the stored row arrives (mergeMessages).
 */
function Conversation({ channel, initial, me, canModerate, timeZone, now }: ConversationProps) {
  const router = useRouter();
  const [rows, setRows] = useState<MessageRow[]>(initial.messages);
  const [authors, setAuthors] = useState(() => new Map(initial.authors.map((a) => [a.id, a.name])));
  const [hasOlder, setHasOlder] = useState(initial.hasOlder);
  const [editing, setEditing] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const scroller = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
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
  const onLive = useEffectEvent(({ message, authorName }: LiveMessage) => {
    if (message.channelId !== channel.id) return;
    if (message.authorId && authorName) learnAuthors([{ id: message.authorId, name: authorName }]);
    setRows((held) => {
      // A change to a message from before the loaded pages belongs to a page not asked for yet; placing it
      // here would leave a gap above it. It arrives with its page.
      const oldest = held.find((r) => !r.pending);
      const known = held.some((r) => r.id === message.id);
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
    if (!el || document.visibilityState !== "visible") return;
    if (Math.abs(el.scrollTop) < 8) readUpTo(newest?.id);
  }, [newest?.id, readUpTo]);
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

  const send = useCallback(
    async (text: string, clientMsgId: string = crypto.randomUUID()) => {
      const body = textBody(text);
      const optimistic: MessageRow = {
        id: `pending-${clientMsgId}`,
        channelId: channel.id,
        authorId: me.id,
        authorKind: "member",
        kind: "message",
        body,
        bodyText: text,
        clientMsgId,
        createdAt: new Date().toISOString(),
        editedAt: null,
        deletedAt: null,
        pending: "sending",
      };
      setRows((held) => mergeMessages(held.filter((r) => r.id !== optimistic.id), [optimistic]));
      keepUnsent(me.id, optimistic);
      void setTyping(channel.id, false).catch(() => undefined);
      scroller.current?.scrollTo({ top: 0 });
      let r: Awaited<ReturnType<typeof postMessage>>;
      try {
        r = await postMessage(channel.id, body, text, clientMsgId);
      } catch {
        r = { ok: false, error: "You're offline. The message wasn't sent." };
      }
      if (r.ok) {
        dropUnsent(me.id, channel.id, clientMsgId);
        setRows((held) => mergeMessages(held, [r.data]));
        setErrors((e) => {
          const next = { ...e };
          delete next[optimistic.id];
          return next;
        });
      } else {
        const error = r.error;
        failUnsent(me.id, optimistic, error);
        setRows((held) => held.map((m) => (m.id === optimistic.id ? { ...m, pending: "failed" } : m)));
        setErrors((e) => ({ ...e, [optimistic.id]: error }));
      }
    },
    [channel.id, me.id],
  );

  // A message the server has is let go, however its row got here: a dropped connection can lose the answer alone.
  useEffect(() => settleUnsent(me.id, channel.id, rows), [me.id, channel.id, rows]);

  // What the page went away with comes back: a send it cut off goes out again, a failed one waits for Retry.
  useEffect(() => {
    const restore = setTimeout(() => {
      for (const { row, error } of readUnsent(me.id, channel.id)) {
        if (row.pending === "sending" && row.clientMsgId) {
          void send(row.bodyText, row.clientMsgId);
          continue;
        }
        setRows((held) => mergeMessages(held, [row]));
        if (error) setErrors((e) => ({ ...e, [row.id]: error }));
      }
    }, 0);
    return () => clearTimeout(restore);
  }, [me.id, channel.id, send]);

  const editLast = () => {
    const mine = [...rows].reverse().find((r) => r.authorId === me.id && r.kind === "message" && !r.deletedAt && !r.pending);
    if (mine) setEditing(mine.id);
  };

  const saveEdit = async (id: string, text: string) => {
    const r = await editMessage(id, textBody(text), text);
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
              <div key={item.key}>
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
                  onSaveEdit={(text) => saveEdit(item.message.id, text)}
                  onDelete={() => setDeleting(item.message.id)}
                  onRetry={() => item.message.clientMsgId && send(item.message.bodyText, item.message.clientMsgId)}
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
        <Composer key={channel.id} ref={composer} channel={channel} onSend={send} onEditLast={editLast} />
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
  onSaveEdit: (text: string) => void;
  onDelete: () => void;
  onRetry: () => void;
}) {
  const { message: m, startsGroup, author, timeZone, now } = props;
  const time = messageTime(m.createdAt, timeZone);
  const full = messageFullTime(m.createdAt, now, timeZone);
  const [slow, setSlow] = useState(false);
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
  const showTools = !deleted && !m.pending && !props.editing && (props.canEdit || props.canDelete);
  return (
    <div
      role="article"
      aria-label={`${author}, ${time}`}
      data-message-id={m.id}
      className={cn("group relative flex gap-2 px-5 hover:bg-surface focus-within:bg-surface", startsGroup ? "mt-2 pt-1" : "", m.pending === "failed" && "bg-danger-soft/40")}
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
          <EditBox initial={m.bodyText} onSave={props.onSaveEdit} onCancel={props.onCancelEdit} />
        ) : (
          <div className={cn(m.pending && "text-muted")}>
            <MessageBody body={m.body} me={props.me} />
            {m.editedAt ? <span className="text-xs text-muted"> (edited)</span> : null}
          </div>
        )}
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
        <div className="absolute -top-3 right-4 hidden gap-0.5 rounded-md border border-line bg-card p-0.5 shadow-float group-hover:flex group-focus-within:flex">
          {props.canEdit ? (
            <IconButton label="Edit message" size="sm" onClick={props.onEdit}>
              <Pencil />
            </IconButton>
          ) : null}
          <IconButton label="Delete message" size="sm" onClick={props.onDelete}>
            <Trash2 />
          </IconButton>
        </div>
      ) : null}
    </div>
  );
}

function EditBox({ initial, onSave, onCancel }: { initial: string; onSave: (text: string) => void; onCancel: () => void }) {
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
      if (text.trim() && text.length <= MESSAGE_LIMIT) onSave(text);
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

function Composer({
  ref,
  channel,
  onSend,
  onEditLast,
}: {
  ref: React.Ref<HTMLTextAreaElement>;
  channel: ChannelView;
  onSend: (text: string) => void;
  onEditLast: () => void;
}) {
  const [text, setText] = useState(() => drafts.get(channel.id) ?? "");
  const tooLong = text.length > MESSAGE_LIMIT;
  const lastTyped = useRef(0);
  useEffect(() => () => void setTyping(channel.id, false).catch(() => undefined), [channel.id]);
  const update = (v: string) => {
    setText(v);
    // Typing goes out at most every three seconds while someone types.
    if (v && Date.now() - lastTyped.current > 3000) {
      lastTyped.current = Date.now();
      void setTyping(channel.id, true).catch(() => undefined);
    }
    if (!v) lastTyped.current = 0;
    if (v) drafts.set(channel.id, v);
    else drafts.delete(channel.id);
  };
  const submit = () => {
    if (!text.trim() || tooLong) return;
    onSend(text);
    update("");
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    } else if (e.key === "ArrowUp" && !text && !e.altKey && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      onEditLast();
    }
  };
  const placeholder = `Message ${channel.title}`;
  return (
    <div className="shrink-0 px-4 pb-4">
      <div className={cn("rounded-md border bg-card px-3 py-2 shadow-button focus-within:border-cta-line", tooLong ? "border-danger" : "border-line-strong")}>
        <textarea
          ref={ref}
          autoFocus
          aria-label={placeholder}
          aria-describedby={tooLong ? "composer-limit" : undefined}
          placeholder={placeholder}
          value={text}
          onChange={(e) => update(e.target.value)}
          onKeyDown={onKeyDown}
          rows={Math.min(10, Math.max(1, text.split("\n").length))}
          className="block max-h-60 w-full resize-none bg-transparent text-[15px] text-ink outline-none placeholder:text-faint"
        />
        <div className="mt-1 flex items-center justify-end gap-3">
          {text.length >= 39_000 ? (
            <span id="composer-limit" className={cn("text-xs", tooLong ? "text-danger" : "text-muted")}>
              {tooLong ? MESSAGE_TOO_LONG : `${text.length.toLocaleString("en-US")} / 40,000`}
            </span>
          ) : null}
          <Button variant="primary" size="sm" onClick={submit} disabled={!text.trim() || tooLong}>
            Send
          </Button>
        </div>
      </div>
    </div>
  );
}
