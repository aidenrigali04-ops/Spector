// @vitest-environment jsdom
import { viewDays } from "@spector/core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { WeekEvent } from "@/server/calendar/week";
import { aDeadline, NY, TODAY } from "./fixtures";

/* Year (M2, Slice 5a): twelve months, with the days that have a deadline not yet done marked and named. */

const { YearView } = await import("./year-view");

let root: Root | null = null;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
});

const onPickDay = vi.fn();
const onPickMonth = vi.fn();
function year(events: WeekEvent[] | null, weekStart: 0 | 1 = 0) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <TooltipProvider>
        <YearView
          days={viewDays("year", TODAY, 0)}
          date={TODAY}
          today={TODAY}
          timeZone={NY}
          weekStart={weekStart}
          items={events && { events, busy: [], tasks: [] }}
          colorOf={() => "red"}
          onPickDay={onPickDay}
          onPickMonth={onPickMonth}
        />
      </TooltipProvider>,
    ),
  );
}
const months = () => [...document.querySelectorAll<HTMLElement>("section")];
const day = (label: string) => document.querySelector<HTMLElement>(`button[aria-label="${label}"]`)!;

describe("a year", () => {
  it("draws twelve months, each with its own days and no others", () => {
    year(null);
    expect(months().map((m) => m.querySelector("h3")!.textContent)).toEqual(["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]);
    expect(months().map((m) => m.querySelectorAll("[data-year-day]").length)).toEqual([31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]);
    expect(day("December 16, 2026").getAttribute("aria-current")).toBe("date");
  });

  it("starts each month under its weekday, from Sunday or from Monday", () => {
    // January 1, 2026 is a Thursday.
    year(null);
    expect(day("January 1, 2026").style.gridColumnStart).toBe("5");
    act(() => root!.unmount());
    year(null, 1);
    expect(day("January 1, 2026").style.gridColumnStart).toBe("4");
  });

  it("marks a day with a deadline to come and names it, and leaves a done one alone", () => {
    year([
      aDeadline("2026-12-11", "2026-12-12", "Opposition due"),
      aDeadline("2026-12-11", "2026-12-12", "Reply brief due"),
      aDeadline("2026-03-02", "2026-03-03", "Answer due", true),
    ]);
    expect(day("December 11, 2026. Due: Opposition due, Reply brief due").hasAttribute("data-due")).toBe(true);
    expect(day("March 2, 2026").hasAttribute("data-due")).toBe(false);
    expect(document.querySelectorAll("[data-due]")).toHaveLength(1);
  });

  it("counts the rest when a day has more than three", () => {
    year(["A", "B", "C", "D", "E"].map((t) => aDeadline("2026-12-11", "2026-12-12", t)));
    expect(day("December 11, 2026. Due: A, B, C and 2 more")).not.toBeNull();
  });

  it("opens a day, and a month from its name", () => {
    year([]);
    act(() => day("June 5, 2026").click());
    expect(onPickDay).toHaveBeenCalledWith("2026-06-05");
    act(() => months()[5]!.querySelector<HTMLElement>("h3 button")!.click());
    expect(onPickMonth).toHaveBeenCalledWith("2026-06-01");
  });
});
