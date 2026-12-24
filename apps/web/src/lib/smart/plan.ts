import { addDays, zonedTime, type EventKind } from "@spector/core";
import { UNFILED, type ChatScope } from "../chat-scope";
import { OBJ, type Sentence, type SmartChip, type SmartKind } from "./chips";
import { functionOf, readFunction, type FunctionId } from "./functions";
import { entryOf, type About, type Names } from "./names";
import type { Need } from "./needs";
import type { Warning } from "./warn";

/*
 * What a sentence amounts to once it's sent: what it carries (the line on a tile), whether anything is missing, and for
 * the few things that aren't answered in the chat, the page they open with everything said already filled in.
 */

/** Answered in the chat: the chats it names are read with it. */
export const answersInChat = (fn: FunctionId): boolean => functionOf(fn).leaves === null && fn !== "conflicts" && fn !== "citations";
/**
 * Its documents are read, not only named. A message and a letter are written from what the person types: a question sent
 * with a document is answered in points (owner, 2026-12-07; docs/OPEN-ITEMS.md), which is no letter.
 */
export const readsDocuments = (fn: FunctionId): boolean => (answersInChat(fn) && fn !== "message" && fn !== "draft") || fn === "citations";
/** What it asks for is a text: a message, a letter, notes written up. */
export const writesText = (fn: FunctionId): boolean => fn === "message" || fn === "draft" || fn === "debrief";

/** The sentence's chips of these kinds, each named once. */
export function chipsOf(s: Sentence, ...kinds: SmartKind[]): SmartChip[] {
  const seen = new Set<string>();
  return s.chips.flatMap(({ chip }) => {
    const key = `${chip.kind}:${chip.id ?? chip.label}:${chip.part ?? ""}`;
    if (!kinds.includes(chip.kind) || seen.has(key)) return [];
    seen.add(key);
    return [chip];
  });
}

export const cap = (text: string) => (text ? text[0]!.toUpperCase() + text.slice(1) : text);
export const joinAll = (all: readonly string[]): string => (all.length > 2 ? `${all[0]} and ${all.length - 1} others` : all.join(" and "));

/** What the sentence has said so far, for the chosen tile: "To Dana Ellis, about Lease amendment". */
export function factsOf(fn: FunctionId, s: Sentence, attached: string | null = null): string {
  const labels = (...kinds: SmartKind[]) => chipsOf(s, ...kinds).map((c) => c.label);
  const who = joinAll(labels("person", "client"));
  const matter = labels("matter")[0] ?? "";
  const file = joinAll([...(attached ? [attached] : []), ...labels("document")]);
  const date = labels("date")[0] ?? "";
  const app = chipsOf(s, "app").find((c) => c.id !== null)?.label ?? "";
  const about = matter || (who && `for ${who}`);
  const say: Record<FunctionId, (string | false)[]> = {
    ask: [matter, file, who, joinAll(labels("chat"))],
    research: [matter, file, who],
    strategy: [about, file && `with ${file}`],
    citations: [labels("case")[0] ?? file],
    review: [file],
    conflicts: [who],
    draft: [who ? `to ${who}` : matter, file && `about ${file}`],
    agreement: [who ? `for ${who}` : matter && `for ${matter}`],
    message: [who && `to ${who}`, app && `on ${app}`, file && `about ${file}`, date],
    invoice: [who ? `for ${who}` : matter && `for ${matter}`],
    event: [who && `with ${who}`, date, app && `on ${app}`],
    debrief: [who && `with ${who}`, matter, date],
  };
  const said = say[fn].filter(Boolean).join(", ");
  // A file keeps its name as it's written: "brief.pdf".
  return /^(?:to|for|with|on|about) /.test(said) ? cap(said) : said;
}

export interface Readiness {
  text: string;
  tone: "ready" | "needs" | "problem";
}

/** Whether the sentence can go as it is, in two or three words. */
export function readinessOf(need: Need | null, warnings: readonly Warning[]): Readiness {
  const worst = warnings[0];
  if (worst?.tone === "problem") return { text: worst.short, tone: "problem" };
  if (need) return { text: need.short, tone: "needs" };
  if (worst) return { text: worst.short, tone: "needs" };
  return { text: "Ready", tone: "ready" };
}

