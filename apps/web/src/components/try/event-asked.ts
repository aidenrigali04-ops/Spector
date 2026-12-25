import { zonedParts } from "@spector/core";
import { TEAM } from "./data/people";
import type { CalEvent } from "./types";

/** A new event as its form starts. */
export interface EventDraft {
  day: string;
  /** Minutes from midnight; null is all day. */
  start: number | null;
  minutes: number;
  title: string;
  kind: CalEvent["kind"];
  matter: string | null;
  where: string;
  /** The colleagues in it, by id. */
  guests: string[];
}

export const blankEvent = (day: string, start: number): EventDraft => ({ day, start, minutes: 60, title: "", kind: "Meeting", matter: null, where: "", guests: [] });

/** The kinds the question box names (`eventHref`), as the sample's calendar has them. */
const KIND: Record<string, CalEvent["kind"]> = { deposition: "Hearing", hearing: "Hearing", consultation: "Consultation" };
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** An event asked for in the chat, from the address it opens here with: the one the product's own new-event page takes. */
export function eventAsked(params: URLSearchParams, today: string, timeZone: string): EventDraft {
  const [from, to] = [params.get("start") ?? "", params.get("end") ?? ""];
  const [starts, ends] = [Date.parse(from), Date.parse(to)];
  const timed = !DAY.test(from) && !Number.isNaN(starts);
  const at = timed ? zonedParts(new Date(starts), timeZone) : null;
  const [hour, minute] = (at?.time ?? "10:00").split(":").map(Number) as [number, number];
  return {
    day: at?.date ?? (DAY.test(from) ? from : today),
    start: DAY.test(from) ? null : hour * 60 + minute,
    minutes: timed && ends > starts ? Math.round((ends - starts) / 60_000) : 60,
    title: params.get("title") ?? "",
    kind: KIND[params.get("kind") ?? ""] ?? "Meeting",
    matter: params.get("matter"),
    where: params.get("location") ?? "",
    guests: params.getAll("guest").filter((id) => TEAM.some((m) => m.id === id)),
  };
}
