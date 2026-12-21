// @vitest-environment jsdom
import { calendarPrefs, viewDays, type CalendarPrefs, type CalendarView as View } from "@spector/core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import { forgetPersistentStateForTests } from "@/lib/use-persistent-state";
import { aTask, aWeek, anEvent, DANA, NY, TODAY } from "./fixtures";

/*
 * Calendar settings (M2, Slice 5c): the week drawn on the person's week start and clock with a second zone down the
 * gutter, and the dialog that saves them. The action is stood in for; app/(paper)/(app)/calendar/calendar.test.ts
 * runs the real one.
 */

const LA = "America/Los_Angeles";
const notify = vi.fn();
const refresh = vi.fn();
type Saved = { ok: true } | { ok: false; message: string; field?: string };
const saveCalendarPrefs = vi.hoisted(() => vi.fn<(raw: unknown) => Promise<Saved>>(async () => ({ ok: true })));
vi.mock("next/navigation", () => ({ usePathname: () => "/calendar", useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh }) }));
vi.mock("@/components/shell/shell-context", () => ({ useShell: () => ({ notify, openRecord: vi.fn() }) }));
vi.mock("@/app/(paper)/(app)/calendar/actions", () => ({ saveCalendarPrefs }));
vi.mock("@/app/(paper)/(app)/clients/task-actions", () => ({}));

const { CalendarView } = await import("./calendar-page");
const { CalendarPrefsProvider } = await import("./prefs");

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
const MONDAY_24_LA: CalendarPrefs = calendarPrefs({ week_start: 1, clock: "24", time_zone: null, second_time_zone: LA }, NY);

async function render(prefs: CalendarPrefs, view: View = "week") {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  // 9:30 to 10:30 AM in New York on Dec 16, and a task due at 5 PM.
  const data = { ...aWeek(viewDays(view, TODAY, prefs.weekStart), { events: [anEvent()], tasks: [aTask(TODAY)] }), prefs };
  await act(async () => {
    root!.render(
      <TooltipProvider>
        <CalendarPrefsProvider prefs={prefs}>
          <CalendarView view={view} date={TODAY} phone={false} today={TODAY} timeZone={prefs.timeZone} viewerId={DANA} week={Object.assign(Promise.resolve(data), { status: "fulfilled", value: data })} />
        </CalendarPrefsProvider>
      </TooltipProvider>,
    );
    await tick();
  });
}
const click = (el: Element | undefined) =>
  act(async () => {
    if (!el) throw new Error("Nothing to click");
    (el as HTMLElement).click();
    await tick();
  });
const button = (name: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === name || b.getAttribute("aria-label") === name);
const dialog = () => document.querySelector<HTMLElement>("[role='dialog']");
const fieldFor = (name: string) => {
  const label = [...document.querySelectorAll("label")].find((l) => l.textContent?.trim().startsWith(name));
  return document.getElementById(label!.htmlFor)!;
};
async function choose(name: string, option: string) {
  act(() => fieldFor(name).dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
  const item = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((o) => o.textContent?.trim() === option);
  if (!item) throw new Error(`No option ${option}`);
  await act(async () => item.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
}
const gutter = () => [...document.querySelectorAll("[data-week-hours] [aria-hidden] > span:not([data-second-zone])")].map((s) => s.textContent);
const secondGutter = () => [...document.querySelectorAll("[data-week-hours] [data-second-zone]")].map((s) => s.textContent);

describe("the week, as the person's settings draw it", () => {
  it("starts on Monday, reads a 24 hour clock, and runs Los Angeles down the gutter beside New York", async () => {
    await render(MONDAY_24_LA);
    const heads = [...document.querySelectorAll("[data-day-head]")].map((d) => d.getAttribute("data-day-head"));
    expect(heads[0]).toBe("2026-12-14");
    expect(gutter().slice(0, 3)).toEqual(["01:00", "02:00", "03:00"]);
    expect(gutter()[12]).toBe("13:00");
    // 9 AM in New York is 6 AM in Los Angeles.
    expect(secondGutter()[8]).toBe("06:00");
    expect(document.body.textContent).toContain("PST");
    expect(document.querySelector("[data-week-grid]")!.className).toContain("sm:[--gutter:6.5rem]");
    // The block and the task's chip read the same clock.
    expect(document.body.textContent).toContain("09:30 – 10:30");
    expect(document.body.textContent).not.toMatch(/\d PM/);
  });

  it("draws one gutter, on 12 hours, with no second zone", async () => {
    await render(calendarPrefs(null, NY));
    expect(gutter().slice(0, 2)).toEqual(["1 AM", "2 AM"]);
    expect(secondGutter()).toEqual([]);
    expect(document.querySelectorAll("[data-day-head]")[0]!.getAttribute("data-day-head")).toBe("2026-12-13");
  });

  it("reads Schedule on the same clock", async () => {
    await render(MONDAY_24_LA, "schedule");
    expect(document.body.textContent).toContain("09:30 – 10:30");
    expect(document.body.textContent).toContain("17:00");
  });
});

describe("the settings dialog", () => {
  it("saves the week start, clock and zones, says so, and redraws", async () => {
    await render(calendarPrefs(null, NY));
    await click(button("Settings"));
    expect(dialog()?.textContent).toContain("Settings");
    expect(dialog()?.textContent).toContain("The firm's: New York");
    await choose("Week starts on", "Monday");
    await choose("Time format", "13:00");
    await choose("Second time zone", "Los Angeles (PST)");
    await click(button("Save"));
    expect(saveCalendarPrefs).toHaveBeenCalledWith({ weekStart: 1, clock: "24", timeZone: null, secondTimeZone: LA });
    expect(notify).toHaveBeenCalledWith("Settings saved");
    expect(refresh).toHaveBeenCalled();
    expect(dialog()).toBeNull();
  });

  it("Cancel keeps what was there", async () => {
    await render(MONDAY_24_LA);
    await click(button("Settings"));
    await choose("Week starts on", "Sunday");
    await click(button("Cancel"));
    expect(saveCalendarPrefs).not.toHaveBeenCalled();
    await click(button("Settings"));
    // Opened again, it starts from the settings kept, not what was left in it.
    expect(fieldFor("Week starts on").textContent).toContain("Monday");
  });

  it("shows a refusal by its field and stays open", async () => {
    saveCalendarPrefs.mockResolvedValueOnce({ ok: false, field: "timeZone", message: "Choose a time zone" });
    await render(calendarPrefs(null, NY));
    await click(button("Settings"));
    await click(button("Save"));
    expect(dialog()?.textContent).toContain("Choose a time zone");
    expect(notify).not.toHaveBeenCalled();
  });
});
