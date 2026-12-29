"use client";

import {
  namedText,
  composeMessage,
  dividerLabel,
  lastReplyLabel,
  MESSAGE_LIMIT,
  messageFullTime,
  messageTime,
  reactionShortcut,
  repliesLabel,
  textOf,
  toMarkup,
  whenDue,
  type MessageRow,
  type MessageTask,
  type Typed,
} from "@spector/core/messages";
import { Bookmark, Pin, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Avatar, Button, Checkbox, Tip } from "@/components/ui";
import { cn } from "@/lib/cn";
import { scrollWithin } from "@/lib/scroll-within";
import type { ComposerData } from "@/server/messages/panels";
import { composerFor } from "@/server/messages/thread-actions";
import type { Outgoing } from "./composer";
import { MessageSheet, MessageTools, useHeld, type ActionsProps } from "./message-actions";
import { MessageBody } from "./message-body";
import { MessageFiles } from "./message-files";
import { PersonCard } from "./person-card";
import { useTouch } from "./phone";
import { RecordCard, recordHrefs } from "./record-previews";
import { Formatting, Suggestions, useTyping } from "./typing";
import { isDirectPlace, useMessages, type Asking } from "./use-messages";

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
    const first = alsoInChannel ? rows.find((r) => r.id === thread) : undefined;
    // The keyboard goes to what's just been sent, and not back to the message it was on before.
    setVisited(null);
    return post({
      id: `pending-${clientMsgId}`,
      channelId,
      authorId: me.id,
      authorKind: "member",
      kind: "message",
      ...composeMessage(typed),
      records: typed.mentions.flatMap(({ id, kind, name, label }) => (kind ? { kind, id, title: name ?? label } : [])),
      typed,
      clientMsgId,
      createdAt: "",
      editedAt: null,
      deletedAt: null,
      files,
      ...(thread ? { threadParentId: thread, alsoInChannel, parentText: first ? textOf(first).slice(0, 140) : null } : {}),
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
export function NewLine({ ref, children }: { ref?: React.Ref<HTMLDivElement>; /** Something to do about all of it. */ children?: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2 px-5 py-1">
      {/* At the top of a view, it's below the day's label. */}
      <div ref={ref} className="flex flex-1 scroll-mt-11 items-center gap-2" role="separator" aria-label="New messages">
        <span className="h-px flex-1 bg-danger" />
        <span className="text-xs font-semibold text-danger">New</span>
      </div>
      {children}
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
  const { me, canModerate, names, timeZone, now, channels, previews, errors, waiting, place, toggleReaction, edit, ask, openThread } = useMessages();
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
  const [sheet, setSheet] = useState(false);
  const self = useRef<HTMLDivElement>(null);
  /** Back to the message, which is there whether its tools are or not. */
  const back = () => self.current?.focus({ preventScroll: true });
  const deleted = Boolean(m.deletedAt);
  const acts = !deleted && !m.pending && !item.editing;
  const held = useHeld(acts ? () => setSheet(true) : null);
  useEffect(() => {
    if (m.pending !== "sending") return;
    const t = setTimeout(() => setSlow(true), 2000);
    return () => clearTimeout(t);
  }, [m.pending]);

  const asking = (about: Asking["about"]) => ask({ about, message: m, back, onward: item.onward });
  const nameOf = (id: string) => (id === me.id ? "You" : (names.get(id) ?? "Former member"));
  const actions: ActionsProps = { message: m, item, inThread, back, onAsk: asking };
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
      {...held}
      onClick={(e) => {
        if (!e.altKey || !item.onUnread || m.pending) return;
        e.preventDefault();
        item.onUnread();
      }}
      // Held with a finger, a message opens its actions, so its text isn't selected there: they copy it.
      className={cn("group relative flex gap-2 px-5 outline-none hover:bg-surface pointer-coarse:select-none pointer-coarse:[-webkit-touch-callout:none] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset", keys && "bg-surface", startsGroup ? "mt-2 pt-1" : "", m.pending === "failed" && "bg-danger-soft/40", highlighted && "bg-warn-soft")}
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
                <span className="truncate text-cta-ink">{m.parentChips ? namedText(m.parentChips.body, m.parentChips.records, m.parentText ?? "") : m.parentText}</span>
              </button>
            )}
            <MessageBody body={m.body} me={me.id} channels={channels} records={m.records} />
            {m.editedAt ? (
              m.authorId === me.id || canModerate ? (
                <button
                  type="button"
                  tabIndex={keys ? 0 : -1}
                  aria-label="(edited), see earlier versions"
                  title={`Edited ${messageFullTime(m.editedAt, now, timeZone)}`}
                  onClick={() => asking("versions")}
                  className="rounded-sm text-xs text-muted outline-none hover:text-ink hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                >
                  (edited)
                </button>
              ) : (
                <span className="text-xs text-muted">(edited)</span>
              )
            ) : null}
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
        {m.pending === "sending" && waiting ? (
          <p className="flex items-center gap-2 text-xs text-muted">
            Waiting to send
            <Button variant="link" size="xs" onClick={() => asking("delete")}>
              Delete
            </Button>
          </p>
        ) : m.pending === "sending" && slow ? (
          <p className="text-xs text-muted">Sending…</p>
        ) : null}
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
      {acts ? <MessageTools {...actions} open={busy || keys} onBusy={setBusy} /> : null}
      {acts && sheet ? <MessageSheet {...actions} author={author} onClose={() => setSheet(false)} /> : null}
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
      <span aria-hidden className="flex shrink-0 gap-0.5">
        {(m.replyAuthors ?? []).map((id) => (
          <Avatar key={id} name={names.get(id) ?? "Former member"} size="xs" />
        ))}
      </span>
      {replies ? <span className="shrink-0 font-semibold text-cta-ink">{repliesLabel(replies)}</span> : null}
      {unsent ? <span className="shrink-0 font-medium text-danger">{repliesLabel(unsent)} not sent</span> : null}
      {replies && m.lastReplyAt ? <span className="truncate text-muted">{lastReplyLabel(m.lastReplyAt, now, timeZone)}</span> : null}
    </button>
  );
}

