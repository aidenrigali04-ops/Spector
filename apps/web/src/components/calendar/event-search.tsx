"use client";

import {
  EVENT_KINDS,
  isSearching,
  NO_SEARCH,
  parseEventSearch,
  type CalendarId,
  type CalendarView,
  type EventKind,
  type EventSearch as Search,
} from "@spector/core";
import { ArrowLeft, Search as SearchIcon, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button, Callout, EmptyState, IconButton, Input, Select, Skeleton } from "@/components/ui";
import { cn } from "@/lib/cn";
import { usePersistentState } from "@/lib/use-persistent-state";
import type { FoundEvents } from "@/server/calendar/search";
import type { Named } from "@/server/calendar/week";
import { KIND } from "./kinds";
import { lastHref, useLastView } from "./last-view";
import { EventRows } from "./event-rows";
import { takeTypedAhead } from "./type-ahead";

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
/** Under a list cut short. */
const MORE = (shown: number) => `Showing the first ${shown}. Add a word or a date to narrow them.`;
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
            <EventRows title="Coming up" events={found.upcoming} more={found.more.upcoming && MORE} {...{ today, timeZone, home, viewerId }} onOpen={setOpened} />
            <EventRows title="Past" events={found.past} more={found.more.past && MORE} {...{ today, timeZone, home, viewerId }} onOpen={setOpened} />
          </div>
        )}
      </div>
    </div>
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
