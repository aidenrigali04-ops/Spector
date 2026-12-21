// @vitest-environment jsdom
import { viewDays } from "@spector/core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { BusyBlock, WeekEvent, WeekTask } from "@/server/calendar/week";
import { aBusyBlock, aDeadline, allDay, anEvent, aTask, DANA, NY, SAM, TODAY } from "./fixtures";

/*
 * Month (M2, Slice 5a): the weeks a month needs, all-day events as bars and timed ones by when they start, what
 * doesn't fit behind "N more", and your own events dragged to another day at the same hour.
 */

const { MonthGrid } = await import("./month-grid");

let root: Root | null = null;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.hasPointerCapture ??= () => false;
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

const tick = () => new Promise((r) => setTimeout(r, 0));
const on = { onOpenEvent: vi.fn(), onOpenBusy: vi.fn(), onToggleTask: vi.fn(), onCreate: vi.fn(), onMove: vi.fn(), onEdit: vi.fn(), onPickDay: vi.fn() };
function month(items: { events?: WeekEvent[]; busy?: BusyBlock[]; tasks?: WeekTask[] } | null, date = TODAY) {
  for (const fn of Object.values(on)) fn.mockClear();
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <TooltipProvider>
        <MonthGrid
          days={viewDays("month", date, 0)}
          date={date}
          today={TODAY}
          timeZone={NY}
          items={items && { events: [], busy: [], tasks: [], ...items }}
          colorOf={() => "blue"}
          taskColor="slate"
          canMove={(e) => e.organizer.id === DANA}
          {...on}
        />
      </TooltipProvider>,
    ),
  );
}
const cell = (day: string) => document.querySelector<HTMLElement>(`[data-month-day='${day}']`)!;
const block = (id: string) => document.querySelector<HTMLElement>(`[data-calendar-view] [data-event-id='${id}']`);
/** Where a chip sits: its first column, how many it covers and its row. */
const place = (el: HTMLElement) => [el.style.gridColumn, el.style.gridRow];
const click = (el: Element) =>
  act(async () => {
    (el as HTMLElement).click();
    await tick();
  });
const named = (label: string) => document.querySelector<HTMLElement>(`[aria-label="${label}"]`)!;

describe("a month", () => {
  it("draws the weeks it needs, and nothing on them while its events load", () => {
    month(null);
    expect([...document.querySelectorAll<HTMLElement>("[data-month-day]")].map((d) => d.dataset.monthDay)).toEqual(viewDays("month", TODAY, 0));
    expect(document.querySelector("[data-event-id]")).toBeNull();
    expect(named("Wednesday, December 16").getAttribute("aria-current")).toBe("date");
    // A month's first day names it, so a neighbour's days aren't taken for this one's.
    expect(named("Friday, January 1").textContent).toBe("Jan 1");
  });

  it("draws an all-day event across its days, and a timed one under it on its own day, with its start", () => {
    month({ events: [anEvent({ day: "2026-12-15" }), allDay("2026-12-14", "2026-12-17", { id: "trial", title: "Trial" })] });
    expect(place(block("trial")!)).toEqual(["2 / span 3", "1"]);
    expect(place(block("e1")!)).toEqual(["3 / span 1", "2"]);
    expect(block("e1")!.textContent).toContain("9:30 AM");
    expect(block("e1")!.textContent).toContain("Strategy call");
  });

  it("cuts an event at each week's edge and carries it on", () => {
    month({ events: [allDay("2026-12-18", "2026-12-22", { id: "leave", title: "Leave" })] });
    const bars = [...document.querySelectorAll<HTMLElement>("[data-event-id='leave']")];
    expect(bars.map((b) => b.style.gridColumn)).toEqual(["6 / span 2", "1 / span 2"]);
  });

  it("keeps a call over midnight on the evening it starts, and spreads one of a day or more", () => {
    month({
      events: [
        anEvent({ id: "late", startsAt: "2026-12-16T04:00:00.000Z", endsAt: "2026-12-16T06:00:00.000Z" }),
        anEvent({ id: "long", startsAt: "2026-12-16T15:00:00.000Z", endsAt: "2026-12-18T15:00:00.000Z" }),
      ],
    });
    expect(block("late")!.style.gridColumn).toBe("3 / span 1");
    expect(block("long")!.style.gridColumn).toBe("4 / span 3");
  });

  it("marks a done deadline, a declined invitation and one not yet answered", () => {
    month({ events: [aDeadline("2026-12-11", "2026-12-12", "Opposition due", true), anEvent({ id: "no", myResponse: "no" }), anEvent({ id: "open", day: "2026-12-17", myResponse: "needs_action" })] });
    expect(block("d-Opposition due")!.hasAttribute("data-done")).toBe(true);
    expect([block("no")!.hasAttribute("data-declined"), block("no")!.textContent]).toEqual([true, expect.stringContaining(", declined")]);
    expect([block("open")!.hasAttribute("data-unanswered"), block("open")!.textContent]).toEqual([true, expect.stringContaining(", not answered")]);
  });

  it("shows a colleague's hidden event as Busy, with no title", async () => {
    month({ busy: [aBusyBlock("2026-12-15")] });
    const busy = document.querySelector<HTMLElement>("[data-busy]")!;
    expect(busy.getAttribute("aria-label")).toBe("Busy: Sam Reyes, 3 – 3:30 PM, Tuesday, December 15");
    await click(busy);
    expect(on.onOpenBusy).toHaveBeenCalledWith(expect.objectContaining({ who: { id: SAM, name: "Sam Reyes" } }), busy);
  });

  it("ticks a task", async () => {
    month({ tasks: [aTask("2026-12-17")] });
    await click(named("Complete Send the hearing summary"));
    expect(on.onToggleTask).toHaveBeenCalledWith(expect.objectContaining({ id: "t-Send the hearing summary" }), true);
  });

  it("opens an event's card, its editor on a double-click, and a day from its number", async () => {
    const event = anEvent();
    month({ events: [event] });
    await click(block("e1")!);
    expect(on.onOpenEvent).toHaveBeenCalledWith(event, block("e1"));
    act(() => void block("e1")!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })));
    expect(on.onEdit).toHaveBeenCalledWith(event);
    await click(named("Thursday, December 17"));
    expect(on.onPickDay).toHaveBeenCalledWith("2026-12-17");
  });

  it("starts an all-day event from an empty part of a day", async () => {
    month({});
    await click(cell("2026-12-22"));
    expect(on.onCreate).toHaveBeenCalledWith({ allDay: true, day: "2026-12-22" });
  });
});

