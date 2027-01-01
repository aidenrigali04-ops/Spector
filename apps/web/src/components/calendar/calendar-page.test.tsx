// @vitest-environment jsdom
import { act, Activity } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { forgetPersistentStateForTests } from "@/lib/use-persistent-state";
import { TooltipProvider } from "@/components/ui";
import type { ImportDifference } from "@/server/calendar/ics";
import type { CalendarWeek, WeekEvent } from "@/server/calendar/week";
import { calendarPrefs } from "@spector/core";

const push = vi.fn();
const replace = vi.fn();
const refresh = vi.fn();
const notify = vi.fn();
const setCalendarShown = vi.fn(async () => ({ ok: true }));
const showOnly = vi.fn(async () => ({ ok: true }));
const setCalendarColor = vi.fn(async () => ({ ok: true }));
const addMatterCalendar = vi.fn(async () => ({ ok: true }));
const removeMatterCalendar = vi.fn(async () => ({ ok: true }));
const setTaskDone = vi.fn(async () => ({ ok: true }));
type Saved = { ok: true; undo?: unknown } | { ok: false; message: string };
const moveEvent = vi.fn<(id: string, to: unknown, options?: unknown) => Promise<Saved>>(async () => ({ ok: true }));
const deleteEvent = vi.fn<(id: string, reason?: string, options?: unknown) => Promise<Saved>>(async () => ({ ok: true }));
const undoEventChange = vi.fn<(undo: unknown) => Promise<Saved>>(async () => ({ ok: true }));
const markDeadlineDone = vi.fn<(id: string, done: boolean) => Promise<Saved>>(async () => ({ ok: true }));
const restoreEvent = vi.fn<(id: string) => Promise<Saved>>(async () => ({ ok: true }));
const respond = vi.fn<(id: string, response: string, note?: string, options?: unknown) => Promise<Saved>>(async () => ({ ok: true }));
const saveWorkingHours = vi.fn<(raw: unknown) => Promise<Saved>>(async () => ({ ok: true }));
type Imported = { ok: true; imported: number; already: number; notes: string[]; differs: ImportDifference[] } | { ok: false; message: string; field?: string };
const importEvents = vi.fn<(raw: unknown) => Promise<Imported>>(async () => ({ ok: true, imported: 2, already: 0, notes: [], differs: [] }));
const acceptImportedMoves = vi.fn<(raw: unknown) => Promise<{ ok: true; events: number; deadlines: number } | { ok: false; message: string }>>(async () => ({ ok: true, events: 1, deadlines: 1 }));

vi.mock("next/navigation", () => ({ usePathname: () => "/calendar", useRouter: () => ({ push, replace, refresh }) }));
vi.mock("@/components/shell/shell-context", () => ({ useShell: () => ({ notify, openRecord: vi.fn() }) }));
vi.mock("@/app/(paper)/(app)/calendar/actions", () => ({
  setCalendarShown,
  showOnly,
  setCalendarColor,
  addMatterCalendar,
  removeMatterCalendar,
  moveEvent,
  deleteEvent,
  restoreEvent,
  markDeadlineDone,
  respond,
  saveWorkingHours,
  undoEventChange,
  importEvents,
  acceptImportedMoves,
}));
vi.mock("@/app/(paper)/(app)/clients/task-actions", () => ({ setTaskDone }));

const { CalendarView, newEventHref } = await import("./calendar-page");
const { WeekGrid, HOUR } = await import("./week-grid");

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
  prefs: calendarPrefs(null, NY),
  today: "2026-12-16",
  hours: { timeZone: NY, days: [1, 2, 3, 4, 5], start: "09:00", end: "17:00" },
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
      deadline: null,
      guests: [],
      myResponse: null,
      seriesId: null,
      occurrence: null,
      repeat: null,
      firstOccurrence: false,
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
  cut: false,
  tasks: [{ id: "t1", title: "Send Bellhaven the hearing summary", dueAt: "2026-12-17T22:00:00.000Z", done: false, client: { id: "c1", name: "Bellhaven Marine Supply Inc." }, matter: null }],
  calendars: [
    { id: "me", group: "mine", name: "Dana Okafor", shown: true, color: "blue" },
    { id: "deadlines", group: "mine", name: "Deadlines", shown: true, color: "red" },
    { id: "tasks", group: "mine", name: "Tasks", shown: true, color: "slate" },
    { id: `member:${PRIYA}`, group: "firm", name: "Priya Natarajan", shown: false, color: "teal" },
    { id: `member:${SAM}`, group: "firm", name: "Sam Reyes", shown: true, color: "green" },
  ],
};

// Under load (a busy CI runner, the whole gate at once) one mount of the calendar takes seconds. A test past its time
// limit isn't stopped: it goes on rendering into this file's shared root, and most tests after it fail too.
const scrollWithin = vi.hoisted(() => vi.fn());
vi.mock("@/lib/scroll-within", () => ({ scrollWithin }));
const { takeTypedAhead } = await import("./type-ahead");

vi.setConfig({ testTimeout: 20_000 });

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView ??= () => {};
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

