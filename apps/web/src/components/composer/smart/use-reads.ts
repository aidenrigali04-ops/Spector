"use client";

import { loadShelves, type Shelves } from "@/components/site/cites/books";
import { useRecentChats, shortDate } from "@/components/composer/chat-picker";
import { checkCase, MAY_CITE, type CaseCheck } from "@/lib/smart/cases";
import type { Sentence } from "@/lib/smart/chips";
import type { Now } from "@/lib/smart/dates";
import { dayCheckOf, daysAhead, openTimes, type PersonDay } from "@/lib/smart/day";
import type { FunctionId } from "@/lib/smart/functions";
import type { ComposerDocument } from "@/lib/smart/load";
import type { NameEntry, Names } from "@/lib/smart/names";
import { usualTimes, type ListChat } from "@/lib/smart/options";
import { chipsOf, minutesOf, whoseTime } from "@/lib/smart/plan";
import type { DayCheck } from "@/lib/smart/warn";
import { zonedParts } from "@spector/core";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { SmartServices } from "./services";

/*
 * What the box looks up while a sentence is written: the citations in it, the day it books, what the @ list is asked
 * for. Each is asked once and kept; an answer that never comes leaves the box as it was.
 */

const never = () => () => {};
/** Where the member's calendar runs; this computer's own place until that is known. The server can only say UTC, and the page says its own once it's live. */
export function useTimeZone(calendar: string | null): string {
  const here = useSyncExternalStore(never, () => Intl.DateTimeFormat().resolvedOptions().timeZone, () => "UTC");
  return calendar ?? here;
}

/** The time there, to the minute. Null before the page is live: the server can't know it. */
export function useNow(timeZone: string): Now | null {
  const [at, setAt] = useState<Date | null>(null);
  useEffect(() => {
    const tick = () => setAt(new Date());
    tick();
    const timer = setInterval(tick, 30_000);
    return () => clearInterval(timer);
  }, []);
  const parts = at ? zonedParts(at, timeZone) : null;
  const [date, time] = [parts?.date, parts?.time];
  // The same object until the minute turns, so nothing is worked out again for a second that passed.
  return useMemo(() => (date && time ? { date, time } : null), [date, time]);
}