/** What a tile asks for before anything is typed. */
export const ASKS_FOR: Readonly<Partial<Record<FunctionId, string>>> = {
  strategy: "Needs a matter",
  citations: "Needs a file or a case",
  review: "Needs a file",
  conflicts: "Needs a name",
  agreement: "Needs a client",
  message: "Needs a person",
  invoice: "Needs a client",
  event: "Needs a person and a time",
  debrief: "Needs your notes",
};

/** What a chosen function says for itself when the words don't: "the hearing moved to Friday", as a message. */
const INTRO: Readonly<Partial<Record<FunctionId, string>>> = { draft: "Draft a document: ", message: "Write a message: ", debrief: "Write a debrief: ", review: "Review this: " };

/** Only "Review this", and what: a review says what it looks for, as its tile does. */
const BARE_REVIEW = new RegExp(`^\\s*(?:please )?(?:review|read|look over|go over)(?: (?:this|it|the|my|our|attached|document|file|contract|agreement|lease|${OBJ}|and))*[\\s.]*$`, "i");
const REVIEW_ASKS = ". List the risks, the missing clauses and every deadline, with the words each one comes from.";

/** The sentence with its function said, where the person chose one the words don't ask for. */
export function saying(s: Sentence, fn: FunctionId): Sentence {
  if (fn === "review" && BARE_REVIEW.test(s.scan)) return { ...s, scan: s.scan.replace(/[\s.]*$/, REVIEW_ASKS) };
  const intro = INTRO[fn];
  if (!intro || !s.scan.trim() || readFunction(s) === fn) return s;
  return { scan: intro + s.scan, chips: s.chips.map((c) => ({ ...c, at: c.at + intro.length })) };
}

/** The matter or client the sentence is about: what an invoice or an agreement is for. */
export function aboutOf(s: Sentence, names: Names, scope: About): { client: { id: string; name: string } | null; matter: { id: string; name: string } | null } {
  const clientOf = (id: string | undefined, name: string | undefined) => (id && name ? { id, name } : null);
  for (const chip of chipsOf(s, "matter", "client", "person")) {
    const entry = entryOf(names, chip);
    if (chip.kind === "client" && chip.id) return { client: { id: chip.id, name: entry?.name ?? chip.label }, matter: null };
    if (chip.kind === "matter" && chip.id) return { client: clientOf(entry?.clientId, entry?.clientName), matter: { id: chip.id, name: entry?.name ?? chip.label } };
    // Someone who works there. A colleague is nobody's client.
    const client = clientOf(entry?.clientId, entry?.clientName);
    if (client) return { client, matter: null };
  }
  const matter = scope.matterId ? names.entries.find((e) => e.kind === "matter" && e.id === scope.matterId) : undefined;
  if (matter) return { client: clientOf(matter.clientId, matter.clientName), matter: { id: matter.id, name: matter.name } };
  const client = scope.clientId ? names.entries.find((e) => e.kind === "client" && e.id === scope.clientId) : undefined;
  return { client: client ? { id: client.id, name: client.name } : null, matter: null };
}

/** Who the sentence names at that client: who an agreement goes to. */
export const contactAt = (s: Sentence, names: Names, client: string | null): string | null =>
  (client && chipsOf(s, "person").find((c) => c.id && entryOf(names, c)?.clientId === client)?.id) || null;

/**
 * What a new chat is filed on: the first client or matter the sentence names. Someone on the other side isn't who it's
 * for, and neither is a person: they only work there.
 */
export function scopeOf(s: Sentence, names: Names): ChatScope {
  for (const chip of chipsOf(s, "matter", "client")) {
    const entry = entryOf(names, chip);
    if (!chip.id || !entry || entry.opposed) continue;
    if (chip.kind === "matter") return { kind: "matter", matter: { id: chip.id, name: entry.name }, clientId: entry.clientId ?? null };
    return { kind: "client", client: { id: chip.id, name: entry.name } };
  }
  return UNFILED;
}