async function render(date = "2026-12-16", week: CalendarWeek | null = WEEK, viewerId = DANA, openEvent: string | null = null, openAt: string | null = null, mode: "visible" | "hidden" = "visible", prep = false) {
  if (!root) {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  }
  const data = week && { ...week, date };
  await act(async () => {
    root!.render(
      <Activity mode={mode}>
        <TooltipProvider>
          <CalendarView
            date={date}
            today="2026-12-16"
            timeZone={NY}
            viewerId={viewerId}
            openEvent={openEvent}
            openAt={openAt}
            prep={prep}
            week={Object.assign(Promise.resolve(data), { status: "fulfilled", value: data })}
          />
        </TooltipProvider>
      </Activity>,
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

  it("moves a week with j, k and the arrows, and keeps the week in the address", async () => {
    await render();
    await press("j");
    expect(push).toHaveBeenLastCalledWith("/calendar?date=2026-12-23", { scroll: false });
    await press("ArrowLeft");
    expect(push).toHaveBeenLastCalledWith("/calendar?date=2026-12-09", { scroll: false });
    await press("k");
    await press("ArrowRight");
    expect(push).toHaveBeenCalledTimes(4);
  });

  it("opens search from its button, and with / even when the shell heard the key first", async () => {
    await render();
    await click(byLabel("Search the calendar"));
    expect(push).toHaveBeenLastCalledWith("/calendar/search");
    expect(takeTypedAhead()).toBe("");
    push.mockClear();
    // The shell's own / (the composer) listens on the same window, and stops the browser's quick find.
    const shell = (e: KeyboardEvent) => e.preventDefault();
    window.addEventListener("keydown", shell, true);
    await act(async () => {
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true }));
      await tick();
    });
    window.removeEventListener("keydown", shell, true);
    expect(push).toHaveBeenCalledExactlyOnceWith("/calendar/search");
    // What's typed before search is on screen is for search: "m" isn't Month.
    push.mockClear();
    for (const key of ["m", "o", "x", "Backspace"]) await press(key);
    expect(push).not.toHaveBeenCalled();
    expect(takeTypedAhead()).toBe("mo");
    await press("m");
    expect(push).toHaveBeenCalledExactlyOnceWith("/calendar?view=month", { scroll: false });
    push.mockClear();
    // Not while typing.
    const input = document.createElement("input");
    document.body.append(input);
    await press("/", input);
    input.remove();
    expect(push).not.toHaveBeenCalled();
  });

  it("goes back to today with t", async () => {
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
    // Its own text is its name, the day included for a screen reader, so the name holds what's on screen.
    expect(event.getAttribute("aria-label")).toBeNull();
    expect(event.textContent).toContain("Wednesday, December 16");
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

  it("says above the week when Deadlines are hidden, and Show shows them again", async () => {
    const notice = () => [...document.querySelectorAll("[role='status']")].find((n) => n.textContent!.includes("Deadlines are hidden")) ?? null;
    await render();
    expect(notice()).toBeNull();
    // Clearing the box brings the notice at once.
    let saved!: (r: { ok: true }) => void;
    setCalendarShown.mockImplementationOnce(() => new Promise((r) => (saved = r)));
    await click(byLabel("Deadlines"));
    expect(setCalendarShown).toHaveBeenLastCalledWith("deadlines", false);
    expect(notice()).not.toBeNull();
    await act(async () => saved({ ok: true }));

    act(() => root?.unmount());
    root = undefined;
    const hidden = { ...WEEK, calendars: WEEK.calendars.map((c) => (c.id === "deadlines" ? { ...c, shown: false } : c)) };
    await render("2026-12-16", hidden);
    setCalendarShown.mockImplementationOnce(() => new Promise((r) => (saved = r)));
    await click([...notice()!.querySelectorAll("button")].find((b) => b.textContent === "Show")!);
    expect(setCalendarShown).toHaveBeenLastCalledWith("deadlines", true);
    expect(notice()).toBeNull();
    await act(async () => saved({ ok: true }));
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
    expect(document.body.textContent).toContain("Couldn't load the calendar.");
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
    const heads = [...document.querySelectorAll("[data-day-head]")].map((el) => [el.querySelector("[aria-hidden]")!.textContent, el.querySelector(".sr-only")!.textContent]);
    expect(heads).toEqual([
      ["Mon", "Monday, December 14"],
      ["Tue", "Tuesday, December 15"],
      ["Wed", "Wednesday, December 16"],
      ["Thu", "Thursday, December 17"],
      ["Fri", "Friday, December 18"],
      ["Sat", "Saturday, December 19"],
      ["Sun", "Sunday, December 20"],
    ]);
  });

  it("draws the mini month's dates from other months as dates to pick, not as disabled text", async () => {
    await render();
    const other = byLabel("January 2, 2027");
    expect(other.className).toContain("text-muted");
    expect(other.className).not.toContain("text-faint");
  });

  it("jumps to a day picked in the mini month", async () => {
    await render();
    await click(byLabel("December 29, 2026"));
    expect(push).toHaveBeenLastCalledWith("/calendar?date=2026-12-29", { scroll: false });
  });
});

describe("changing events on the week", () => {
  const block = () => document.querySelector<HTMLElement>("[data-event-id='e1']")!;
  /** Drags the hearing (9:30 AM) two slots down. */
  const dragDown = async () => {
    // One event at a time, as a browser renders between them.
    for (const [type, y] of [["pointerdown", 9.5 * HOUR + 5], ["pointermove", 10 * HOUR + 5], ["pointerup", 10 * HOUR + 5]] as const) {
      await act(async () => {
        block().dispatchEvent(new MouseEvent(type, { bubbles: true, clientY: y, button: 0, buttons: type === "pointerup" ? 0 : 1 }));
        await tick();
      });
    }
  };
  const undoOf = (text: string) => {
    const call = notify.mock.calls.find((c) => c[0] === text) as [string, { undo: { run: () => Promise<boolean | string> } }] | undefined;
    if (!call) throw new Error(`No toast saying ${text}`);
    return call[1].undo;
  };

  it("moves your event, and Undo moves it back", async () => {
    await render();
    await dragDown();
    expect(moveEvent).toHaveBeenCalledWith("e1", { startsAt: "2026-12-16T15:00:00.000Z", endsAt: "2026-12-16T16:00:00.000Z" });
    await act(async () => {
      await undoOf("Event moved").run();
    });
    expect(moveEvent).toHaveBeenLastCalledWith("e1", { startsAt: "2026-12-16T14:30:00.000Z", endsAt: "2026-12-16T15:30:00.000Z" });
  });

  it("puts the event back where it was when the move fails", async () => {
    moveEvent.mockResolvedValueOnce({ ok: false, message: "Couldn't save the event. Try again." });
    await render();
    await dragDown();
    expect(notify).toHaveBeenCalledWith("Couldn't save the event. Try again.", { tone: "danger" });
    expect(block().textContent).toContain("9:30 – 10:30 AM");
  });

  it("puts the event back with a toast when the move can't reach the server", async () => {
    moveEvent.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await render();
    await dragDown();
    expect(notify).toHaveBeenCalledWith("Couldn't move the event. Try again.", { tone: "danger" });
    expect(block().textContent).toContain("9:30 – 10:30 AM");
  });

  it("brings the event back with a toast when the delete can't reach the server", async () => {
    deleteEvent.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await render();
    await click(block());
    await press("Delete", document.querySelector("[role='dialog']")!);
    expect(notify).toHaveBeenCalledWith("Couldn't delete the event. Try again.", { tone: "danger" });
    expect(document.querySelector("[data-event-id='e1']")).not.toBeNull();
  });

  it("deletes the open card's event with Delete, and Undo restores it", async () => {
    await render();
    await click(block());
    await press("Delete", document.querySelector("[role='dialog']")!);
    expect(deleteEvent).toHaveBeenCalledWith("e1");
    await act(async () => {
      await undoOf("Event deleted").run();
    });
    expect(restoreEvent).toHaveBeenCalledWith("e1");
  });

  it("moves the keyboard to the next event after a delete from the card", async () => {
    const second = { ...WEEK.events[0]!, id: "e2", title: "Client call", startsAt: "2026-12-16T18:00:00.000Z", endsAt: "2026-12-16T19:00:00.000Z" };
    await render("2026-12-16", { ...WEEK, events: [...WEEK.events, second] });
    await click(block());
    await press("Delete", document.querySelector("[role='dialog']")!);
    await act(async () => {
      await tick();
    });
    expect(document.activeElement?.getAttribute("data-event-id")).toBe("e2");
  });

  it("moves the keyboard to the week when the deleted event was the only one", async () => {
    await render();
    await click(block());
    await press("Delete", document.querySelector("[role='dialog']")!);
    await act(async () => {
      await tick();
    });
    expect(document.activeElement?.matches("[data-week-hours]")).toBe(true);
  });

  describe("a prep brief", () => {
    // An event ahead of the clock: the brief is for what's coming.
    const AHEAD: CalendarWeek = { ...WEEK, events: [{ ...WEEK.events[0]!, startsAt: "2026-12-17T14:30:00.000Z", endsAt: "2026-12-17T15:30:00.000Z", matter: { id: "m1", name: "Bellhaven contract dispute" } } as WeekEvent] };
    const show = (date = "2026-12-16", week = AHEAD) => render(date, week, DANA, null, null, "visible", true);
    const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"], now: new Date(WEEK.now) });
      vi.stubGlobal("fetch", vi.fn(async () => Response.json({ prep: { status: "nothing" }, lastContact: null, notRead: [] })));
    });
    afterEach(() => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    });
    const openBrief = async () => {
      await show();
      await click(block());
      await click([...document.querySelectorAll("button")].find((b) => b.textContent === "Prep brief")!);
      await settle();
    };

    it("gives the keyboard back to its event when it closes", async () => {
      await openBrief();
      expect(document.querySelectorAll("[role='dialog']")).toHaveLength(1);
      expect(vi.mocked(fetch).mock.calls.filter(([url]) => String(url) === "/api/calendar/prep")).toHaveLength(1);
      await press("Escape", document.querySelector("[role='dialog']")!);
      await settle();
      expect(document.querySelector("[role='dialog']")).toBeNull();
      expect(document.activeElement?.getAttribute("data-event-id")).toBe("e1");
    });

    it("closes when other days are shown", async () => {
      await openBrief();
      const next = DAYS.map((d) => `2026-12-${Number(d.slice(8)) + 7}`);
      await show("2026-12-23", { ...AHEAD, days: next, events: [] });
      await settle();
      expect(document.querySelector("[role='dialog']")).toBeNull();
    });
  });

  it("returns the keyboard to the week when quick create closes", async () => {
    await render();
    const day = document.querySelector<HTMLElement>("[data-week-hours] [data-day='2026-12-17']")!;
    for (const type of ["pointerdown", "pointerup"]) {
      await act(async () => {
        day.dispatchEvent(new MouseEvent(type, { bubbles: true, clientY: 15 * HOUR + 5, button: 0, buttons: type === "pointerup" ? 0 : 1 }));
        await tick();
      });
    }
    const title = document.querySelector<HTMLInputElement>("input[aria-label='Title']")!;
    expect(document.activeElement).toBe(title);
    await press("Escape", title);
    expect(document.querySelector("input[aria-label='Title']")).toBeNull();
    // Radix hands focus back in a timeout once the popover is gone.
    await act(() => new Promise((done) => setTimeout(done, 0)));
    expect(document.activeElement?.matches("[data-week-hours]")).toBe(true);
  });

  it("deletes the open card's event with Delete wherever the focus is", async () => {
    await render();
    await click(block());
    block().focus();
    await press("Delete", block());
    expect(deleteEvent).toHaveBeenCalledWith("e1");
    expect(deleteEvent).toHaveBeenCalledTimes(1);
  });

  it("opens the open card's event in the editor with e, and a new event with c", async () => {
    await render();
    await click(block());
    await press("e", document.querySelector("[role='dialog']")!);
    expect(push).toHaveBeenLastCalledWith("/calendar/event/e1");
    await press("Escape", document.querySelector("[role='dialog']")!);
    await press("c");
    expect(push).toHaveBeenLastCalledWith("/calendar/event/new");
  });

  it("offers Edit and Delete on your own event's card only", async () => {
    await render();
    await click(block());
    expect(document.querySelector("[aria-label='Edit event']")).not.toBeNull();
    expect(document.querySelector("[aria-label='Delete event']")).not.toBeNull();
    act(() => root?.unmount());
    root = undefined;
    await render("2026-12-16", WEEK, SAM);
    await click(block());
    expect(document.querySelector("[aria-label='Edit event']")).toBeNull();
    expect(document.querySelector("[aria-label='Delete event']")).toBeNull();
  });
});

