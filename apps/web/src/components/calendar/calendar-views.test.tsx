// @vitest-environment jsdom
import { viewDays, type CalendarView as View } from "@spector/core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import { forgetPersistentStateForTests } from "@/lib/use-persistent-state";
import type { CalendarWeek } from "@/server/calendar/week";
import { aBusyBlock, aDeadline, anEvent, aWeek, DANA, NY, SAM, TODAY } from "./fixtures";

/*
 * Switching views (M2, Slice 5a): the menu and the keys, what Previous and Next move by, the days each view draws,
 * and the way from one view to another.
 */

const push = vi.fn();
const notify = vi.fn();
type Saved = { ok: true; undo?: unknown } | { ok: false; message: string };
const deleteEvent = vi.fn<(...args: unknown[]) => Promise<Saved>>(async () => ({ ok: true }));
vi.mock("next/navigation", () => ({ usePathname: () => "/calendar", useRouter: () => ({ push, refresh: vi.fn() }) }));
vi.mock("@/components/shell/shell-context", () => ({ useShell: () => ({ notify, openRecord: vi.fn() }) }));
vi.mock("@/app/(paper)/(app)/calendar/actions", () => ({ deleteEvent }));
vi.mock("@/app/(paper)/(app)/clients/task-actions", () => ({}));

const { CalendarView } = await import("./calendar-page");
const { returnHref } = await import("./last-view");

vi.setConfig({ testTimeout: 20_000 });
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.hasPointerCapture ??= () => false;
  window.matchMedia = ((query: string) => ({ matches: query.includes("min-width"), media: query, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
});

let root: Root | undefined;
let host: HTMLDivElement;
beforeEach(() => {
  vi.clearAllMocks();
  forgetPersistentStateForTests();
  sessionStorage.clear();
});
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  host?.remove();
});

const tick = () => new Promise((r) => setTimeout(r, 0));
async function render(view: View = "week", { date = TODAY, phone = false, on = {} as Partial<CalendarWeek>, week }: { date?: string; phone?: boolean; on?: Partial<CalendarWeek>; week?: CalendarWeek | null } = {}) {
  if (!root) {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  }
  const data = week === undefined ? aWeek(viewDays(view, date, 0), on) : week;
  await act(async () => {
    root!.render(
      <TooltipProvider>
        <CalendarView view={view} date={date} phone={phone} today={TODAY} timeZone={NY} viewerId={DANA} week={Object.assign(Promise.resolve(data), { status: "fulfilled", value: data })} />
      </TooltipProvider>,
    );
    await tick();
  });
}
const press = (key: string, target: EventTarget = document.body) =>
  act(async () => {
    target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
    await tick();
  });
const click = (el: Element) =>
  act(async () => {
    (el as HTMLElement).click();
    await tick();
  });
const labelled = (label: string, within: ParentNode = document) => {
  const el = within.querySelector<HTMLElement>(`[aria-label="${label}"]`);
  if (!el) throw new Error(`Nothing labelled ${label}`);
  return el;
};
const heading = () => document.querySelector("h2")!.textContent;
const columns = () => [...document.querySelectorAll<HTMLElement>("[data-week-hours] [data-day]")].map((d) => d.dataset.day);
const lastHref = () => push.mock.calls.at(-1)?.[0];

describe("the view menu", () => {
  const menu = () => document.querySelector("[role='menu']")!;
  const open = async () => {
    const trigger = labelled(`View: ${[...document.querySelectorAll("header button")].find((b) => b.getAttribute("aria-label")?.startsWith("View: "))!.textContent}`);
    trigger.focus();
    await press("Enter", trigger);
  };

  it("names the view and offers the others, each with its key", async () => {
    await render();
    await open();
    const items = [...menu().querySelectorAll("[role='menuitemradio']")];
    expect(items.map((i) => [i.textContent, i.getAttribute("aria-checked")])).toEqual([
      ["DayD", "false"],
      ["WeekW", "true"],
      ["MonthM", "false"],
      ["YearY", "false"],
      ["ScheduleA", "false"],
      ["4 daysX", "false"],
    ]);
    await click(items[2]!);
    expect(push).toHaveBeenLastCalledWith("/calendar?view=month", { scroll: false });
  });

  it("offers 3 days on a phone, where the plain address is Schedule's", async () => {
    await render("week", { phone: true });
    await open();
    const names = [...menu().querySelectorAll("[role='menuitemradio']")].map((i) => i.textContent);
    expect(names.map((n) => n!.replace(/[A-Z]$/, ""))).toEqual(["Schedule", "Day", "3 days", "Week", "Month", "Year"]);
    await click(menu().querySelector("[role='menuitemradio']")!);
    expect(lastHref()).toBe("/calendar");
  });
});

