/*
 * Time from the person's own day (M5, Slice 6c): what they did on their matters, for them to say how long it took. The
 * hours are filled in only from something that was measured, a meeting's, an event's or a call's own length, and never
 * for two things at once. The words are for a bill, so a name the firm gave something for itself (an event's, a
 * meeting's, a task's) is shown to the person and never put in them.
 */

export const DAY_KINDS = ["meeting", "event", "activity", "document", "agreement", "task"] as const;
export type DayKind = (typeof DAY_KINDS)[number];

/** Something they did, as it was read. */
export interface DayDone {
  kind: DayKind;
  id: string;
  matterId: string;
  /** What sort of thing it is: "Hearing", "Phone call", "Document". */
  what: string;
  /** Its own name, for the person alone. Empty when it has none. */
  title: string;
  /** Where it opens. */
  href: string;
  /** When it was, as far as is known: a meeting's times, or a document's first and last save that day. */
  from: string | null;
  to: string | null;
  /** How long it took, in minutes, when that was measured. */
  length: number | null;
  /** The first words of the entry. Empty when only the person can say. */
  words: string;
}

export interface DayThing extends DayDone {
  /** What the hours start from. Null leaves them for the person to fill in. */
  minutes: number | null;
  /** What it was at the same time as: two matters are never billed for one hour without somebody deciding so. */
  sameTime: { title: string; matterId: string } | null;
}

export interface DayMatter {
  id: string;
  label: string;
  clientName: string;
  /** The person's own time on it that day already, in minutes, from anywhere. */
  logged: number;
}

/** One person's day, before it's logged. */
export interface DayTime {
  day: string;
  today: string;
  /** The firm's clock, which the times are shown on. */
  timeZone: string;
  matters: DayMatter[];
  things: DayThing[];
}

export const dayKey = (t: { kind: DayKind; id: string }) => `${t.kind}:${t.id}`;

const timed = (t: DayDone) => (t.kind === "meeting" || t.kind === "event") && t.length !== null && t.from !== null && t.to !== null;
const overlap = (a: DayDone, b: DayDone) => Date.parse(a.from!) < Date.parse(b.to!) && Date.parse(b.from!) < Date.parse(a.to!);

/** What they did, each with the hours it starts from: by matter in the order of their first, then by when. */
export function dayThings(done: readonly DayDone[]): DayThing[] {
  // What has no time of its own comes last.
  const when = (t: DayDone) => (t.from === null ? Number.MAX_SAFE_INTEGER : Date.parse(t.from));
  const inOrder = [...done].sort((a, b) => when(a) - when(b) || a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
  const firsts = [...new Set(inOrder.map((t) => t.matterId))];
  const things = inOrder.map((t): DayThing => {
    const other = timed(t) ? inOrder.find((o) => o !== t && timed(o) && overlap(t, o)) : undefined;
    // A call or a meeting written up in Clients may be the one that's on the calendar: its length isn't counted beside it.
    const beside = t.kind === "activity" && inOrder.some((o) => o.matterId === t.matterId && timed(o));
    const whole = t.length !== null && t.length >= 1 && t.length <= 1_440;
    return { ...t, minutes: whole && !other && !beside ? t.length : null, sameTime: other ? { title: other.title || other.what, matterId: other.matterId } : null };
  });
  return things.sort((a, b) => firsts.indexOf(a.matterId) - firsts.indexOf(b.matterId));
}

const EVENT_WHAT: Record<string, string> = { meeting: "Meeting", hearing: "Hearing", deposition: "Deposition", consultation: "Consultation" };
export const eventWhat = (kind: string): string => EVENT_WHAT[kind] ?? "Event";

/** The first words for time at an event that isn't a meeting. A deponent is named in the notice, so on the bill too. */
export function eventWords(kind: string, deponent: string | null): string {
  if (kind === "hearing") return "Attended hearing";
  if (kind === "deposition") return deponent?.trim() ? `Attended deposition of ${deponent.trim()}` : "Attended deposition";
  return eventWhat(kind);
}

/** The first words for a call or a meeting that was written up in Clients. */
export function activityWords(kind: "call" | "meeting", outcome: string | null, person: string | null): string {
  const who = person?.trim();
  if (kind === "meeting") return who ? `Meeting with ${who}` : "Meeting";
  if (outcome === "left_voicemail") return who ? `Left a voicemail for ${who}` : "Left a voicemail";
  return who ? `Phone call with ${who}` : "Phone call";
}

const UNTITLED = /^untitled\b/i;
/** The first words for work on a document, by its title: that is how it's known on a bill. */
export const documentWords = (title: string): string => (UNTITLED.test(title.trim()) || !title.trim() ? "" : `Worked on ${title.trim()}`);

/** The first words for work on an agreement, by what was done with it that day. */
export function agreementWords(title: string, did: readonly string[]): string {
  const name = title.trim();
  if (!name || UNTITLED.test(name)) return "";
  const sent = did.includes("sent");
  if (did.includes("created") || did.includes("changed")) return sent ? `Prepared ${name} and sent it for signature` : `Prepared ${name}`;
  if (sent) return `Sent ${name} for signature`;
  return did.includes("approved") ? `Reviewed ${name}` : `Worked on ${name}`;
}