/** A task made from the message, or linked to it: what it is, whose and when it's due, and a box to finish it. */
/** A task made from a message or linked to it, to finish from here. */
export function TaskCard({ message, task: t }: { message: MessageRow; task: MessageTask }) {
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

/** A message's text, to change where it stands. It's typed as a new one is. */
function EditBox({ message: m, onSave, onCancel }: { message: MessageRow; onSave: (typed: Typed) => void; onCancel: () => void }) {
  const { place } = useMessages();
  const [typed, setTyped] = useState(() => toMarkup(m.body, new Map(m.records?.map((r) => [r.id, r.title]))));
  const { text } = typed;
  const typing = useTyping({ typed, onTyped: setTyped, data: useNamed(m.channelId), wide: !m.threadParentId && !isDirectPlace(place(m.channelId)) });
  const { field } = typing;
  const touch = useTouch();
  const ready = Boolean(text.trim()) && text.length <= MESSAGE_LIMIT;
  const save = () => ready && onSave(typed);
  useEffect(() => {
    const el = field.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [field]);
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (typing.onKeyDown(e)) return;
    if (e.key === "Escape") {
      e.preventDefault();
      onCancel();
    } else if (e.key === "Enter" && !e.shiftKey && !touch) {
      e.preventDefault();
      save();
    }
  };
  return (
    <div className="relative mt-1 rounded-md border border-line-strong bg-card p-2">
      <Suggestions typing={typing} />
      <Formatting typing={typing} className="-mx-1 -mt-1 mb-0.5" />
      <textarea
        {...typing.props}
        aria-label="Edit message"
        onKeyDown={onKeyDown}
        rows={Math.min(8, text.split("\n").length)}
        className="w-full resize-none bg-transparent text-[15px] text-ink outline-none max-md:text-[16px]"
      />
      {touch ? (
        <div className="mt-2 flex justify-end gap-2">
          <Button onClick={onCancel}>Cancel</Button>
          <Button variant="primary" disabled={!ready} onClick={save}>
            Save
          </Button>
        </div>
      ) : (
        <p className="mt-1 text-xs text-muted">Enter to save, Esc to cancel</p>
      )}
      {typing.dialog}
    </div>
  );
}

/** Whom @ offers in a conversation, once they're known. */
function useNamed(channelId: string): Pick<ComposerData, "people"> {
  const [data, setData] = useState<Pick<ComposerData, "people">>({ people: [] });
  useEffect(() => {
    let here = true;
    void composerFor(channelId)
      .then((r) => here && r.ok && setData(r.data))
      .catch(() => undefined);
    return () => {
      here = false;
    };
  }, [channelId]);
  return data;
}
