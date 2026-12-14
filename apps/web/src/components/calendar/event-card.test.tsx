// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { BusyBlock, WeekEvent } from "@/server/calendar/week";

const openRecord = vi.fn();
vi.mock("@/components/shell/shell-context", () => ({ useShell: () => ({ notify: vi.fn(), openRecord }) }));

const { EventCard } = await import("./event-card");
type Target = Parameters<typeof EventCard>[0]["target"];

const NY = "America/New_York";
const DANA = "5eed0000-0000-4000-8000-00000000da7a";
const SAM = "5eed0000-0000-4000-8000-000000005a77";

const HEARING: WeekEvent = {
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
  videoUrl: "https://meet.example/bellhaven-hearing",
  description: "Bring the exhibit binder.\nArgue the privilege log first.",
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
};

const DEPOSITION: WeekEvent = {
  ...HEARING,
  id: "e2",
  kind: "deposition",
  title: "Deposition of the harbor master",
  location: null,
  videoUrl: null,
  description: null,
  court: null,
  judge: null,
  courtroom: null,
  deponent: "Martin Hale",
  courtReporter: "Lakeside Reporting Services",
};

const BUSY: BusyBlock = {
  key: "b1",
  calendar: `member:${SAM}`,
  who: { id: SAM, name: "Sam Reyes" },
  allDay: false,
  startsAt: "2026-12-15T20:00:00.000Z",
  endsAt: "2026-12-15T20:30:00.000Z",
  startDate: null,
  endDate: null,
};

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

let root: Root | undefined;
let host: HTMLDivElement;
beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  host?.remove();
});

const tick = () => new Promise((r) => setTimeout(r, 0));
/** Radix listens for a click away, and hands focus back, a tick after it opens or closes. */
const settle = () => act(async () => {
  await tick();
  await tick();
});

/** Two event blocks, and the card they open: as the week grid holds them. */
function Harness({ open }: { open: (from: HTMLElement) => NonNullable<Target> }) {
  const [target, setTarget] = useState<Target>(null);
  return (
    <TooltipProvider>
      <button type="button" data-event-id="a" onClick={(e) => setTarget(open(e.currentTarget))}>
        block
      </button>
      <button type="button" data-event-id="b" onClick={(e) => setTarget({ type: "event", event: DEPOSITION, from: e.currentTarget })}>
        another block
      </button>
      <div data-elsewhere>elsewhere</div>
      <EventCard target={target} timeZone={NY} onClose={() => setTarget(null)} />
    </TooltipProvider>
  );
}

/** A press as a mouse makes one: the card waits for the click before it closes. */
function press(el: Element) {
  for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) el.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0 }));
}

async function openCard(open: (from: HTMLElement) => NonNullable<Target>) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(<Harness open={open} />));
  const block = host.querySelector<HTMLButtonElement>("[data-event-id='a']")!;
  await act(async () => {
    block.focus();
    block.click();
  });
  await settle();
  return { block, card: () => document.querySelector<HTMLElement>("[role='dialog']") };
}

const event = (e: WeekEvent) => (from: HTMLElement) => ({ type: "event" as const, event: e, from });

