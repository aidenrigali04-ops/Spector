"use client";

import { atQuery, type AtQuery } from "@/lib/smart/at";
import type { Sentence, SmartChip } from "@/lib/smart/chips";
import type { Now } from "@/lib/smart/dates";
import type { About, Names } from "@/lib/smart/names";
import type { Need } from "@/lib/smart/needs";
import { guessWant, listOptions, listTitle, NOTHING_FOUND, NOTHING_FREE, NOTHING_YET, type ListChat, type ListOption, type ListWant } from "@/lib/smart/options";
import type { SmartState } from "@/lib/smart/state";
import type { DayCheck } from "@/lib/smart/warn";
import { useState } from "react";
import type { Caret } from "./editor";
import type { SmartServices } from "./services";
import { useDays, useFound, useListChats } from "./use-reads";

/** The @ list as the box opened it, from an empty chip or a button: what it is for, and what goes back if nothing is chosen. */
export interface Opened {
  /** Where its @ stands. */
  at: number;
  want: ListWant;
  /** What was put in to open it runs from here to the @. */
  from: number;
  /** What stood there before. */
  was: readonly (string | SmartChip)[];
}

/** Read against until the page knows the time: nothing in it is a day anyone can mean. */
const BEFORE_TIME: Now = { date: "2000-01-03", time: "00:00" };

/** The @ being typed, what it can mean, and the option in front. The list is closed again by Esc, or by typing on past every name. */
export function useAtList(r: {
  state: SmartState;
  caret: Caret;
  /** The text has the keyboard, and no other list is open on it. */
  live: boolean;
  names: Names;
  now: Now | null;
  timeZone: string;
  about: About;
  services: SmartServices | undefined;
  /** The chats one can name; the one in view never is. Left out where an answer can't read another chat. */
  recall: { chatId: string | null } | undefined;
  /** Other companies' apps are offered too. */
  apps: boolean;
  /** What a sentence that ends here still needs. */
  needs: (before: Sentence) => Need | null;
  /** The sentence is at rest without the time it needs. */
  lacksTime: boolean;
}) {
  const { state, caret, live, names, about, services, recall, apps, needs } = r;
  const { sentence, fn } = state;
  const now = r.now ?? BEFORE_TIME;
  const [opened, setOpened] = useState<Opened | null>(null);
  const [closed, setClosed] = useState<number | null>(null);
  const [front, setFront] = useState({ query: "", i: 0 });

  const at = services && live ? atQuery(sentence.scan, caret) : null;
  const shut = at === null || at.at === closed;
  const before: Sentence | null = at && { scan: sentence.scan.slice(0, at.at), chips: sentence.chips.filter((c) => c.at < at.at) };
  const want = !before ? null : opened?.at === at!.at ? opened.want : (needs(before)?.want ?? guessWant(before.scan, fn, apps));

  const chats = useListChats(at !== null && recall !== undefined, recall?.chatId ?? null);
  const found = useFound(shut ? null : at.text, services);
  const forTime = !shut && want === "time";
  const days = useDays(sentence, { fn, names, now, timeZone: r.timeZone, day: r.now ? services?.day : undefined, lacks: forTime || r.lacksTime });
  const optionsFor = (query: string, s: Sentence, wanted: ListWant): ListOption[] =>
    listOptions({ want: wanted, query, names, found: found.entries, taken: s.chips.map((c) => c.chip), chats, now, times: days.times, about, apps });

  const options = shut ? [] : optionsFor(at.text, sentence, want);
  const waiting = found.looking || services?.settled === false;
  // Typed on past every name there is: it was only an @.
  const open = !shut && (options.length > 0 || waiting || !/\s/.test(at.text));
  const query = at ? `${at.at}:${at.text}` : "";
  const active = front.query === query ? Math.min(front.i, options.length - 1) : 0;

  return {
    at: open ? at : null,
    options,
    active,
    title: listTitle(want, at?.text ?? ""),
    /** Said when there is nothing to choose from. */
    empty: forTime && days.looking ? "Looking at the calendar…" : waiting ? "Looking…" : at?.text.trim() || !want ? NOTHING_FOUND : forTime ? NOTHING_FREE : NOTHING_YET[want],
    opened,
    chats: chats as readonly ListChat[],
    checks: days.checks as ReadonlyMap<string, DayCheck>,
    setOpened,
    close: setClosed,
    front: (i: number) => setFront({ query, i: options.length ? (i + options.length) % options.length : 0 }),
    /** The text changed: an @ that is gone was closed, or opened, for nothing. */
    follow: (s: Sentence) => {
      if (closed !== null && s.scan[closed] !== "@") setClosed(null);
      if (opened !== null && s.scan[opened.at] !== "@") setOpened(null);
    },
    /** The @ at the caret, while it may still be naming something: what is typed after it isn't read as anything else. */
    naming: (s: Sentence, from: number): AtQuery | null => {
      const q = services && from >= 0 ? atQuery(s.scan, { from, to: from, chip: null }) : null;
      return q && q.at !== closed && (!/\s/.test(q.text) || waiting || optionsFor(q.text, s, null).length > 0) ? q : null;
    },
  };
}
