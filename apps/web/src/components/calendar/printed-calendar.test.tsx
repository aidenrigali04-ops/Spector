// @vitest-environment jsdom
import { viewDays, type CalendarView } from "@spector/core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { CalendarWeek } from "@/server/calendar/week";
import { aBusyBlock, aDeadline, allDay, anEvent, aTask, aWeek, DANA, SAM, TODAY } from "./fixtures";

/*
 * The calendar on paper (M2, Slice 5b): a week in seven columns, a longer view as a list, and everything that colour
 * says on screen said in words.
 */

vi.mock("next/link", () => ({ default: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => <a href={href} {...props}>{children}</a> }));

const { PrintedCalendar } = await import("./printed-calendar");

let root: Root | undefined;
let host: HTMLDivElement;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
});

function print(view: CalendarView, on: Partial<CalendarWeek> = {}, date = TODAY) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root!.render(<PrintedCalendar week={{ ...aWeek(viewDays(view, date, 0)), date, now: "2026-12-16T17:05:00.000Z", ...on }} view={view} back="/calendar" firm="Marrow & Lisle LLP" viewer={{ id: DANA, name: "Dana Okafor" }} />),
  );
  return document.querySelector("article")!;
}
const column = (day: string) => document.querySelector<HTMLElement>(`[data-printed-day="${day}"]`)!;
const items = (day: string) => [...column(day).querySelectorAll("[data-printed-item]")].map((i) => i.textContent);

