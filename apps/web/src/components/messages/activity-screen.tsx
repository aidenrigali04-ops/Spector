"use client";

import { activityKey, activityLine, type ActivityItem, type ActivityKind } from "@spector/core/messages";
import { AtSign, Clock, MessageSquareText, SmilePlus, UserPlus, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo } from "react";
import { Avatar, Switch, TabPanel, Tabs } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { Activity } from "@/server/messages/activity";
import { seeActivity } from "@/server/messages/thread-actions";
import { useLeft, useLeftAt } from "./left";
import { useLive } from "./live";
import { useClock } from "./use-clock";
import { Excerpt, When } from "./view-frame";

type View = "all" | Exclude<ActivityKind, "added">;

const VIEWS: { value: View; label: string; empty: string }[] = [
  { value: "all", label: "All", empty: "Nothing yet. Mentions, replies, reactions, reminders and channels you’re added to are listed here." },
  { value: "mention", label: "Mentions", empty: "No one has mentioned you yet." },
  { value: "thread", label: "Threads", empty: "No replies yet in the threads you follow." },
  { value: "reaction", label: "Reactions", empty: "No reactions to your messages yet." },
  { value: "reminder", label: "Reminders", empty: "No reminders are due. Set one from a message’s menu." },
];

const ICONS: Record<ActivityKind, LucideIcon> = { mention: AtSign, thread: MessageSquareText, reaction: SmilePlus, reminder: Clock, added: UserPlus };

export interface ActivityScreenProps extends Activity {
  me: string;
  timeZone: string;
  now: string;
}

/** What happened that's yours to know, newest first. Each leads to its message. A fresh visit starts over. */
export function ActivityScreen(props: ActivityScreenProps) {
  const { bfcacheId } = useRouter();
  return <Screen key={bfcacheId} {...props} />;
}

function Screen({ items, authors, me, timeZone, now: loadedAt }: ActivityScreenProps) {
  const { reload } = useLive();
  const now = useClock(loadedAt);
  const names = useMemo(() => new Map(authors.map((a) => [a.id, a.name])), [authors]);
  const [view, setView] = useLeft<View>("activity", "all");
  const [unreadsOnly, setUnreadsOnly] = useLeft("activity unreads", false);
  const scroll = useLeftAt<HTMLUListElement>();
  // Looking at Activity reads it. What was new while you're here stays marked until you leave.
  const [marked, setMarked] = useLeft<ReadonlySet<string>>("activity new", new Set());
  const unread = items.filter((i) => i.unread);
  if (unread.some((i) => !marked.has(activityKey(i)))) setMarked(new Set([...marked, ...unread.map(activityKey)]));
  const news = unread.map((i) => `${activityKey(i)}@${i.at}`).join();
  useEffect(() => {
    if (!news) return;
    const look = () => {
      if (document.visibilityState === "visible") void seeActivity().then(reload).catch(() => undefined);
    };
    look();
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, [news, reload]);

  const isNew = (i: ActivityItem) => marked.has(activityKey(i));
  const list = items.filter((i) => (view === "all" || i.kind === view) && (!unreadsOnly || isNew(i)));
  return (
    <div className="@container relative flex min-h-0 flex-1 flex-col">
      <label className="absolute top-2 right-5 z-10 flex cursor-pointer items-center gap-2 text-sm text-ink-2 @max-[34rem]:static @max-[34rem]:px-5 @max-[34rem]:pt-3">
        Unreads only
        <Switch checked={unreadsOnly} onCheckedChange={setUnreadsOnly} />
      </label>
      <Tabs<View> aria-label="Kinds of activity" value={view} onValueChange={setView} className="flex min-h-0 flex-1 flex-col [&>[role=tablist]]:px-5" tabs={VIEWS}>
        <TabPanel value={view} className="flex min-h-0 flex-1 flex-col">
          {list.length ? (
            <ul {...scroll} className="min-h-0 flex-1 overflow-y-auto">
              {list.map((i) => (
                <Item key={activityKey(i)} item={i} unread={isNew(i)} names={names} me={me} timeZone={timeZone} now={now} />
              ))}
            </ul>
          ) : (
            <p className="px-5 py-6 text-sm text-muted">{unreadsOnly ? "You’re up to date." : VIEWS.find((v) => v.value === view)!.empty}</p>
          )}
        </TabPanel>
      </Tabs>
    </div>
  );
}

function Item({ item, unread, names, me, timeZone, now }: { item: ActivityItem; unread: boolean; names: ReadonlyMap<string, string>; me: string; timeZone: string; now: Date }) {
  const { kind, message: m, who, at } = item;
  const Icon = ICONS[kind];
  // A reminder is of a message, so it shows whose that is.
  const face = names.get(kind === "reminder" ? (m.authorId ?? "") : (who[0] ?? "")) ?? "Former member";
  return (
    <li className={cn("border-b border-line", unread && "bg-cta-soft/50")}>
      <Link href={kind === "added" ? `/messages/${m.channelId}` : `/messages/${m.channelId}?m=${m.id}`} className="flex gap-3 px-5 py-3 outline-none hover:bg-surface focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
        <span className="relative h-fit">
          <Avatar name={face} size="lg" />
          <span aria-hidden className="absolute -right-1 -bottom-1 flex size-4 items-center justify-center rounded-full bg-paper text-icon ring-1 ring-line">
            <Icon className="size-2.5" />
          </span>
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex items-baseline gap-3">
            <span className="min-w-0 flex-1 text-sm font-medium text-ink">
              {unread ? <span className="sr-only">New: </span> : null}
              {activityLine(item, names, me)}
            </span>
            <When at={at} now={now} timeZone={timeZone} />
          </span>
          {kind === "added" ? null : <Excerpt message={m} />}
        </span>
      </Link>
    </li>
  );
}