describe("deadlines on the week", () => {
  const OPEN: CalendarWeek["events"][number] = {
    ...WEEK.events[0]!,
    id: "d1",
    calendar: "deadlines",
    kind: "deadline",
    title: "Opposition due",
    allDay: true,
    startsAt: null,
    endsAt: null,
    startDate: "2026-12-18",
    endDate: "2026-12-19",
    location: null,
    court: null,
    judge: null,
    courtroom: null,
    deadline: {
      responsible: { id: DANA, name: "Dana Okafor" },
      backup: { id: SAM, name: "Sam Reyes" },
      rule: "CPLR 2214(b)",
      triggerEvent: "Motion served",
      triggerDate: "2026-11-27",
      countDays: 21,
      done: null,
      critical: false,
      jurisdiction: null,
      triggerSource: null,
      review: null,
    },
  };
  const DONE = { ...OPEN, id: "d2", title: "Initial disclosures served", deadline: { ...OPEN.deadline!, done: { at: "2026-12-14T17:00:00.000Z", by: { id: DANA, name: "Dana Okafor" } } } };
  const TIMED_DONE = { ...DONE, id: "d3", title: "Notice filed", allDay: false, startsAt: "2026-12-15T21:00:00.000Z", endsAt: "2026-12-15T21:30:00.000Z", startDate: null, endDate: null };
  const withDeadlines = { ...WEEK, events: [...WEEK.events, OPEN, DONE, TIMED_DONE] };
  const chip = (id: string) => document.querySelector<HTMLElement>(`[data-event-id='${id}']`)!;
  const button = (name: string) => [...document.querySelectorAll("button")].find((b) => b.textContent === name || b.getAttribute("aria-label") === name);
  const toast = (text: string) => {
    const call = notify.mock.calls.find((c) => c[0] === text) as [string, { undo: { run: () => Promise<boolean | string>; done: string } }] | undefined;
    if (!call) throw new Error(`No toast saying ${text}`);
    return call[1].undo;
  };

  it("opens the card of the event the address names, as a reminder links to it", async () => {
    await render("2026-12-16", withDeadlines, DANA, "d1");
    // It opens once the grid has drawn.
    await act(async () => {
      await tick();
    });
    const card = document.querySelector<HTMLElement>("[role='dialog']")!;
    expect(document.getElementById(card.getAttribute("aria-labelledby")!)!.textContent).toBe("Opposition due");
    expect(card.contains(document.activeElement)).toBe(true);
    // An event that isn't on the week opens nothing.
    act(() => root?.unmount());
    root = undefined;
    await render("2026-12-16", withDeadlines, DANA, "5df98d68-5fe1-4223-bb43-d345906442a4");
    await act(async () => {
      await tick();
    });
    expect(document.querySelector("[role='dialog']")).toBeNull();
  });

  it("opens that card again when the same result is opened again: Next only hid the page", async () => {
    const card = () => document.querySelector("[role='dialog']");
    const settle = () => act(async () => void (await tick()));
    await render("2026-12-16", withDeadlines, DANA, "d1");
    await settle();
    await click(card()!.querySelector("[aria-label='Close']")!);
    await settle();
    expect(card()).toBeNull();
    // Something else on the page changing doesn't bring it back.
    await render("2026-12-16", withDeadlines, DANA, "d1");
    await settle();
    expect(card()).toBeNull();
    await render("2026-12-16", withDeadlines, DANA, "d1", null, "hidden");
    await render("2026-12-16", withDeadlines, DANA, "d1");
    await settle();
    expect(card()!.textContent).toContain("Opposition due");
  });

  it("opens the card of a named event whose calendar is hidden, and draws nothing else of that calendar", async () => {
    scrollWithin.mockClear();
    const hidden = { ...withDeadlines, events: withDeadlines.events.map((e) => (e.id === "d1" ? { ...e, named: true as const } : e)), calendars: WEEK.calendars.map((c) => ({ ...c, shown: false })) };
    await render("2026-12-16", hidden, DANA, "d1");
    await act(async () => {
      await tick();
    });
    expect(document.querySelector("[role='dialog']")!.textContent).toContain("Opposition due");
    expect([...document.querySelectorAll("[data-event-id]")].map((e) => e.getAttribute("data-event-id"))).toEqual(["d1"]);
    // An evening event is below the hours on screen: the grid scrolls to it.
    expect(scrollWithin).toHaveBeenCalledExactlyOnceWith(chip("d1"), { block: "nearest" });
  });

  it("stops naming the event when a calendar is hidden, so it goes with the rest of its calendar", async () => {
    await render("2026-12-18", withDeadlines, DANA, "d1");
    await act(tick);
    await click(byLabel("Deadlines"));
    expect(replace).toHaveBeenLastCalledWith("/calendar?date=2026-12-18", { scroll: false });
    replace.mockClear();
    // With nothing named, hiding a calendar leaves the address alone.
    await render("2026-12-18", withDeadlines);
    await click(byLabel("Tasks"));
    expect(replace).not.toHaveBeenCalled();
  });

  it("draws a done deadline struck through, with a check in place of its flag", async () => {
    await render("2026-12-16", withDeadlines);
    for (const id of ["d2", "d3"]) {
      expect(chip(id).hasAttribute("data-done")).toBe(true);
      expect(chip(id).querySelector(".line-through")).not.toBeNull();
      expect(chip(id).querySelector(".lucide-check")).not.toBeNull();
      expect(chip(id).querySelector(".lucide-flag")).toBeNull();
    }
    expect(chip("d2").getAttribute("aria-label")).toBe("Initial disclosures served, all day, Friday, December 18, done");
    expect(chip("d3").textContent).toContain(", done");
    expect(chip("d1").hasAttribute("data-done")).toBe(false);
    expect(chip("d1").querySelector(".lucide-flag")).not.toBeNull();
  });

  it("lets the backup Mark done from the card, and Undo opens it again", async () => {
    await render("2026-12-16", withDeadlines, SAM);
    await click(chip("d1"));
    expect(button("Edit deadline")).toBeDefined();
    let saved!: (r: Saved) => void;
    markDeadlineDone.mockImplementationOnce(() => new Promise((r) => (saved = r)));
    await act(async () => button("Mark done")!.click());
    expect(markDeadlineDone).toHaveBeenCalledWith("d1", true);
    // Drawn done at once, while the save is on its way.
    expect(chip("d1").hasAttribute("data-done")).toBe(true);
    expect(document.querySelector("[role='dialog']")!.textContent).toContain("Done by you");
    await act(async () => saved({ ok: true }));
    const undo = toast("Deadline marked done");
    expect(undo.done).toBe("Change undone");
    await act(async () => {
      await undo.run();
    });
    expect(markDeadlineDone).toHaveBeenLastCalledWith("d1", false);
  });

  it("puts a deadline back as it was when Mark done fails", async () => {
    markDeadlineDone.mockResolvedValueOnce({ ok: false, message: "Only Dana Okafor or Sam Reyes can change this deadline." });
    await render("2026-12-16", withDeadlines, SAM);
    await click(chip("d1"));
    await act(async () => button("Mark done")!.click());
    expect(notify).toHaveBeenCalledWith("Only Dana Okafor or Sam Reyes can change this deadline.", { tone: "danger" });
    expect(chip("d1").hasAttribute("data-done")).toBe(false);
  });

  it("offers a colleague who isn't on the deadline nothing to change", async () => {
    await render("2026-12-16", withDeadlines, PRIYA);
    await click(chip("d1"));
    expect(button("Edit deadline")).toBeUndefined();
    expect(button("Mark done")).toBeUndefined();
    await press("Delete", document.querySelector("[role='dialog']")!);
    expect(document.body.textContent).not.toContain("Delete deadline?");
  });

  it("deletes a deadline with the reason given, and Undo restores it", async () => {
    await render("2026-12-16", withDeadlines);
    await click(chip("d1"));
    await press("Delete", document.querySelector("[role='dialog']")!);
    expect(deleteEvent).not.toHaveBeenCalled();
    const reason = document.querySelector<HTMLTextAreaElement>("textarea")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(reason, "Entered twice");
      reason.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const confirm = [...document.querySelectorAll("button")].find((b) => b.textContent === "Delete deadline")!;
    await act(async () => confirm.click());
    await act(async () => {
      await tick();
    });
    expect(deleteEvent).toHaveBeenCalledWith("d1", "Entered twice");
    const undo = toast("Deadline deleted");
    expect(undo.done).toBe("Deadline restored");
    await act(async () => {
      await undo.run();
    });
    expect(restoreEvent).toHaveBeenCalledWith("d1");
  });
});

