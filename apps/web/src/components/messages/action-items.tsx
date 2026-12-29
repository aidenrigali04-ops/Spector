"use client";

import { fold, shortDay } from "@spector/core";
import { namesDeclined, type ActionItem, type ActionItems, type MessageRow, type MessageTask } from "@spector/core/messages";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useAsking } from "@/components/ai/asking";
import { Dropped, SpectorFrame } from "@/components/ai/spector-frame";
import { Button } from "@/components/ui";
import { newEventFrom } from "./from-message";
import { TaskCard } from "./message";
import { SaidLinks } from "./said-points";
import { useMessages } from "./use-messages";

/*
 * Action items (Slice 6): what's still to be done in a channel or a thread, for whoever asked alone. Each is a proposal.
 * Make task opens the task's own dialog filled in, and Create event Calendar's form, so nothing is made until a person
 * saves it there. One that's already a task of its message is shown as that task.
 */

/** Finds them, for one person in one conversation or thread. */
export function useActionItems(me: string, channelId: string, thread: string | null) {
  const { asked, send, stop, dismiss } = useAsking<object, { found: ActionItems }>(
    `${me}:${channelId}:${thread ?? ""}:to-do`,
    (body) => (body.status ? { found: body as unknown as ActionItems } : null),
    `${me}:${channelId}:${thread ?? ""}`,
  );
  return { asked, ask: () => send({}, `/api/messages/${channelId}/tasks`, { thread }), stop, dismiss };
}

export function ActionItemsCard({ todo: { asked, ask, stop, dismiss }, thread, onDone }: { todo: ReturnType<typeof useActionItems>; thread: string | null; onDone: () => void }) {
  if (!asked) return null;
  const { reply } = asked;
  const found = reply.status === "read" ? reply.found : null;
  return (
    <SpectorFrame
      status={reply.status}
      about={thread ? "Action items in this thread" : "Action items here"}
      label={found?.status === "found" && found.items.length ? "Action items" : undefined}
      onStop={stop}
      onDismiss={dismiss}
      onDone={onDone}
      className="mx-4 mb-2 max-h-[min(24rem,50%)]"
      footer={
        reply.status === "stopped" || (reply.status === "failed" && !reply.final) ? (
          <Button
            size="sm"
            onClick={() => {
              void ask();
              onDone();
            }}
          >
            Try again
          </Button>
        ) : null
      }
    >
      {!found ? (
        <p className={reply.status === "asking" ? "text-muted" : "text-ink-2"}>{reply.status === "asking" ? "Looking for what's still to be done…" : reply.status === "failed" ? reply.message : "Stopped."}</p>
      ) : found.status === "found" ? (
        <Items found={found} onDone={onDone} />
      ) : (
        <p className="text-ink-2">{found.status === "empty" ? "Nothing has been said here yet." : "Spector couldn't look for action items here."}</p>
      )}
    </SpectorFrame>
  );
}

function Items({ found, onDone }: { found: Extract<ActionItems, { status: "found" }>; onDone: () => void }) {
  const { rows, learn } = useMessages();
  /** The task each was made into here, by its place in the list: its title may have been changed on the way. */
  const [made, setMade] = useState<Readonly<Record<number, string>>>({});
  // From further back than the page may have. The screen keeps them now, so a task made of one shows here too.
  const { items, messages, since, dropped, full, read, leftOut } = found;
  useEffect(() => learn(messages, []), [learn, messages]);
  const row = (id: string) => rows.find((r) => r.id === id) ?? messages.find((r) => r.id === id);
  return (
    <div className="flex flex-col gap-2.5">
      {items.length ? (
        <ul className="flex flex-col gap-3">
          {items.map((item, i) => (
            <Item
              key={i}
              item={item}
              row={row}
              task={taskOf(item, made[i], row, items.filter((x) => x.from[0]!.id === item.from[0]!.id).length === 1)}
              asOf={read.to}
              onMade={(task) => setMade((all) => ({ ...all, [i]: task }))}
              onDone={onDone}
            />
          ))}
        </ul>
      ) : dropped ? null : (
        <p className="text-ink-2">Nobody has something left to do, in the messages Spector read.</p>
      )}
      <Dropped count={dropped} full={full} of="item" />
      {since ? <p className="text-xs text-muted">Spector read back to {since}, and nothing before it.</p> : null}
      {leftOut ? <p className="text-xs text-muted">{namesDeclined(leftOut)}</p> : null}
    </div>
  );
}

/** The task it already is: made from it here, called the same, or the only one there is of a message that asks for one thing. */
function taskOf(item: ActionItem, made: string | undefined, row: (id: string) => MessageRow | undefined, alone: boolean): { message: MessageRow; task: MessageTask } | null {
  const all = item.from.flatMap(({ id }) => {
    const message = row(id);
    return (message?.tasks ?? []).map((task) => ({ message: message!, task }));
  });
  const first = all.filter((x) => x.message.id === item.from[0]!.id);
  return all.find((x) => x.task.id === made) ?? all.find((x) => fold(x.task.title.trim()) === fold(item.text)) ?? (alone && first.length === 1 ? first[0]! : null);
}

function Item({
  item,
  row,
  task,
  asOf,
  onMade,
  onDone,
}: {
  item: ActionItem;
  row: (id: string) => MessageRow | undefined;
  task: ReturnType<typeof taskOf>;
  asOf: string;
  onMade: (task: string) => void;
  onDone: () => void;
}) {
  const { me, rows, ask, place } = useMessages();
  const { text, from, unsure, owner, due, deadline, title } = item;
  const message = row(from[0]!.id);
  const where = message && place(message.channelId);
  const who = owner ? (owner.id === me.id ? `${owner.name} (you)` : owner.name) : "No owner";
  const when = due ? `“${due.words}”${due.day ? `, ${shortDay(due.day)}` : ""}` : "no date";
  return (
    <li className="flex flex-col gap-0.5">
      <p className="font-medium break-words">{text}</p>
      <p className="text-xs text-ink-2">
        {who}, {when}
      </p>
      <SaidLinks from={from} channelId={message?.channelId ?? null} rows={rows} to={asOf} />
      {unsure.length ? <p className="text-xs text-chip-warn-ink">Check against the messages: {unsure.join(", ")}</p> : null}
      {task ? (
        <TaskCard message={task.message} task={task.task} />
      ) : !message || message.deletedAt || !where || where.onlyView ? null : deadline ? (
        <Button asChild size="sm" className="mt-1 self-start">
          <Link href={newEventFrom(message, where, { title, day: due?.day ?? null })} prefetch={false}>
            Create event<span className="sr-only">: {text}</span>
          </Link>
        </Button>
      ) : (
        <Button
          size="sm"
          className="mt-1 self-start"
          onClick={({ currentTarget: button }) => {
            const back = () => (button.isConnected ? button.focus() : onDone());
            ask({ about: "task", message, back, onward: back, proposed: { title, ownerId: owner?.id ?? null, day: due?.day ?? null }, onMade });
          }}
        >
          Make task<span className="sr-only">: {text}</span>
        </Button>
      )}
    </li>
  );
}
