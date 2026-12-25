"use client";

import {
  composeMessage,
  dividerLabel,
  lastReplyLabel,
  MESSAGE_LIMIT,
  messageFullTime,
  messageTime,
  reactionShortcut,
  repliesLabel,
  toMarkup,
  whenDue,
  type MessageRow,
  type MessageTask,
  type Typed,
} from "@spector/core/messages";
import { Bookmark, CircleDot, Clock, Link2, ListTodo, MessageSquareText, MoreHorizontal, Pencil, Pin, PinOff, SmilePlus, Trash2, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Avatar, Button, Checkbox, IconButton, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger, Tip } from "@/components/ui";
import { cn } from "@/lib/cn";
import { scrollWithin } from "@/lib/scroll-within";
import type { Outgoing } from "./composer";
import { EmojiPicker } from "./emoji-picker";
import { MessageBody } from "./message-body";
import { MessageFiles } from "./message-files";
import { PersonCard } from "./person-card";
import { RecordCard, recordHrefs } from "./record-previews";
import { isDirectPlace, useMessages } from "./use-messages";

/** What a message needs of its list. */
export interface Item {
  /** The one the Tab key stops at. */
  stop: boolean;
  editing: boolean;
  onVisit: () => void;
  onEdit: () => void;
  /** An edit is over, or the message is gone: typing goes on in the composer. */
  onward: () => void;
  onRetry: () => void;
  /** Marks it, and what came after it, unread. Left out where that means nothing. */
  onUnread?: () => void;
}

/**
 * What every list of messages does, a conversation's or a thread's: sends, edits the last one, and is one stop for the
 * Tab key (the message visited last, or the newest), with the arrow keys going from one to the next.
 */
export function useList(
  rows: readonly MessageRow[],
  {
    channelId,
    thread = null,
    toEnd,
    focus,
    onUnread,
  }: {
    channelId: string;
    /** The first message's id, when it's a thread. */
    thread?: string | null;
    /** Shows the end of the list, where what's sent appears. */
    toEnd: () => void;
    /** Gives the keyboard to the composer. */
    focus: () => void;
    onUnread: (m: MessageRow) => void;
  },
) {
  const { me, deliver, toggleReaction } = useMessages();
  const [editing, setEditing] = useState<string | null>(null);
  const [visited, setVisited] = useState<string | null>(null);
  const readable = rows.filter((r) => r.kind === "message");
  const stop = (readable.find((r) => r.id === visited) ?? readable.at(-1))?.id;
  const standing = (r: MessageRow) => r.kind === "message" && !r.deletedAt && !r.pending;

  const post = (row: MessageRow) => {
    const stored = deliver(row);
    toEnd();
    return stored;
  };
  const send = ({ typed, files, alsoInChannel = false }: Outgoing): Promise<MessageRow | null> => {
    // "+:eyes:" alone reacts to the last message instead of sending.
    const reaction = files.length ? null : reactionShortcut(typed.text);
    const last = rows.findLast(standing);
    if (reaction && last) {
      if (!last.reactions?.some((x) => x.emoji === reaction.char && x.users.includes(me.id))) toggleReaction(last, reaction.char);
      return Promise.resolve(null);
    }
    const clientMsgId = crypto.randomUUID();
    return post({
      id: `pending-${clientMsgId}`,
      channelId,
      authorId: me.id,
      authorKind: "member",
      kind: "message",
      ...composeMessage(typed),
      typed,
      clientMsgId,
      createdAt: "",
      editedAt: null,
      deletedAt: null,
      files,
      ...(thread ? { threadParentId: thread, alsoInChannel, parentText: alsoInChannel ? (rows.find((r) => r.id === thread)?.bodyText.slice(0, 140) ?? null) : null } : {}),
    });
  };
  const editLast = () => {
    const mine = rows.findLast((r) => r.authorId === me.id && standing(r));
    if (mine) setEditing(mine.id);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if ((e.key !== "ArrowUp" && e.key !== "ArrowDown") || !(e.target instanceof HTMLElement) || e.target.role !== "article") return;
    e.preventDefault();
    const list = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="article"]')];
    const next = list[list.indexOf(e.target) + (e.key === "ArrowUp" ? -1 : 1)];
    next?.focus({ preventScroll: true });
    scrollWithin(next, { block: "nearest" });
  };
  const item = (m: MessageRow): Item => ({
    stop: m.id === stop,
    editing: m.id === editing,
    onVisit: () => setVisited(m.id),
    onEdit: () => setEditing(m.id),
    onward: () => {
      setEditing(null);
      focus();
    },
    onRetry: () => void post(m),
    // A thread's first message is the conversation's to mark.
    onUnread: m.id === thread ? undefined : () => onUnread(m),
  });
  return { send, editLast, onKeyDown, item };
}

