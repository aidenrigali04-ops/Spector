// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { BookingOptions, BookResult } from "@/server/intake";

/*
 * Booking a consultation (Phase 3, Slice 2), after the intake form is sent: open times on the attorney's clock, one
 * picked and booked, a time taken a moment ago refused with the times read again. The actions are stood in for;
 * intake-booking.test.ts runs the database's.
 */

const loadBooking = vi.hoisted(() => vi.fn<(address: string) => Promise<BookingOptions | null>>());
const bookTime = vi.hoisted(() => vi.fn<(address: string, startsAt: unknown) => Promise<BookResult>>());
vi.mock("@/app/(paper)/(intake)/intake/[address]/actions", () => ({ loadBooking, bookTime }));

const { BookingStep } = await import("./booking-step");

const NY = "America/New_York";
// Tuesday Dec 22 and Wednesday Dec 23, 2026, in New York (UTC−5).
const OPTIONS: BookingOptions = {
  minutes: 30,
  timeZone: NY,
  booked: null,
  days: [
    { day: "2026-12-22", slots: ["2026-12-22T14:00:00.000Z", "2026-12-22T14:30:00.000Z", "2026-12-22T19:00:00.000Z"] },
    { day: "2026-12-23", slots: ["2026-12-23T15:00:00.000Z"] },
  ],
};

let root: Root | null = null;
let host: HTMLDivElement;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host?.remove();
  vi.clearAllMocks();
});

async function render() {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(<BookingStep address="fenwick-doyle" />));
}

const button = (name: string) => [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === name);
const times = () => [...host.querySelectorAll("[role=group]")[1]!.querySelectorAll("button")].map((b) => b.textContent);

describe("booking a consultation", () => {
  it("offers the open times on the attorney's clock, day by day", async () => {
    loadBooking.mockResolvedValue(OPTIONS);
    await render();
    expect(loadBooking).toHaveBeenCalledWith("fenwick-doyle");
    expect(host.textContent).toContain("Pick a time for a 30-minute consultation. Times are in New York time.");
    expect(button("Tue, Dec 22")?.getAttribute("aria-pressed")).toBe("true");
    expect(times()).toEqual(["9:00 AM", "9:30 AM", "2:00 PM"]);
    await act(async () => button("Wed, Dec 23")!.click());
    expect(times()).toEqual(["10:00 AM"]);
  });

  it("books the time picked and says when it is", async () => {
    loadBooking.mockResolvedValue(OPTIONS);
    bookTime.mockResolvedValue({ ok: true, booked: { startsAt: "2026-12-22T14:30:00.000Z", endsAt: "2026-12-22T15:00:00.000Z", timeZone: NY } });
    await render();
    expect(button("Pick a time")?.getAttribute("aria-disabled")).toBe("true");
    await act(async () => button("9:30 AM")!.click());
    await act(async () => button("Book Tue, Dec 22 at 9:30 AM")!.click());
    expect(bookTime).toHaveBeenCalledWith("fenwick-doyle", "2026-12-22T14:30:00.000Z");
    const booked = host.querySelector("[data-booked]")!;
    expect(booked.textContent).toContain("Your consultation is booked");
    expect(booked.textContent).toContain("Tuesday, December 22, 9:30 – 10 AM");
  });

  it("says a time was just taken, and reads the times again", async () => {
    loadBooking.mockResolvedValueOnce(OPTIONS).mockResolvedValueOnce({ ...OPTIONS, days: [{ ...OPTIONS.days[0]!, slots: ["2026-12-22T14:00:00.000Z"] }, OPTIONS.days[1]!] });
    bookTime.mockResolvedValue({ ok: false, error: "taken" });
    await render();
    await act(async () => button("9:30 AM")!.click());
    await act(async () => button("Book Tue, Dec 22 at 9:30 AM")!.click());
    expect(host.querySelector("[role=alert]")?.textContent).toBe("Someone booked that time a moment ago. Pick another.");
    expect(loadBooking).toHaveBeenCalledTimes(2);
    expect(times()).toEqual(["9:00 AM"]);
  });

  it("shows a booking already made, and nothing when there's nothing to book", async () => {
    loadBooking.mockResolvedValue({ ...OPTIONS, booked: { startsAt: "2026-12-23T15:00:00.000Z", endsAt: "2026-12-23T15:30:00.000Z", timeZone: NY } });
    await render();
    expect(host.querySelector("[data-booked]")?.textContent).toContain("Wednesday, December 23, 10 – 10:30 AM");
    act(() => root?.unmount());
    host.remove();
    loadBooking.mockResolvedValue(null);
    await render();
    expect(host.textContent).toBe("");
  });

  it("says when nothing is open", async () => {
    loadBooking.mockResolvedValue({ ...OPTIONS, days: [] });
    await render();
    expect(host.textContent).toContain("No times are open in the next two weeks.");
  });
});