describe("a week on paper", () => {
  it("has a column for each day in order, all-day first, then by time", () => {
    const page = print("week", {
      events: [
        anEvent({ id: "late", title: "Call the clerk", startsAt: "2026-12-16T21:00:00.000Z", endsAt: "2026-12-16T21:30:00.000Z" }),
        anEvent({ matter: { id: "m1", name: "Bellhaven contract dispute" }, location: "Room 4" }),
        aDeadline("2026-12-16", "2026-12-17", "Opposition due"),
      ],
    });
    expect([...page.querySelectorAll("thead th")].map((h) => h.textContent)).toEqual(["Sun 13", "Mon 14", "Tue 15", "Wed 16", "Thu 17", "Fri 18", "Sat 19"]);
    expect(items(TODAY)).toEqual([
      expect.stringMatching(/Deadline.*Opposition due/),
      expect.stringMatching(/9:30 – 10:30 AM.*Strategy call.*Bellhaven contract dispute, Room 4/),
      expect.stringMatching(/4 – 4:30 PM.*Call the clerk/),
    ]);
    expect(items("2026-12-17")).toEqual([]);
    expect(page.querySelector("h1")!.textContent).toBe("December 13 – 19, 2026");
  });

  it("turns the paper sideways, and a list doesn't", () => {
    print("week");
    expect(document.querySelector("style")!.textContent).toContain("landscape");
    act(() => root!.unmount());
    host.remove();
    print("schedule");
    expect(document.querySelector("style")!.textContent).not.toContain("landscape");
  });

  it("puts an event over several days on each of them, saying which day it is", () => {
    print("week", { events: [allDay("2026-12-15", "2026-12-18", { title: "Trial: Okafor v. Pier 4" })] });
    expect(items("2026-12-14")).toEqual([]);
    expect(["2026-12-15", "2026-12-16", "2026-12-17"].map((d) => items(d)[0])).toEqual([1, 2, 3].map((n) => expect.stringContaining(`(day ${n} of 3)`)));
    expect(items("2026-12-18")).toEqual([]);
  });

  it("says in words what the screen says with colour", () => {
    print("week", {
      events: [
        aDeadline("2026-12-16", "2026-12-17", "Reply papers due", true),
        anEvent({ id: "e2", title: "Declined lunch", myResponse: "no" }),
        anEvent({ id: "e3", title: "Maybe a call", myResponse: "needs_action" }),
      ],
      busy: [aBusyBlock(TODAY)],
      tasks: [aTask(TODAY), aTask(TODAY, "File the notice", true)],
    });
    const said = items(TODAY).join("\n");
    expect(said).toMatch(/Deadline, done.*Reply papers due/);
    expect(said).toMatch(/Declined lunch.*You declined/);
    expect(said).toMatch(/Maybe a call.*You haven't answered/);
    expect(said).toMatch(/Busy.*Sam Reyes/);
    expect(said).toMatch(/Due 5 PM.*Task.*Send the hearing summary/);
    expect(said).toMatch(/Task, done.*File the notice/);
  });

  it("doesn't say a kind its title starts with, unless there's more to say", () => {
    print("week", {
      events: [
        anEvent({ id: "h", kind: "hearing", title: "Hearing: motion to compel" }),
        anEvent({ id: "i", kind: "hearing", title: "Hearings calendar call" }),
        aDeadline("2026-12-16", "2026-12-17", "Deadline to reply", true),
      ],
    });
    const said = items(TODAY).map((i) => i!.replace(/\s+/g, " "));
    expect(said[0]).toMatch(/All day Deadline, done Deadline to reply/);
    expect(said[1]).toMatch(/AM Hearing: motion to compel/);
    expect(said[2]).toMatch(/AM Hearing Hearings calendar call/);
  });

  it("says who printed it, when, the time zone and which calendars are on it", () => {
    const page = print("week", { calendars: aWeek([TODAY]).calendars.map((c) => (c.group === "firm" ? { ...c, shown: false } : c)) });
    expect(page.textContent).toContain("Marrow & Lisle LLP");
    expect(page.textContent).toContain("Printed by Dana Okafor, Dec 16, 2026, 12:05 PM");
    expect(page.textContent).toContain("Times are New York (EST)");
    // Days on both sides of a change of clocks name both.
    act(() => root?.unmount());
    expect(print("month", {}, "2026-03-16").textContent).toContain("Times are New York (EST and EDT)");
    expect(page.textContent).toContain("Dana Okafor, Deadlines, Tasks");
    expect(page.textContent).not.toContain("Sam Reyes");
  });

  it("says when Deadlines are hidden, so their absence is never read as none due", () => {
    const hidden = { calendars: aWeek([TODAY]).calendars.map((c) => (c.id === "deadlines" ? { ...c, shown: false } : c)) };
    for (const view of ["week", "month", "year"] as const) {
      expect(print(view, hidden).textContent).toContain("Deadlines aren't on this page");
      act(() => root!.unmount());
      host.remove();
    }
    expect(print("week").textContent).not.toContain("Deadlines aren't on this page");
  });

  it("says when some events aren't on it", () => {
    expect(print("week", { cut: "events" }).textContent).toContain("Some events are missing");
  });

  it.each([
    ["tasks", "Some tasks are missing"],
    ["busy", "Some busy times are missing"],
  ] as const)("says when some %s aren't on it", (cut, said) => {
    expect(print("week", { cut }).textContent).toContain(said);
  });
});

describe("a list on paper", () => {
  it("has a month's own days that have something, in order, and not its neighbours'", () => {
    const page = print("month", {
      events: [anEvent({ id: "n", day: "2026-11-30", title: "November's" }), anEvent({ id: "b", day: "2026-12-21", title: "Later" }), anEvent({ title: "Sooner" })],
    });
    expect(page.querySelector("h1")!.textContent).toBe("December 2026");
    expect([...page.querySelectorAll("[data-printed-day]")].map((d) => d.getAttribute("data-printed-day"))).toEqual(["2026-12-16", "2026-12-21"]);
    expect(column("2026-12-16").textContent).toContain("Wednesday, December 16");
    expect(page.textContent).not.toContain("November's");
  });

  it("has each day's date in a heading row, which a day that runs on to another page has again", () => {
    print("month", { events: [anEvent()] });
    expect(column(TODAY).matches("table")).toBe(true);
    expect(column(TODAY).querySelector("thead")!.textContent).toBe("Wednesday, December 16");
  });

  it("is a year's open deadlines, and says that's what it is", () => {
    const page = print("year", { events: [aDeadline("2026-12-18", "2026-12-19", "Expert disclosure due")] });
    expect(page.querySelector("h1")!.textContent).toBe("2026, deadlines not yet done");
    expect(items("2026-12-18")[0]).toContain("Expert disclosure due");
  });

  it("says so when there's nothing", () => {
    expect(print("schedule").textContent).toContain("Nothing on these days");
  });
});

describe("a colleague's event", () => {
  it("names whose it is", () => {
    print("day", { events: [anEvent({ organizer: { id: SAM, name: "Sam Reyes" } })] });
    expect(items(TODAY)[0]).toContain("Sam Reyes");
  });
});
