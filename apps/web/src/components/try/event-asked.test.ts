import { describe, expect, it } from "vitest";
import { eventHref } from "@/lib/smart/plan";
import { buildDemo } from "./data";
import { eventAsked } from "./event-asked";
import { tryHref } from "./paths";
import { namesHere, nowHere, sentenceFrom } from "./sentence";

const ZONE = "America/New_York";
const d = buildDemo("2026-12-22");
/** What the calendar's form starts with for a sentence, by the address the question box makes of it. */
const asked = (text: string) => {
  const names = namesHere(d);
  const href = tryHref(eventHref(sentenceFrom(text, names, nowHere(d)), names, ZONE));
  expect(href.startsWith("/try/calendar?new=1")).toBe(true);
  return eventAsked(new URL(href, "https://sample.example").searchParams, d.today, ZONE);
};

describe("an event asked for in the chat", () => {
  it("opens filled in, on the visitor's own clock", () => {
    expect(asked("Schedule a call with Priya Natarajan Wednesday at 4:30")).toEqual({
      day: "2026-12-23", start: 16 * 60 + 30, minutes: 30, title: "Call with Priya Natarajan", kind: "Meeting", matter: null, where: "", guests: ["priya"],
    });
  });

  it("keeps the matter, the kind and how long it takes", () => {
    expect(asked("Book a hearing for the Bellhaven case on January 12 at 9 for 2 hours")).toMatchObject({ day: "2027-01-12", start: 9 * 60, minutes: 120, kind: "Hearing", matter: "coastline" });
    expect(asked("Schedule a deposition on January 12 at 9").kind).toBe("Hearing");
  });

  it("is all day when no time was said, and starts today when no day was", () => {
    expect(asked("Schedule a meeting with Marcus Lisle Monday")).toMatchObject({ day: "2026-12-28", start: null, guests: ["marcus"] });
    expect(eventAsked(new URLSearchParams("new=1"), d.today, ZONE)).toMatchObject({ day: d.today, start: 600, minutes: 60, title: "", guests: [] });
  });

  it("takes nothing that isn't a colleague or a date", () => {
    expect(eventAsked(new URLSearchParams("new=1&guest=nobody&start=soon&end=later"), d.today, ZONE)).toMatchObject({ day: d.today, start: 600, guests: [] });
  });
});
