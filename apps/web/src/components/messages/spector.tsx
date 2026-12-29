"use client";

import {
  answerMessage,
  EARLIER_ANSWER_MAX,
  EARLIER_ASKED,
  type ConversationReading,
  type EarlierAsked,
  type MessageRow,
  type SpectorAnswer,
} from "@spector/core/messages";
import { useState } from "react";
import { useAsking, type Reply } from "@/components/ai/asking";
import { NotRead } from "@/components/ai/record-links";
import { Dropped, SpectorFrame } from "@/components/ai/spector-frame";
import { Button } from "@/components/ui";
import { cn } from "@/lib/cn";
import { shareAnswer } from "@/server/messages/spector-actions";
import { SaidPoints } from "./said-points";

/*
 * Asking Spector in a conversation (Slice 6): @Spector at the start of a message asks it instead of posting, and a
 * thread can be summed up. It answers from what was said and from the firm's records. The answer is over the
 * composer, for whoever asked alone, until they share or dismiss it.
 */

const SAYS: Record<Exclude<ConversationReading["status"], "answered">, string> = {
  not_said: "Nobody has said, in the messages Spector read.",
  unbacked: "Spector had an answer, but couldn't point to where it comes from, so it isn't shown. Try asking about a part of it.",
  empty: "Nothing has been said here yet.",
  refused: "Spector couldn't answer that. Try asking it another way.",
};

/** Nobody said it: whether the records don't either, or how to have them read when none were and it was free to. */
const notSaid = ({ filed, notRead }: Pick<SpectorAnswer, "filed" | "notRead">, onlyMessages: boolean) =>
  onlyMessages ? SAYS.not_said : filed ? "The messages and records Spector read don't say." : `${SAYS.not_said}${notRead.length ? "" : " Name a client or matter, and it reads the firm's records on them too."}`;

/** Why an answer isn't to share. */
const keptCopy = (filed: boolean) =>
  filed
    ? "Spector read the firm's records for this, and not everyone here may be able to open them, so it can't be shared."
    : "It names a record that not everyone here may be able to open, or follows an answer that did, so it can't be shared.";

interface Question {
  /** Null for a thread's summary. */
  question: string | null;
  /** A record was picked in it with @. */
  namesRecord: boolean;
  /** Asked again without the firm's records, for an answer that can be shared. */
  onlyMessages?: true;
  /** What was asked here before and answered, for "and by when?" to follow. */
  earlier: EarlierAsked[];
}

/** Those before it, with this one when it was answered. */
const andBefore = ({ question, reply, earlier }: Question & { reply: Reply<SpectorAnswer> }): EarlierAsked[] =>
  reply.status === "read" && reply.reading.status === "answered" && question !== null
    ? [...earlier, { question, answer: reply.reading.points.map((p) => p.text).join(" ").slice(0, EARLIER_ANSWER_MAX), ...(reply.share ? {} : { kept: true as const }) }].slice(-EARLIER_ASKED)
    : earlier;

/** Asks, for one person in one conversation or thread. What was asked there before gives way. */
export function useSpector(me: string, channelId: string, thread: string | null) {
  const { asked, now, send, stop, dismiss } = useAsking<Question, SpectorAnswer>(`${me}:${channelId}:${thread ?? ""}`, (body) => (body.reading ? (body as unknown as SpectorAnswer) : null), `${me}:${channelId}:${thread ?? ""}`);
  const put = (it: Question) =>
    send(it, `/api/messages/${channelId}/spector`, it.question === null ? { kind: "summary", thread } : { kind: "question", thread, ...it });
  const ask = (question: string | null, namesRecord = false) => {
    const was = now();
    return put({ question, namesRecord, earlier: was ? andBefore(was) : [] });
  };
  /**
   * The same question, and not with the answer it had: what that rests on may have changed. `from` asks it of the
   * messages alone, or of the records too. What was asked before stays with it either way, so that it still follows
   * from that: the server leaves out what was answered from records when it reads the messages alone.
   */
  const again = (from?: "messages" | "records") => {
    const was = now();
    if (!was) return undefined;
    const { question, namesRecord, earlier } = was;
    const onlyMessages = from ? from === "messages" : was.onlyMessages;
    return put({ question, namesRecord, earlier, ...(onlyMessages ? { onlyMessages: true } : {}) });
  };
  return { asked, ask, again, stop, dismiss };
}

export type SpectorApi = ReturnType<typeof useSpector>;