describe("invitations on the week", () => {
  const base = WEEK.events[0]!;
  const me = { id: DANA, name: "Dana Okafor", note: null };
  const INVITE: WeekEvent = {
    ...base,
    id: "i1",
    kind: "meeting",
    title: "Lunch with Bellhaven's GC",
    startsAt: "2026-12-17T17:00:00.000Z",
    endsAt: "2026-12-17T18:00:00.000Z",
    location: null,
    court: null,
    judge: null,
    courtroom: null,
    organizer: { id: SAM, name: "Sam Reyes" },
    guests: [{ ...me, response: "needs_action" }],
    myResponse: "needs_action",
  };
  const DECLINED: WeekEvent = {
    ...INVITE,
    id: "i2",
    title: "Coastline privilege log",
    startsAt: "2026-12-18T15:00:00.000Z",
    endsAt: "2026-12-18T16:00:00.000Z",
    guests: [{ ...me, response: "no", note: "In court" }],
    myResponse: "no",
  };
  const OFFSITE: WeekEvent = { ...INVITE, id: "i3", title: "Bellhaven offsite", allDay: true, startsAt: null, endsAt: null, startDate: "2026-12-15", endDate: "2026-12-16" };
  const invited: CalendarWeek = { ...WEEK, events: [...WEEK.events, INVITE, DECLINED, OFFSITE] };
  const chip = (id: string) => document.querySelector<HTMLElement>(`[data-event-id='${id}']`)!;
  const button = (name: string) => [...document.querySelectorAll("button")].find((b) => b.textContent === name || b.getAttribute("aria-label") === name);
  const toast = (text: string) => {
    const call = notify.mock.calls.find((c) => c[0] === text) as [string, { undo: { run: () => Promise<boolean | string>; done: string } }] | undefined;
    if (!call) throw new Error(`No toast saying ${text}`);
    return call[1].undo;
  };

  it("outlines an invitation not yet answered in dashes, and fades a declined one, struck through", async () => {
    await render("2026-12-16", invited);
    expect(chip("i1").hasAttribute("data-unanswered")).toBe(true);
    expect(chip("i1").textContent).toContain(", not answered");
    expect(chip("i2").hasAttribute("data-declined")).toBe(true);
    expect(chip("i2").querySelector(".line-through")).not.toBeNull();
    expect(chip("i2").textContent).toContain(", declined");
    expect(chip("i3").getAttribute("aria-label")).toBe("Bellhaven offsite, all day, Tuesday, December 15, not answered");
    expect(chip("e1").hasAttribute("data-unanswered")).toBe(false);
    expect(chip("e1").hasAttribute("data-declined")).toBe(false);
  });

  it("answers from the card at once, says so, and Undo puts the answer back", async () => {
    let saved!: (r: Saved) => void;
    respond.mockImplementationOnce(() => new Promise((r) => (saved = r)));
    await render("2026-12-16", invited);
    await click(chip("i1"));
    await act(async () => button("Yes")!.click());
    expect(respond).toHaveBeenCalledWith("i1", "yes");
    // Drawn answered at once, while the save is on its way.
    expect(chip("i1").hasAttribute("data-unanswered")).toBe(false);
    expect(button("Yes")!.getAttribute("aria-pressed")).toBe("true");
    await act(async () => saved({ ok: true }));
    const undo = toast("Answered Yes");
    expect(undo.done).toBe("Answer undone");
    await act(async () => {
      await undo.run();
    });
    expect(respond).toHaveBeenLastCalledWith("i1", "needs_action", "");
  });

  it("puts the answer back with a toast when the save fails", async () => {
    respond.mockResolvedValueOnce({ ok: false, message: "You aren't invited to this event." });
    await render("2026-12-16", invited);
    await click(chip("i2"));
    await act(async () => button("Maybe")!.click());
    expect(notify).toHaveBeenCalledWith("You aren't invited to this event.", { tone: "danger" });
    expect(chip("i2").hasAttribute("data-declined")).toBe(true);
  });

  it("saves a note with the answer as it stands, and Undo puts the old note back", async () => {
    await render("2026-12-16", invited);
    await click(chip("i2"));
    await act(async () => button("Edit note")!.click());
    const box = document.querySelector<HTMLInputElement>("input[aria-label='Note for Sam Reyes']")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(box, "In court until noon");
      box.dispatchEvent(new Event("input", { bubbles: true }));
    });
    let saved!: (r: Saved) => void;
    respond.mockImplementationOnce(() => new Promise((r) => (saved = r)));
    await act(async () => box.form!.requestSubmit());
    expect(respond).toHaveBeenCalledWith("i2", "no", "In court until noon");
    // The card says the new note at once, while the save is on its way.
    expect([...document.querySelectorAll("[data-guest-note]")].map((n) => n.textContent)).toEqual(["In court until noon"]);
    await act(async () => saved({ ok: true }));
    const undo = toast("Note saved");
    await act(async () => {
      await undo.run();
    });
    expect(respond).toHaveBeenLastCalledWith("i2", "no", "In court");
  });
});

