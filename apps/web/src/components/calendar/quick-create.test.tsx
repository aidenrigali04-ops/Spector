// @vitest-environment jsdom
import { timedAt } from "@spector/core";
import { act, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";

/*
 * Creating from the week (M2, Slice 2): a click or a drag on the grid makes a draft, and quick create beside it
 * saves it. The action is stood in for; app/(paper)/(app)/calendar/calendar.test.ts runs the real one.
 */

const createEvent = vi.hoisted(() =>
  vi.fn<(input: unknown) => Promise<{ ok: true; id: string } | { ok: false; message: string; field?: string }>>(async () => ({ ok: true, id: "new-1" })),
);
vi.mock("@/app/(paper)/(app)/calendar/actions", () => ({ createEvent }));

const { WeekGrid, HOUR } = await import("./week-grid");
const { QuickCreate } = await import("./quick-create");

const NY = "America/New_York";
const DAYS = ["2026-12-13", "2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19"];
const DAY = "2026-12-16";
const DANA = "5d1e7a40-2b3c-4d5e-8f60-718293a4b5c6";
const PRIYA = "6e2f8b51-3c4d-4e6f-9071-8293a4b5c6d7";
const SAM = "7f309c62-4d5e-4f70-8182-93a4b5c6d7e8";
const MEMBERS = [
  { id: DANA, name: "Dana Okafor" },
  { id: PRIYA, name: "Priya Shah" },
  { id: SAM, name: "Sam Reyes" },
];

let root: Root | null = null;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  createEvent.mockClear();
});

function mount(ui: React.ReactNode) {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root!.render(<TooltipProvider>{ui}</TooltipProvider>));
}

const pointer = (type: string, el: Element, clientY: number) =>
  act(() => {
    el.dispatchEvent(new MouseEvent(type, { bubbles: true, clientY, button: 0, buttons: type === "pointerup" ? 0 : 1 }));
  });

const at = (hours: number) => hours * HOUR;

function grid(onCreate: (draft: unknown) => void) {
  mount(
    <WeekGrid days={DAYS} today={DAY} timeZone={NY} now={null} items={{ events: [], busy: [], tasks: [] }} colorOf={() => "blue"} taskColor="slate" onToggleTask={() => {}} onCreate={onCreate} />,
  );
  return document.querySelector(`[data-week-hours] [data-day='${DAY}']`)!;
}

describe("creating on the grid", () => {
  it("a click on a slot makes a 60-minute draft there", () => {
    const onCreate = vi.fn();
    const day = grid(onCreate);
    pointer("pointerdown", day, at(14) + 5);
    pointer("pointerup", day, at(14) + 5);
    expect(onCreate).toHaveBeenCalledWith({ allDay: false, day: DAY, start: 14 * 60, end: 15 * 60 });
  });

  it("a drag from 2 PM to the 3:15 slot covers 2 – 3:30 PM, and so does the same drag upwards", () => {
    const onCreate = vi.fn();
    const day = grid(onCreate);
    pointer("pointerdown", day, at(14) + 5);
    pointer("pointermove", day, at(15.25) + 5);
    pointer("pointerup", day, at(15.25) + 5);
    pointer("pointerdown", day, at(15.25) + 5);
    pointer("pointermove", day, at(14) + 5);
    pointer("pointerup", day, at(14) + 5);
    expect(onCreate.mock.calls).toEqual([
      [{ allDay: false, day: DAY, start: 14 * 60, end: 15 * 60 + 30 }],
      [{ allDay: false, day: DAY, start: 14 * 60, end: 15 * 60 + 30 }],
    ]);
  });

  it("Esc drops a drag before it ends", () => {
    const onCreate = vi.fn();
    const day = grid(onCreate);
    pointer("pointerdown", day, at(9));
    pointer("pointermove", day, at(10));
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    pointer("pointerup", day, at(10));
    expect(onCreate).not.toHaveBeenCalled();
  });

  it("a click in the all-day row makes an all-day draft for that day", () => {
    const onCreate = vi.fn();
    grid(onCreate);
    act(() => document.querySelector<HTMLElement>(`[data-all-day-slot='${DAY}']`)!.click());
    expect(onCreate).toHaveBeenCalledWith({ allDay: true, day: DAY });
  });
});

