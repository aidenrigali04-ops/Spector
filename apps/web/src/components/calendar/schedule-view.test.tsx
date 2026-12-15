// @vitest-environment jsdom
import { viewDays } from "@spector/core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { BusyBlock, WeekEvent, WeekTask } from "@/server/calendar/week";
import { aBusyBlock, aDeadline, allDay, anEvent, aTask, NY, SAM, TODAY } from "./fixtures";

/*
 * Schedule (M2, Slice 5a): four weeks as a list, the days that have something and always today, with each event on
 * every day it's on.
 */

const { ScheduleView } = await import("./schedule-view");

let root: Root | null = null;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
});

const on = { onOpenEvent: vi.fn(), onOpenBusy: vi.fn(), onToggleTask: vi.fn(), onEdit: vi.fn(), onPickDay: vi.fn(), onNext: vi.fn() };
function schedule(items: { events?: WeekEvent[]; busy?: BusyBlock[]; tasks?: WeekTask[] } | null, from = TODAY) {
  for (const fn of Object.values(on)) fn.mockClear();
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <TooltipProvider>
        <ScheduleView days={viewDays("schedule", from, 0)} today={TODAY} timeZone={NY} items={items && { events: [], busy: [], tasks: [], ...items }} colorOf={() => "blue"} taskColor="slate" {...on} />
      </TooltipProvider>,
    ),
  );
}
const listed = () => [...document.querySelectorAll<HTMLElement>("[data-schedule-day]")];
const lines = (day: HTMLElement) => [...day.querySelectorAll("li")].map((li) => li.textContent);

describe("the schedule", () => {
  it("lists the days that have something, in order, and each day's events by the clock after the all-day ones", () => {
    schedule({
      events: [
        anEvent({ id: "late", title: "Client call", startsAt: "2026-12-18T20:00:00.000Z", endsAt: "2026-12-18T20:30:00.000Z" }),
        anEvent({ id: "early", day: "2026-12-18", matter: { id: "m1", name: "Bellhaven contract dispute" }, location: "Room 412" }),
        aDeadline("2026-12-18", "2026-12-19", "Opposition due"),
      ],
      tasks: [aTask("2026-12-17")],
    });
    expect(listed().map((d) => d.getAttribute("aria-label"))).toEqual(["Wednesday, December 16", "Thursday, December 17", "Friday, December 18"]);
    expect(lines(listed()[0]!)).toEqual([]);
    expect(listed()[0]!.textContent).toContain("Nothing today");
    expect([...listed()[2]!.querySelectorAll<HTMLElement>("[data-event-id]")].map((e) => e.dataset.eventId)).toEqual(["d-Opposition due", "early", "late"]);
    expect(lines(listed()[2]!)[0]).toContain("All day");
    expect(lines(listed()[2]!)[1]).toContain("9:30 – 10:30 AM");
    expect(lines(listed()[2]!)[1]).toContain("Bellhaven contract dispute, Room 412");
  });

  it("puts an event of several days on each of them, and says which day it is", () => {
    schedule({ events: [allDay("2026-12-14", "2026-12-18", { id: "trial", title: "Trial" })] });
    // It began on Monday, before the list does.
    expect(listed().map(lines)).toEqual([[expect.stringContaining("Trial (day 3 of 4)")], [expect.stringContaining("Trial (day 4 of 4)")]]);
  });

  it("says when a call over midnight starts and when it ends", () => {
    schedule({ events: [anEvent({ startsAt: "2026-12-18T04:00:00.000Z", endsAt: "2026-12-18T06:00:00.000Z" })] });
    expect(lines(listed()[1]!)[0]).toContain("11 PM – 1 AM");
    expect(lines(listed()[2]!)[0]).toContain("Until 1 AM");
  });

  it("shows a colleague's hidden event as Busy and whose it is, with no title", () => {
    schedule({ busy: [aBusyBlock("2026-12-17")] });
    const busy = document.querySelector<HTMLElement>("[data-busy]")!;
    expect(busy.textContent).toBe("3 – 3:30 PMBusySam Reyes");
    act(() => busy.click());
    expect(on.onOpenBusy).toHaveBeenCalledWith(expect.objectContaining({ who: { id: SAM, name: "Sam Reyes" } }), busy);
  });

  it("opens an event's card, its editor on a double-click, a day from its number, and ticks a task", () => {
    const event = anEvent();
    schedule({ events: [event], tasks: [aTask(TODAY)] });
    const line = document.querySelector<HTMLElement>("[data-event-id='e1']")!;
    act(() => line.click());
    expect(on.onOpenEvent).toHaveBeenCalledWith(event, line);
    act(() => void line.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })));
    expect(on.onEdit).toHaveBeenCalledWith(event);
    act(() => document.querySelector<HTMLElement>("button[aria-label='Wednesday, December 16']")!.click());
    expect(on.onPickDay).toHaveBeenCalledWith(TODAY);
    act(() => document.querySelector<HTMLElement>("[aria-label='Complete Send the hearing summary']")!.click());
    expect(on.onToggleTask).toHaveBeenCalledWith(expect.objectContaining({ title: "Send the hearing summary" }), true);
  });

  it("says so when four weeks hold nothing, and goes on to the next four", () => {
    schedule({}, "2027-03-01");
    expect(document.body.textContent).toContain("Nothing from March 1 to March 28.");
    act(() => [...document.querySelectorAll("button")].find((b) => b.textContent === "Next 4 weeks")!.click());
    expect(on.onNext).toHaveBeenCalled();
  });

  it("says nothing about what's there while it loads", () => {
    schedule(null);
    expect(listed()).toEqual([]);
    expect(document.body.textContent).not.toContain("Nothing");
    expect(document.querySelector("[data-view-body]")!.getAttribute("aria-busy")).toBe("true");
  });
});