describe("newEventHref", () => {
  it("carries quick create's guests to the full editor", () => {
    const href = newEventHref({
      kind: "meeting",
      title: "Board prep",
      allDay: false,
      startsAt: "2026-12-16T19:00:00.000Z",
      endsAt: "2026-12-16T20:00:00.000Z",
      startDate: null,
      endDate: null,
      timeZone: "America/New_York",
      location: null,
      description: "Bring the exhibit list",
      matterId: null,
      guestIds: ["u2", "u3"],
    });
    expect(new URL(href, "http://x").searchParams.getAll("guest")).toEqual(["u2", "u3"]);
    expect(new URL(href, "http://x").searchParams.get("description")).toBe("Bring the exhibit list");
  });
});

describe("working hours on the week", () => {
  const shade = (day: string) =>
    [...document.querySelectorAll<HTMLElement>(`[data-week-hours] [data-day='${day}'] [data-off-hours]`)].map((s) => [s.style.top, s.style.height]);

  it("shades the hours outside the viewer's working hours, on their days", async () => {
    await render();
    expect(shade("2026-12-16")).toEqual([
      ["0px", `${9 * HOUR}px`],
      [`${17 * HOUR}px`, `${7 * HOUR}px`],
    ]);
    expect(shade("2026-12-19")).toEqual([["0px", `${24 * HOUR}px`]]);
  });

  it("opens from your own calendar's menu, and says when they're saved", async () => {
    await render();
    await click(byLabel("Options for Sam Reyes"));
    expect([...document.querySelectorAll("[role=menuitem]")].some((el) => el.textContent === "Working hours")).toBe(false);
    await press("Escape");
    await click(byLabel("Options for Dana Okafor"));
    await click([...document.querySelectorAll("[role=menuitem]")].find((el) => el.textContent === "Working hours")!);
    const dialog = document.querySelector("[role=dialog]")!;
    await click([...dialog.querySelectorAll("button")].find((b) => b.textContent === "Save")!);
    expect(saveWorkingHours).toHaveBeenCalledWith(WEEK.hours);
    expect(notify).toHaveBeenCalledWith("Working hours saved");
    expect(refresh).toHaveBeenCalled();
    expect(document.querySelector("[role=dialog]")).toBeNull();
  });

  it("shades nothing for someone who keeps no hours", async () => {
    await render("2026-12-16", { ...WEEK, hours: { ...WEEK.hours, days: [] } });
    expect(document.querySelector("[data-off-hours]")).toBeNull();
  });
});