/** The books citations are read against, from the first word that could be one. */
export function useShelves(text: string): Shelves | null {
  const [shelves, setShelves] = useState<Shelves | null>(null);
  const wanted = MAY_CITE.test(text);
  useEffect(() => {
    if (!wanted || shelves) return;
    let live = true;
    loadShelves().then(
      (read) => {
        if (live) setShelves(read);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [wanted, shelves]);
  return shelves;
}

/** What the lookup said of each citation in the sentence, by its label. `known` answers it here instead, and nothing is asked for. */
export function useCaseChecks(s: Sentence, known?: (label: string) => CaseCheck): ReadonlyMap<string, CaseCheck | null> {
  const [checks, setChecks] = useState<ReadonlyMap<string, CaseCheck | null>>(new Map());
  const asked = useRef(new Set<string>());
  const labels = chipsOf(s, "case").map((c) => c.label);
  const key = labels.join("\n");
  const here = known !== undefined;
  useEffect(() => {
    for (const label of key && !here ? key.split("\n") : []) {
      if (asked.current.has(label)) continue;
      asked.current.add(label);
      checkCase(label).then(
        (check) => setChecks((held) => new Map(held).set(label, check)),
        // Not reached: asked again the next time it's written.
        () => asked.current.delete(label),
      );
    }
  }, [key, here]);
  return known ? new Map(labels.map((label) => [label, known(label)])) : checks;
}

/** By day and people; null where a calendar couldn't be read. */
type Days = ReadonlyMap<string, readonly PersonDay[] | null>;

export interface DaysRead {
  checks: ReadonlyMap<string, DayCheck>;
  /** Times that would do, the soonest first. */
  times: readonly { date: string; time: string; note: string | null }[];
  /** The calendars are still being read for them. */
  looking: boolean;
}

/**
 * The calendars a time in the sentence is read against: whether it's free, and times that would be. They're read
 * from when the sentence `lacks` a time, so they're here by the time it is asked for.
 */
export function useDays(s: Sentence, r: { fn: FunctionId; names: Names; now: Now; timeZone: string; day: SmartServices["day"] | undefined; lacks: boolean }): DaysRead {
  const { fn, names, now, timeZone, day, lacks } = r;
  const [days, setDays] = useState<Days>(new Map());
  const asked = useRef(new Set<string>());
  const booked = fn === "event" ? s.chips.find(({ chip }) => chip.kind === "date" && chip.date && chip.time)?.chip : undefined;
  const members = whoseTime(s, names);
  const people = members.join(",");
  const ahead = lacks ? daysAhead(now) : [];
  const wanted = [...new Set([...(booked ? [booked.date!] : []), ...ahead])].filter((date) => date >= now.date).join(",");
  useEffect(() => {
    if (!day || !people) return;
    for (const date of wanted ? wanted.split(",") : []) {
      const key = `${date} ${people}`;
      if (asked.current.has(key)) continue;
      asked.current.add(key);
      void day(date, people.split(",")).then((read) => {
        setDays((held) => new Map(held).set(key, read));
        // Asked again the next time it's wanted.
        if (!read) asked.current.delete(key);
      });
    }
  }, [day, people, wanted]);

  const reading = { minutes: minutesOf(s), timeZone, now, you: names.entries.find((e) => e.you)?.id ?? null };
  const checks = new Map<string, DayCheck>();
  const read = booked ? days.get(`${booked.date} ${people}`) : undefined;
  if (booked && read) checks.set(`${booked.date} ${booked.time}`, dayCheckOf(booked.date!, booked.time!, read, reading));
  const held = ahead.map((date) => ({ date, people: day && people ? days.get(`${date} ${people}`) : null }));
  const known = held.flatMap(({ date, people }) => (people ? [{ date, people }] : []));
  const looking = held.some((d) => d.people === undefined);
  // Nobody's calendar can be read: the usual times of a working day.
  return { checks, times: looking ? [] : known.length > 0 || !lacks ? openTimes(known, reading) : usualTimes(now), looking };
}

/** The recent chats the @ list can offer, read once it's first opened. */
export function useListChats(wanted: boolean, current: string | null): ListChat[] {
  return useRecentChats(wanted, current).map((c) => ({ id: c.id, title: c.title, note: [shortDate(c.updatedAt), c.matterName, c.archived ? "Archived" : null].filter(Boolean).join(" · ") || "Chat" }));
}

const NOT_FOUND: readonly NameEntry[] = [];
/** What the server finds for an @ when there are more names than were sent, and whether it's still looking. */
export function useFound(query: string | null, services: SmartServices | undefined): { entries: readonly NameEntry[]; looking: boolean } {
  const [found, setFound] = useState<{ q: string; entries: readonly NameEntry[] }>({ q: "", entries: [] });
  const q = services?.names?.more && query && query.trim().length >= 2 ? query.trim() : null;
  const search = services?.search;
  useEffect(() => {
    if (!q || !search) return;
    const asked = new AbortController();
    const timer = setTimeout(
      () =>
        void search(q, asked.signal).then((read) => {
          if (!asked.signal.aborted) setFound({ q, entries: read ?? [] });
        }),
      160,
    );
    return () => {
      clearTimeout(timer);
      asked.abort();
    };
  }, [q, search]);
  // What was found for other letters says nothing of these: "Jordan" isn't offered for "Ana".
  return { entries: found.q === q ? found.entries : NOT_FOUND, looking: q !== null && found.q !== q };
}

/** The documents opened from their chips: undefined while one is read, null when it can't be. */
export function useOpenedDocument(id: string | null, read: SmartServices["document"] | undefined): ComposerDocument | null | undefined {
  const [held, setHeld] = useState<ReadonlyMap<string, ComposerDocument | null>>(new Map());
  const asked = useRef(new Set<string>());
  useEffect(() => {
    if (!id || !read || asked.current.has(id)) return;
    asked.current.add(id);
    void read(id).then((doc) => setHeld((all) => new Map(all).set(id, doc)));
  }, [id, read]);
  return id ? held.get(id) : undefined;
}
