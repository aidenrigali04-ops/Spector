"use client";

import { fold } from "@spector/core";
import { SquarePen, Users } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Avatar, Button, Input } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { Person } from "@/server/messages/panels";
import type { DirectRow } from "@/server/messages/people";
import { useLeft, useLeftAt } from "./left";
import { NewMessage } from "./new-message";
import { PresenceDot, usePersonState } from "./presence";
import { useClock } from "./use-clock";
import { ViewFrame, When } from "./view-frame";

export interface DirectScreenProps {
  rows: DirectRow[];
  people: Person[];
  me: string;
  timeZone: string;
  now: string;
}

/** Direct and group messages, the latest first, each with the last thing said. A fresh visit starts over. */
export function DirectScreen(props: DirectScreenProps) {
  const { bfcacheId } = useRouter();
  return <Screen key={bfcacheId} {...props} />;
}

function Screen({ rows, people, me, timeZone, now: loadedAt }: DirectScreenProps) {
  const now = useClock(loadedAt);
  const [query, setQuery] = useLeft("direct", "");
  const scroll = useLeftAt<HTMLUListElement>();
  const [writing, setWriting] = useState(false);
  const words = fold(query.trim());
  const list = rows.filter((r) => fold(r.label).includes(words));
  const names = new Map(people.map((p) => [p.id, p.label]));
  return (
    <ViewFrame
      title="Direct messages"
      action={
        <Button size="sm" onClick={() => setWriting(true)}>
          <SquarePen aria-hidden />
          New message
        </Button>
      }
    >
      {rows.length ? (
        <div className="shrink-0 border-b border-line px-5 py-2">
          <Input aria-label="Find a direct message" placeholder="Find a direct message" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
      ) : null}
      {list.length ? (
        <ul {...scroll} className="min-h-0 flex-1 overflow-y-auto">
          {list.map((r) => (
            <Row key={r.id} row={r} names={names} me={me} timeZone={timeZone} now={now} />
          ))}
        </ul>
      ) : (
        <p className="px-5 py-6 text-sm text-muted">{rows.length ? "No one by that name." : "No direct messages yet. Start one with New message."}</p>
      )}
      <NewMessage people={people} me={me} open={writing} onOpenChange={setWriting} />
    </ViewFrame>
  );
}

function Row({ row: r, names, me, timeZone, now }: { row: DirectRow; names: ReadonlyMap<string, string>; me: string; timeZone: string; now: Date }) {
  const { state, emoji, text } = usePersonState(r.peerId);
  const group = !r.peerId && !r.label.endsWith(" (you)");
  const by = r.last?.authorId === me ? "You: " : group && r.last?.authorId ? `${names.get(r.last.authorId)?.split(" ")[0] ?? "Former member"}: ` : "";
  return (
    <li className="border-b border-line">
      <Link href={`/messages/${r.id}`} data-unread={r.unread > 0 || undefined} className="flex items-center gap-3 px-5 py-2.5 outline-none hover:bg-surface focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
        {group ? (
          <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-full bg-surface-strong text-icon">
            <Users className="size-4" />
          </span>
        ) : (
          <span className="relative shrink-0">
            <Avatar name={r.label.replace(/ \(you\)$/, "")} size="lg" />
            {r.peerId ? <PresenceDot state={state} className="absolute -right-0.5 -bottom-0.5 size-2.5 ring-2 ring-paper" /> : null}
          </span>
        )}
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex items-baseline gap-2">
            <span className={cn("min-w-0 truncate text-[15px] text-ink", r.unread ? "font-semibold" : "font-medium")}>{r.label}</span>
            {r.peerId ? <span className="sr-only">, {state}</span> : null}
            {emoji ? (
              <span title={text ?? undefined} className="shrink-0 text-sm">
                {emoji}
              </span>
            ) : null}
            <span className="ml-auto">{r.at ? <When at={r.at} now={now} timeZone={timeZone} /> : null}</span>
          </span>
          <span className={cn("truncate text-sm", r.unread ? "text-ink" : "text-muted")}>
            {r.last ? `${by}${r.last.text || (r.last.files === 1 ? "A file" : `${r.last.files} files`)}` : "Nothing said yet"}
          </span>
        </span>
        {r.unread ? (
          <span className="min-w-5 rounded-full bg-cta px-1.5 text-center text-xs font-semibold text-cta-fg">
            {r.unread}
            <span className="sr-only"> unread</span>
          </span>
        ) : null}
      </Link>
    </li>
  );
}
