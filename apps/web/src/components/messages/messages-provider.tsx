"use client";

import { mergeMessages, quickReactions, withReaction, type MessageRow, type Typed } from "@spector/core/messages";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { setTaskDone } from "@/app/(paper)/(app)/clients/task-actions";
import { deleteMessage, editMessage, pin, react, setTyping } from "@/server/messages/actions";
import type { Author } from "@/server/messages/history";
import { remindMe, saveForLater } from "@/server/messages/thread-actions";
import { usedEmoji, useEmojiPrefs } from "./emoji-prefs";
import { useLive } from "./live";
import { MessageDialogs } from "./message-dialogs";
import { useNames } from "./names";
import { useOutbox } from "./outbox";
import { useRecordPreviews } from "./record-previews";
import { useClock } from "./use-clock";
import { MessagesContext, offline, type Asking, type MessagesApi, type Place } from "./use-messages";

/*
 * The messages a screen holds, and what can be done to one. A conversation and its open thread, or every thread in the
 * Threads view, draw from the same rows, so a reply, an edit or a reaction shows in each place at once. Each list
 * chooses its own (inConversation, inThread) and knows how far back it has loaded.
 *
 * What's sent shows at once, from the outbox, and once, however the stored row arrives (mergeMessages).
 */

type Outcome = { ok: true; data?: MessageRow } | { ok: false; error: string };

export interface MessagesProviderProps {
  me: MessagesApi["me"];
  canModerate: boolean;
  timeZone: string;
  now: string;
  /** Every conversation the messages are in. Their changes come live. */
  places: Place[];
  messages: MessageRow[];
  authors: Author[];
  /** The database's time just before the messages were read. What changes after it is the live stream's to bring. */
  asOf: string;
  /** Opens a thread, by its first message and the conversation it's in. */
  onOpenThread: (rootId: string, channelId: string) => void;
  /** The server has a message sent from here. */
  onSent?: (m: MessageRow) => void;
  /** These conversations closed to the viewer, and their messages are gone from here. Without it the page answers for its one. */
  onClosed?: (channels: string[]) => void;
  children: React.ReactNode;
}

