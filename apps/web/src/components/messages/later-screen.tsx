"use client";

import { whenDue } from "@spector/core/messages";
import { Archive, Check, Clock, Trash2, Undo2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Avatar, IconButton, TabPanel, Tabs } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { Later, LaterItem, LaterState } from "@/server/messages/later";
import { remindMe, saveForLater } from "@/server/messages/thread-actions";
import type { Result } from "@/server/messages/write";
import { useLeft, useLeftAt } from "./left";
import { useLive } from "./live";
import { RemindDialog } from "./message-dialogs";
import { useClock } from "./use-clock";
import { offline } from "./use-messages";
import { Excerpt, When } from "./view-frame";

const VIEWS: { value: LaterState; label: string; empty: string }[] = [
  { value: "in_progress", label: "In progress", empty: "Nothing is saved. Save a message to come back to it, or set a reminder from its menu." },
  { value: "archived", label: "Archived", empty: "Nothing is archived. Archive what you’re done with for now." },
  { value: "completed", label: "Completed", empty: "Nothing is completed yet." },
];

/** What someone did to a saved message here: it shows at once, until the page has it too. `state` null lets it go. */
interface Change {
  state: LaterState | null;
  remindAt: string | null;
  saving: boolean;
}

export interface LaterScreenProps extends Later {
  timeZone: string;
  now: string;
}

/** What you saved: in progress, archived and completed, with its reminders. A fresh visit starts over. */
export function LaterScreen(props: LaterScreenProps) {
  const { bfcacheId } = useRouter();
  return <Screen key={bfcacheId} {...props} />;
}

function Screen({ items, authors, timeZone, now: loadedAt }: LaterScreenProps) {
  const { reload } = useLive();
  const now = useClock(loadedAt);
  const names = useMemo(() => new Map(authors.map((a) => [a.id, a.name])), [authors]);
  const [view, setView] = useLeft<LaterState>("later", "in_progress");
  const scroll = useLeftAt<HTMLUListElement>();
  const [changes, setChanges] = useState<ReadonlyMap<string, Change>>(new Map());
  const [problem, setProblem] = useState<string | null>(null);
  const [reminding, setReminding] = useState<{ item: LaterItem; back: HTMLElement } | null>(null);
  // The page read them again: it has every change but one still on its way.
  const [read, setRead] = useState(items);
  if (read !== items) {
    setRead(items);
    setChanges(new Map([...changes].filter(([, c]) => c.saving)));
  }
  const all = items.flatMap((i): LaterItem[] => {
    const { state, remindAt } = changes.get(i.message.id) ?? i;
    return state ? [{ ...i, state, remindAt }] : [];
  });

  const change = async ({ message: { id } }: LaterItem, to: Omit<Change, "saving">, write: () => Promise<Result<unknown>>) => {
    const put = (c: Change | null) =>
      setChanges((held) => {
        const next = new Map(held);
        if (c) next.set(id, c);
        else next.delete(id);
        return next;
      });
    put({ ...to, saving: true });
    const r = await write().catch(offline("Nothing changed."));
    setProblem(r.ok ? null : r.error);
    put(r.ok ? { ...to, saving: false } : null);
    if (r.ok) reload();
  };
  const move = (i: LaterItem, state: LaterState | null) => void change(i, { state, remindAt: null }, () => saveForLater(i.message.id, state));

  const list = all.filter((i) => i.state === view);
  const count = (state: LaterState) => all.filter((i) => i.state === state).length;
  return (
    <>
      <Tabs<LaterState>
        aria-label="Saved messages"
        value={view}
        onValueChange={setView}
        className="flex min-h-0 flex-1 flex-col [&>[role=tablist]]:px-5"
        tabs={VIEWS.map(({ value, label }) => ({ value, label, count: count(value) }))}
      >
        <TabPanel value={view} className="flex min-h-0 flex-1 flex-col">
          {problem ? (
            <p role="alert" className="px-5 pt-3 text-sm text-danger">
              {problem}
            </p>
          ) : null}
          {list.length ? (
            <ul {...scroll} className="@container min-h-0 flex-1 overflow-y-auto">
              {list.map((i) => (
                <Item key={i.message.id} item={i} author={names.get(i.message.authorId ?? "") ?? "Former member"} now={now} timeZone={timeZone} onMove={(to) => move(i, to)} onRemind={(back) => setReminding({ item: i, back })} />
              ))}
            </ul>
          ) : (
            <p className="px-5 py-6 text-sm text-muted">{VIEWS.find((v) => v.value === view)!.empty}</p>
          )}
        </TabPanel>
      </Tabs>
      {reminding ? (
        <RemindDialog
          current={reminding.item.remindAt}
          timeZone={timeZone}
          onSet={(at) => void change(reminding.item, { state: "in_progress", remindAt: at }, () => remindMe(reminding.item.message.id, at))}
          onClose={() => setReminding(null)}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            reminding.back.focus();
          }}
        />
      ) : null}
    </>
  );
}

function Item({
  item: { message: m, where, state, remindAt },
  author,
  now,
  timeZone,
  onMove,
  onRemind,
}: {
  item: LaterItem;
  author: string;
  now: Date;
  timeZone: string;
  onMove: (to: LaterState | null) => void;
  onRemind: (button: HTMLElement) => void;
}) {
  const due = remindAt !== null && Date.parse(remindAt) <= now.getTime();
  return (
    <li className="group flex flex-wrap items-start gap-x-3 border-b border-line px-5 py-3 hover:bg-surface">
      <Avatar name={author} size="lg" />
      <Link href={`/messages/${m.channelId}?m=${m.id}`} className="flex min-w-0 flex-1 flex-col rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <span className="flex items-baseline gap-2 text-sm">
          <span className="max-w-3/5 shrink-0 truncate font-semibold text-ink">{author}</span>
          <span className="min-w-0 truncate text-muted">{where.startsWith("#") ? where : "Direct message"}</span>
          <When at={m.createdAt} now={now} timeZone={timeZone} />
        </span>
        <Excerpt message={m} />
        {remindAt ? (
          <span className={cn("mt-0.5 flex items-center gap-1 text-xs", due ? "font-medium text-danger" : "text-muted")}>
            <Clock aria-hidden className="size-3" />
            {due ? "Due" : "Reminder"} {whenDue(remindAt, now, timeZone)}
          </span>
        ) : null}
      </Link>
      <div role="group" aria-label={`What to do with ${author}’s message`} className="flex shrink-0 gap-0.5 @max-[28rem]:mt-1 @max-[28rem]:basis-full @max-[28rem]:pl-10">
        {state === "in_progress" ? (
          <>
            <IconButton label="Mark complete" size="sm" onClick={() => onMove("completed")}>
              <Check />
            </IconButton>
            <IconButton label={remindAt ? "Change reminder" : "Remind me"} size="sm" onClick={(e) => onRemind(e.currentTarget)}>
              <Clock />
            </IconButton>
            <IconButton label="Archive" size="sm" onClick={() => onMove("archived")}>
              <Archive />
            </IconButton>
          </>
        ) : (
          <IconButton label="Move to In progress" size="sm" onClick={() => onMove("in_progress")}>
            <Undo2 />
          </IconButton>
        )}
        <IconButton label="Remove from Later" size="sm" onClick={() => onMove(null)}>
          <Trash2 />
        </IconButton>
      </div>
    </li>
  );
}