describe("the keys", () => {
  it.each([
    ["d", "/calendar?view=day&date=2026-12-23"],
    ["x", "/calendar?view=4days&date=2026-12-23"],
    ["m", "/calendar?view=month&date=2026-12-23"],
    ["y", "/calendar?view=year&date=2026-12-23"],
    ["a", "/calendar?view=schedule&date=2026-12-23"],
  ])("%s keeps the date and changes the view", async (key, href) => {
    await render("week", { date: "2026-12-23" });
    await press(key);
    expect(lastHref()).toBe(href);
  });

  it("w goes back to the week, and a key for the view on screen does nothing", async () => {
    await render("day", { date: "2026-12-23" });
    await press("d");
    expect(push).not.toHaveBeenCalled();
    await press("w");
    expect(lastHref()).toBe("/calendar?date=2026-12-23");
  });

  it("puts the keyboard on the view it opens, by key and from the menu", async () => {
    await render("week");
    await press("m");
    await render("month");
    expect(document.activeElement?.matches("[data-view-body][aria-label='Month']")).toBe(true);
    const trigger = labelled("View: Month");
    trigger.focus();
    await press("Enter", trigger);
    await press("Enter", [...document.querySelectorAll("[role='menuitemradio']")].find((i) => i.textContent?.startsWith("Schedule"))!);
    await render("schedule");
    expect(document.activeElement?.matches("[data-view-body][aria-label='Schedule']")).toBe(true);
  });

  it("j and k move by what's on screen, and t comes back to today in the same view", async () => {
    await render("4days");
    await press("j");
    expect(lastHref()).toBe("/calendar?view=4days&date=2026-12-20");
    await render("day", { date: "2026-12-23" });
    await press("k");
    expect(lastHref()).toBe("/calendar?view=day&date=2026-12-22");
    await press("t");
    expect(lastHref()).toBe("/calendar?view=day");
  });
});

describe("printing", () => {
  it("is in the view menu, and opens the view and the days on screen in a new tab", async () => {
    await render("month", { date: "2027-01-20" });
    const trigger = labelled("View: Month");
    await act(async () => {
      trigger.focus();
      trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      await tick();
    });
    const print = [...document.querySelectorAll<HTMLAnchorElement>("[role='menuitem']")].find((a) => a.textContent === "Print or save as PDF")!;
    expect(print.getAttribute("href")).toBe("/calendar/print?view=month&date=2027-01-20");
    expect(print.target).toBe("_blank");
  });
});

describe("Day, 3 days and 4 days", () => {
  it.each<[View, string, string[], string]>([
    ["day", "December 16, 2026", ["2026-12-16"], "Next day"],
    ["3days", "December 16 – 18, 2026", ["2026-12-16", "2026-12-17", "2026-12-18"], "Next 3 days"],
    ["4days", "December 16 – 19, 2026", ["2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19"], "Next 4 days"],
  ])("%s draws its own columns, and the events on them", async (view, title, days, next) => {
    await render(view, { on: { events: [anEvent()] } });
    expect(heading()).toBe(title);
    expect(columns()).toEqual(days);
    expect(document.querySelector("[data-event-id='e1']")!.textContent).toContain("9:30 – 10:30 AM");
    await click(labelled(next));
    expect(push).toHaveBeenCalledTimes(1);
  });

  it("draws the new view's empty frame at once, not another view's events", async () => {
    // The address asks for a day; the week's events are still what's read.
    await render("day", { date: "2026-12-13", week: aWeek(viewDays("week", TODAY, 0), { events: [anEvent({ day: "2026-12-13" })] }) });
    expect(columns()).toEqual(["2026-12-13"]);
    expect(document.querySelector("[data-event-id]")).toBeNull();
  });

  it("opens a day from its number on the week", async () => {
    await render();
    await click(labelled("Thursday, December 17", document.querySelector("[data-week-grid]")!));
    expect(lastHref()).toBe("/calendar?view=day&date=2026-12-17");
  });
});

