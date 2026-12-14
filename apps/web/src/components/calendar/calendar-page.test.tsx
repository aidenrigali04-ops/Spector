// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { CalendarWeek } from "@/server/calendar/week";

const push = vi.fn();
const refresh = vi.fn();
const notify = vi.fn();
const setCalendarShown = vi.fn(async () => ({ ok: true }));
const showOnly = vi.fn(async () => ({ ok: true }));
const setCalendarColor = vi.fn(async () => ({ ok: true }));
const addMatterCalendar = vi.fn(async () => ({ ok: true }));
const removeMatterCalendar = vi.fn(async () => ({ ok: true }));
const setTaskDone = vi.fn(async () => ({ ok: true }));

vi.mock("next/navigation", () => ({ usePathname: () => "/calendar", useRouter: () => ({ push, refresh }) }));
vi.mock("@/components/shell/shell-context", () => ({ useShell: () => ({ notify, openRecord: vi.fn() }) }));
vi.mock("@/app/(paper)/(app)/calendar/actions", () => ({ setCalendarShown, showOnly, setCalendarColor, addMatterCalendar, removeMatterCalendar }));
vi.mock("@/app/(paper)/(app)/clients/task-actions", () => ({ setTaskDone }));

const { CalendarView } = await import("./calendar-page");
const { WeekGrid } = await import("./week-grid");

const DANA = "5eed0000-0000-4000-8000-00000000da7a";
const SAM = "5eed0000-0000-4000-8000-000000005a77";
const PRIYA = "5eed0000-0000-4000-8000-0000000097a1";
const NY = "America/New_York";
const DAYS = ["2026-12-13", "2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19"];

const WEEK: CalendarWeek = {
  date: "2026-12-16",
  days: DAYS,
  range: { from: "2026-12-13T05:00:00.000Z", to: "2026-12-20T05:00:00.000Z" },
  timeZone: NY,
  now: "2026-12-16T17:00:00.000Z",
  today: "2026-12-16",
  events: [
    {
      id: "e1",
      calendar: "me",
      kind: "hearing",
      title: "Hearing: motion to compel",
      allDay: false,
      startsAt: "2026-12-16T14:30:00.000Z",
      endsAt: "2026-12-16T15:30:00.000Z",
      startDate: null,
      endDate: null,
      timeZone: NY,
      location: "Courthouse, Room 412",
      videoUrl: null,
      description: null,
      court: "New York County Supreme Court",
      judge: "Hon. Ellen Marsh",
      courtroom: "Part 48, Courtroom 412",
      deponent: null,
      courtReporter: null,
      visibility: "default",
      client: { id: "c1", name: "Bellhaven Marine Supply Inc." },
      matter: { id: "m1", name: "Bellhaven contract dispute" },
      organizer: { id: DANA, name: "Dana Okafor" },
    },
  ],
  busy: [
    {
      key: "b1",
      calendar: `member:${SAM}`,
      who: { id: SAM, name: "Sam Reyes" },
      allDay: false,
      startsAt: "2026-12-15T20:00:00.000Z",
      endsAt: "2026-12-15T20:30:00.000Z",
      startDate: null,
      endDate: null,
    },
  ],
  tasks: [{ id: "t1", title: "Send Bellhaven the hearing summary", dueAt: "2026-12-17T22:00:00.000Z", done: false, client: { id: "c1", name: "Bellhaven Marine Supply Inc." }, matter: null }],
  calendars: [
    { id: "me", group: "mine", name: "Dana Okafor", shown: true, color: "blue" },
    { id: "deadlines", group: "mine", name: "Deadlines", shown: true, color: "red" },
    { id: "tasks", group: "mine", name: "Tasks", shown: true, color: "slate" },
    { id: `member:${PRIYA}`, group: "firm", name: "Priya Natarajan", shown: false, color: "teal" },
    { id: `member:${SAM}`, group: "firm", name: "Sam Reyes", shown: true, color: "green" },
  ],
};


beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  window.matchMedia = ((query: string) => ({
    matches: query.includes("min-width"),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    onchange: null,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
});

let root: Root | undefined;
let host: HTMLDivElement;
beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  host?.remove();
});

const tick = () => new Promise((r) => setTimeout(r, 0));

async function render(date = "2026-12-16", week: CalendarWeek | null = WEEK) {
  if (!root) {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  }
  const data = week && { ...week, date };
  await act(async () => {
    root!.render(
      <TooltipProvider>
        <CalendarView date={date} today="2026-12-16" timeZone={NY} week={Object.assign(Promise.resolve(data), { status: "fulfilled", value: data })} />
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
    el.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0 }));
    el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
    (el as HTMLElement).click();
    await tick();
  });
const byLabel = (label: string) => {
  const el = document.querySelector(`[aria-label="${label}"]`);
  if (!el) throw new Error(`Nothing labelled ${label}`);
  return el;
};