describe("meet with", () => {
  const typeIn = (input: HTMLInputElement, value: string) =>
    act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      await tick();
    });
  const meetWith = async (search: string, name: string) => {
    const box = document.querySelector<HTMLInputElement>("input[aria-label='Meet with']")!;
    await typeIn(box, search);
    await click([...document.querySelectorAll("[role='option']")].find((o) => o.textContent === name)!);
  };
  const meeting = () => [...document.querySelectorAll("[aria-label='Meeting with'] li")].map((li) => li.textContent);
  const draftOn = async (day: string) => {
    const column = document.querySelector<HTMLElement>(`[data-week-hours] [data-day='${day}']`)!;
    for (const type of ["pointerdown", "pointerup"]) {
      await act(async () => {
        column.dispatchEvent(new MouseEvent(type, { bubbles: true, clientY: 15 * HOUR + 5, button: 0, buttons: type === "pointerup" ? 0 : 1 }));
        await tick();
      });
    }
  };
  const guestChips = () => [...document.querySelectorAll("[data-guest-chip]")].map((c) => c.textContent);

  beforeEach(() => {
    setCalendarShown.mockClear();
    push.mockClear();
    sessionStorage.clear();
    forgetPersistentStateForTests();
  });

  it("shows a colleague's calendar and lists them as Meeting with", async () => {
    await render();
    await meetWith("pri", "Priya Natarajan");
    expect(setCalendarShown).toHaveBeenCalledWith(`member:${PRIYA}`, true);
    expect(meeting()).toEqual(["Priya Natarajan"]);
    expect(document.querySelector<HTMLInputElement>("input[aria-label='Meet with']")!.value).toBe("");
  });

  it("starts the next event made on the grid, or with c, with them as guests", async () => {
    await render();
    await meetWith("pri", "Priya Natarajan");
    await meetWith("sam", "Sam Reyes");
    await draftOn("2026-12-17");
    expect(guestChips()).toEqual(["Priya Natarajan, awaiting", "Sam Reyes, awaiting"]);
    await press("Escape", document.querySelector("input[aria-label='Title']")!);
    await press("c");
    expect(push).toHaveBeenCalledWith(`/calendar/event/new?guest=${PRIYA}&guest=${SAM}`);
  });

  it("keeps the people it's meeting with after a trip to the editor, until they're cleared", async () => {
    await render();
    await meetWith("pri", "Priya Natarajan");
    // The editor is its own page: coming back mounts the week afresh.
    act(() => root?.unmount());
    root = undefined;
    host.remove();
    await render();
    expect(meeting()).toEqual(["Priya Natarajan"]);
    await press("c");
    expect(push).toHaveBeenCalledWith(`/calendar/event/new?guest=${PRIYA}`);
    await click(byLabel("Stop meeting with Priya Natarajan"));
    expect(setCalendarShown).toHaveBeenCalledWith(`member:${PRIYA}`, false);
  });

  it("stops when the chips are cleared, hiding only the calendars it showed", async () => {
    await render();
    await meetWith("pri", "Priya Natarajan");
    await meetWith("sam", "Sam Reyes");
    // Sam's calendar was already shown, so Meet with leaves it as it was.
    expect(setCalendarShown).not.toHaveBeenCalledWith(`member:${SAM}`, true);
    await click(byLabel("Stop meeting with Priya Natarajan"));
    await click(byLabel("Stop meeting with Sam Reyes"));
    expect(setCalendarShown).toHaveBeenCalledWith(`member:${PRIYA}`, false);
    expect(setCalendarShown).not.toHaveBeenCalledWith(`member:${SAM}`, false);
    expect(meeting()).toEqual([]);
    await draftOn("2026-12-17");
    expect(guestChips()).toEqual([]);
  });
});