describe("EventCard", () => {
  it("shows a hearing's kind, title, time, place, video link, records, organizer, court and description", async () => {
    const { card } = await openCard(event(HEARING));
    const dialog = card()!;
    expect(dialog.getAttribute("aria-labelledby")).toBeTruthy();
    expect(document.getElementById(dialog.getAttribute("aria-labelledby")!)!.textContent).toBe("Hearing: motion to compel");
    expect(dialog.textContent).toContain("Hearing");
    expect(dialog.textContent).toContain("Wednesday, December 16 · 9:30 – 10:30 AM");
    expect(dialog.textContent).toContain("Courthouse, Room 412");
    const join = [...dialog.querySelectorAll("a")].find((a) => a.textContent === "Join")!;
    expect(join.getAttribute("href")).toBe("https://meet.example/bellhaven-hearing");
    expect(join.getAttribute("target")).toBe("_blank");
    expect(join.getAttribute("rel")).toContain("noopener");
    expect(dialog.textContent).toContain("Organized by Dana Okafor");
    const details = Object.fromEntries([...dialog.querySelectorAll("dt")].map((dt) => [dt.textContent, dt.nextElementSibling!.textContent]));
    expect(details).toEqual({ Court: "New York County Supreme Court", Judge: "Hon. Ellen Marsh", Courtroom: "Part 48, Courtroom 412" });
    expect(dialog.textContent).toContain("Bring the exhibit binder.");
    expect(dialog.querySelector("[data-other-zone]")).toBeNull();

  });

  it("opens the matter's or client's record from its chip, and gives way to it", async () => {
    const { block, card } = await openCard(event(HEARING));
    const chip = (name: string) => [...card()!.querySelectorAll("button")].find((b) => b.textContent === name)!;
    await act(async () => chip("Bellhaven contract dispute").click());
    expect(openRecord).toHaveBeenLastCalledWith({ kind: "matter", id: "m1", label: "Bellhaven contract dispute" });
    await settle();
    expect(card()).toBeNull();
    await act(async () => block.click());
    await settle();
    await act(async () => chip("Bellhaven Marine Supply Inc.").click());
    expect(openRecord).toHaveBeenLastCalledWith({ kind: "client", id: "c1", label: "Bellhaven Marine Supply Inc." });
  });

  it("shows a deposition's deponent and court reporter, and leaves out what it doesn't have", async () => {
    const { card } = await openCard(event(DEPOSITION));
    const dialog = card()!;
    const details = Object.fromEntries([...dialog.querySelectorAll("dt")].map((dt) => [dt.textContent, dt.nextElementSibling!.textContent]));
    expect(details).toEqual({ Deponent: "Martin Hale", "Court reporter": "Lakeside Reporting Services" });
    expect(dialog.querySelector("a")).toBeNull();
    expect(dialog.textContent).not.toContain("Courthouse");
  });

  it("adds the times in the event's own zone only when they differ from the firm's", async () => {
    const { card } = await openCard(event({ ...HEARING, timeZone: "America/Chicago" }));
    expect(card()!.querySelector("[data-other-zone]")!.textContent).toBe("8:30 – 9:30 AM Chicago");
  });

  it("closes on Esc and gives focus back to the event", async () => {
    const { block, card } = await openCard(event(HEARING));
    expect(card()!.contains(document.activeElement)).toBe(true);
    await act(async () => {
      document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    await settle();
    expect(card()).toBeNull();
    expect(document.activeElement).toBe(block);
  });

  it("closes on a click away and gives focus back to the event", async () => {
    const { block, card } = await openCard(event(HEARING));
    await act(async () => {
      press(host.querySelector("[data-elsewhere]")!);
    });
    await settle();
    expect(card()).toBeNull();
    expect(document.activeElement).toBe(block);
  });

  it("moves to another event when that one is clicked", async () => {
    const { card } = await openCard(event(HEARING));
    const other = host.querySelector<HTMLButtonElement>("[data-event-id='b']")!;
    await act(async () => {
      other.focus();
      press(other);
    });
    await settle();
    const dialog = card()!;
    expect(document.getElementById(dialog.getAttribute("aria-labelledby")!)!.textContent).toBe("Deposition of the harbor master");
    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  it("says only Busy and whose for a busy block", async () => {
    const { card } = await openCard((from) => ({ type: "busy", busy: BUSY, from }));
    const dialog = card()!;
    expect(document.getElementById(dialog.getAttribute("aria-labelledby")!)!.textContent).toBe("Busy");
    expect(dialog.textContent!.replace(/\s+/g, "")).toBe("BusySamReyes");
    expect([...dialog.querySelectorAll("a, button")].map((b) => b.getAttribute("aria-label"))).toEqual(["Close"]);
  });
});