function quick(overrides: Partial<React.ComponentProps<typeof QuickCreate>> = {}) {
  const anchor = createRef<HTMLDivElement>();
  const props = {
    draft: { allDay: false as const, day: DAY, start: 14 * 60, end: 15 * 60 },
    anchor,
    timeZone: NY,
    onClose: vi.fn(),
    onSaved: vi.fn(),
    onMore: vi.fn(),
    members: MEMBERS,
    organizerId: DANA,
    ...overrides,
  };
  mount(
    <>
      <div ref={anchor} />
      <QuickCreate {...props} />
    </>,
  );
  return props;
}

const title = () => document.querySelector<HTMLInputElement>("input[aria-label='Title']")!;
const type = (input: HTMLInputElement, value: string) =>
  act(() => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    set.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
const button = (name: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === name)!;

describe("quick create", () => {
  it("opens on the title, saying when", () => {
    quick();
    expect(document.activeElement).toBe(title());
    expect(document.body.textContent).toContain("Wednesday, December 16 · 2 – 3 PM");
  });

  it("saves the event on the firm's clocks", async () => {
    const props = quick();
    type(title(), "Call with Bellhaven");
    await act(async () => button("Save").click());
    expect(createEvent).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "meeting", title: "Call with Bellhaven", allDay: false, timeZone: NY, ...timedAt(DAY, 14 * 60, 15 * 60, NY) }),
    );
    expect(props.onSaved).toHaveBeenCalledWith("new-1", "meeting");
  });

  it("takes a description, as Google's does, and hands it to More options", async () => {
    const props = quick();
    type(title(), "Board prep");
    type(document.querySelector<HTMLInputElement>("[aria-label='Description']")!, "Bring the exhibit list");
    act(() => button("More options").click());
    expect(props.onMore).toHaveBeenCalledWith(expect.objectContaining({ description: "Bring the exhibit list" }));
    await act(async () => button("Save").click());
    expect(createEvent).toHaveBeenCalledWith(expect.objectContaining({ title: "Board prep", description: "Bring the exhibit list" }));
  });

  it("saves a deadline when Deadline is picked, and saves on Enter", async () => {
    const props = quick();
    act(() => {
      const choice = [...document.querySelectorAll<HTMLElement>("[aria-label='What to create'] button")].find((t) => t.textContent === "Deadline")!;
      choice.click();
    });
    type(title(), "Opposition due");
    await act(async () => {
      title().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    expect(createEvent).toHaveBeenCalledWith(expect.objectContaining({ kind: "deadline", title: "Opposition due" }));
    // The page's toast says what was made.
    expect(props.onSaved).toHaveBeenCalledWith("new-1", "deadline");
  });

  it("makes an all-day draft an all-day event", async () => {
    quick({ draft: { allDay: true, day: DAY } });
    type(title(), "Office closed");
    await act(async () => button("Save").click());
    expect(createEvent).toHaveBeenCalledWith(expect.objectContaining({ allDay: true, startDate: DAY, endDate: "2026-12-17", startsAt: null, endsAt: null }));
  });

  it("keeps the draft when the save fails, and says why by the field", async () => {
    createEvent.mockResolvedValueOnce({ ok: false, field: "title", message: "Add a title" });
    const props = quick();
    await act(async () => button("Save").click());
    expect(props.onSaved).not.toHaveBeenCalled();
    expect(title().getAttribute("aria-invalid")).toBe("true");
    expect(document.body.textContent).toContain("Add a title");
  });

  it("keeps the draft and lets Save try again when the server can't be reached", async () => {
    createEvent.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const props = quick();
    type(title(), "Board prep");
    await act(async () => button("Save").click());
    expect(props.onSaved).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Couldn't save the event. Try again.");
    await act(async () => button("Save").click());
    expect(createEvent).toHaveBeenCalledTimes(2);
  });

  it("opens beside the draft, or below it on a phone, where there's no room beside it", async () => {
    quick();
    await act(async () => {});
    expect(document.querySelector("[data-side]")?.getAttribute("data-side")).toBe("right");
    act(() => root?.unmount());
    root = null;
    document.body.innerHTML = "";
    vi.spyOn(window, "innerWidth", "get").mockReturnValue(390);
    quick();
    await act(async () => {});
    expect(document.querySelector("[data-side]")?.getAttribute("data-side")).toBe("bottom");
  });

  it("closes the matter search's list on Esc, and stays open itself", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ matters: [{ id: "9a3f1c2e-4b5d-4e6f-8a7b-1c2d3e4f5a6b", name: "Harbor Lane lease", clientName: "Harbor Lane LLC" }] }), { status: 200 })),
    );
    const props = quick();
    const box = document.querySelector<HTMLInputElement>("[role='combobox']")!;
    type(box, "har");
    await act(() => new Promise((done) => setTimeout(done, 200)));
    expect(document.querySelector("[role='listbox']")).not.toBeNull();
    act(() => {
      box.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    });
    expect(document.querySelector("[role='listbox']")).toBeNull();
    expect(props.onClose).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("hands what was typed to the full editor", () => {
    const props = quick();
    type(title(), "Board prep");
    act(() => button("More options").click());
    expect(props.onMore).toHaveBeenCalledWith(expect.objectContaining({ kind: "meeting", title: "Board prep", allDay: false, ...timedAt(DAY, 14 * 60, 15 * 60, NY) }));
  });

  it("adds guests from the firm and saves them with the event", async () => {
    quick();
    const box = document.querySelector<HTMLInputElement>("input[aria-label='Guests']")!;
    type(box, "pri");
    const option = [...document.querySelectorAll("[role='option']")].find((o) => o.textContent === "Priya Shah") as HTMLElement;
    act(() => option.click());
    expect([...document.querySelectorAll("[data-guest-chip]")].map((c) => c.textContent)).toEqual(["Priya Shah, awaiting"]);
    type(title(), "Board prep");
    await act(async () => button("Save").click());
    expect(createEvent).toHaveBeenCalledWith(expect.objectContaining({ title: "Board prep", guestIds: [PRIYA] }));
  });

  it("never offers the organizer as a guest", () => {
    quick();
    type(document.querySelector<HTMLInputElement>("input[aria-label='Guests']")!, "a");
    expect([...document.querySelectorAll("[role='option']")].map((o) => o.textContent)).toEqual(["Priya Shah", "Sam Reyes"]);
  });

  it("has no guests for a deadline", async () => {
    quick();
    type(document.querySelector<HTMLInputElement>("input[aria-label='Guests']")!, "sam");
    act(() => ([...document.querySelectorAll("[role='option']")][0] as HTMLElement).click());
    act(() => ([...document.querySelectorAll<HTMLElement>("[aria-label='What to create'] button")].find((t) => t.textContent === "Deadline")!).click());
    expect(document.querySelector("input[aria-label='Guests']")).toBeNull();
    type(title(), "File the answer");
    await act(async () => button("Save").click());
    expect(createEvent).toHaveBeenCalledWith(expect.objectContaining({ kind: "deadline", guestIds: [] }));
  });

  it("hands its guests to the full editor", () => {
    const props = quick();
    type(document.querySelector<HTMLInputElement>("input[aria-label='Guests']")!, "sam");
    act(() => ([...document.querySelectorAll("[role='option']")][0] as HTMLElement).click());
    act(() => button("More options").click());
    expect(props.onMore).toHaveBeenCalledWith(expect.objectContaining({ guestIds: [SAM] }));
  });
});