describe("the calendar's week", () => {
  it("is headed by its range, with today ringed", async () => {
    await render();
    expect(document.querySelector("h2")?.textContent).toBe("December 13 – 19, 2026");
    expect(document.querySelector("[data-today]")?.textContent).toContain("16");
  });

  it("moves a week with j, k and the arrows, back to today with t, and keeps the week in the address", async () => {
    await render();
    await press("j");
    expect(push).toHaveBeenLastCalledWith("/calendar?date=2026-12-23", { scroll: false });
    await press("ArrowLeft");
    expect(push).toHaveBeenLastCalledWith("/calendar?date=2026-12-09", { scroll: false });
    await press("k");
    await press("ArrowRight");
    expect(push).toHaveBeenCalledTimes(4);
    await act(async () => root!.unmount());
    root = undefined;
    await render("2027-01-06");
    await press("t");
    expect(push).toHaveBeenLastCalledWith("/calendar", { scroll: false });
  });

  it("leaves the keys alone while someone types", async () => {
    await render();
    const input = document.createElement("input");
    document.body.append(input);
    await press("j", input);
    expect(push).not.toHaveBeenCalled();
    input.remove();
  });

  it("draws an event with its time, and a busy block with no title", async () => {
    await render();
    const event = document.querySelector("[data-event-id='e1']")!;
    expect(event.textContent).toContain("Hearing: motion to compel");
    expect(event.textContent).toContain("9:30 – 10:30 AM");
    const busy = document.querySelector("[data-busy]")!;
    expect(busy.textContent).toBe("Busy");
    expect(busy.getAttribute("aria-label")).toBe("Busy: Sam Reyes, 3 – 3:30 PM, Tuesday, December 15");
  });

  it("opens an event's card, and a busy block's, beside them", async () => {
    await render();
    const title = () => {
      const dialog = document.querySelector("[role='dialog']");
      return dialog ? document.getElementById(dialog.getAttribute("aria-labelledby")!)?.textContent : null;
    };
    await click(document.querySelector("[data-event-id='e1']")!);
    expect(title()).toBe("Hearing: motion to compel");
    expect(document.querySelector("[role='dialog']")!.textContent).toContain("Organized by Dana Okafor");
    await click(document.querySelector("[data-busy]")!);
    expect(title()).toBe("Busy");
    expect(document.querySelector("[role='dialog']")!.textContent).toContain("Sam Reyes");
  });

  it("shows a colleague's calendar when its box is ticked", async () => {
    await render();
    await click(byLabel("Priya Natarajan"));
    expect(setCalendarShown).toHaveBeenCalledWith(`member:${PRIYA}`, true);
  });

  it("hides a calendar's events at once when its box is cleared", async () => {
    await render();
    await click(byLabel("Dana Okafor"));
    expect(setCalendarShown).toHaveBeenCalledWith("me", false);
  });

  it("offers Display this only in a calendar's menu", async () => {
    await render();
    await click(byLabel("Options for Sam Reyes"));
    const item = [...document.querySelectorAll("[role=menuitem]")].find((el) => el.textContent === "Display this only")!;
    await click(item);
    expect(showOnly).toHaveBeenCalledWith(`member:${SAM}`);
  });

  it("completes a task from its chip", async () => {
    await render();
    await click(byLabel("Complete Send Bellhaven the hearing summary"));
    expect(setTaskDone).toHaveBeenCalledWith("t1", true);
  });

  it("takes a task's state from the week once it's read again", async () => {
    await render();
    await click(byLabel("Complete Send Bellhaven the hearing summary"));
    expect(document.querySelector("[aria-label='Reopen Send Bellhaven the hearing summary']")).not.toBeNull();
    // Reopened elsewhere: the next read of the week says so, and the chip follows.
    await render("2026-12-16", { ...WEEK, tasks: WEEK.tasks.map((t) => ({ ...t, done: false })) });
    expect(document.querySelector("[aria-label='Complete Send Bellhaven the hearing summary']")).not.toBeNull();
  });

  it("puts a task back as it was when completing it fails", async () => {
    setTaskDone.mockResolvedValueOnce({ ok: false, message: "Couldn't complete the task." } as never);
    await render();
    await click(byLabel("Complete Send Bellhaven the hearing summary"));
    await act(tick);
    expect(document.querySelector("[aria-label='Complete Send Bellhaven the hearing summary']")).not.toBeNull();
    expect(notify).toHaveBeenCalledWith("Couldn't complete the task.", { tone: "danger" });
  });

  it("keeps the frame when the week can't be read, and offers to try again", async () => {
    await render("2026-12-16", null);
    expect(document.querySelector("h2")?.textContent).toBe("December 13 – 19, 2026");
    expect(document.body.textContent).toContain("Couldn't load this week.");
    const retry = [...document.querySelectorAll("button")].find((b) => b.textContent === "Try again")!;
    await click(retry);
    expect(refresh).toHaveBeenCalled();
  });

  it("names each day's column by its own date, whichever day the week starts on", async () => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    const monday = ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20"];
    await act(async () =>
      root!.render(<WeekGrid days={monday} today="2026-12-16" timeZone={NY} now={null} items={null} colorOf={() => "blue"} taskColor="slate" onToggleTask={() => {}} />),
    );
    const labels = [...document.querySelectorAll("[data-week-grid] [aria-label]")].slice(0, 7).map((el) => el.textContent!.replace(/\d+/g, ""));
    expect(labels).toEqual(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
  });

  it("jumps to a day picked in the mini month", async () => {
    await render();
    await click(byLabel("December 29, 2026"));
    expect(push).toHaveBeenLastCalledWith("/calendar?date=2026-12-29", { scroll: false });
  });
});