describe("a repeating event on the week", () => {
  const base = WEEK.events[0]!;
  const ELEVEN = (day: string) => ({ startsAt: `${day}T16:00:00.000Z`, endsAt: `${day}T17:00:00.000Z` });
  const occurrence = (day: string, extra: Partial<WeekEvent> = {}): WeekEvent => ({
    ...base,
    id: "s1",
    kind: "meeting",
    title: "Docket call",
    court: null,
    judge: null,
    courtroom: null,
    ...ELEVEN(day),
    seriesId: "s1",
    occurrence: ELEVEN(day).startsAt,
    repeat: "FREQ=DAILY",
    firstOccurrence: false,
    ...extra,
  });
  const daily: CalendarWeek = { ...WEEK, events: [occurrence("2026-12-16"), occurrence("2026-12-17")] };
  const at16 = ELEVEN("2026-12-16").startsAt;
  const block = (day: string) => document.querySelector<HTMLElement>(`[data-event-key='s1@${ELEVEN(day).startsAt}']`);
  const radios = () => [...document.querySelectorAll<HTMLElement>("[role='radio']")];
  const choose = async (choice: string) => {
    await click(radios().find((r) => r.closest("label")?.textContent?.startsWith(choice))!);
    await click([...document.querySelectorAll("button")].find((b) => b.textContent === "OK")!);
  };
  /** Drags the Dec 16 occurrence (11 AM) two slots down. */
  const dragDown = async () => {
    for (const [type, y] of [["pointerdown", 11 * HOUR + 5], ["pointermove", 11.5 * HOUR + 5], ["pointerup", 11.5 * HOUR + 5]] as const) {
      await act(async () => {
        block("2026-12-16")!.dispatchEvent(new MouseEvent(type, { bubbles: true, clientY: y, button: 0, buttons: type === "pointerup" ? 0 : 1 }));
        await tick();
      });
    }
  };
  const toast = (text: string) => notify.mock.calls.find((c) => c[0] === text) as [string, { undo?: { run: () => Promise<boolean | string> } }?] | undefined;

  it("draws each occurrence; a drag asks which events and sends the scope, and Undo undoes that change", async () => {
    const undo = { move: { id: "s1", to: ELEVEN("2026-12-16"), scope: "all", at: "2026-12-16T16:30:00.000Z" } };
    moveEvent.mockResolvedValueOnce({ ok: true, undo });
    await render("2026-12-16", daily);
    expect(block("2026-12-16")).not.toBeNull();
    expect(block("2026-12-17")).not.toBeNull();
    await dragDown();
    expect(moveEvent).not.toHaveBeenCalled();
    // It waits where it was dropped while the question is open.
    expect(block("2026-12-16")!.textContent).toContain("11:30 AM – 12:30 PM");
    expect(radios().map((r) => r.closest("label")?.querySelector("span span")?.textContent)).toEqual(["This event", "This and following events", "All events"]);
    await choose("All events");
    expect(moveEvent).toHaveBeenCalledWith("s1", { startsAt: "2026-12-16T16:30:00.000Z", endsAt: "2026-12-16T17:30:00.000Z" }, { scope: "all", at: at16 });
    await act(async () => {
      await toast("Event moved")![1]!.undo!.run();
    });
    expect(undoEventChange).toHaveBeenCalledWith(undo);
  });

  it("springs a dragged occurrence back on Cancel, and moves nothing", async () => {
    await render("2026-12-16", daily);
    await dragDown();
    await click([...document.querySelectorAll("button")].find((b) => b.textContent === "Cancel")!);
    expect(moveEvent).not.toHaveBeenCalled();
    expect(block("2026-12-16")!.textContent).toContain("11 AM – 12 PM");
  });

  it("deletes this and following from the card, which takes them off at once; with no Undo when the change has none", async () => {
    let saved!: (r: Saved) => void;
    deleteEvent.mockImplementationOnce(() => new Promise((r) => (saved = r)));
    await render("2026-12-16", daily);
    await click(block("2026-12-16")!);
    await press("Delete", document.querySelector("[role='dialog']")!);
    expect(deleteEvent).not.toHaveBeenCalled();
    await choose("This and following events");
    expect(deleteEvent).toHaveBeenCalledWith("s1", undefined, { scope: "following", at: at16 });
    expect(block("2026-12-16")).toBeNull();
    expect(block("2026-12-17")).toBeNull();
    await act(async () => saved({ ok: true }));
    expect(toast("Event deleted")).toEqual(["Event deleted"]);
  });

  it("opens the card of the occurrence the address names", async () => {
    await render("2026-12-16", daily, DANA, "s1", ELEVEN("2026-12-17").startsAt);
    await act(async () => {
      await tick();
    });
    const card = document.querySelector<HTMLElement>("[role='dialog']")!;
    expect(card.textContent).toContain("Thursday, December 17");
    expect(card.querySelector("[data-repeat]")!.textContent).toBe("Daily");
  });

  it("asks a guest whether the answer is for this event or all, and sends it", async () => {
    const me = { id: DANA, name: "Dana Okafor", note: null };
    const invite = (day: string) => occurrence(day, { organizer: { id: SAM, name: "Sam Reyes" }, guests: [{ ...me, response: "needs_action" }], myResponse: "needs_action" });
    let saved!: (r: Saved) => void;
    respond.mockImplementationOnce(() => new Promise((r) => (saved = r)));
    await render("2026-12-16", { ...WEEK, events: [invite("2026-12-16"), invite("2026-12-17")] });
    await click(block("2026-12-17")!);
    await act(async () => [...document.querySelectorAll("button")].find((b) => b.textContent === "Yes")!.click());
    expect(radios().map((r) => r.closest("label")?.querySelector("span span")?.textContent)).toEqual(["This event", "All events"]);
    await choose("All events");
    expect(respond).toHaveBeenCalledWith("s1", "yes", undefined, { scope: "all", at: ELEVEN("2026-12-17").startsAt });
    // Every occurrence shows the answer at once, while the save is on its way.
    expect(block("2026-12-16")!.hasAttribute("data-unanswered")).toBe(false);
    await act(async () => saved({ ok: true, undo: { answer: { id: "s1", response: "needs_action", note: null } } }));
    await act(async () => {
      await toast("Answered Yes")![1]!.undo!.run();
    });
    expect(undoEventChange).toHaveBeenCalledWith({ answer: { id: "s1", response: "needs_action", note: null } });
  });
});