/** The New line: what came after you last looked. */
export function NewLine({ ref }: { ref?: React.Ref<HTMLDivElement> }) {
  return (
    <div ref={ref} className="flex items-center gap-2 px-5 py-1" role="separator" aria-label="New messages">
      <span className="h-px flex-1 bg-danger" />
      <span className="text-xs font-semibold text-danger">New</span>
    </div>
  );
}

/** One message, in its conversation or (`inThread`) in its thread. */
export function Message({
  message: m,
  startsGroup,
  item,
  highlighted = false,
  inThread = false,
}: {
  message: MessageRow;
  startsGroup: boolean;
  item: Item;
  /** The one a link leads to. */
  highlighted?: boolean;
  inThread?: boolean;
}) {
  const { me, names, timeZone, now, channels, previews, errors, place, toggleReaction, edit, ask, openThread } = useMessages();
  const author = m.authorId ? (names.get(m.authorId) ?? "Former member") : "Spector";
  const time = messageTime(m.createdAt, timeZone);
  const day = dividerLabel(m.createdAt, now, timeZone);
  // A thread has no day labels, so its messages say theirs.
  const when = inThread && day !== "Today" ? `${day} at ${time}` : time;
  const full = messageFullTime(m.createdAt, now, timeZone);
  const where = place(m.channelId);
  const error = errors[m.id];
  const [slow, setSlow] = useState(false);
  // The tools stay while one of their menus is open, and for someone here from the keyboard. That isn't left to a
  // focus style: it's off for the moment focus takes to go from the message to a tool, and a hidden tool can't take it.
  const [busy, setBusy] = useState(false);
  const [keys, setKeys] = useState(false);
  const self = useRef<HTMLDivElement>(null);
  /** Back to the message, which is there whether its tools are or not. */
  const back = () => self.current?.focus({ preventScroll: true });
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
  const asking = (about: "delete" | "remind" | "task") => ask({ about, message: m, back, onward: item.onward });
  const nameOf = (id: string) => (id === me.id ? "You" : (names.get(id) ?? "Former member"));
  return (
    <div
      ref={self}
      role="article"
      aria-label={`${author}, ${when}`}
      data-message-id={m.id}
      tabIndex={item.stop ? 0 : -1}
      onFocus={(e) => {
        item.onVisit();
        setKeys(e.target.matches(":focus-visible"));
      }}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setKeys(false)}
      onClick={(e) => {
        if (!e.altKey || !item.onUnread || m.pending) return;
        e.preventDefault();
        item.onUnread();
      }}
      className={cn("group relative flex gap-2 px-5 outline-none hover:bg-surface focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset", keys && "bg-surface", startsGroup ? "mt-2 pt-1" : "", m.pending === "failed" && "bg-danger-soft/40", highlighted && "bg-warn-soft")}
      data-highlighted={highlighted || undefined}
    >
      <div className="w-9 shrink-0">
        {startsGroup ? (
          <Avatar name={author} size="lg" />
        ) : (
          <time dateTime={m.createdAt} title={full} className={cn("block pt-0.5 text-right text-[11px] text-muted group-hover:visible", !keys && "invisible")}>
            {time.replace(/ [AP]M$/, "")}
          </time>
        )}
      </div>
      <div className="min-w-0 flex-1 pb-0.5">
        {startsGroup ? (
          <div className="flex flex-wrap items-baseline gap-x-2">
            {m.authorId ? (
              <PersonCard id={m.authorId} name={author}>
                {/* The list is one stop for the Tab key: a name is one too only while the keyboard is in its message. */}
                <button type="button" tabIndex={keys ? 0 : -1} className="rounded-sm text-[15px] font-semibold text-ink outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
                  {author}
                </button>
              </PersonCard>
            ) : (
              <span className="text-[15px] font-semibold text-ink">{author}</span>
            )}
            <time dateTime={m.createdAt} title={full} className="text-xs text-muted">
              {when}
            </time>
          </div>
        ) : null}
        {deleted ? (
          <p className="text-[15px] text-muted italic">This message was deleted.</p>
        ) : item.editing ? (
          <EditBox message={m} onSave={(typed) => void edit(m, typed).then((saved) => saved && item.onward())} onCancel={item.onward} />
        ) : (
          <div className={cn(m.pending && "text-muted")}>
            {m.pinned ? <Note Icon={Pin}>Pinned</Note> : null}
            {m.saved ? <Note Icon={Bookmark}>Saved for later{m.saved.remindAt ? `, reminder ${whenDue(m.saved.remindAt, now, timeZone)}` : ""}</Note> : null}
            {!m.threadParentId ? null : inThread ? (
              m.alsoInChannel ? <Note>Also sent to the {isDirectPlace(where) ? "conversation" : "channel"}</Note> : null
            ) : (
              <button
                type="button"
                onClick={() => openThread(m.threadParentId!)}
                className="flex max-w-full gap-1 rounded-sm text-xs text-muted outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="shrink-0">Replied to a thread{m.parentText ? ":" : ""}</span>
                <span className="truncate text-cta-ink">{m.parentText}</span>
              </button>
            )}
            <MessageBody body={m.body} me={me.id} channels={channels} />
            {m.editedAt ? <span className="text-xs text-muted"> (edited)</span> : null}
            {recordHrefs(m.bodyText).map((h) => {
              const p = previews.get(h);
              return p ? <RecordCard key={h} preview={p} /> : null;
            })}
            {m.files?.length ? <MessageFiles files={m.files} /> : null}
            {m.tasks?.map((t) => (
              <TaskCard key={t.id} message={m} task={t} />
            ))}
          </div>
        )}
        {!deleted && m.reactions?.length ? (
          <ul aria-label="Reactions" className="mt-1 flex flex-wrap gap-1">
            {m.reactions.map((x) => {
              const mine = x.users.includes(me.id);
              const who = x.users.map(nameOf).join(", ");
              return (
                <li key={x.emoji}>
                  <Tip label={who} side="top">
                    <button
                      type="button"
                      aria-pressed={mine}
                      aria-label={`${x.emoji} ${x.users.length}, ${who}`}
                      disabled={!where?.canPost}
                      onClick={() => toggleReaction(m, x.emoji)}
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
        {inThread ? null : <ThreadLine message={m} />}
        {m.pending === "sending" && slow ? <p className="text-xs text-muted">Sending…</p> : null}
        {m.pending === "failed" ? (
          <p className="flex items-center gap-2 text-xs text-danger" role="alert">
            Not sent{error ? `: ${error}` : "."}
            <Button variant="link" size="xs" onClick={item.onRetry}>
              Retry
            </Button>
            <Button variant="link" size="xs" onClick={() => asking("delete")}>
              Delete
            </Button>
          </p>
        ) : error ? (
          <p className="text-xs text-danger" role="alert">
            {error}
          </p>
        ) : null}
      </div>
      {!deleted && !m.pending && !item.editing ? <Tools message={m} item={item} inThread={inThread} open={busy || keys} onBusy={setBusy} back={back} onAsk={asking} /> : null}
    </div>
  );
}

function Note({ Icon, children }: { Icon?: LucideIcon; children: React.ReactNode }) {
  return (
    <p className="flex items-center gap-1 text-xs text-muted">
      {Icon ? <Icon aria-hidden className="size-3 shrink-0" /> : null}
      <span>{children}</span>
    </p>
  );
}

const TOOL = "inline-flex size-7 items-center justify-center rounded-md text-icon outline-none hover:bg-surface hover:text-ink focus-visible:ring-2 focus-visible:ring-ring";

/** What can be done to a message, over its corner while it's pointed at or the keyboard is in it. */
function Tools({
  message: m,
  item,
  inThread,
  open,
  onBusy,
  back,
  onAsk,
}: {
  message: MessageRow;
  item: Item;
  inThread: boolean;
  open: boolean;
  onBusy: (busy: boolean) => void;
  back: () => void;
  onAsk: (about: "delete" | "remind" | "task") => void;
}) {
  const { me, canModerate, place, quick, toggleReaction, togglePin, toggleSaved, openThread } = useMessages();
  const where = place(m.channelId);
  // Reacting, replying and pinning need a conversation that's open to posts.
  const canAct = Boolean(where?.canPost);
  const mine = m.authorId === me.id;
  /** A menu closes: the keyboard goes back to the message, unless what was chosen took it (an edit, a dialog). */
  const closed = (e: Event) => {
    e.preventDefault();
    if (document.activeElement === document.body) back();
  };
  const copyLink = () => void navigator.clipboard?.writeText(`${location.origin}/messages/${m.channelId}?m=${m.id}`).catch(() => undefined);
  return (
    <div role="toolbar" aria-label="Message actions" className={cn("absolute -top-3 right-4 z-10 gap-0.5 rounded-md border border-line bg-card p-0.5 shadow-float group-hover:flex", open ? "flex" : "hidden")}>
      {canAct ? (
        <>
          {quick.map((e) => (
            <IconButton key={e} label={`React with ${e}`} size="sm" side="top" onClick={() => toggleReaction(m, e)}>
              <span aria-hidden>{e}</span>
            </IconButton>
          ))}
          <EmojiPicker
            onPick={(e) => toggleReaction(m, e)}
            onOpenChange={onBusy}
            onCloseAutoFocus={closed}
            trigger={
              <button type="button" aria-label="Add reaction" className={TOOL}>
                <SmilePlus aria-hidden className="size-4" />
              </button>
            }
          />
          {inThread ? null : (
            <IconButton label="Reply in thread" size="sm" side="top" onClick={() => openThread(m.threadParentId ?? m.id)}>
              <MessageSquareText />
            </IconButton>
          )}
        </>
      ) : null}
      <IconButton label={m.saved ? "Remove from Later" : "Save for later"} size="sm" side="top" onClick={() => toggleSaved(m)}>
        <Bookmark className={cn(m.saved && "fill-current text-cta-ink")} />
      </IconButton>
      <Menu onOpenChange={onBusy}>
        <MenuTrigger asChild>
          <button type="button" aria-label="More actions" className={TOOL}>
            <MoreHorizontal aria-hidden className="size-4" />
          </button>
        </MenuTrigger>
        <MenuContent align="end" onCloseAutoFocus={closed}>
          {item.onUnread ? (
            <MenuItem onSelect={item.onUnread}>
              <CircleDot aria-hidden />
              Mark unread
            </MenuItem>
          ) : null}
          <MenuItem onSelect={() => onAsk("remind")}>
            <Clock aria-hidden />
            Remind me
          </MenuItem>
          <MenuItem onSelect={copyLink}>
            <Link2 aria-hidden />
            Copy link
          </MenuItem>
          {canAct ? (
            <MenuItem onSelect={() => togglePin(m)}>
              {m.pinned ? <PinOff aria-hidden /> : <Pin aria-hidden />}
              {m.pinned ? "Unpin" : "Pin to this conversation"}
            </MenuItem>
          ) : null}
          {where && !isDirectPlace(where) ? (
            <MenuItem onSelect={() => onAsk("task")}>
              <ListTodo aria-hidden />
              Create or link a task
            </MenuItem>
          ) : null}
          {mine || canModerate ? <MenuSeparator /> : null}
          {mine ? (
            <MenuItem onSelect={item.onEdit}>
              <Pencil aria-hidden />
              Edit message
            </MenuItem>
          ) : null}
          {mine || canModerate ? (
            <MenuItem destructive onSelect={() => onAsk("delete")}>
              <Trash2 aria-hidden />
              Delete message
            </MenuItem>
          ) : null}
        </MenuContent>
      </Menu>
    </div>
  );
}

/** Under a message with a thread: who replied, how many replies there are and when the last came. */
function ThreadLine({ message: m }: { message: MessageRow }) {
  const { names, now, timeZone, unsentReplies, openThread } = useMessages();
  const replies = m.replyCount ?? 0;
  const unsent = unsentReplies.get(m.id) ?? 0;
  if (!replies && !unsent) return null;
  return (
    <button
      type="button"
      onClick={() => openThread(m.id)}
      className="mt-0.5 -ml-1 flex h-7 max-w-full items-center gap-1.5 rounded-md border border-transparent px-1 text-xs outline-none hover:border-line hover:bg-card focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span aria-hidden className="flex shrink-0 -space-x-1">
        {(m.replyAuthors ?? []).map((id) => (
          <Avatar key={id} name={names.get(id) ?? "Former member"} size="xs" className="ring-1 ring-paper" />
        ))}
      </span>
      {replies ? <span className="shrink-0 font-semibold text-cta-ink">{repliesLabel(replies)}</span> : null}
      {unsent ? <span className="shrink-0 font-medium text-danger">{repliesLabel(unsent)} not sent</span> : null}
      {replies && m.lastReplyAt ? <span className="truncate text-muted">{lastReplyLabel(m.lastReplyAt, now, timeZone)}</span> : null}
    </button>
  );
}

/** A task made from the message, or linked to it: what it is, whose and when it's due, and a box to finish it. */
function TaskCard({ message, task: t }: { message: MessageRow; task: MessageTask }) {
  const { me, names, now, timeZone, finishTask } = useMessages();
  const done = Boolean(t.doneAt);
  const late = !done && t.dueAt !== null && Date.parse(t.dueAt) < now.getTime();
  const title = cn("text-sm font-medium [overflow-wrap:anywhere]", done ? "text-muted line-through" : "text-ink");
  return (
    <div className="mt-1 flex w-96 max-w-full items-start gap-2.5 rounded-md border border-line bg-card px-3 py-2">
      <Checkbox className="mt-0.5" checked={done} onCheckedChange={(to) => finishTask(message, t.id, to === true)} aria-label={`Done: ${t.title}`} />
      <div className="min-w-0">
        {t.ownerId === me.id ? (
          <Link href="/clients/tasks" className={cn(title, "block rounded-sm outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring")}>
            {t.title}
          </Link>
        ) : (
          <p className={title}>{t.title}</p>
        )}
        <p className="text-xs text-muted">
          Task for {t.ownerId === me.id ? "you" : (names.get(t.ownerId) ?? "a former member")}
          {t.dueAt ? <span className={cn(late && "text-danger")}>, due {whenDue(t.dueAt, now, timeZone)}</span> : null}
        </p>
      </div>
    </div>
  );
}

function EditBox({ message, onSave, onCancel }: { message: MessageRow; onSave: (typed: Typed) => void; onCancel: () => void }) {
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
    } else if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
      e.preventDefault();
      if (text.trim() && text.length <= MESSAGE_LIMIT) onSave({ text, mentions });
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