describe("a crowded day", () => {
  const at = (id: string, hour: number) => anEvent({ id, title: `Call ${id}`, startsAt: `2026-12-16T${hour}:00:00.000Z`, endsAt: `2026-12-16T${hour}:30:00.000Z` });
  const five = [at("a", 21), at("b", 20), at("c", 15), allDay(TODAY, "2026-12-17", { id: "z", title: "Filing day" }), at("e", 16)];
  const list = () => document.querySelector<HTMLElement>("[role='dialog']");
  const openList = async () => {
    const more = [...document.querySelectorAll("button")].find((b) => b.textContent === "3 more")!;
    await click(more);
    return more;
  };

  it("keeps an open deadline in sight on a crowded day, whatever else is on it", () => {
    const busy = ["a", "b"].map((key) => aBusyBlock("2026-12-16", { key, allDay: true, startsAt: null, endsAt: null, startDate: "2026-12-16", endDate: "2026-12-17" }));
    month({ busy, events: [allDay("2026-12-15", "2026-12-18", { id: "leave", title: "Leave" }), anEvent(), aDeadline("2026-12-16", "2026-12-17", "Opposition due"), aDeadline("2026-12-16", "2026-12-17", "Served", true)] });
    expect(place(block("d-Opposition due")!)).toEqual(["4 / span 1", "1"]);
    expect(block("d-Served")).toBeNull();
    // What's behind the line has no deadline still open.
    expect(document.querySelector("[data-more]")!.getAttribute("aria-label")).toMatch(/^\d more, Tuesday, December 15$|^\d more, Wednesday, December 16$/);
  });

  it("says when a deadline is behind the line", () => {
    const due = ["One", "Two", "Three", "Four"].map((t) => aDeadline("2026-12-16", "2026-12-17", t));
    month({ events: due });
    const more = document.querySelector<HTMLElement>("[data-more]")!;
    expect([more.textContent, more.getAttribute("aria-label")]).toEqual(["2 more", "2 more, 2 deadlines, Wednesday, December 16"]);
    expect(more.querySelector("svg")).not.toBeNull();
  });

  it("says which day an all-day event is on, and the days of one that spans several", () => {
    month({
      events: [
        aDeadline("2026-12-16", "2026-12-17", "Opposition due"),
        allDay("2026-12-21", "2026-12-24", { id: "trial", title: "Trial" }),
        anEvent({ id: "trip", title: "Site visit", startsAt: "2026-12-08T14:00:00.000Z", endsAt: "2026-12-10T22:00:00.000Z" }),
      ],
    });
    expect(block("d-Opposition due")!.getAttribute("aria-label")).toBe("Opposition due, all day, Wednesday, December 16");
    expect(block("trial")!.getAttribute("aria-label")).toBe("Trial, all day, Monday, December 21 to Wednesday, December 23");
    expect(block("trip")!.getAttribute("aria-label")).toBe("Site visit, 9 AM, Tuesday, December 8 to 5 PM, Thursday, December 10");
  });

  it("shows what fits, all day first and then by the clock, and lists the day behind the rest", async () => {
    month({ events: five });
    expect([...document.querySelectorAll<HTMLElement>("[data-calendar-view] [data-event-id]")].map((b) => b.dataset.eventId)).toEqual(["z", "c"]);
    await openList();
    expect(list()!.getAttribute("aria-label")).toBe("Wednesday, December 16");
    expect([...list()!.querySelectorAll<HTMLElement>("[data-event-id]")].map((b) => b.dataset.eventId)).toEqual(["z", "c", "e", "b", "a"]);
  });

  it("opens a listed event's card beside the line that listed it, and closes the list", async () => {
    month({ events: five });
    const more = await openList();
    await click(list()!.querySelector("[data-event-id='b']")!);
    await act(tick);
    expect(on.onOpenEvent).toHaveBeenCalledWith(five[1], more);
    expect(list()).toBeNull();
    // The card takes the keyboard as it opens: the list doesn't pull it back to its line.
    expect(document.activeElement).not.toBe(more);
  });
});

