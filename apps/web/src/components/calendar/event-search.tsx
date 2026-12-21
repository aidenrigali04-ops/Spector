"use client";

import {
  addDays,
  EVENT_KINDS,
  isSearching,
  NO_SEARCH,
  parseEventSearch,
  REVIEW_LABEL,
  shortDay,
  timeRange,
  zonedParts,
  type CalendarId,
  type CalendarView,
  type Clock,
  type EventKind,
  type EventSearch as Search,
} from "@spector/core";
import { ArrowLeft, Check, Lock, Repeat, Search as SearchIcon, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button, Callout, EmptyState, IconButton, Input, Select, Skeleton } from "@/components/ui";
import { cn } from "@/lib/cn";
import { usePersistentState } from "@/lib/use-persistent-state";
import type { FoundEvent, FoundEvents } from "@/server/calendar/search";
import type { Named } from "@/server/calendar/week";
import { KIND } from "./kinds";
import { lastHref, useLastView } from "./last-view";
import { cardHref } from "./occurrence";
import { takeTypedAhead } from "./type-ahead";
import { useCalendarPrefs } from "./prefs";

/*
 * Searching the calendar (M2, Slice 5b): results follow typing after a short pause, what's coming up first and then
 * what's past. The search is kept in this tab and posted, never in the address: the name someone is looking for stays
 * out of addresses and logs. Opening a result shows it on the calendar; Back returns to the same results.
 */

/** How long typing must pause before the results follow it. */
const SEARCH_DELAY = 250;
/** While a year is being typed the field reads 0002, then 0020: not yet a date to look for. */
const EARLIEST = "1900";

const ANY = "any";
const KINDS = [{ value: ANY, label: "Any kind" }, ...EVENT_KINDS.map((k) => ({ value: k as string, label: KIND[k].label }))];

/** The search as this tab kept it; anything that isn't one reads as none. */
function kept(stored: string): Search {
  if (!stored) return NO_SEARCH;
  try {
    return parseEventSearch(JSON.parse(stored));
  } catch {
    return NO_SEARCH;
  }
}

