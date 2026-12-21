// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { WeekEvent } from "@/server/calendar/week";
import type { Draft } from "./quick-create";

/*
 * Moving and resizing on the week (M2, Slice 2): your own events drag, by their body to move and by their bottom
 * edge to change the end, snapping to 15 minutes; a colleague's don't. A drag never opens the card; a click does,
 * and a double-click opens the editor.
 */

const { WeekGrid, HOUR } = await import("./week-grid");

const NY = "America/New_York";
const DAYS = ["2026-12-13", "2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19"];
const DAY = "2026-12-16";

const event: WeekEvent = {
  id: "e1",
  calendar: "me",
  kind: "meeting",
  title: "Strategy call",
  allDay: false,
  // 2:30 – 3:30 PM in New York.
  startsAt: "2026-12-16T19:30:00.000Z",
  endsAt: "2026-12-16T20:30:00.000Z",
  startDate: null,
  endDate: null,
  timeZone: NY,
  location: null,
  videoUrl: null,
  description: null,
  court: null,
  judge: null,
  courtroom: null,
  deponent: null,
  courtReporter: null,
  visibility: "default",
  client: null,
  matter: null,
  organizer: { id: "u1", name: "Dana Okafor" },
  deadline: null,
  guests: [],
  myResponse: null,
  seriesId: null,
  occurrence: null,
  repeat: null,
  firstOccurrence: false,
};

let root: Root | null = null;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

function grid({
  mine = true,
  onMove = vi.fn(),
  onOpen = vi.fn(),
  onEdit = vi.fn(),
  onCreate = undefined as ((draft: Draft) => void) | undefined,
  events = [event],
  now = null as string | null,
} = {}) {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() =>
    root!.render(
      <TooltipProvider>
        <WeekGrid
          days={DAYS}
          today={DAY}
          timeZone={NY}
          now={now}
          items={{ events, busy: [], tasks: [] }}
          colorOf={() => "blue"}
          taskColor="slate"
          onToggleTask={() => {}}
          onOpenEvent={onOpen}
          canMove={(e) => mine && e.organizer.id === "u1"}
          onMove={onMove}
          onEdit={onEdit}
          onCreate={onCreate}
        />
      </TooltipProvider>,
    ),
  );
  return { block: document.querySelector<HTMLElement>("[data-event-id='e1']")!, onMove, onOpen, onEdit };
}

const at = (hours: number) => hours * HOUR;

const pointer = (
  type: string,
  el: EventTarget,
  clientY: number,
  clientX = 0,
  { pointerType, ...init }: MouseEventInit & { pointerType?: string } = {},
) =>
  act(() => {
    const e = new MouseEvent(type, { bubbles: true, clientY, clientX, button: 0, buttons: type === "pointerup" ? 0 : 1, ...init });
    if (pointerType) Object.defineProperty(e, "pointerType", { value: pointerType });
    el.dispatchEvent(e);
  });

/** Lays the day columns side by side, 100px each, under the hours, as a browser would; jsdom puts everything at 0. */
function columns() {
  const real = Element.prototype.getBoundingClientRect;
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    if (this.hasAttribute("data-week-hours")) return { left: 0, right: 756, top: 0, bottom: 24 * HOUR, width: 756, height: 24 * HOUR, x: 0, y: 0, toJSON() {} } as DOMRect;
    const day = this.getAttribute("data-day");
    if (day && this.closest("[data-week-hours]")) {
      const left = 56 + DAYS.indexOf(day) * 100;
      return { left, right: left + 100, top: 0, bottom: 24 * HOUR, width: 100, height: 24 * HOUR, x: left, y: 0, toJSON() {} } as DOMRect;
    }
    return real.call(this);
  });
}

describe("the time now", () => {
  afterEach(() => vi.useRealTimers());

  it("is the browser's when a view opens later than the page, not the time the page was read", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-16T20:00:00.000Z"));
    grid({ now: "2026-12-16T15:00:00.000Z" });
    expect(document.querySelector<HTMLElement>("[data-now-line]")!.style.top).toBe(`${15 * HOUR}px`);
  });
});