/** The sentence without the chip at `at`, and without the little words that only joined it on: "with", "and the". */
export function cutOf(s: Sentence, at: number): { from: number; to: number } {
  const before = /(?:(?:^|[ ,]+)(?:and|with|plus|including|along with))?(?:(?:^| +)(?:the|my|our|a|an|this|that))? *$/i.exec(s.scan.slice(0, at))![0];
  // "the lease and my notes": taking the lease out leaves "my notes", not "and my notes".
  const joined = /\b(?:and|with|plus|including)\b/i.test(before);
  const after = joined ? "" : (/^ +and(?= )/i.exec(s.scan.slice(at + 1))?.[0] ?? "");
  const [from, to] = [at - before.length, at + 1 + after.length];
  // Nothing is left before it: the next word starts the sentence.
  return { from, to: from === 0 ? to + /^ */.exec(s.scan.slice(to))![0].length : to };
}

/** The new-invoice page, on the matter meant: the one named, or the client's only one. It asks when there are several. */
export function invoiceHref(s: Sentence, names: Names, scope: About): string {
  const { client, matter } = aboutOf(s, names, scope);
  const theirs = client ? names.entries.filter((e) => e.kind === "matter" && e.clientId === client.id) : [];
  const id = matter?.id ?? (theirs.length === 1 ? theirs[0]!.id : null);
  return id ? `/invoices/new?matter=${id}` : "/invoices/new";
}

