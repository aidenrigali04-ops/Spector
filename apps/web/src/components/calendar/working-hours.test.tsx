// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";

/*
 * The working hours dialog (M2, Slice 4a). The action is stood in for; app/(paper)/(app)/calendar/calendar.test.ts
 * runs the real one.
 */

type Saved = { ok: true } | { ok: false; message: string; field?: string };
const saveWorkingHours = vi.hoisted(() => vi.fn<(raw: unknown) => Promise<Saved>>(async () => ({ ok: true })));
vi.mock("@/app/(paper)/(app)/calendar/actions", () => ({ saveWorkingHours }));

const { WorkingHoursDialog } = await import("./working-hours");

const NY = "America/New_York";
const HOURS = { timeZone: NY, days: [1, 2, 3, 4, 5], start: "09:00", end: "17:00" };

let root: Root | null = null;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  saveWorkingHours.mockClear();
});

function open(hours = HOURS) {
  const onSaved = vi.fn();
  const onOpenChange = vi.fn();
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <TooltipProvider>
        <WorkingHoursDialog open onOpenChange={onOpenChange} hours={hours} firmZone={NY} day="2026-12-16" onSaved={onSaved} />
      </TooltipProvider>,
    ),
  );
  return { onSaved, onOpenChange };
}

const dialog = () => document.querySelector<HTMLElement>("[role='dialog']")!;
const button = (name: string) => [...dialog().querySelectorAll("button")].find((b) => b.textContent?.trim() === name || b.getAttribute("aria-label") === name)!;
const day = (name: string) => dialog().querySelector<HTMLButtonElement>(`[aria-label='Days'] button[aria-label='${name}']`)!;
const setTime = (label: string, value: string) =>
  act(() => {
    const input = dialog().querySelector<HTMLInputElement>(`input[aria-label='${label}']`)!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
const save = () => act(async () => button("Save").click());

describe("the working hours dialog", () => {
  it("shows the hours as they are: days pressed, the times and the zone", () => {
    open();
    expect(dialog().textContent).toContain("Working hours");
    expect(["Sunday", "Monday", "Friday", "Saturday"].map((d) => day(d).getAttribute("aria-pressed"))).toEqual(["false", "true", "true", "false"]);
    expect(dialog().querySelector<HTMLInputElement>("input[aria-label='Start']")!.value).toBe("09:00");
    expect(dialog().querySelector<HTMLInputElement>("input[aria-label='End']")!.value).toBe("17:00");
  });

  it("saves the days and times chosen, and says so", async () => {
    const { onSaved } = open();
    act(() => day("Saturday").click());
    act(() => day("Monday").click());
    setTime("Start", "08:30");
    await save();
    expect(saveWorkingHours).toHaveBeenCalledWith({ timeZone: NY, days: [2, 3, 4, 5, 6], start: "08:30", end: "17:00" });
    expect(onSaved).toHaveBeenCalledWith({ timeZone: NY, days: [2, 3, 4, 5, 6], start: "08:30", end: "17:00" });
  });

  it("turns them off, which saves no days", async () => {
    open();
    act(() => dialog().querySelector<HTMLButtonElement>("[role='switch']")!.click());
    expect(dialog().querySelector("[aria-label='Days']")).toBeNull();
    await save();
    expect(saveWorkingHours).toHaveBeenCalledWith({ timeZone: NY, days: [], start: "09:00", end: "17:00" });
  });

  it("starts from 9 to 5 on weekdays when they're turned on again", () => {
    open({ ...HOURS, days: [] });
    expect(dialog().querySelector<HTMLButtonElement>("[role='switch']")!.getAttribute("aria-checked")).toBe("false");
    act(() => dialog().querySelector<HTMLButtonElement>("[role='switch']")!.click());
    expect(["Monday", "Friday", "Saturday"].map((d) => day(d).getAttribute("aria-pressed"))).toEqual(["true", "true", "false"]);
  });

  it("asks for a day rather than saving none while they're on", async () => {
    open({ ...HOURS, days: [3] });
    act(() => day("Wednesday").click());
    await save();
    expect(saveWorkingHours).not.toHaveBeenCalled();
    expect(dialog().textContent).toContain("Choose a day, or turn working hours off");
  });

  it("keeps the dialog open and says why by the field when the save is refused", async () => {
    saveWorkingHours.mockResolvedValueOnce({ ok: false, field: "end", message: "Ends before it starts" });
    const { onSaved } = open();
    setTime("End", "08:00");
    await save();
    expect(onSaved).not.toHaveBeenCalled();
    expect(dialog().textContent).toContain("Ends before it starts");
  });

  it("says so when the server can't be reached", async () => {
    saveWorkingHours.mockRejectedValueOnce(new Error("offline"));
    const { onSaved } = open();
    await save();
    expect(onSaved).not.toHaveBeenCalled();
    expect(dialog().textContent).toContain("Couldn't save your working hours. Try again.");
  });
});
