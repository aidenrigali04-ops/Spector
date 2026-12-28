import "server-only";
import { proposeChanges, type MovableEvent, type StructuredModel } from "@spector/brain";
import { MAX_CHANGE_PROPOSALS, NO_SEARCH, searchWords, zonedParts, zonedTime, type ChangeProposal } from "@spector/core";
import { searchEvents, type FoundEvent } from "@/server/calendar/search";

/*
 * The changes a member asks for in chat, as proposals to confirm (chat actions, slice 2; owner, 2026-12-27: every
 * change is confirmed before it is made). Here: moving an event. The events it could be are found as the signed-in
 * member (row-level security decides what there is to find); one model call says which moves and to when; code
 * keeps only a move of an event it found. Nothing here changes a record: the card's Confirm does, through the
 * calendar's own `moveEvent`, with its checks.
 */

/** The words that ask for an event to move. Without one, nothing is looked up and no model is called. */
const MOVES = /\b(reschedul\w*|mov(?:e|es|ed|ing)|push(?:ed|ing)?|postpon\w*|shift\w*|delay\w*|bump\w*|bring\s+forward|change\s+the\s+(?:time|date|day))\b/i;
export const asksToMove = (question: string): boolean => MOVES.test(question);

/** Words that find nothing worth finding. */
const PLAIN = new Set(
  "the and for with from that this these those what when where can could would should will please reschedule rescheduled move moved moving push pushed postpone shift delay bump bring forward change time date day meeting call event appointment calendar next week today tomorrow monday tuesday wednesday thursday friday saturday sunday morning afternoon evening noon until back later earlier our his her their your mine".split(" "),
);
const WORDS_MAX = 4;
const EVENTS_MAX = 30;

/** The words of a question that could name an event: "tim", "bellhaven". */
export function findingWords(question: string): string[] {
  return searchWords(question)
    .filter((w) => w.length >= 3 && !PLAIN.has(w) && !/^\d/.test(w))
    .slice(0, WORDS_MAX);
}

/** An event chat may propose to move: timed, one of a kind, and not a deadline (a deadline's date is confirmed on the calendar). */
const movable = (e: FoundEvent): e is FoundEvent & { startsAt: string; endsAt: string } =>
  !e.allDay && e.startsAt !== null && e.endsAt !== null && e.kind !== "deadline" && e.seriesId === null && e.repeats === null && e.review === null;

const clock = (iso: string, zone: string) => {
  const p = zonedParts(new Date(iso), zone);
  return `${p.date} ${p.time}`;
};

type Found = FoundEvent & { startsAt: string; endsAt: string };

/** The coming events the question could mean: those its words find first, then the member's own. */
export async function movableEvents(question: string): Promise<{ event: Found; found: string }[]> {
  const out = new Map<string, { event: Found; found: string }>();
  const add = (events: FoundEvent[], found: string) => {
    for (const e of events) if (out.size < EVENTS_MAX && movable(e) && !out.has(e.id)) out.set(e.id, { event: e, found });
  };
  for (const word of findingWords(question)) add((await searchEvents({ ...NO_SEARCH, q: word })).upcoming, `matches "${word}"`);
  add((await searchEvents({ ...NO_SEARCH, calendar: "me" })).upcoming, "on your calendar");
  return [...out.values()];
}

/** A proposed move as instants, or null when it is no change or ends before it starts. */
export function moveOf(event: Found, move: { date: string; time: string; endTime: string | null }, zone: string): ChangeProposal | null {
  const startsAt = zonedTime(move.date, move.time, zone);
  const length = Date.parse(event.endsAt) - Date.parse(event.startsAt);
  const endsAt = move.endTime ? zonedTime(move.date, move.endTime, zone) : new Date(Date.parse(startsAt) + length).toISOString();
  const from = { startsAt: new Date(event.startsAt).toISOString(), endsAt: new Date(event.endsAt).toISOString() };
  if (Number.isNaN(Date.parse(startsAt)) || Number.isNaN(Date.parse(endsAt)) || Date.parse(endsAt) <= Date.parse(startsAt)) return null;
  if (startsAt === from.startsAt && endsAt === from.endsAt) return null;
  return { kind: "move_event", eventId: event.id, title: event.title.slice(0, 300), from, to: { startsAt, endsAt } };
}

/**
 * The moves to confirm under an answer. None unless the question asks for one and an event could be meant. A failure
 * is logged and proposes nothing: it never costs the answer.
 */
export async function proposedChanges(question: string, zone: string | null, model: StructuredModel, now: Date = new Date()): Promise<ChangeProposal[]> {
  if (!asksToMove(question)) return [];
  try {
    const timeZone = zone ?? "UTC";
    const found = await movableEvents(question);
    if (found.length === 0) return [];
    const events: MovableEvent[] = found.map(({ event, found: how }) => ({
      id: event.id,
      title: event.title,
      kind: event.kind.replaceAll("_", " "),
      starts: clock(event.startsAt, timeZone),
      ends: clock(event.endsAt, timeZone),
      found: how,
    }));
    const today = new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone }).format(now);
    const moves = await proposeChanges(question, events, `${clock(now.toISOString(), timeZone)}, ${today}`, model);
    const byId = new Map(found.map((f) => [f.event.id, f.event]));
    return moves.flatMap((m) => moveOf(byId.get(m.id)!, m, timeZone) ?? []).slice(0, MAX_CHANGE_PROPOSALS);
  } catch (err) {
    console.error("A chat couldn't propose a change", err instanceof Error ? err.name : "unknown");
    return [];
  }
}