describe("dragging an event to another day", () => {
  const DAYS = viewDays("month", TODAY, 0);
  /** Lays the days out 100px square, a week to a row, as a browser would; jsdom puts everything at 0. */
  const laidOut = () => {
    const real = Element.prototype.getBoundingClientRect;
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      const i = DAYS.indexOf(this.getAttribute("data-month-day") ?? "");
      if (i < 0) return real.call(this);
      const [left, top] = [(i % 7) * 100, Math.floor(i / 7) * 100];
      return { left, top, right: left + 100, bottom: top + 100, width: 100, height: 100, x: left, y: top, toJSON() {} } as DOMRect;
    });
  };
  const pointer = (type: string, el: EventTarget, day: string) =>
    act(() => {
      const i = DAYS.indexOf(day);
      el.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: (i % 7) * 100 + 50, clientY: Math.floor(i / 7) * 100 + 50, button: 0, buttons: type === "pointerup" ? 0 : 1 }));
    });

  it("keeps the hour, whichever week it lands on", () => {
    laidOut();
    month({ events: [anEvent()] });
    pointer("pointerdown", block("e1")!, TODAY);
    pointer("pointermove", window, "2026-12-22");
    expect(cell("2026-12-22").querySelector("[data-moving]")!.textContent).toContain("Strategy call");
    pointer("pointerup", window, "2026-12-22");
    expect(on.onMove).toHaveBeenCalledWith(expect.objectContaining({ id: "e1" }), { startsAt: "2026-12-22T14:30:00.000Z", endsAt: "2026-12-22T15:30:00.000Z" });
  });

  it("moves nothing when dropped off the month, and opens no card", () => {
    laidOut();
    month({ events: [anEvent()] });
    pointer("pointerdown", block("e1")!, TODAY);
    pointer("pointermove", window, "2026-12-22");
    act(() => void window.dispatchEvent(new MouseEvent("pointerup", { clientX: 2000, clientY: 2000, button: 0, buttons: 0 })));
    act(() => block("e1")!.click());
    expect([on.onMove.mock.calls.length, on.onOpenEvent.mock.calls.length]).toEqual([0, 0]);
  });

  it("lands a fast drop on the day under the pointer, with no move seen there", () => {
    laidOut();
    month({ events: [anEvent()] });
    pointer("pointerdown", block("e1")!, TODAY);
    pointer("pointerup", window, "2026-12-23");
    expect(on.onMove).toHaveBeenCalledWith(expect.objectContaining({ id: "e1" }), { startsAt: "2026-12-23T14:30:00.000Z", endsAt: "2026-12-23T15:30:00.000Z" });
  });

  it("opens no card, and Esc leaves the event where it was", async () => {
    laidOut();
    month({ events: [anEvent()] });
    pointer("pointerdown", block("e1")!, TODAY);
    pointer("pointermove", window, "2026-12-22");
    act(() => void window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
    pointer("pointerup", window, "2026-12-22");
    act(() => block("e1")!.click());
    expect([on.onMove.mock.calls.length, on.onOpenEvent.mock.calls.length, document.querySelector("[data-moving]")]).toEqual([0, 0, null]);
  });

  it("leaves a colleague's event, and an all-day one, where they are", () => {
    laidOut();
    month({ events: [anEvent({ organizer: { id: SAM, name: "Sam Reyes" } }), allDay(TODAY, "2026-12-17", { id: "day" })] });
    for (const id of ["e1", "day"]) {
      pointer("pointerdown", block(id)!, TODAY);
      pointer("pointermove", window, "2026-12-22");
      pointer("pointerup", window, "2026-12-22");
    }
    expect(on.onMove).not.toHaveBeenCalled();
  });
});
