import { addDays, fold } from "@spector/core";
import { INTEGRATIONS } from "@/components/integrations/integrations";
import { chipOf, type SmartChip, type SmartKind } from "./chips";
import { matchesQuery } from "./complete";
import { datesIn, type Now } from "./dates";
import type { FunctionId } from "./functions";
import type { About, NameEntry, Names } from "./names";
import { ANSWERS, type Want } from "./needs";
import { chipFor, dateChip } from "./recognize";
import { WEEKDAYS } from "./words";

/*
 * What an @ offers: people, clients, matters, documents, chats, days and apps in one list. What the sentence is waiting
 * for comes first ("Email @" wants somebody), and typing narrows it to whatever has that name.
 */

export type ListWant = Want | "app" | null;

export interface ListOption {
  key: string;
  /** What it puts in the sentence; null for "Attach a file", which opens the file picker. */
  chip: SmartChip | null;
  label: string;
  /** What tells it from the next one. */
  note: string | null;
}

/** A chat the list can offer (chat recall). */
export interface ListChat {
  id: string;
  title: string;
  note: string;
}

export interface ListReading {
  want: ListWant;
  query: string;
  names: Names;
  /** What the server found for the query, when there are more names than were sent. */
  found: readonly NameEntry[];
  /** Named in the sentence already. */
  taken: readonly SmartChip[];
  chats: readonly ListChat[];
  now: Now;
  /** Times that would do, from the calendar, the best first. */
  times: readonly { date: string; time: string; note: string | null }[];
  about: About;
  /** Other companies' apps are offered too. */
  apps: boolean;
}

export const LIST_SIZE = 7;
export const ATTACH_KEY = "attach";
export const NOTHING_FOUND = "Nothing by that name yet";
export const NOTHING_FREE = "No time suits everyone in the next three working days. Type a day instead.";
export const NOTHING_YET: Readonly<Record<Want | "app", string>> = {
  who: "No people yet",
  client: "No clients yet",
  file: "No documents yet",
  matter: "No matters yet",
  time: "No times yet",
  name: "Type the name to look up",
  app: "No apps yet",
};

const TITLES: Readonly<Record<Want | "app", string>> = { who: "Who?", client: "Which client?", file: "Which file?", matter: "Which matter?", time: "When?", name: "Which name?", app: "Which app?" };
export const listTitle = (want: ListWant, query: string): string => (query.trim() ? "Matches" : want ? TITLES[want] : "Add to your message");

/** What an @ with nothing after it is most likely for, from the words before it. */
export function guessWant(before: string, fn: FunctionId, apps = true): ListWant {
  const t = fold(before).trimEnd();
  if (/\b(?:the|my|our|attach|review|read|compare|check|redline|proofread|in)$/.test(t)) return "file";
  if (/\bwith$/.test(t)) return ["event", "debrief", "conflicts"].includes(fn) ? "who" : "file";
  if (/\b(?:on|at)$/.test(t)) return fn === "event" ? "time" : null;
  if (/\b(?:via|using|through)$/.test(t)) return apps ? "app" : null;
  if (/\b(?:bill|invoice|charge)$/.test(t)) return "client";
  if (/\b(?:to|tell|ask|remind|text|call|meet|email|message|and|cc|for)$/.test(t)) return "who";
  return null;
}

/** A bare @ shows a little of everything, in this order. */
const A_LITTLE: readonly (readonly [NameEntry["kind"], number])[] = [
  ["person", 2],
  ["document", 2],
  ["matter", 1],
  ["client", 1],
];

const noteOf = (e: NameEntry): string | null => (e.you ? "You" : e.kind === "client" ? "Client" : e.kind === "matter" ? (e.number ?? "Matter") : e.detail);
const optionFor = (e: NameEntry): ListOption => ({ key: `${e.kind}:${e.id}`, chip: chipFor(e), label: e.name, note: noteOf(e) });
const chatOption = (c: ListChat): ListOption => ({ key: `chat:${c.id}`, chip: chipOf({ kind: "chat", id: c.id, label: c.title }), label: c.title, note: c.note });

/** The chat's own client and matter first, then anyone but the person typing. */
function near(about: About) {
  const weight = (e: NameEntry) => {
    const matter = about.matterId && (e.id === about.matterId || e.matterId === about.matterId) ? 4 : 0;
    const client = about.clientId && (e.id === about.clientId || e.clientId === about.clientId) ? 2 : 0;
    return matter + client - (e.you ? 1 : 0);
  };
  return (a: NameEntry, b: NameEntry) => weight(b) - weight(a);
}

