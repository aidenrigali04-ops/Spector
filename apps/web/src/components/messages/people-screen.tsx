"use client";

import { fold } from "@spector/core";
import { untilText, whenDue } from "@spector/core/messages";
import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { Avatar, Button, Input } from "@/components/ui";
import type { Colleague } from "@/server/messages/people";
import { useLeftAt, useLeftWords } from "./left";
import { PresenceDot, useMyState, usePersonState } from "./presence";
import { useClock } from "./use-clock";
import { useWriteTo } from "./use-write-to";

export interface PeopleScreenProps {
  people: Colleague[];
  me: string;
  timeZone: string;
  now: string;
}

/** Everyone in the firm: whether they're here, their status and role, and a way to write to them. A fresh visit starts over. */
export function PeopleScreen(props: PeopleScreenProps) {
  const { bfcacheId } = useRouter();
  return <Screen key={bfcacheId} {...props} />;
}

function Screen({ people, me, timeZone, now: loadedAt }: PeopleScreenProps) {
  const now = useClock(loadedAt);
  const { words: query, setWords: setQuery, field } = useLeftWords("people");
  const scroll = useLeftAt<HTMLUListElement>();
  const { opening, problem, write } = useWriteTo(me);
  const words = fold(query.trim());
  const list = people.filter((p) => [p.name, p.email ?? "", p.role].some((t) => fold(t).includes(words)));
  return (
    <>
      <div className="shrink-0 border-b border-line px-5 py-3">
        <Input ref={field} type="search" aria-label="Search people" placeholder="Search by name, email or role" autoComplete="off" leading={<Search aria-hidden className="size-4" />} value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      <p role="status" className="sr-only">
        {words ? `${list.length} ${list.length === 1 ? "person" : "people"}` : ""}
      </p>
      {problem ? (
        <p role="alert" className="px-5 pt-3 text-sm text-danger">
          {problem}
        </p>
      ) : null}
      {list.length ? (
        <ul {...scroll} aria-label="People" className="min-h-0 flex-1 overflow-y-auto">
          {list.map((p) => (
            <Row key={p.id} person={p} mine={p.id === me} now={now} timeZone={timeZone} opening={opening === p.id} onWrite={() => void write(p.id)} />
          ))}
        </ul>
      ) : (
        <p className="px-5 py-6 text-sm text-muted">No one matches “{query.trim()}”.</p>
      )}
    </>
  );
}

function Row({ person: p, mine, now, timeZone, opening, onWrite }: { person: Colleague; mine: boolean; now: Date; timeZone: string; opening: boolean; onWrite: () => void }) {
  const theirs = usePersonState(p.id);
  const own = useMyState(p.id);
  const { state, emoji, text, clearsAt, pausedUntil } = mine ? own : theirs;
  const status = emoji || text ? `${[emoji, text].filter(Boolean).join(" ")}${clearsAt ? `, until ${whenDue(clearsAt, now, timeZone)}` : ""}` : null;
  return (
    <li className="flex items-center gap-3 border-b border-line px-5 py-2.5 hover:bg-surface">
      <span className="relative shrink-0">
        <Avatar name={p.name} size="lg" />
        <PresenceDot state={state} className="absolute -right-0.5 -bottom-0.5 size-2.5 ring-2 ring-paper" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex min-w-0 items-baseline gap-2">
          <span className="min-w-0 truncate text-[15px] font-medium text-ink">
            {p.name}
            {mine ? " (you)" : ""}
            <span className="sr-only">, {state}</span>
          </span>
          <span className="shrink-0 text-sm text-muted">{p.role}</span>
        </p>
        {status ? <p className="truncate text-sm text-ink-2">{status}</p> : null}
        {pausedUntil ? <p className="truncate text-sm text-muted">Notifications paused {untilText(pausedUntil, now, timeZone)}</p> : null}
        {p.email ? (
          <a href={`mailto:${p.email}`} className="inline-block max-w-full truncate rounded-sm align-bottom text-sm text-muted outline-none hover:text-ink hover:underline focus-visible:ring-2 focus-visible:ring-ring">
            {p.email}
          </a>
        ) : null}
      </div>
      <Button size="sm" loading={opening} onClick={onWrite}>
        {mine ? "Write a note" : "Message"}
        <span className="sr-only">{mine ? " to yourself" : ` ${p.name}`}</span>
      </Button>
    </li>
  );
}