describe("the mini month", () => {
  const shaded = () => [...document.querySelectorAll<HTMLElement>("aside [data-on-screen]")].map((d) => Number(d.textContent));
  it.each<[View, number[]]>([
    ["day", [16]],
    ["4days", [16, 17, 18, 19]],
    ["week", [13, 14, 15, 16, 17, 18, 19]],
    ["year", []],
  ])("shades the days %s shows", async (view, days) => {
    await render(view);
    expect(shaded()).toEqual(days);
  });

  it("shades the month's own days, not the next month's beside them", async () => {
    await render("month");
    expect(shaded()).toEqual(Array.from({ length: 31 }, (_, i) => i + 1));
  });

  it("jumps to a day and keeps the view", async () => {
    await render("4days");
    await click(labelled("December 29, 2026"));
    expect(lastHref()).toBe("/calendar?view=4days&date=2026-12-29");
  });
});

describe("coming back from the editor", () => {
  const KEY = `spector:calendar:view:${DANA}`;
  it("returns to the view and the days it was opened from", async () => {
    await render("month", { date: "2027-01-01" });
    const last = sessionStorage.getItem(KEY)!;
    expect(returnHref(last, "2027-01-20")).toBe("/calendar?view=month&date=2027-01-01");
    // The event went to another month: there, in the same view.
    expect(returnHref(last, "2027-03-02")).toBe("/calendar?view=month&date=2027-03-02");
  });

  it("names the view only when the calendar doesn't open on it", async () => {
    await render("week", { date: "2026-12-23" });
    expect(returnHref(sessionStorage.getItem(KEY)!, "2026-12-24")).toBe("/calendar?date=2026-12-23");
    await render("week", { date: "2026-12-23", phone: true });
    expect(returnHref(sessionStorage.getItem(KEY)!, "2026-12-24")).toBe("/calendar?view=week&date=2026-12-23");
  });

  it("goes from Year to the month on its day for an event, and back to Year for a deadline", () => {
    expect(returnHref("week:year:2026-12-16", "2027-03-04")).toBe("/calendar?view=month&date=2027-03-04");
    expect(returnHref("week:year:2026-12-16", "2026-03-04", "deadline")).toBe("/calendar?view=year&date=2026-12-16");
  });

  it("goes to the event's day when nothing is remembered, or it can't be read", () => {
    expect(returnHref("", "2026-12-24")).toBe("/calendar?date=2026-12-24");
    expect(returnHref("week:fortnight:2026-12-24", "2026-12-24")).toBe("/calendar?date=2026-12-24");
  });
});

it("says when there were more events, tasks or busy times than it read", async () => {
  await render("week", { on: { cut: "events" } });
  const said = () => document.querySelector("[role='status']")!.textContent;
  expect(said()).toBe("Too many events to show them all. Deadlines come first. Hide a calendar to see the rest.");
  // A year has only deadlines, and hiding their calendar would show none of them.
  await render("year", { on: { cut: "events" } });
  expect(said()).toBe("Too many deadlines to mark them all. Open a month to see its own.");
  await render("week", { on: { cut: "tasks" } });
  expect(said()).toBe("Too many tasks to show them all. Open fewer days to see the rest.");
  await render("week", { on: { cut: "busy" } });
  expect(said()).toBe("Too many busy times to show them all. Hide a colleague's calendar to see the rest.");
});

describe("what's open when the view changes", () => {
  const on = { events: [anEvent()] };
  const dialog = () => document.querySelector("[role='dialog']");

  it("closes the card, so going back doesn't leave it open over another view", async () => {
    await render("day", { on });
    await click(document.querySelector("[data-calendar-view] [data-event-id='e1']")!);
    expect(dialog()).not.toBeNull();
    await render("month", { on });
    expect(dialog()).toBeNull();
    await press("Backspace");
    expect(deleteEvent).not.toHaveBeenCalled();
  });

  it("closes quick create", async () => {
    await render("month");
    await click(document.querySelector("[data-month-day='2026-12-22']")!);
    expect(document.querySelector("input[aria-label='Title']")).not.toBeNull();
    await render("day", { date: "2026-12-18" });
    expect(document.querySelector("input[aria-label='Title']")).toBeNull();
  });
});