export function EventSearch({
  viewerId,
  today,
  timeZone,
  phone,
  people,
  matters,
}: {
  viewerId: string;
  /** The firm's today. */
  today: string;
  timeZone: string;
  phone: boolean;
  /** Colleagues, and the matters on the person's calendar list: whose events to look through. */
  people: Named[];
  matters: Named[];
}) {
  const router = useRouter();
  const home: CalendarView = phone ? "schedule" : "week";
  const [last] = useLastView(viewerId);
  const back = lastHref(last, today);
  const [stored, store] = usePersistentState(`spector:calendar:search:${viewerId}`, "", { session: true });
  const search = kept(stored);
  // The result last opened, so Back puts the keyboard where it was.
  const [opened, setOpened] = usePersistentState(`spector:calendar:search-opened:${viewerId}`, "", { session: true });
  // What's typed and not yet searched for. Null when the field shows the search itself.
  const [typed, setTyped] = useState<string | null>(null);
  const [dates, setDates] = useState<{ from?: string; to?: string }>({});
  const text = typed ?? search.q;
  const input = useRef<HTMLInputElement>(null);
  const results = useRef<HTMLDivElement>(null);
  const timer = useRef<number | undefined>(undefined);

  const searching = isSearching(search);
  const [tries, setTries] = useState(0);
  const asking = `${tries}:${JSON.stringify(search)}`;
  const [answer, setAnswer] = useState<{ to: string; found: FoundEvents | null } | null>(null);
  useEffect(() => {
    if (!searching) return;
    const request = new AbortController();
    const settle = (found: FoundEvents | null) => {
      if (!request.signal.aborted) setAnswer({ to: asking, found });
    };
    fetch("/api/calendar/search", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: asking.slice(asking.indexOf(":") + 1),
      signal: request.signal,
    })
      .then(async (r) => settle(r.ok ? ((await r.json()) as FoundEvents) : null))
      .catch(() => settle(null));
    return () => request.abort();
  }, [asking, searching]);
  const answered = searching && answer?.to === asking;
  // The last results stay, dimmed, while the next ones load.
  const found = searching ? (answer?.found ?? null) : null;
  const failed = answered && !found;

  const send = (next: Search) => {
    window.clearTimeout(timer.current);
    store(isSearching(next) ? JSON.stringify(next) : "");
  };
  // The pause after typing ends on the search as it is then, with the filters changed since.
  const latest = useRef(send);
  useEffect(() => {
    latest.current = (next) => send({ ...search, q: next.q });
  });
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const toField = () => {
    input.current?.focus();
    input.current?.select();
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      if ((e.target as HTMLElement | null)?.closest?.("input, textarea, select, [contenteditable='true'], [role='dialog'], [role='listbox']")) return;
      e.preventDefault();
      toField();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // The page opens on the field, with what was typed on the way; back from a result, on that result once it's listed.
  // Next keeps the page that was left and shows it again, so each time it's shown is an arrival.
  const arriving = useRef(true);
  useEffect(() => () => void (arriving.current = true), []);
  useEffect(() => {
    if (!arriving.current) return;
    const arrive = window.setTimeout(() => {
      const ahead = takeTypedAhead();
      const toResult = opened && ahead === null;
      if (toResult && !answer) return;
      arriving.current = false;
      setOpened("");
      const result = toResult ? results.current?.querySelector<HTMLElement>(`[data-result="${CSS.escape(opened)}"]`) : null;
      if (result) return result.focus();
      if (!ahead) return toField();
      input.current?.focus();
      setTyped(ahead);
      latest.current({ ...NO_SEARCH, q: ahead });
    }, 0);
    return () => window.clearTimeout(arrive);
  }, [answer, opened, setOpened]);

  const filter = (change: Partial<Search>) => send({ ...search, q: text, ...change });
  // A From after To swaps them, in the fields too: what's shown is what's searched.
  const pickDay = (which: "from" | "to", day: string) => {
    const next = { from: dates.from ?? search.from ?? "", to: dates.to ?? search.to ?? "", [which]: day };
    const real = (d: string) => d >= EARLIEST;
    if (real(next.from) && real(next.to) && next.from > next.to) {
      setDates({ from: next.to, to: next.from });
      return filter({ from: next.to, to: next.from });
    }
    setDates((d) => ({ ...d, [which]: day }));
    if (!day || real(day)) filter({ [which]: day || null });
  };
  const filtered = search.calendar !== null || search.kind !== null || search.from !== null || search.to !== null;
  const clearFilters = () => {
    setDates({});
    send({ ...NO_SEARCH, q: text });
    input.current?.focus();
  };
  const clearText = () => {
    setTyped(null);
    send({ ...search, q: "" });
  };

  /** The arrows move through both lists as one, and up from the first result to the field. */
  const onResultKey = (e: React.KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "Escape") {
      e.preventDefault();
      toField();
      return;
    }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const all = [...(results.current?.querySelectorAll<HTMLElement>("[data-result]") ?? [])];
    const at = all.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    e.preventDefault();
    if (e.key === "ArrowUp" && at === 0) toField();
    else (all[at + (e.key === "ArrowDown" ? 1 : -1)] ?? all[at]!).focus();
  };

  const whose = [
    { value: ANY, label: "Anyone’s" },
    { value: "me", label: "Mine" },
    ...people.map((p) => ({ value: `member:${p.id}`, label: p.name })),
    ...matters.map((m) => ({ value: `matter:${m.id}`, label: m.name })),
  ];
  // A colleague who has left, or a matter taken off the list since: the search still says it's filtered.
  const calendar = search.calendar && whose.some((w) => w.value === search.calendar) ? search.calendar : search.calendar ? undefined : ANY;
  const count = found ? found.upcoming.length + found.past.length : 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="shrink-0 border-b border-line px-4 py-2.5 md:px-6">
        <h1 className="sr-only">Search the calendar</h1>
        <div className="flex items-center gap-2">
          <IconButton label="Back to the calendar" size="sm" onClick={() => router.push(back)}>
            <ArrowLeft />
          </IconButton>
          <div role="search" className="relative min-w-0 max-w-2xl flex-1">
            <SearchIcon aria-hidden className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-icon" />
            <input
              ref={input}
              type="search"
              aria-label="Search the calendar"
              placeholder="Search titles, guests, matters"
              value={text}
              autoComplete="off"
              spellCheck={false}
              maxLength={200}
              onChange={(e) => {
                const q = e.target.value;
                setTyped(q);
                window.clearTimeout(timer.current);
                timer.current = window.setTimeout(() => latest.current({ ...NO_SEARCH, q }), SEARCH_DELAY);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") send({ ...search, q: text });
                else if (e.key === "ArrowDown") {
                  const first = results.current?.querySelector<HTMLElement>("[data-result]");
                  if (!first) return;
                  e.preventDefault();
                  first.focus();
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  e.stopPropagation();
                  if (text) clearText();
                  else router.push(back);
                }
              }}
              className="h-10 w-full rounded-lg border border-transparent bg-surface pr-10 pl-10 text-sm text-ink transition-[background-color,border-color,box-shadow] duration-[var(--dur-fast)] outline-none placeholder:text-muted hover:bg-surface-strong focus-visible:border-cta focus-visible:bg-paper focus-visible:shadow-focus max-sm:text-[16px] [&::-webkit-search-cancel-button]:appearance-none"
            />
            {text ? (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  clearText();
                  input.current?.focus();
                }}
                className="absolute top-1/2 right-1.5 flex size-7 -translate-y-1/2 items-center justify-center rounded-full text-icon hover:bg-surface-strong hover:text-ink"
              >
                <X aria-hidden className="size-4" />
              </button>
            ) : null}
          </div>
        </div>
        <div className="mt-2.5 flex flex-wrap items-center gap-2 md:pl-10">
          <div className="w-44">
            <Select
              aria-label="Whose"
              value={calendar}
              placeholder="One calendar"
              options={whose}
              onValueChange={(v) => filter({ calendar: v === ANY ? null : (v as CalendarId) })}
            />
          </div>
          <div className="w-36">
            <Select aria-label="Kind" value={search.kind ?? ANY} options={KINDS} onValueChange={(v) => filter({ kind: v === ANY ? null : (v as EventKind) })} />
          </div>
          <div className="flex items-center gap-2 text-sm text-ink-2">
            <span aria-hidden>From</span>
            <div className="w-36">
              <Input type="date" aria-label="From" value={dates.from ?? search.from ?? ""} onChange={(e) => pickDay("from", e.target.value)} />
            </div>
            <span aria-hidden>to</span>
            <div className="w-36">
              <Input type="date" aria-label="To" value={dates.to ?? search.to ?? ""} onChange={(e) => pickDay("to", e.target.value)} />
            </div>
          </div>
          {filtered && !(answered && found && count === 0) ? (
            <Button variant="ghost" size="sm" onClick={clearFilters}>
              Clear filters
            </Button>
          ) : null}
        </div>
      </header>
      <p role="status" className="sr-only">
        {answered && found ? (count === 0 ? "No events found" : `${count} ${count === 1 ? "event" : "events"} found`) : ""}
      </p>
      <div ref={results} data-results aria-busy={searching && !answered ? true : undefined} onKeyDown={onResultKey} className="scroll-quiet min-h-0 flex-1 overflow-y-auto">
        {!searching ? (
          <EmptyState title="Find an event">
            Type a name, a matter or a word from the description, or pick a kind and dates. It looks through every event you can open, on hidden calendars too.
          </EmptyState>
        ) : failed ? (
          <div className="mx-auto max-w-xl px-4 pt-6">
            <Callout
              tone="danger"
              action={
                <Button variant="secondary" size="sm" onClick={() => setTries((n) => n + 1)}>
                  Try again
                </Button>
              }
            >
              Couldn&apos;t search the calendar.
            </Callout>
          </div>
        ) : !found || (count === 0 && !answered) ? (
          <Loading />
        ) : count === 0 ? (
          <EmptyState
            title={search.q ? `No events match “${search.q}”` : "No events match these filters"}
            action={
              filtered ? (
                <Button variant="secondary" size="sm" onClick={clearFilters}>
                  Clear filters
                </Button>
              ) : undefined
            }
          >
            {filtered ? "Try other dates, or anyone’s events." : "Check the spelling, or try one word."}
          </EmptyState>
        ) : (
          <div className={cn("max-w-5xl px-2 pb-8 transition-opacity duration-[var(--dur-fast)] md:px-4", !answered && "opacity-60")}>
            <Found title="Coming up" events={found.upcoming} more={found.more.upcoming} {...{ today, timeZone, home, viewerId }} onOpen={setOpened} />
            <Found title="Past" events={found.past} more={found.more.past} {...{ today, timeZone, home, viewerId }} onOpen={setOpened} />
          </div>
        )}
      </div>
    </div>
  );
}

