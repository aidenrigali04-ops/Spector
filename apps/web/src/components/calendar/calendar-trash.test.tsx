// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { TrashEvent } from "@/server/calendar/event";

/*
 * Calendar's trash (M2, Slice 2): your events deleted in the last 30 days, each with Restore, as Docs' trash.
 * A restored event leaves the list at once. The action is stood in for; calendar.test.ts runs the real one.
 */

type Saved = { ok: true } | { ok: false; message: string };
const restoreEvent = vi.hoisted(() => vi.fn<(id: string) => Promise<Saved>>(async () => ({ ok: true })));
vi.mock("@/app/(paper)/(app)/calendar/actions", () => ({ restoreEvent }));
const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
const notify = vi.hoisted(() => vi.fn());
vi.mock("@/components/shell/shell-context", () => ({ useShell: () => ({ notify }) }));

const { CalendarTrash } = await import("./calendar-trash");

const NY = "America/New_York";
const NOW = "2026-12-16T17:00:00.000Z";
const events: TrashEvent[] = [
  {
    id: "e1",
    kind: "hearing",
    title: "Hearing: motion to compel",
    allDay: false,
    startsAt: "2026-12-18T14:30:00.000Z",
    endsAt: "2026-12-18T15:30:00.000Z",
    startDate: null,
    endDate: null,
    deletedAt: "2026-12-16T15:00:00.000Z",
    seriesId: null,
    occurrence: null,
  },
  { id: "e2", kind: "deadline", title: "Answer due", allDay: true, startsAt: null, endsAt: null, startDate: "2026-12-21", endDate: "2026-12-22", deletedAt: "2026-12-10T15:00:00.000Z", seriesId: null, occurrence: null },
];

let root: Root | null = null;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  vi.clearAllMocks();
});

function mount(list: TrashEvent[]) {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() =>
    root!.render(
      <TooltipProvider>
        <CalendarTrash events={list} now={NOW} timeZone={NY} />
      </TooltipProvider>,
    ),
  );
}

const rows = () => [...document.querySelectorAll("tbody tr")].map((r) => r.textContent);

describe("Calendar's trash", () => {
  it("lists each deleted event with when it was and the day it goes for good", () => {
    mount(events);
    expect(rows()).toHaveLength(2);
    expect(rows()[0]).toContain("Hearing: motion to compel");
    expect(rows()[0]).toContain("9:30 – 10:30 AM");
    expect(rows()[0]).toContain("Jan 15");
    expect(rows()[1]).toContain("Answer due");
  });

  it("restores an event and takes it off the list", async () => {
    mount(events);
    const restore = document.querySelector<HTMLButtonElement>("[aria-label='Restore Hearing: motion to compel']")!;
    await act(async () => restore.click());
    expect(restoreEvent).toHaveBeenCalledWith("e1");
    expect(notify).toHaveBeenCalledWith("Event restored");
    expect(rows()).toHaveLength(1);
  });

  it("says why when a restore is refused, and keeps the event listed", async () => {
    restoreEvent.mockResolvedValueOnce({ ok: false, message: "This event was deleted more than 30 days ago, so it can't be restored." });
    mount(events);
    await act(async () => document.querySelector<HTMLButtonElement>("[aria-label='Restore Answer due']")!.click());
    expect(notify).toHaveBeenCalledWith("This event was deleted more than 30 days ago, so it can't be restored.", { tone: "danger" });
    expect(rows()).toHaveLength(2);
  });

  it("is empty with a word on what shows there", () => {
    mount([]);
    expect(document.body.textContent).toContain("The trash is empty");
  });
});
