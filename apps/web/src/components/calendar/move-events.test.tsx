// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { WeekEvent } from "@/server/calendar/week";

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

function grid({ mine = true, onMove = vi.fn(), onOpen = vi.fn(), onEdit = vi.fn() } = {}) {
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
          now={null}
          items={{ events: [event], busy: [], tasks: [] }}
          colorOf={() => "blue"}
          taskColor="slate"
          onToggleTask={() => {}}
          onOpenEvent={onOpen}
          canMove={() => mine}
          onMove={onMove}
          onEdit={onEdit}
        />
      </TooltipProvider>,
    ),
  );
  return { block: document.querySelector<HTMLElement>("[data-event-id='e1']")!, onMove, onOpen, onEdit };
}

const at = (hours: number) => hours * HOUR;

const pointer = (type: string, el: EventTarget, clientY: number, clientX = 0) =>
  act(() => {
    el.dispatchEvent(new MouseEvent(type, { bubbles: true, clientY, clientX, button: 0 }));
  });

/** Lays the day columns side by side, 100px each, as a browser would; jsdom puts everything at 0. */
function columns() {
  const real = Element.prototype.getBoundingClientRect;
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const day = this.getAttribute("data-day");
    if (day && this.closest("[data-week-hours]")) {
      const left = 56 + DAYS.indexOf(day) * 100;
      return { left, right: left + 100, top: 0, bottom: 24 * HOUR, width: 100, height: 24 * HOUR, x: left, y: 0, toJSON() {} } as DOMRect;
    }
    return real.call(this);
  });
}

describe("moving on the week", () => {
  it("moves an event two slots down to 30 minutes later", () => {
    const { block, onMove } = grid();
    pointer("pointerdown", block, at(14.5) + 5);
    pointer("pointermove", block, at(15) + 5);
    pointer("pointerup", block, at(15) + 5);
    expect(onMove).toHaveBeenCalledWith(event, { startsAt: "2026-12-16T20:00:00.000Z", endsAt: "2026-12-16T21:00:00.000Z" });
  });

  it("moves an event to another day at the same time", () => {
    columns();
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
});