interface Shown {
  today: string;
  timeZone: string;
  /** The view the calendar opens on, which has every event's block to open its card beside. */
  home: CalendarView;
  viewerId: string;
  onOpen: (id: string) => void;
}

function Found({ title, events, more, ...shown }: Shown & { title: string; events: FoundEvent[]; more: boolean }) {
  if (events.length === 0) return null;
  return (
    <section aria-label={title}>
      <h2 className="px-2 pt-5 pb-1.5 text-sm font-semibold text-ink">{title}</h2>
      <ul>
        {events.map((event) => (
          <li key={event.id} className="border-b border-line last:border-b-0">
            <Line event={event} {...shown} />
          </li>
        ))}
      </ul>
      {more ? <p className="px-2 pt-2 text-sm text-muted">Showing the first {events.length}. Add a word or a date to narrow them.</p> : null}
    </section>
  );
}

const MONTH_DAY = (day: string) => shortDay(day).split(", ")[1]!;

/** The day it's on in the person's zone, the year when it isn't this one, and the time. */
function whenOf(e: FoundEvent, timeZone: string, today: string, clock: Clock): { date: string; day: string; time: string } {
  const date = e.allDay ? e.startDate! : zonedParts(new Date(e.startsAt!), timeZone).date;
  const year = date.slice(0, 4) === today.slice(0, 4) ? "" : `, ${date.slice(0, 4)}`;
  // An event ending at midnight ends on its own day, and one that only runs past midnight is that night's.
  const long = !e.allDay && Date.parse(e.endsAt!) - Date.parse(e.startsAt!) >= 86_400_000;
  const last = e.allDay ? addDays(e.endDate!, -1) : long ? zonedParts(new Date(Date.parse(e.endsAt!) - 1), timeZone).date : date;
  const time = e.allDay ? "All day" : timeRange(e.startsAt!, e.endsAt!, timeZone, clock);
  if (last > date) {
    const end = last.slice(0, 7) === date.slice(0, 7) ? String(Number(last.slice(8))) : MONTH_DAY(last);
    return { date, day: `${MONTH_DAY(date)} – ${end}${year}`, time };
  }
  return { date, day: `${shortDay(date)}${year}`, time };
}