describe("the keyboard after a delete", () => {
  const daily = ["2026-12-16", "2026-12-17"].map((day) => anEvent({ day, id: "s1", title: "Docket call", seriesId: "s1", occurrence: `${day}T14:30:00.000Z`, repeat: "FREQ=DAILY" }));
  const choose = async (choice: string) => {
    await click([...document.querySelectorAll<HTMLElement>("[role='radio']")].find((r) => r.closest("label")?.textContent?.startsWith(choice))!);
    await click([...document.querySelectorAll("button")].find((b) => b.textContent === "OK")!);
    await act(tick);
  };
  // The delete answers once the test is over. One that never did would hold every later test's view: React finishes no
  // transition while another's action is unfinished.
  let finish = () => {};
  afterEach(() => act(async () => finish()));
  const remove = async (choice: string) => {
    await render("week", { on: { events: daily } });
    deleteEvent.mockImplementationOnce(() => new Promise((answer) => (finish = () => answer({ ok: true }))));
    await click(document.querySelector("[data-event-key='s1@2026-12-16T14:30:00.000Z']")!);
    await press("Delete", document.querySelector("[role='dialog']")!);
    await choose(choice);
  };

  it("moves to the series' next occurrence when only one is deleted", async () => {
    await remove("This event");
    expect(document.activeElement?.getAttribute("data-event-key")).toBe("s1@2026-12-17T14:30:00.000Z");
  });

  it("moves to the calendar when they all go", async () => {
    await remove("All events");
    expect(document.activeElement?.matches("[data-view-body]")).toBe(true);
  });
});

describe("the keyboard after a delete from a day's N more", () => {
  const at = (id: string, hour: number, extra = {}) => anEvent({ id, title: `Call ${id}`, startsAt: `2026-12-16T${hour}:00:00.000Z`, endsAt: `2026-12-16T${hour}:30:00.000Z`, ...extra });
  const calls = (n: number) => [15, 16, 17, 18, 19].slice(0, n).map((h, i) => at(`c${i}`, h));
  let finish = () => {};
  afterEach(() => act(async () => finish()));
  const removeListed = async (events: ReturnType<typeof anEvent>[], id: string) => {
    await render("month", { on: { events } });
    deleteEvent.mockImplementationOnce(() => new Promise((answer) => (finish = () => answer({ ok: true }))));
    await click(document.querySelector("[data-more='2026-12-16']")!);
    await click(document.querySelector(`[role='dialog'] [data-event-id='${id}']`)!);
    await press("Delete", document.querySelector("[role='dialog']")!);
  };

  it("stays on the line when it still lists some", async () => {
    await removeListed(calls(5), "c4");
    expect(deleteEvent).toHaveBeenCalled();
    expect(document.activeElement?.getAttribute("data-more")).toBe("2026-12-16");
  });

  it("goes to the day's number when the rest now fit", async () => {
    await removeListed(calls(4), "c3");
    expect(document.querySelector("[data-more]")).toBeNull();
    expect(document.activeElement?.getAttribute("data-day-number")).toBe("2026-12-16");
  });

  it("goes back to the line on Cancel of a repeating event's question", async () => {
    const repeating = at("c4", 19, { seriesId: "c4", occurrence: "2026-12-16T19:00:00.000Z", repeat: "FREQ=DAILY" });
    await removeListed([...calls(4), repeating], "c4");
    await click([...document.querySelectorAll("button")].find((b) => b.textContent === "Cancel")!);
    await act(tick);
    expect(deleteEvent).not.toHaveBeenCalled();
    expect(document.activeElement?.getAttribute("data-more")).toBe("2026-12-16");
  });
});

