// @vitest-environment jsdom
import type { DayThing, DayTime } from "@spector/core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";

/* Time from one's own day, on screen (M5, Slice 6c). The actions are stood in for; server/billing/day.test.ts runs them. */
const { notify, refresh, push, readDayTime, recordDayTime } = vi.hoisted(() => ({ notify: vi.fn(), refresh: vi.fn(), push: vi.fn(), readDayTime: vi.fn(), recordDayTime: vi.fn() }));
vi.mock("../shell/shell-context", () => ({ useShell: () => ({ notify }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push }) }));
vi.mock("@/app/(paper)/(app)/invoices/time/day-actions", () => ({ readDayTime, recordDayTime }));
const { DaySheet } = await import("./day-sheet");

const week = ["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27"];
const thing = (over: Partial<DayThing> = {}): DayThing => ({
  kind: "event",
  id: "e1",
  matterId: "m1",
  what: "Hearing",
  title: "Motion to compel",
  href: "/calendar?date=2026-12-22&event=e1",
  from: "2026-12-22T15:00:00.000Z",
  to: "2026-12-22T16:30:00.000Z",
  length: 90,
  words: "Attended hearing",
  minutes: 90,
  sameTime: null,
  ...over,
});
const doc = thing({ kind: "document", id: "d1", what: "Document", title: "Answer", href: "/docs/d1", from: "2026-12-22T18:00:00.000Z", to: "2026-12-22T20:00:00.000Z", length: null, minutes: null, words: "Worked on Answer" });
const lease = thing({ kind: "meeting", id: "s1", matterId: "m2", what: "Meeting", title: "Rent review", from: "2026-12-22T15:30:00.000Z", minutes: null, words: "Meeting", sameTime: { title: "Motion to compel", matterId: "m1" } });
const day = (things: DayThing[], over: Partial<DayTime> = {}): DayTime => ({
  day: "2026-12-22",
  today: "2026-12-23",
  timeZone: "America/New_York",
  matters: [
    { id: "m1", label: "2026-0001 Contract dispute", clientName: "Bellhaven", logged: 0 },
    { id: "m2", label: "2026-0002 Office lease", clientName: "Halden", logged: 30 },
  ].filter((m) => things.some((t) => t.matterId === m.id)),
  things,
  ...over,
});