/** What was asked, and the answer, over the composer. `onDone` puts the keyboard back in it. */
export function SpectorCard({
  spector: { asked, again: askAgain, stop, dismiss },
  channelId,
  thread,
  canPost,
  rows,
  onShared,
  onDone,
  className,
}: {
  spector: SpectorApi;
  channelId: string;
  thread: string | null;
  canPost: boolean;
  /** The messages on the screen, as they are now. */
  rows: readonly MessageRow[];
  onShared: (m: MessageRow) => void;
  onDone: () => void;
  className?: string;
}) {
  const [sharing, setSharing] = useState(false);
  /** What came of sharing or copying it. `stale`: it can't be shared as it is. */
  const [note, setNote] = useState<{ about: Reply<SpectorAnswer>; text: string; stale?: true } | null>(null);
  const reply = asked?.reply;

  if (!asked || !reply) return null;
  const said = note?.about === reply ? note : null;
  const answered = reply.status === "read" && reply.reading.status === "answered" ? { ...reply, points: reply.reading.points } : null;
  const again = (from?: "messages" | "records") => {
    void askAgain(from);
    onDone();
  };
  // Without the records it could be shared, unless the question itself names one.
  const alone = canPost && answered !== null && answered.filed && !answered.share && asked.question !== null && !asked.namesRecord;
  const unsaid = reply.status === "read" && reply.reading.status === "not_said";

  const share = async () => {
    if (!answered || sharing) return;
    setSharing(true);
    const r = await shareAnswer({
      channel: channelId,
      thread,
      typed: { text: answerMessage(answered.points, asked.question, (id) => `${location.origin}/messages/${channelId}?m=${id}`), mentions: [] },
      clientMsgId: answered.sendId,
      read: answered.read,
      from: answered.points.flatMap((p) => p.from.map((m) => m.id)),
    }).catch(() => ({ ok: false as const, error: "You're offline. It wasn't shared." }));
    setSharing(false);
    if (!r.ok) return setNote({ about: reply, text: r.error, ...("stale" in r && { stale: true }) });
    onShared(r.data);
    dismiss();
    onDone();
  };
  const copy = async () => {
    if (!answered) return;
    const done = await navigator.clipboard.writeText(answerMessage(answered.points, asked.question)).then(
      () => true,
      () => false,
    );
    setNote({ about: reply, text: done ? "Copied." : "The browser didn't allow copying." });
  };

  return (
    <SpectorFrame
      status={reply.status}
      about={asked.question ?? "Summary of this thread"}
      label={answered ? "Answer" : undefined}
      onStop={stop}
      onDismiss={dismiss}
      onDone={onDone}
      className={cn("mx-4 mb-2 max-h-[min(24rem,50%)]", className)}
      footer={
        <>
          {reply.status === "asking" ? null : answered ? (
            <>
              {canPost && answered.share && !said?.stale ? (
                <Button size="sm" loading={sharing} onClick={() => void share()}>
                  {thread ? "Share in the thread" : "Share here"}
                </Button>
              ) : null}
              {said?.stale ? (
                <Button size="sm" onClick={() => again()}>
                  Ask again
                </Button>
              ) : null}
              {alone ? (
                <Button size="sm" onClick={() => again("messages")}>
                  Answer from the messages only
                </Button>
              ) : null}
              <Button size="sm" variant="ghost" onClick={() => void copy()}>
                Copy
              </Button>
            </>
          ) : (reply.status === "read" ? reply.reading.status === "unbacked" : !(reply.status === "failed" && reply.final)) ? (
            <Button size="sm" onClick={() => again()}>
              Try again
            </Button>
          ) : unsaid && asked.onlyMessages ? (
            <Button size="sm" onClick={() => again("records")}>
              Read the firm&apos;s records too
            </Button>
          ) : null}
          <p role="status" className={cn("min-w-0 flex-1 text-xs", said?.stale ? "text-danger" : "text-muted")}>
            {said?.text ?? (answered && canPost && !answered.share ? keptCopy(answered.filed) : null)}
          </p>
        </>
      }
    >
      <Answer reply={reply} onlyMessages={asked.onlyMessages ?? false} channelId={channelId} rows={rows} />
    </SpectorFrame>
  );
}

function Answer({ reply, onlyMessages, channelId, rows }: { reply: Reply<SpectorAnswer>; onlyMessages: boolean; channelId: string; rows: readonly MessageRow[] }) {
  if (reply.status === "asking") return <p className="text-muted">Reading the conversation…</p>;
  if (reply.status !== "read") return <p className="text-ink-2">{reply.status === "failed" ? reply.message : "Stopped."}</p>;
  const { reading, read } = reply;
  const back = (
    <>
      {"since" in reading && reading.since ? <p className="text-xs text-muted">Spector read back to {reading.since}, and nothing before it.</p> : null}
      <NotRead notRead={reply.notRead} />
    </>
  );
  if (reading.status !== "answered")
    return (
      <div className="flex flex-col gap-1.5">
        <p className="text-ink-2">{reading.status === "not_said" ? notSaid(reply, onlyMessages) : SAYS[reading.status]}</p>
        {back}
      </div>
    );
  return (
    <div className="flex flex-col gap-2.5">
      <SaidPoints points={reading.points} channelId={channelId} rows={rows} to={read.to} />
      <Dropped count={reading.dropped} full={reading.full} />
      {back}
    </div>
  );
}