export function MessagesProvider({ me, canModerate, timeZone, now: loadedAt, places, messages, authors, asOf, onOpenThread, onSent, onClosed, children }: MessagesProviderProps) {
  const [held, setHeld] = useState<MessageRow[]>(messages);
  const [names, setNames] = useState<ReadonlyMap<string, string>>(() => new Map([me, ...authors].map((a) => [a.id, a.name])));
  const [said, setSaid] = useState<Record<string, string>>({});
  const [asking, setAsking] = useState<Asking | null>(null);
  const now = useClock(loadedAt);
  const sent = useRef(onSent);
  const closed = useRef(onClosed);
  useEffect(() => {
    sent.current = onSent;
    closed.current = onClosed;
  });

  const learn = useCallback((list: readonly MessageRow[], people: readonly Author[]) => {
    if (people.length) setNames((m) => new Map([...m, ...people.map((a) => [a.id, a.name] as const)]));
    if (list.length) setHeld((rows) => mergeMessages(rows, list));
  }, []);
  const say = useCallback(
    (id: string, error: string | null) =>
      setSaid((e) => {
        if (!error && !(id in e)) return e;
        const next = { ...e };
        if (error) next[id] = error;
        else delete next[id];
        return next;
      }),
    [],
  );

  // Live: rows merge in place, once each, in order. The stream starts from when the page was read, and from where it
  // got to when the screen is shown again.
  const { follow } = useLive();
  const upTo = useRef(asOf);
  const following = places.map((p) => p.id).join();
  useEffect(
    () =>
      follow(
        following,
        upTo,
        ({ message, people }) => learn([message], people),
        (gone) => {
          if (!closed.current) return;
          setHeld((all) => all.filter((m) => !gone.includes(m.channelId)));
          closed.current(gone);
        },
      ),
    [follow, following, learn],
  );

  // What isn't sent yet is the outbox's, and shows among the rest, with why it wasn't.
  const { unsent, stopped, outbox } = useOutbox(me.id);
  const rows = useMemo(() => {
    const ids = following.split(",");
    const mine = unsent.flatMap(({ row }) => (ids.includes(row.channelId) ? [row] : []));
    return mine.length ? mergeMessages(held, mine) : held;
  }, [held, unsent, following]);
  const errors = useMemo(() => ({ ...said, ...Object.fromEntries(unsent.flatMap(({ row, error }) => (error ? [[row.id, error]] : []))) }), [said, unsent]);
  // One marked "not sent" that's here is stored after all: the answers to it were lost.
  useEffect(() => {
    for (const { row, error } of unsent) if (error && held.some((m) => m.clientMsgId === row.clientMsgId && m.authorId === me.id)) outbox.drop(row.clientMsgId!);
  }, [unsent, held, outbox, me.id]);
  /** Posted from this screen, and not stored yet. */
  const posted = useRef(new Set<string | null>());
  useEffect(
    () =>
      outbox.onStored((m) => {
        if (!following.split(",").includes(m.channelId)) return;
        learn([m], []);
        if (posted.current.delete(m.clientMsgId)) sent.current?.(m);
      }),
    [outbox, following, learn],
  );
  const deliver = (row: MessageRow) => {
    posted.current.add(row.clientMsgId);
    if (!row.threadParentId) void setTyping(row.channelId, false).catch(() => undefined);
    return outbox.post({ ...row, createdAt: new Date().toISOString(), pending: "sending" });
  };

  /**
   * Shows a change at once. If it's refused, that change alone is undone, on the message as it is by then: it may have
   * been edited or deleted meanwhile.
   */
  const change = async (id: string, to: (m: MessageRow) => MessageRow, back: (m: MessageRow) => MessageRow, write: () => Promise<Outcome>) => {
    const apply = (f: (m: MessageRow) => MessageRow) => setHeld((all) => all.map((m) => (m.id === id && !m.deletedAt ? f(m) : m)));
    apply(to);
    const r = await write().catch(offline("That wasn't saved."));
    if (!r.ok) apply(back);
    else if (r.data) learn([r.data], []);
    say(id, r.ok ? null : r.error);
  };
  const toggleReaction = ({ id, reactions }: MessageRow, emoji: string) => {
    const on = !reactions?.some((x) => x.emoji === emoji && x.users.includes(me.id));
    if (on) usedEmoji(emoji);
    const set = (to: boolean) => (m: MessageRow) => ({ ...m, reactions: withReaction(m.reactions ?? [], emoji, me.id, to) });
    void change(id, set(on), set(!on), () => react(id, emoji, on));
  };
  const togglePin = ({ id, pinned }: MessageRow) => {
    const set = (to: boolean) => (m: MessageRow) => ({ ...m, pinned: to });
    void change(id, set(!pinned), set(Boolean(pinned)), () => pin(id, !pinned));
  };
  const keep = (saved: MessageRow["saved"]) => (m: MessageRow) => ({ ...m, saved });
  const toggleSaved = ({ id, saved }: MessageRow) => void change(id, keep(saved ? null : { remindAt: null }), keep(saved), () => saveForLater(id, saved ? null : "in_progress"));
  const remind = ({ id, saved }: MessageRow, at: string | null) => void change(id, keep({ remindAt: at }), keep(saved), () => remindMe(id, at));
  const finishTask = ({ id }: MessageRow, taskId: string, done: boolean) => {
    const set = (doneAt: string | null) => (m: MessageRow) => ({ ...m, tasks: m.tasks?.map((t) => (t.id === taskId ? { ...t, doneAt } : t)) });
    const at = new Date().toISOString();
    void change(id, set(done ? at : null), set(done ? null : at), async () => {
      const r = await setTaskDone(taskId, done);
      return r.ok ? r : { ok: false, error: r.message };
    });
  };

  const edit = async (m: MessageRow, typed: Typed) => {
    const r = await editMessage(m.id, typed).catch(offline("The edit wasn't saved."));
    if (r.ok) learn([r.data], []);
    say(m.id, r.ok ? null : r.error);
    return r.ok;
  };
  const remove = async ({ id, pending, clientMsgId }: MessageRow) => {
    if (pending) return outbox.drop(clientMsgId!);
    const r = await deleteMessage(id).catch(offline("The message wasn't deleted."));
    if (!r.ok) return say(id, r.error);
    const at = new Date().toISOString();
    setHeld((all) => all.map((m) => (m.id === id ? { ...m, body: { type: "doc", content: [] }, bodyText: "", deletedAt: at, changedAt: at } : m)));
  };

  const { names: firm } = useNames();
  // Where two go by one name, the one that isn't archived.
  const channels = useMemo(() => new Map(firm?.channels.toReversed().map((c) => [c.name, c.id])), [firm]);
  const previews = useRecordPreviews(rows);
  const { recent } = useEmojiPrefs();
  const quick = useMemo(() => quickReactions(recent), [recent]);
  const unsentReplies = useMemo(() => {
    const n = new Map<string, number>();
    for (const r of rows) if (r.pending === "failed" && r.threadParentId) n.set(r.threadParentId, (n.get(r.threadParentId) ?? 0) + 1);
    return n;
  }, [rows]);

  const api: MessagesApi = {
    me,
    canModerate,
    timeZone,
    now,
    rows,
    names,
    errors,
    waiting: stopped !== null,
    unsentReplies,
    place: (id) => places.find((p) => p.id === id),
    channels,
    previews,
    quick,
    say,
    learn,
    deliver,
    toggleReaction,
    togglePin,
    toggleSaved,
    remind,
    finishTask,
    edit,
    remove,
    openThread: (rootId) => {
      const channelId = rows.find((r) => r.id === rootId || r.threadParentId === rootId)?.channelId;
      if (channelId) onOpenThread(rootId, channelId);
    },
    ask: setAsking,
  };
  return (
    <MessagesContext.Provider value={api}>
      {children}
      {asking ? <MessageDialogs asking={asking} onClose={() => setAsking(null)} /> : null}
    </MessagesContext.Provider>
  );
}