describe("the same events in every view", () => {
  const on = { events: [anEvent(), aDeadline("2026-12-18", "2026-12-19", "Opposition due")], busy: [aBusyBlock("2026-12-17")] };
  it.each<[View, string[], number]>([
    ["week", ["d-Opposition due", "e1"], 1],
    ["4days", ["d-Opposition due", "e1"], 1],
    ["month", ["d-Opposition due", "e1"], 1],
    ["schedule", ["d-Opposition due", "e1"], 1],
    ["year", [], 0],
  ])("%s", async (view, events, busy) => {
    await render(view, { on });
    expect([...document.querySelectorAll<HTMLElement>("[data-calendar-view] [data-event-id]")].map((e) => e.dataset.eventId).sort()).toEqual(events);
    expect(document.querySelectorAll("[data-calendar-view] [data-busy]")).toHaveLength(busy);
  });

  it("marks a critical deadline not yet confirmed in the week, the month and the schedule (7a)", async () => {
    const pending = aDeadline("2026-12-18", "2026-12-19", "Opposition due");
    const review = { state: "pending" as const, hash: "0".repeat(32), inputs: { triggerEvent: null, triggerDate: null, triggerSource: null, jurisdiction: null, rule: null, countDays: null, due: "2026-12-18" } };
    pending.deadline = { ...pending.deadline!, critical: true, review: { ...review, preparedBy: null, confirmed: null, disagreed: null, confirmers: 2, mayConfirm: false } };
    for (const view of ["week", "month", "schedule"] as const) {
      await render(view, { on: { events: [pending], busy: [] } });
      const chip = document.querySelector<HTMLElement>("[data-calendar-view] [data-event-id='d-Opposition due']")!;
      expect(chip.dataset.review).toBe("pending");
      expect(chip.textContent!.replace(/\s+/g, " ") + (chip.getAttribute("aria-label") ?? "")).toContain("pending verification");
      if (view === "schedule") expect(chip.querySelector("[data-review-label]")!.textContent).toBe("Pending verification");
      else expect(chip.querySelector("[data-review-mark]")).not.toBeNull();
    }
  });

  it("opens an event's card from the month and from the schedule", async () => {
    for (const view of ["month", "schedule"] as const) {
      await render(view, { on });
      await click(document.querySelector("[data-calendar-view] [data-event-id='e1']")!);
      expect(document.querySelector("[role='dialog']")!.textContent).toContain("Strategy call");
      await press("Escape", document.querySelector("[role='dialog']")!);
      await act(tick);
    }
  });

  it("starts quick create from a day of the month, and keeps the month under it", async () => {
    await render("month");
    await click(document.querySelector("[data-month-day='2026-12-22']")!);
    expect(document.querySelector("input[aria-label='Title']")).not.toBeNull();
    expect(document.querySelector("[data-month-day='2026-12-22'] [data-draft]")!.textContent).toBe("(No title)");
  });

  it("goes from a year's day to Day, from its month to Month, and from the schedule on to the next 4 weeks", async () => {
    await render("year", { on });
    await click(labelled("December 18, 2026. Due: Opposition due"));
    expect(lastHref()).toBe("/calendar?view=day&date=2026-12-18");
    await click([...document.querySelectorAll("h3 button")].find((b) => b.textContent === "March")!);
    expect(lastHref()).toBe("/calendar?view=month&date=2026-03-01");
    await click([...document.querySelectorAll("h3 button")].find((b) => b.textContent === "December")!);
    expect(lastHref()).toBe("/calendar?view=month");
    await render("schedule", { on });
    await click([...document.querySelectorAll("button")].find((b) => b.textContent === "Next 4 weeks")!);
    expect(lastHref()).toBe("/calendar?view=schedule&date=2027-01-13");
  });

  it.each<View>(["day", "month", "year", "schedule"])("%s keeps its frame when it can't be read, and offers to try again", async (view) => {
    await render(view, { week: null });
    expect(document.querySelector("[data-calendar-view]")).not.toBeNull();
    expect(document.querySelector("[role='alert']")!.textContent).toContain("Couldn't load the calendar.");
  });
});

describe("Create", () => {
  const create = async (kind: string, within: ParentNode = document.querySelector("aside")!) => {
    const button = [...within.querySelectorAll<HTMLElement>("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent) === "Create")!;
    button.focus();
    await press("Enter", button);
    await click([...document.querySelectorAll("[role='menuitem']")].find((i) => i.textContent === kind)!);
    return lastHref();
  };

  it("starts an event at the next half hour when today is on screen, and a deadline today", async () => {
    await render("week");
    expect(await create("Event")).toBe("/calendar/event/new");
    expect(await create("Deadline")).toBe("/calendar/event/new?kind=deadline&allDay=true&start=2026-12-16&end=2026-12-17");
  });

  it("starts on the day shown when today isn't, at 9 AM, and so does c", async () => {
    await render("day", { date: "2026-12-23" });
    const nine = "/calendar/event/new?kind=meeting&allDay=false&start=2026-12-23T14%3A00%3A00.000Z&end=2026-12-23T15%3A00%3A00.000Z";
    expect(await create("Event")).toBe(nine);
    push.mockClear();
    await press("c");
    expect(lastHref()).toBe(nine);
    // January's first week begins in December, but the month on screen is January.
    await render("month", { date: "2027-01-01" });
    expect(await create("Deadline")).toBe("/calendar/event/new?kind=deadline&allDay=true&start=2027-01-01&end=2027-01-02");
  });

  it("floats over the calendar on a narrow screen, and brings Meet with's people", async () => {
    sessionStorage.setItem(`spector:calendar:meeting:${DANA}`, JSON.stringify([{ id: SAM, name: "Sam Reyes", showed: false }]));
    await render("schedule", { phone: true });
    expect(await create("Event", document.querySelector("[data-create-floating]")!)).toBe(`/calendar/event/new?guest=${SAM}`);
  });
});