const POLITE = /^(?:please |can you |could you |would you |i need to |we need to |i want to |let's |lets |and |also |then )+/i;
const SHORT = "(?:(?:a|an|the|some|another|my|our) )?(?:(?:quick|short|brief|new|follow-?up|video|phone|zoom) )*";
const SORTS = "call|meeting|zoom|lunch|coffee|breakfast|dinner|consult(?:ation)?|depo(?:sition)?|hearing|mediation|chat|check-?in|time";
const NAMED_SORT = new RegExp(`^(?:schedule|reschedule|book|set up|arrange|calendar|add|put|find|get|make|plan) (${SHORT}(?:${SORTS}))\\b(.*)$`, "i");
const BARE_SORT = new RegExp(`^(${SHORT}(?:${SORTS}))\\b(.*)$`, "i");

/** A name for the event, from the words: "Call with Dana Ellis about the lease". Its day is on the event already. */
export function eventTitle(s: Sentence): string {
  // Days and apps go, with the little word before them: "on Friday at 10", "over Zoom".
  let next = 0;
  const rest = s.scan
    .replace(new RegExp(`(?:[ ,]*\\b(?:on|at|for|by|this|over|via|in|using|to))?([ ,]*)${OBJ}`, "gi"), (whole, gap: string) => {
      const chip = s.chips[next++]?.chip;
      if (chip?.kind === "date" || chip?.kind === "app") return "";
      return `${whole.slice(0, whole.length - 1 - gap.length)}${gap}${chip?.label ?? ""}`;
    })
    .replace(/\s+/g, " ")
    .replace(/ ([,.?!])/g, "$1")
    .trim()
    .replace(POLITE, "")
    .replace(/[\s,.!?]+$/, "")
    .replace(/ (?:on|at|for|from|by|to|and)$/i, "");
  const sort = (said: string) => {
    const word = said.replace(/^(?:a|an|the|some|another|my|our) /i, "");
    return cap(/^time$/i.test(word) ? "meeting" : word.toLowerCase());
  };
  const call = /^(call|phone|ring|meet|see)(?: up)?(?: with)? (?!about\b|for\b|to\b|re\b|regarding\b|on\b)(.+)$/i.exec(rest);
  const named = NAMED_SORT.exec(rest) ?? (call ? null : BARE_SORT.exec(rest));
  if (named) return `${sort(named[1]!)}${named[2]!.replace(/^ (?:for|to meet|to talk|to speak) (?:with )?/i, " with ").replace(/[ ,]+$/, "")}`;
  if (call) return `${/^(?:meet|see)$/i.test(call[1]!) ? "Meeting" : "Call"} with ${call[2]}`;
  const remind = /^remind (?:me|us) (?:to |about |that )?(.+)$/i.exec(rest);
  if (remind) return cap(remind[1]!);
  const put = /^(?:add|put) (.+?) (?:to|on|in) (?:my |the |our )?(?:calendar|schedule)$/i.exec(rest);
  if (put) return cap(put[1]!);
  const book = /^(?:schedule|reschedule|book|calendar|arrange|plan) (?:with )?(.+)$/i.exec(rest);
  if (book) return s.chips.some(({ chip }) => chip.kind === "person" || chip.kind === "client") && /^\p{Lu}/u.test(book[1]!) ? `Meeting with ${book[1]}` : cap(book[1]!);
  return cap(rest);
}

const KINDS: readonly (readonly [EventKind, RegExp])[] = [
  ["deposition", /\bdepo(?:sition)?\b/i],
  ["hearing", /\bhearing\b/i],
  ["consultation", /\bconsult(?:ation)?\b/i],
];

/** How long it takes, when the words say ("for an hour"); half an hour for a call, an hour for anything else. */
export function minutesOf(s: Sentence): number {
  const n = /\b(?:for |a |an )?(\d{1,3}|half an|an|one|two|three) ?-?(minutes?|mins?|hours?|hrs?)\b/i.exec(s.scan);
  if (n) {
    const said = n[1]!.toLowerCase();
    if (said === "half an") return 30;
    const count = { an: 1, one: 1, two: 2, three: 3 }[said] ?? Number(said);
    const minutes = /^h/i.test(n[2]!) ? count * 60 : count;
    if (minutes >= 5 && minutes <= 720) return minutes;
  }
  return /\b(?:call|zoom|phone|ring|chat|check-?in)\b/i.test(s.scan) || chipsOf(s, "app").some((c) => /zoom|meet|teams/i.test(c.label)) ? 30 : 60;
}

/** The new-event page with what the sentence says filled in. Colleagues are invited; anyone else is in its name. */
export function eventHref(s: Sentence, names: Names, timeZone: string): string {
  const params = new URLSearchParams();
  const day = chipsOf(s, "date").find((c) => c.date !== null);
  if (day?.date && day.time) {
    const start = zonedTime(day.date, day.time, timeZone);
    params.set("start", start);
    params.set("end", new Date(Date.parse(start) + minutesOf(s) * 60_000).toISOString());
  } else if (day?.date) {
    params.set("allDay", "true");
    params.set("start", day.date);
    params.set("end", addDays(day.date, 1));
  }
  const title = eventTitle(s);
  if (title) params.set("title", title.slice(0, 300));
  const kind = KINDS.find(([, words]) => words.test(s.scan))?.[0];
  if (kind) params.set("kind", kind);
  const place = chipsOf(s, "app").find((c) => /zoom|google meet|teams/i.test(c.label));
  if (place) params.set("location", place.label);
  const matter = chipsOf(s, "matter").find((c) => c.id !== null);
  if (matter?.id) params.set("matter", matter.id);
  for (const chip of chipsOf(s, "person")) {
    const entry = entryOf(names, chip);
    if (chip.id && entry?.member && !entry.you) params.append("guest", chip.id);
  }
  const query = params.toString();
  return `/calendar/event/new${query ? `?${query}` : ""}`;
}

/** Whose calendars a time is read against: the person's own, and every colleague named. */
export const whoseTime = (s: Sentence, names: Names): string[] => {
  const you = names.entries.find((e) => e.you);
  const others = chipsOf(s, "person").flatMap((c) => (c.id && entryOf(names, c)?.member ? [c.id] : []));
  return [...new Set([...(you ? [you.id] : []), ...others])];
};

/** One document's text, or several under their names: what goes with a question. */
export function joinDocuments(read: readonly { name: string; text: string }[]): { name: string; text: string } | null {
  if (read.length === 0) return null;
  if (read.length === 1) return { name: read[0]!.name, text: read[0]!.text };
  return { name: joinAll(read.map((d) => d.name)), text: read.map((d) => `# ${d.name}\n\n${d.text}`).join("\n\n") };
}