function Line({ event, today, timeZone, home, viewerId, onOpen }: Shown & { event: FoundEvent }) {
  const { clock } = useCalendarPrefs();
  const { date, day, time } = whenOf(event, timeZone, today, clock);
  const Icon = event.done ? Check : KIND[event.kind].icon;
  const about = [
    event.matter?.name ?? event.client?.name,
    event.location,
    event.organizer.id === viewerId ? null : event.organizer.name,
  ].filter(Boolean);
  return (
    <Link
      href={cardHref(event, date, { home })}
      prefetch={false}
      data-result={event.id}
      onClick={() => onOpen(event.id)}
      className="grid grid-cols-[1rem_minmax(0,1fr)] items-baseline gap-x-3 rounded-sm px-2 py-2.5 text-sm outline-none transition-colors duration-[var(--dur-fast)] hover:bg-surface focus-visible:bg-surface focus-visible:ring-2 focus-visible:ring-cta md:grid-cols-[8.5rem_8.5rem_1rem_minmax(0,1fr)]"
    >
      <span className="text-ink tabular-nums max-md:col-start-2 max-md:text-xs">
        {day}
        <span className="text-ink-2 md:hidden">, {time}</span>
      </span>
      <span className="text-ink-2 tabular-nums max-md:hidden">{time}</span>
      <Icon aria-hidden className="col-start-1 size-4 self-start text-icon max-md:row-start-2 md:col-start-3 md:mt-0.5" />
      <span className="min-w-0 max-md:row-start-2">
        <span className="sr-only">{KIND[event.kind].label}: </span>
        <span className={cn("font-medium text-ink", event.done && "text-ink-2 line-through")}>{event.title}</span>
        {event.done ? <span className="ml-2 text-xs font-medium text-ok">Done</span> : null}
        {event.review ? (
          <span data-review-label className={cn("ml-2 text-xs font-medium", event.review === "disagree" ? "text-danger" : "text-warn")}>
            {REVIEW_LABEL[event.review]}
          </span>
        ) : null}
        {event.private ? (
          <>
            <Lock aria-hidden className="ml-1.5 inline size-3 text-muted" />
            <span className="sr-only">, private</span>
          </>
        ) : null}
        {about.length ? <span className="block truncate text-xs text-muted">{about.join(", ")}</span> : null}
        {event.repeats ? (
          <span className="flex items-center gap-1 text-xs text-muted">
            <Repeat aria-hidden className="size-3 shrink-0" />
            <span className="truncate">{event.repeats}</span>
          </span>
        ) : null}
      </span>
    </Link>
  );
}

function Loading() {
  return (
    <div aria-hidden className="grid gap-4 px-4 pt-6 md:px-6">
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="flex items-center gap-4">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-4 w-1/2" />
        </div>
      ))}
    </div>
  );
}