let root: Root;
let host: HTMLElement;
const sheet = () => document.querySelector<HTMLElement>('[role="dialog"]')!;
const labelled = <T extends HTMLElement>(label: string) => sheet().querySelector<T>(`[aria-label="${label}"]`)!;
const button = (text: string, within: ParentNode = document) => [...within.querySelectorAll("button")].find((b) => b.textContent!.includes(text))!;
const click = (el: HTMLElement) => act(async () => el.click());
const type = (label: string, value: string) =>
  act(async () => {
    const el = labelled<HTMLInputElement | HTMLTextAreaElement>(label);
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
const open = async (on = "2026-12-22") => {
  await act(async () =>
    root.render(
      <TooltipProvider>
        <DaySheet me="u1" day={on} week={week} />
      </TooltipProvider>,
    ),
  );
  await click(button("From your day"));
};

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  vi.resetAllMocks();
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  readDayTime.mockResolvedValue({ ok: true, time: day([thing(), doc, lease]) });
  recordDayTime.mockResolvedValue({ ok: true });
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

describe("time from one's own day", () => {
  it("shows what was done by matter, with the hours that were measured, when it was, and what it ran beside", async () => {
    await open();
    expect(readDayTime).toHaveBeenCalledWith("2026-12-22");
    const text = sheet().textContent!.replace(/\s/g, " ");
    expect(text).toContain("Tuesday, Dec 22, 2026");
    expect(text).toMatch(/Hearing, 10:00 – 11:30 AM · Motion to compel/);
    // How long a document was open isn't how long anybody worked.
    expect(text).toMatch(/Document, saved 1:00 – 3:00 PM · Answer/);
    expect(text).toMatch(/Rent review.* · at the same time as Motion to compel \(2026-0001 Contract dispute\)/);
    expect(text).toContain("0.5 h logged already");
    expect(labelled<HTMLInputElement>("Hours for Motion to compel").value).toBe("1.5");
    expect(labelled<HTMLInputElement>("Hours for Answer").value).toBe("");
    expect(labelled<HTMLInputElement>("Hours for Rent review").value).toBe("");
    expect(button("Record", sheet()).textContent).toBe("Record 1 entry, 1.5 h");
  });

  it("records what has hours, in the words as they stand, and leaves the rest", async () => {
    await open();
    await type("Hours for Answer", "2h15m");
    await type("What you did for Answer", " Drafted the counterclaims ");
    await click(button("Record 2 entries, 3.75 h", sheet()));
    expect(recordDayTime).toHaveBeenCalledWith({
      me: "u1",
      day: "2026-12-22",
      logged: { m1: 0, m2: 30 },
      entries: [
        { kind: "event", id: "e1", matterId: "m1", minutes: 90, words: "Attended hearing" },
        { kind: "document", id: "d1", matterId: "m1", minutes: 135, words: "Drafted the counterclaims" },
      ],
    });
    expect(notify).toHaveBeenCalledWith("Recorded 2 entries, 3.75 h");
    expect(refresh).toHaveBeenCalled();
    expect(sheet()).toBeNull();
  });

  it("has nothing to record when no hours are left, and goes to the first field that needs another look", async () => {
    await open();
    await type("Hours for Motion to compel", "");
    expect(button("Record", sheet()).disabled).toBe(true);
    await type("Hours for Answer", "soon");
    await click(button("Record", sheet()));
    expect(recordDayTime).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(labelled("Hours for Answer"));
    expect(sheet().querySelector('[role="alert"]')!.textContent).toMatch(/^Enter the time as 1\.5/);
    await type("Hours for Answer", "1");
    expect(sheet().querySelector('[role="alert"]')).toBeNull();
    await type("What you did for Answer", " ");
    await click(button("Record", sheet()));
    expect(document.activeElement).toBe(labelled("What you did for Answer"));
    expect(recordDayTime).not.toHaveBeenCalled();
  });

  it("says when some of it was logged elsewhere, takes that away, and keeps what was typed for the rest", async () => {
    recordDayTime.mockResolvedValue({ ok: false, message: "Some of this was logged or changed since you opened it, so nothing was recorded. Check what's left.", time: day([doc]) });
    await open();
    await type("Hours for Answer", "2");
    await click(button("Record 2 entries", sheet()));
    expect(sheet().querySelector('[role="alert"]')!.textContent).toMatch(/^Some of this was logged/);
    expect(labelled("Hours for Motion to compel")).toBeNull();
    expect(labelled<HTMLInputElement>("Hours for Answer").value).toBe("2");
    expect(button("Record", sheet()).textContent).toBe("Record 1 entry, 2.0 h");
    expect(notify).not.toHaveBeenCalled();
  });

  it("goes to another day and back with what was typed still there, never past today, and shows the week it recorded in", async () => {
    await open("2026-12-21");
    expect(labelled<HTMLButtonElement>("The day after").disabled).toBe(false);
    readDayTime.mockResolvedValue({ ok: true, time: day([doc], { day: "2026-12-20" }) });
    await click(labelled("The day before"));
    await type("Hours for Answer", "3");
    readDayTime.mockResolvedValue({ ok: true, time: day([], { day: "2026-12-23" }) });
    for (let i = 0; i < 3; i++) await click(labelled("The day after"));
    expect(readDayTime).toHaveBeenLastCalledWith("2026-12-23");
    expect(labelled<HTMLButtonElement>("The day after").disabled).toBe(true);
    expect(sheet().textContent).toContain("Nothing left to log for this day.");
    readDayTime.mockResolvedValue({ ok: true, time: day([doc], { day: "2026-12-20" }) });
    for (let i = 0; i < 3; i++) await click(labelled("The day before"));
    expect(labelled<HTMLInputElement>("Hours for Answer").value).toBe("3");
    await click(button("Record 1 entry", sheet()));
    // The 20th isn't in the week behind the sheet.
    expect(push).toHaveBeenCalledWith("/invoices/time?week=2026-12-20");
  });

  it("gives the keyboard back to its button when it closes", async () => {
    for (const close of [() => click(button("Cancel", sheet())), () => act(async () => void document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })))]) {
      await open();
      expect(sheet().contains(document.activeElement)).toBe(true);
      await close();
      expect(sheet()).toBeNull();
      await act(async () => new Promise((done) => setTimeout(done)));
      expect(document.activeElement).toBe(button("From your day"));
    }
  });

  it("says when a day can't be read, and tries again", async () => {
    readDayTime.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await open();
    expect(sheet().querySelector('[role="alert"]')!.textContent).toBe("You're offline. Try again when you're back.");
    await click(button("Try again", sheet()));
    expect(labelled("Hours for Motion to compel")).not.toBeNull();
    // Whether an answer that never came was saved isn't known, so it doesn't say that it wasn't.
    recordDayTime.mockRejectedValue(new TypeError("Failed to fetch"));
    await click(button("Record 1 entry", sheet()));
    expect(sheet().querySelector('[role="alert"]')!.textContent).toMatch(/^We couldn't tell whether it was recorded\./);
  });
});