/** Days a few letters could mean: "to" is today and tomorrow, "fri" is Friday, "friday at 3" is that. */
function dayOptions(query: string, now: Now): ListOption[] {
  const typed = query.trim();
  if (typed.length < 2) return [];
  const [first = "", ...rest] = typed.toLowerCase().split(/\s+/);
  const starts = ["today", "tomorrow", ...WEEKDAYS].filter((d) => d.startsWith(first)).map((d) => [d, ...rest].join(" "));
  return (starts.length > 0 ? starts : [typed]).slice(0, 2).flatMap((text) =>
    datesIn(text, { now, plans: true, caret: -1, settled: true, dismissed: new Set() })
      .filter((d) => d.from === 0 && d.to === text.length)
      .map((d) => dateChip(d.date, d.time, now.date))
      // "Friday", and which one beside it.
      .map((chip) => ({ key: `date:${chip.label}`, chip, ...(chip.time || starts.length === 0 ? { label: chip.label, note: null } : { label: text[0]!.toUpperCase() + text.slice(1), note: chip.label }) })),
  );
}

function appOptions(query: string, all: boolean): ListOption[] {
  const q = fold(query.trim());
  if (!all && q.length < 2) return [];
  return INTEGRATIONS.filter((i) => fold(i.name).split(" ").some((w) => w.startsWith(q))).map((i) => ({ key: `app:${i.id}`, chip: chipOf({ kind: "app", id: i.id, label: i.name }), label: i.name, note: "Coming soon" }));
}

/** The list, the likeliest first. */
export function listOptions(r: ListReading): ListOption[] {
  const query = r.query.trim();
  const taken = (o: ListOption) => o.chip !== null && r.taken.some((c) => c.kind === o.chip!.kind && c.id === o.chip!.id && c.label === o.chip!.label);
  const wanted: readonly SmartKind[] | null = r.want === "app" ? ["app"] : r.want ? ANSWERS[r.want] : null;
  const attach: ListOption[] = r.want === "file" && !query ? [{ key: ATTACH_KEY, chip: null, label: "Attach a file", note: "From this computer" }] : [];
  const times = r.times.map((t): ListOption => {
    const chip = dateChip(t.date, t.time, r.now.date);
    return { key: `date:${chip.label}`, chip, label: chip.label, note: t.note };
  });

  if (!query) {
    const entries = [...r.names.entries].sort(near(r.about));
    if (wanted) {
      const options = r.want === "time" ? times : r.want === "app" ? appOptions("", true) : wanted.flatMap((kind) => entries.filter((e) => e.kind === kind)).map(optionFor);
      return [...options.filter((o) => !taken(o)).slice(0, LIST_SIZE - attach.length), ...attach];
    }
    const some = A_LITTLE.flatMap(([kind, n]) => entries.filter((e) => e.kind === kind).map(optionFor).filter((o) => !taken(o)).slice(0, n));
    return [...some, ...r.chats.map(chatOption).filter((o) => !taken(o)).slice(0, 1)].slice(0, LIST_SIZE);
  }

  const q = fold(query);
  const here = r.names.entries.filter((e) => matchesQuery(e, query));
  const more = r.found.filter((e) => !here.some((h) => h.kind === e.kind && h.id === e.id));
  const named = [...here, ...more].sort(near(r.about)).map(optionFor);
  const all = [...named, ...dayOptions(query, r.now), ...r.chats.filter((c) => matchesQuery({ name: c.title }, query)).map(chatOption), ...(r.apps ? appOptions(query, false) : [])].filter((o) => !taken(o));
  const score = (o: ListOption) => (wanted?.includes(o.chip!.kind) ? 4 : 0) + (fold(o.label).startsWith(q) ? 1 : 0);
  return all
    .map((o, i) => ({ o, i, s: score(o) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .slice(0, LIST_SIZE)
    .map(({ o }) => o);
}

/** Two times that would do when nobody's calendar has been read: the next working day, morning and afternoon. */
export function usualTimes(now: Now): { date: string; time: string; note: null }[] {
  let day = addDays(now.date, 1);
  while ([0, 6].includes(new Date(`${day}T12:00:00Z`).getUTCDay())) day = addDays(day, 1);
  return ["10:00", "14:00"].map((time) => ({ date: day, time, note: null }));
}
