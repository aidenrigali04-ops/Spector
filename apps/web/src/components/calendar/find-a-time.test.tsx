// @vitest-environment jsdom
import { timedAt } from "@spector/core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";

/*
 * Find a time (M2, Slice 4a): the event's day as a column per person, with their busy times and the hours outside
 * their working hours, and up to three times everyone can make. The action is stood in for;
 * app/(paper)/(app)/calendar/calendar.test.ts runs the real one.
 */

type Person = { id: string; name: string; hours: { timeZone: string; days: number[]; start: string; end: string }; busy: { from: string; to: string; away: boolean }[] };
const findTime = vi.hoisted(() =>
  vi.fn<(day: string, members: string[], except?: string) => Promise<{ ok: true; people: Person[] } | { ok: false; message: string }>>(),
);
vi.mock("@/app/(paper)/(app)/calendar/actions", () => ({ findTime }));

const { FindATime, FIND_HOUR } = await import("./find-a-time");

const NY = "America/New_York";
const DAY = "2026-12-16";
const DANA = "5eed0000-0000-4000-8000-00000000da7a";
const PRIYA = "5eed0000-0000-4000-8000-0000000097a1";
const HOURS = { timeZone: NY, days: [1, 2, 3, 4, 5], start: "09:00", end: "17:00" };
const at = (day: string, h: number, m = 0) => timedAt(day, h * 60 + m, h * 60 + m + 1, NY).startsAt;
const PEOPLE: Person[] = [
  { id: DANA, name: "Dana Okafor", hours: HOURS, busy: [{ from: at(DAY, 10), to: at(DAY, 11), away: false }] },
  { id: PRIYA, name: "Priya Natarajan", hours: HOURS, busy: [{ from: at(DAY, 13), to: at(DAY, 14), away: true }] },
];

let root: Root | null = null;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  findTime.mockReset();
});

async function open(people: Person[] = PEOPLE) {
  findTime.mockImplementation(async () => ({ ok: true, people }));
  const onPick = vi.fn();
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(
      <TooltipProvider>
        <FindATime
          day={DAY}
          timeZone={NY}
          organizerId={DANA}
          guests={[{ id: PRIYA, name: "Priya Natarajan" }]}
          eventId="e1"
          slot={timedAt(DAY, 14 * 60, 15 * 60 + 30, NY)}
          length={90}
          onPick={onPick}
          now="2026-12-14T15:00:00.000Z"
        />
      </TooltipProvider>,
    );
    await new Promise((r) => setTimeout(r, 0));
  });
  return onPick;
}

const columns = () => [...document.querySelectorAll<HTMLElement>("[data-person-column]")];
const button = (name: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === name || b.getAttribute("aria-label") === name)!;
const click = (el: Element, init: MouseEventInit = {}) =>
  act(async () => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, ...init }));
    await new Promise((r) => setTimeout(r, 0));
  });

describe("Find a time", () => {
  it("reads the day for you and each guest, leaving out the event being edited", async () => {
    await open();
    expect(findTime).toHaveBeenCalledWith(DAY, [DANA, PRIYA], "e1");
  });

  it("lays out a column for you, then each guest, with busy times, their hours and the event's slot", async () => {
    await open();
    expect(columns().map((c) => c.getAttribute("aria-label"))).toEqual(["You", "Priya Natarajan"]);
    expect(columns().map((c) => [...c.querySelectorAll("[data-busy]")].map((b) => b.textContent))).toEqual([["Busy"], ["Out of office"]]);
    expect(columns().map((c) => c.querySelectorAll("[data-off-hours]").length)).toEqual([2, 2]);
    const slot = columns()[0]!.querySelector<HTMLElement>("[data-event-slot]")!;
    expect([slot.style.top, slot.style.height]).toEqual([`${14 * FIND_HOUR}px`, `${1.5 * FIND_HOUR}px`]);
  });

  it("suggests up to three times everyone can make, and choosing one moves the event there", async () => {
    const onPick = await open();
    const suggestions = [...document.querySelectorAll("[aria-label='Suggested times'] button")];
    expect(suggestions.map((b) => b.textContent)).toEqual(["Wed, Dec 16, 11 AM – 12:30 PM", "Wed, Dec 16, 2 – 3:30 PM", "Wed, Dec 16, 3:30 – 5 PM"]);
    await click(suggestions[0]!);
    expect(onPick).toHaveBeenCalledWith(at(DAY, 11));
  });

  it("moves the event to a time clicked in the columns, at 15-minute steps", async () => {
    const onPick = await open();
    await click(columns()[1]!, { clientY: 9 * FIND_HOUR + FIND_HOUR / 2 + 3 });
    expect(onPick).toHaveBeenCalledWith(at(DAY, 9, 30));
  });

  it("moves through days, reading each, and outlines the event only on its own day", async () => {
    await open();
    await click(button("Next day"));
    expect(findTime).toHaveBeenLastCalledWith("2026-12-17", [DANA, PRIYA], "e1");
    expect(document.querySelector("[data-event-slot]")).toBeNull();
    await click(button("Previous day"));
    await click(button("Previous day"));
    expect(findTime).toHaveBeenLastCalledWith("2026-12-15", [DANA, PRIYA], "e1");
  });

  it("says so when no time works for everyone that day", async () => {
    await open(PEOPLE.map((p) => ({ ...p, busy: [{ from: at(DAY, 0), to: at("2026-12-17", 0), away: false }] })));
    expect(document.querySelector("[aria-label='Suggested times']")).toBeNull();
    expect(document.body.textContent).toContain("No time works for everyone on this day.");
  });

  it("says so when the calendars can't be read, and tries again", async () => {
    findTime.mockResolvedValueOnce({ ok: false, message: "Couldn't read everyone's calendars. Try again." });
    findTime.mockImplementation(async () => ({ ok: true, people: PEOPLE }));
    const host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(
        <TooltipProvider>
          <FindATime day={DAY} timeZone={NY} organizerId={DANA} guests={[]} eventId={null} slot={null} length={60} onPick={() => {}} />
        </TooltipProvider>,
      );
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(document.body.textContent).toContain("Couldn't read everyone's calendars. Try again.");
    await click(button("Try again"));
    expect(columns()).toHaveLength(2);
  });
});