describe("import and export", () => {
  const MATTER = { id: "matter:m1", group: "matters", name: "Bellhaven contract dispute", shown: true, color: "teal" } as const;
  const LISTED: CalendarWeek = { ...WEEK, calendars: [...WEEK.calendars, MATTER] };
  const FILE = [
    "BEGIN:VCALENDAR",
    "BEGIN:VEVENT",
    "UID:a@example.com",
    "DTSTART:20270301T150000Z",
    "DTEND:20270301T160000Z",
    "SUMMARY:Expert call",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:b@example.com",
    "DTSTART;TZID=America/New_York:20270302T090000",
    "DTEND;TZID=America/New_York:20270302T093000",
    "RRULE:FREQ=WEEKLY;BYDAY=TU",
    "SUMMARY:Team stand-up",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:c@example.com",
    "STATUS:CANCELLED",
    "DTSTART:20270303T150000Z",
    "SUMMARY:Lunch",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  const menuItems = () => [...document.querySelectorAll("[role=menuitem]")].map((el) => el.textContent);
  const item = (text: string) => [...document.querySelectorAll("[role=menuitem]")].find((el) => el.textContent === text)!;
  const dialog = () => document.querySelector("[role=dialog]");
  const button = (text: string) => [...dialog()!.querySelectorAll("button")].find((b) => b.textContent === text) as HTMLButtonElement | undefined;
  const choose = (file: File) =>
    act(async () => {
      const input = dialog()!.querySelector<HTMLInputElement>('input[type="file"]')!;
      Object.defineProperty(input, "files", { value: [file], configurable: true });
      input.dispatchEvent(new Event("change", { bubbles: true }));
      await tick();
      await tick();
    });

  it("offers Import events on your own calendar, and Export on yours, Deadlines and a matter's", async () => {
    await render("2026-12-16", LISTED);
    const menu = async (name: string) => {
      await click(byLabel(`Options for ${name}`));
      const got = menuItems().filter((t) => t === "Import events" || t === "Export");
      await press("Escape");
      return got;
    };
    expect(await menu("Dana Okafor")).toEqual(["Import events", "Export"]);
    expect(await menu("Deadlines")).toEqual(["Export"]);
    expect(await menu("Bellhaven contract dispute")).toEqual(["Export"]);
    expect(await menu("Tasks")).toEqual([]);
    expect(await menu("Sam Reyes")).toEqual([]);
  });

  it("opens a matter's amended orders from its menu (7b), and offers them on no other calendar", async () => {
    await render("2026-12-16", LISTED);
    await click(byLabel("Options for Dana Okafor"));
    expect(menuItems()).not.toContain("Amended orders");
    await press("Escape");
    await click(byLabel("Options for Bellhaven contract dispute"));
    await click(item("Amended orders"));
    expect(push).toHaveBeenLastCalledWith("/calendar/orders?matter=m1");
  });

  it("previews a file, says what won't come, and imports it onto your calendar", async () => {
    await render("2026-12-16", LISTED);
    await click(byLabel("Options for Dana Okafor"));
    await click(item("Import events"));
    expect(button("Import")?.disabled).toBe(true);
    await choose(new File([FILE], "work.ics", { type: "text/calendar" }));
    expect(dialog()!.querySelector("[data-testid=import-summary]")?.textContent).toBe("2 events, 1 of them repeating");
    expect(dialog()!.querySelector("[role=note]")?.textContent).toContain("Lunch: cancelled, so not imported.");
    await click(button("Import 2 events")!);
    expect(importEvents).toHaveBeenCalledWith({ text: FILE, matterId: null });
    expect(notify).toHaveBeenCalledWith("Imported 2 events");
    expect(refresh).toHaveBeenCalled();
    expect(dialog()).toBeNull();
  });

  it("says why a file can't be read, and keeps a refusal in the dialog", async () => {
    await render("2026-12-16", LISTED);
    await click(byLabel("Options for Dana Okafor"));
    await click(item("Import events"));
    await choose(new File(["hello"], "notes.txt", { type: "text/plain" }));
    expect(dialog()!.textContent).toContain("This isn't a calendar file (.ics).");
    expect(button("Import")?.disabled).toBe(true);
    importEvents.mockResolvedValueOnce({ ok: false, message: "Couldn't import the file. Try again." });
    await choose(new File([FILE], "work.ics", { type: "text/calendar" }));
    expect(dialog()!.textContent).not.toContain("This isn't a calendar file");
    await click(button("Import 2 events")!);
    expect(dialog()!.textContent).toContain("Couldn't import the file. Try again.");
    expect(notify).not.toHaveBeenCalled();
  });

  it("shows a date the file has moved beside the old one, and moves only what's ticked", async () => {
    await render("2026-12-16", LISTED);
    await click(byLabel("Options for Dana Okafor"));
    await click(item("Import events"));
    await choose(new File([FILE], "work.ics", { type: "text/calendar" }));
    const move = { id: "e1", from: { startsAt: "2027-03-01T15:00:00.000Z", endsAt: "2027-03-01T16:00:00.000Z" }, to: { startsAt: "2027-03-03T15:00:00.000Z", endsAt: "2027-03-03T16:00:00.000Z" } };
    importEvents.mockResolvedValueOnce({
      ok: true,
      imported: 0,
      already: 2,
      notes: [],
      differs: [
        {
          title: "Motion hearing",
          here: "Monday, March 1 · 10 – 11 AM",
          file: "Wednesday, March 3 · 10 – 11 AM",
          move,
          deadlines: [
            { id: "d1", title: "Opposition due", from: "2027-02-15", to: "2027-02-17", rolled: false, trigger: "Hearing", canMove: true, who: null },
            { id: "d2", title: "Exhibits due", from: "2027-02-22", to: "2027-02-24", rolled: false, trigger: "Hearing", canMove: false, who: "Sam Reyes" },
          ],
        },
        { title: "Status call", here: "Tuesday, March 9 · 9 – 9:30 AM", file: null, move: null, deadlines: [] },
      ],
    });
    await click(button("Import 2 events")!);
    const text = dialog()!.textContent!;
    expect(text).toContain("The file has other dates for 2 events");
    expect(text).toContain("Nothing on your calendar has moved.");
    expect(text).not.toContain("already there");
    expect(text).toContain("On your calendar Monday, March 1 · 10 – 11 AMIn the file Wednesday, March 3 · 10 – 11 AM");
    expect(text).toContain("In the file Taken offChange this one on the calendar.");
    expect(text).toContain("Ask Sam Reyes to move it");
    expect(notify).not.toHaveBeenCalled();

    // Nothing is ticked for the person, and a deadline waits for its event.
    const boxes = () => [...dialog()!.querySelectorAll<HTMLButtonElement>("[role=checkbox]")];
    expect(boxes().map((b) => [b.getAttribute("aria-checked"), b.disabled])).toEqual([
      ["false", false],
      ["false", true],
      ["false", true],
    ]);
    expect(button("Move")!.disabled).toBe(true);
    await click(boxes()[0]!);
    expect(button("Move 1 event")).toBeTruthy();
    await click(boxes()[1]!);
    acceptImportedMoves.mockResolvedValueOnce({ ok: false, message: "Motion hearing has changed since." });
    await click(button("Move 1 event and 1 deadline")!);
    expect(dialog()!.textContent).toContain("Motion hearing has changed since.");
    await click(button("Move 1 event and 1 deadline")!);
    expect(acceptImportedMoves).toHaveBeenLastCalledWith([{ ...move, deadlines: ["d1"] }]);
    expect(notify).toHaveBeenCalledExactlyOnceWith("Moved 1 event and 1 deadline");
    expect(dialog()).toBeNull();
  });

  it("exports a calendar as a file, and says so when it can't", async () => {
    const saved: string[] = [];
    const clickAnchor = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      saved.push(this.download);
    });
    URL.createObjectURL = vi.fn(() => "blob:calendar");
    URL.revokeObjectURL = vi.fn();
    // The calendar asks for its version as it opens (live updates): only the export's answers are stood in for here.
    const exports: Response[] = [
      new Response("BEGIN:VCALENDAR", { headers: { "Content-Disposition": "attachment; filename=\"Dana Okafor.ics\"; filename*=UTF-8''Dana%20Okafor.ics" } }),
      new Response("{}", { status: 500 }),
    ];
    const fetched = vi.spyOn(globalThis, "fetch").mockImplementation(async (url) =>
      String(url).startsWith("/api/calendar/export") ? exports.shift()! : new Response(JSON.stringify({ version: "v1" })),
    );
    const exportCalls = () => fetched.mock.calls.map(([url]) => String(url)).filter((u) => u.startsWith("/api/calendar/export"));
    try {
      await render("2026-12-16", LISTED);
      await click(byLabel("Options for Dana Okafor"));
      await click(item("Export"));
      await act(async () => {
        await tick();
        await tick();
      });
      expect(exportCalls()).toEqual(["/api/calendar/export?calendar=me"]);
      expect(saved).toEqual(["Dana Okafor.ics"]);
      await click(byLabel("Options for Bellhaven contract dispute"));
      await click(item("Export"));
      await act(async () => {
        await tick();
        await tick();
      });
      expect(exportCalls()).toEqual(["/api/calendar/export?calendar=me", "/api/calendar/export?calendar=matter%3Am1"]);
      expect(notify).toHaveBeenCalledWith("Couldn't export the calendar. Try again.", { tone: "danger" });
    } finally {
      clickAnchor.mockRestore();
      fetched.mockRestore();
    }
  });
});