describe("moving on the week", () => {
  beforeEach(columns);

  it("moves nothing when dropped off the grid", () => {
    const { block, onMove, onOpen } = grid();
    pointer("pointerdown", block, at(14.5) + 5, 56 + 3 * 100 + 40);
    pointer("pointermove", block, at(15) + 5, 56 + 3 * 100 + 40);
    pointer("pointerup", block, at(15) + 5, 900);
    act(() => block.click());
    expect([onMove.mock.calls.length, onOpen.mock.calls.length]).toEqual([0, 0]);
  });

  it("lands a fast drop on the day under the pointer, with no move seen there", () => {
    const { block, onMove } = grid();
    pointer("pointerdown", block, at(14.5) + 5, 56 + 3 * 100 + 40);
    pointer("pointerup", block, at(14.5) + 5, 56 + 5 * 100 + 40);
    expect(onMove).toHaveBeenCalledWith(event, { startsAt: "2026-12-18T19:30:00.000Z", endsAt: "2026-12-18T20:30:00.000Z" });
  });

  it("moves an event two slots down to 30 minutes later", () => {
    const { block, onMove } = grid();
    pointer("pointerdown", block, at(14.5) + 5);
    pointer("pointermove", block, at(15) + 5);
    pointer("pointerup", block, at(15) + 5);
    expect(onMove).toHaveBeenCalledWith(event, { startsAt: "2026-12-16T20:00:00.000Z", endsAt: "2026-12-16T21:00:00.000Z" });
  });

  it("moves an event to another day at the same time", () => {
    const { block, onMove } = grid();
    pointer("pointerdown", block, at(14.5) + 5, 56 + 3 * 100 + 40);
    pointer("pointermove", block, at(14.5) + 5, 56 + 4 * 100 + 40);
    pointer("pointerup", block, at(14.5) + 5, 56 + 4 * 100 + 40);
    expect(onMove).toHaveBeenCalledWith(event, { startsAt: "2026-12-17T19:30:00.000Z", endsAt: "2026-12-17T20:30:00.000Z" });
  });

  it("changes the end by dragging the bottom edge", () => {
    const { block, onMove } = grid();
    const edge = block.querySelector("[data-resize]")!;
    pointer("pointerdown", edge, at(15.5) - 2);
    pointer("pointermove", edge, at(16) + 2);
    pointer("pointerup", edge, at(16) + 2);
    expect(onMove).toHaveBeenCalledWith(event, { startsAt: event.startsAt, endsAt: "2026-12-16T21:00:00.000Z" });
  });

  it("shows the new times while the event is dragged", () => {
    const { block } = grid();
    pointer("pointerdown", block, at(14.5) + 5);
    pointer("pointermove", block, at(15) + 5);
    expect(document.querySelector("[data-moving]")?.textContent).toContain("3 – 4 PM");
  });

  it("drops a drag on Esc", () => {
    const { block, onMove } = grid();
    pointer("pointerdown", block, at(14.5) + 5);
    pointer("pointermove", block, at(15) + 5);
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    pointer("pointerup", block, at(15) + 5);
    expect(onMove).not.toHaveBeenCalled();
    expect(document.querySelector("[data-moving]")).toBeNull();
  });

  it("doesn't drag a colleague's event, which has no edge to drag either", () => {
    const { block, onMove } = grid({ mine: false });
    expect(block.querySelector("[data-resize]")).toBeNull();
    pointer("pointerdown", block, at(14.5) + 5);
    pointer("pointermove", block, at(15) + 5);
    pointer("pointerup", block, at(15) + 5);
    expect(onMove).not.toHaveBeenCalled();
  });

  it("opens the card on a click, not after a drag", () => {
    const { block, onOpen } = grid();
    pointer("pointerdown", block, at(14.5) + 5);
    pointer("pointerup", block, at(14.5) + 5);
    act(() => block.click());
    expect(onOpen).toHaveBeenCalledTimes(1);
    pointer("pointerdown", block, at(14.5) + 5);
    pointer("pointermove", block, at(15) + 5);
    pointer("pointerup", block, at(15) + 5);
    act(() => block.click());
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("opens the editor on a double-click", () => {
    const { block, onEdit } = grid();
    act(() => {
      block.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    });
    expect(onEdit).toHaveBeenCalledWith(event);
  });
  it("doesn't drag on a Ctrl-click, which opens the Mac's menu and never lets go", () => {
    const { block, onMove } = grid();
    pointer("pointerdown", block, at(14.5) + 5, 0, { ctrlKey: true });
    pointer("pointermove", window, at(15) + 5);
    expect(document.querySelector("[data-moving]")).toBeNull();
    pointer("pointerup", window, at(15) + 5);
    expect(onMove).not.toHaveBeenCalled();
  });

  it("drops a drag once no button is held, so a later click doesn't move the event", () => {
    const { block, onMove } = grid();
    pointer("pointerdown", block, at(14.5) + 5);
    pointer("pointermove", window, at(15) + 5);
    expect(document.querySelector("[data-moving]")).not.toBeNull();
    pointer("pointermove", window, at(16) + 5, 0, { buttons: 0 });
    expect(document.querySelector("[data-moving]")).toBeNull();
    pointer("pointerup", window, at(16) + 5);
    expect(onMove).not.toHaveBeenCalled();
  });

  it("drops a drag when the window loses focus", () => {
    const { block, onMove } = grid();
    pointer("pointerdown", block, at(14.5) + 5);
    pointer("pointermove", window, at(15) + 5);
    act(() => {
      window.dispatchEvent(new Event("blur"));
    });
    expect(document.querySelector("[data-moving]")).toBeNull();
    pointer("pointerup", window, at(15) + 5);
    expect(onMove).not.toHaveBeenCalled();
  });

  it("opens the next event's card after a drag, by mouse or by keyboard", async () => {
    const theirs: WeekEvent = {
      ...event,
      id: "e2",
      title: "Sam's review",
      startsAt: "2026-12-17T15:00:00.000Z",
      endsAt: "2026-12-17T16:00:00.000Z",
      organizer: { id: "u2", name: "Sam Lee" },
      deadline: null,
    };
    const { block, onMove, onOpen } = grid({ events: [event, theirs] });
    const other = document.querySelector<HTMLElement>("[data-event-id='e2']")!;
    pointer("pointerdown", block, at(14.5) + 5);
    pointer("pointermove", window, at(15) + 5);
    // The drop lands outside the block, as it does in a browser once the pointer has left it.
    pointer("pointerup", window, at(15) + 5);
    expect(onMove).toHaveBeenCalledTimes(1);
    pointer("pointerdown", other, at(10) + 5);
    act(() => other.click());
    expect(onOpen).toHaveBeenCalledTimes(1);

    pointer("pointerdown", block, at(14.5) + 5);
    pointer("pointermove", window, at(16) + 5);
    pointer("pointerup", window, at(16) + 5);
    await act(() => new Promise((done) => setTimeout(done, 0)));
    // Enter on a focused event is a click with no pointer before it.
    act(() => other.click());
    expect(onOpen).toHaveBeenCalledTimes(2);
  });
});

describe("on a touch screen", () => {
  it("leaves a swipe to the browser, so the week scrolls", () => {
    const { block, onMove } = grid({ onCreate: vi.fn() });
    const hours = document.querySelector("[data-week-hours]")!;
    expect(hours.querySelector(".touch-none")).toBeNull();
    pointer("pointerdown", block, at(14.5) + 5, 0, { pointerType: "touch" });
    pointer("pointermove", window, at(16) + 5, 0, { pointerType: "touch" });
    expect(document.querySelector("[data-moving]")).toBeNull();
    pointer("pointerup", window, at(16) + 5, 0, { pointerType: "touch" });
    expect(onMove).not.toHaveBeenCalled();
  });

  it("makes an hour where a slot is tapped", () => {
    const onCreate = vi.fn();
    grid({ onCreate });
    const day = document.querySelector<HTMLElement>(`[data-week-hours] [data-day='${DAY}']`)!;
    vi.spyOn(day, "getBoundingClientRect").mockReturnValue({ top: 0, left: 0, right: 100, bottom: 24 * HOUR, width: 100, height: 24 * HOUR, x: 0, y: 0, toJSON() {} } as DOMRect);
    pointer("pointerdown", day, at(10) + 5, 0, { pointerType: "touch" });
    pointer("pointermove", day, at(12) + 5, 0, { pointerType: "touch" });
    pointer("pointerup", day, at(12) + 5, 0, { pointerType: "touch" });
    expect(onCreate).toHaveBeenCalledWith({ allDay: false, day: DAY, start: 600, end: 660 });
  });

  it("keeps the tap's mouse events, which would take focus from quick create, from following it", () => {
    grid({ onCreate: vi.fn() });
    const day = document.querySelector<HTMLElement>(`[data-week-hours] [data-day='${DAY}']`)!;
    const down = new MouseEvent("pointerdown", { bubbles: true, cancelable: true, clientY: at(10) + 5, button: 0, buttons: 1 });
    Object.defineProperty(down, "pointerType", { value: "touch" });
    act(() => {
      day.dispatchEvent(down);
    });
    expect(down.defaultPrevented).toBe(true);
  });
});

