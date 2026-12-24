import type { CaseCheck } from "./cases";
import type { Sentence, SmartChip } from "./chips";
import { dateLabel, timeLabel, type Now } from "./dates";
import type { FunctionId } from "./functions";
import { entryOf, type Names } from "./names";
import type { NamedRead } from "./sent";

/*
 * What is wrong with the sentence before it's sent: something written to the other side from a privileged document, a
 * time someone is busy, a day that has gone by, a citation the book doesn't bear out. A warning says what is so and
 * offers the fix. It never stops the person: nothing here leaves the firm by itself.
 */

export type Tone = "warn" | "problem";

/** What a warning's button does. */
export type Fix =
  /** Takes the chip out of the sentence. */
  | { do: "remove"; at: number; label: string }
  /** Lets go of a document kept from the last question. */
  | { do: "drop"; read: NamedRead; label: string }
  /** Puts another time in the date's chip. */
  | { do: "time"; at: number; date: string; time: string; label: string }
  | { do: "open"; href: string; label: string };

export interface Warning {
  /** The chip it is about; null when it's about a document kept from the last question, which stands above the words. */
  at: number | null;
  tone: Tone;
  text: string;
  /** The same in a few words, for a tile. */
  short: string;
  fixes: readonly Fix[];
}

/** A person's day, as the calendar answers for it: when they're busy, and times that would do. */
export interface DayCheck {
  /** The name to say, "Sam Reyes", or "You"; `until` is null when it lasts past that day; `away`, out of office. */
  busy: { name: string; until: string | null; away?: boolean } | null;
  /** Free times that day, soonest to the one asked for first (HH:MM). */
  free: readonly string[];
}

export interface WarnReading {
  fn: FunctionId;
  names: Names;
  now: Now;
  /** The firm's documents kept from the last question: what is written next is written from them too. */
  kept: readonly NamedRead[];
  /** What the lookup said of each citation in the sentence, by its label. */
  cases: ReadonlyMap<string, CaseCheck>;
  /** What the calendar said of the time in the sentence, by `YYYY-MM-DD HH:MM`. */
  day: ReadonlyMap<string, DayCheck>;
}

const firstName = (label: string) => label.split(" ")[0]!;

export function warningsOf(s: Sentence, r: WarnReading): Warning[] {
  const found: Warning[] = [];
  const entry = (chip: SmartChip) => entryOf(r.names, chip);
  // A message or a letter goes to someone, and is written from every document it reads.
  const other = r.fn === "message" || r.fn === "draft" ? s.chips.find(({ chip }) => chip.kind === "person" && entry(chip)?.opposed) : undefined;
  if (other) {
    const { role, matter } = entry(other.chip)!.opposed!;
    const theirs = `${other.chip.label} is ${role.toLowerCase()} in ${matter}.`;
    const secret = (chip: { kind: string; id: string | null }) => chip.kind === "document" && entryOf(r.names, chip)?.privileged === true;
    const named = s.chips.filter(({ chip }) => secret(chip));
    const kept = r.kept.filter((d) => secret({ kind: "document", id: d.id }) && !named.some(({ chip }) => chip.id === d.id));
    const problem = (name: string) => ({ tone: "problem" as const, short: "Marked privileged", text: `${name} is marked privileged, and ${theirs}` });
    for (const { at, chip } of named) found.push({ at, ...problem(chip.label), fixes: [{ do: "remove", at, label: "Leave it out" }] });
    for (const read of kept) found.push({ at: null, ...problem(read.name), fixes: [{ do: "drop", read, label: "Leave it out" }] });
    if (r.fn === "message" && named.length + kept.length === 0) found.push({ at: other.at, tone: "warn", short: "To the other side", text: theirs, fixes: [] });
  }
  for (const { at, chip } of s.chips) {
    if (chip.kind === "case") {
      const check = r.cases.get(chip.label);
      if (check && (check.state === "warn" || check.state === "problem")) {
        found.push({ at, tone: check.state, short: "Check that case", text: [check.said, check.note].filter(Boolean).join(" "), fixes: check.link ? [{ do: "open", href: check.link.href, label: check.link.label }] : [] });
      }
    }
    if (chip.kind === "date" && chip.date && r.fn === "event") {
      const gone = chip.date < r.now.date || (chip.date === r.now.date && chip.time !== null && chip.time <= r.now.time);
      if (gone) {
        found.push({ at, tone: "warn", short: "That has gone by", text: `${dateLabel(chip.date, chip.time, r.now.date)} has gone by.`, fixes: [] });
        continue;
      }
      const day = chip.time ? r.day.get(`${chip.date} ${chip.time}`) : undefined;
      if (day?.busy) {
        const who = day.busy.name === "You" ? "You're" : `${firstName(day.busy.name)} is`;
        found.push({
          at,
          tone: "warn",
          short: day.busy.away ? `${who} away then` : `${who} busy then`,
          text: `${who} ${day.busy.away ? "out of office then" : day.busy.until ? `busy until ${timeLabel(day.busy.until)}` : "busy for the rest of that day"}.${day.free.length ? "" : " There's no free time left that day."}`,
          fixes: day.free.slice(0, 2).map((time) => ({ do: "time", at, date: chip.date!, time, label: timeLabel(time) })),
        });
      }
    }
  }
  // What must be put right first, first.
  return found.sort((a, b) => Number(b.tone === "problem") - Number(a.tone === "problem") || (a.at ?? -1) - (b.at ?? -1));
}
