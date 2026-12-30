// @vitest-environment jsdom
import type { MyWeek, MyWeekRead, WeekPrepAnswer } from "@spector/core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";

/*
 * My week's panel (Calendar's AI, part 6): what code found, there as it opens, and what needs preparing, asked for only
 * with a press. The route is stood in for; server/calendar/my-week.test.ts runs the real one.
 */

const { MyWeekPanel } = await import("./my-week");

const DAYS = ["2026-12-13", "2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19"];
const matter = { id: "m1", name: "Bellhaven contract dispute" };
const TIMED = { allDay: false, startDate: null, endDate: null };
const WEEK: MyWeek = {
  days: DAYS,
  today: "2026-12-15",
  timeZone: "America/New_York",
  deadlines: [
    { id: "d1", at: null, title: "Reply papers due", day: "2026-12-14", overdue: true, backup: true, unverified: "pending", matter, client: null },
    { id: "d2", at: null, title: "Expert disclosure due", day: "2026-12-18", overdue: false, backup: false, unverified: null, matter: null, client: { id: "c1", name: "Bellhaven Marine Supply Inc." } },
  ],
  clashes: [
    {
      day: "2026-12-17",
      to: "2026-12-17",
      events: [
        { id: "e1", at: "2026-12-17T15:00:00.000Z", title: "Weekly review", ...TIMED, startsAt: "2026-12-17T15:00:00.000Z", endsAt: "2026-12-17T16:00:00.000Z", unanswered: false },
        { id: "e2", at: null, title: "Ridgeway board call", ...TIMED, startsAt: "2026-12-17T15:30:00.000Z", endsAt: "2026-12-17T16:00:00.000Z", unanswered: true },
      ],
    },
  ],
  full: [{ day: "2026-12-16", booked: 390, open: 480 }],
  tasks: Array.from({ length: 10 }, (_, i) => ({ id: `t${i}`, title: `Task ${i}`, dueAt: "2026-12-17T22:00:00.000Z", overdue: i === 0, matter, client: null })),
  cut: false,
};
const HEARING = { id: "h1", at: null, title: "Hearing: motion to compel", day: "2026-12-16" };
const READ: MyWeekRead = { week: WEEK, ahead: [HEARING, { id: "e2", at: null, title: "Ridgeway board call", day: "2026-12-17" }] };
const EMPTY: MyWeek = { ...WEEK, deadlines: [], clashes: [], full: [], tasks: [] };
const ANSWER: WeekPrepAnswer = {
  prep: {
    status: "answered",
    dropped: 1,
    items: [
      { event: HEARING, text: "The reply papers are with Sam Reyes.", unsure: ["$400"], records: [{ kind: "event", title: "Reply papers due", of: "Matter 2026-0001", href: "/calendar/event/d1" }] },
      { event: HEARING, text: "The exhibits aren't marked.", unsure: [], records: [{ kind: "task", title: "Mark the exhibits", of: "Matter 2026-0001", href: "/clients/tasks" }] },
    ],
  },
  notRead: ["Ridgeway Holdings LLC declined AI use, so Spector didn't read what's on for them."],
};

const fetched = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();
const [onClose, onFollow] = [vi.fn(), vi.fn()];
let read: MyWeekRead;
let prepared: () => Promise<Response>;
let root: Root | null = null;
/** Its own person each time: what was read is kept for the tab. */
let who = 0;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});
beforeEach(() => {
  who += 1;
  read = READ;
  prepared = async () => Response.json(ANSWER);
  vi.stubGlobal("fetch", fetched);
  fetched.mockImplementation(async (_, init) => (init?.method === "POST" ? prepared() : Response.json(read)));
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  vi.clearAllMocks();
});
const draw = async (stamp: unknown = "week", date = "2026-12-15") => act(async () => root!.render(<TooltipProvider><MyWeekPanel date={date} stamp={stamp} viewerId={`w${who}`} home="week" onClose={onClose} onFollow={onFollow} /></TooltipProvider>));
async function open() {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await draw();
}
const sheet = () => document.querySelector<HTMLElement>("[role='dialog']")!;
const region = (name: string) => sheet().querySelector<HTMLElement>(`section[aria-label="${name}"]`);
const button = (name: string) => [...sheet().querySelectorAll("button")].find((b) => b.textContent === name);
const link = (name: string) => [...sheet().querySelectorAll("a")].find((a) => a.textContent === name)!;
const posts = () => fetched.mock.calls.filter(([, init]) => init?.method === "POST");

describe("my week", () => {
  it("says what code found as it opens, and asks Spector nothing", async () => {
    await open();
    expect(fetched.mock.calls.map(([url]) => url)).toEqual(["/api/calendar/week?date=2026-12-15"]);
    expect(sheet().textContent!.replace(/\s/g, " ")).toContain("Dec 13 – 19");
    expect([...sheet().querySelectorAll("h3")].map((h) => h.textContent)).toEqual(["Deadlines", "Booked twice", "Little room left", "What needs preparing", "Tasks"]);
    expect(region("Deadlines")!.textContent).toBe("DeadlinesReply papers dueOverdue · Pending verification · Mon, Dec 14 · Bellhaven contract dispute · You're the backupExpert disclosure dueFri, Dec 18 · Bellhaven Marine Supply Inc.");
    expect(region("Booked twice")!.textContent).toContain("Thu, Dec 17Weekly review10 – 11 AMRidgeway board call10:30 – 11 AM · Not answered yet");
    expect(region("Little room left")!.textContent).toContain("Wed, Dec 166 h 30 min of your 8 h is booked");
    expect(region("Tasks")!.querySelectorAll("li")).toHaveLength(8);
    expect(link("2 more in My tasks").getAttribute("href")).toBe("/clients/tasks");
  });

  it("says both days of what has more than one, and the days a clash goes on for", async () => {
    const away = { id: "a", at: null, title: "Away", allDay: false, startsAt: "2026-12-14T14:00:00.000Z", endsAt: "2026-12-18T22:00:00.000Z", startDate: null, endDate: null, unanswered: false };
    const trial = { ...away, id: "t", title: "Trial", allDay: true, startsAt: null, endsAt: null, startDate: "2026-12-16", endDate: "2026-12-19" };
    read = { week: { ...EMPTY, clashes: [{ day: "2026-12-16", to: "2026-12-18", events: [away, trial] }, { day: "2026-12-17", to: "2026-12-17", events: [{ ...trial, id: "o", title: "Offsite", startDate: "2026-12-17", endDate: "2026-12-18" }, trial] }] }, ahead: null };
    await open();
    expect(region("Booked twice")!.textContent!.replace(/\s/g, " ")).toBe("Booked twiceWed, Dec 16 to Fri, Dec 18AwayMon, Dec 14, 9 AM to Fri, Dec 18, 5 PMTrialAll day, Wed, Dec 16 to Fri, Dec 18Thu, Dec 17OffsiteAll dayTrialAll day, Wed, Dec 16 to Fri, Dec 18");
    expect(link("Away").getAttribute("href")).toBe("/calendar?date=2026-12-16&event=a");
  });

  it("links each to its card on the calendar, one of a series by its own time, and gives way to it", async () => {
    await open();
    expect(link("Weekly review").getAttribute("href")).toBe("/calendar?date=2026-12-17&event=e1&at=2026-12-17T15%3A00%3A00.000Z");
    expect(link("Reply papers due").getAttribute("href")).toBe("/calendar?date=2026-12-14&event=d1");
    expect(link("Wed, Dec 16").getAttribute("href")).toBe("/calendar?view=day&date=2026-12-16");
    link("Reply papers due").addEventListener("click", (e) => e.preventDefault());
    await act(async () => link("Reply papers due").click());
    expect(onFollow.mock.calls[0]![0]).toMatchObject({ id: "d1", at: null });
  });

  it("asks what needs preparing with a press, once, and says it under each event with its records", async () => {
    await open();
    expect(region("What needs preparing")!.textContent).toContain("2 of the events you have ahead");
    await act(async () => button("Find what's still open")!.click());
    expect(posts()).toHaveLength(1);
    expect(posts()[0]![0]).toBe("/api/calendar/week");
    expect(JSON.parse(String(posts()[0]![1]!.body))).toEqual({ date: "2026-12-15" });
    const said = region("What needs preparing")!;
    expect(said.textContent!.match(/Hearing: motion to compel/g)).toHaveLength(1);
    expect(said.textContent).toContain("The reply papers are with Sam Reyes.");
    expect(said.textContent).toContain("Check against where it comes from: $400");
    expect(said.querySelector("a[href='/calendar/event/d1']")).not.toBeNull();
    expect(said.textContent).toContain("One point was left out");
    expect(said.textContent).toContain("Ridgeway Holdings LLC declined AI use");
    expect(said.textContent).toMatch(/Only you can see this, and it isn't saved\./);
    // Closed and opened, it's still there: nothing is asked again until they say so.
    act(() => root!.unmount());
    await open();
    expect(region("What needs preparing")!.textContent).toContain("The exhibits aren't marked.");
    expect(posts()).toHaveLength(1);
    await act(async () => button("Look again")!.click());
    expect(posts()).toHaveLength(2);
  });

  it("is read again when the calendar is, and what was said of other events goes", async () => {
    await open();
    await act(async () => button("Find what's still open")!.click());
    read = { week: { ...WEEK, deadlines: [] }, ahead: [{ ...HEARING, day: "2026-12-18" }] };
    await draw("changed");
    expect(region("Deadlines")).toBeNull();
    expect(region("What needs preparing")!.textContent).not.toContain("The reply papers");
    expect(region("What needs preparing")!.textContent).toContain("the next event you have ahead");
  });

  it("stops when asked, and when it's closed", async () => {
    let signal: AbortSignal | undefined;
    fetched.mockImplementation(async (_, init) => {
      if (init?.method !== "POST") return Response.json(read);
      signal = init.signal!;
      return new Promise((_, no) => signal!.addEventListener("abort", () => no(new Error("aborted"))));
    });
    await open();
    await act(async () => button("Find what's still open")!.click());
    expect(region("What needs preparing")!.textContent).toContain("Reading what's on file…");
    await act(async () => button("Stop")!.click());
    expect(region("What needs preparing")!.textContent).toContain("Stopped.");
    await act(async () => button("Try again")!.click());
    expect(signal!.aborted).toBe(false);
    act(() => root!.unmount());
    expect(signal!.aborted).toBe(true);
  });

  it("stops what was asked of other events, and never shows one week under another's name", async () => {
    const signals: AbortSignal[] = [];
    fetched.mockImplementation(async (_, init) => {
      if (init?.method !== "POST") return Response.json(read);
      signals.push(init.signal!);
      return new Promise((_, no) => init.signal!.addEventListener("abort", () => no(new Error("aborted"))));
    });
    await open();
    await act(async () => button("Find what's still open")!.click());
    read = { ...READ, ahead: [{ ...HEARING, title: "Hearing, moved" }] };
    await draw("changed");
    expect(signals.map((s) => s.aborted)).toEqual([true]);
    await act(async () => button("Find what's still open")!.click());
    act(() => root!.unmount());
    expect(signals.map((s) => s.aborted)).toEqual([true, true]);

    fetched.mockImplementation(async (url) => (url.includes("2026-12-15") ? Response.json(READ) : Response.json({ error: "Your week couldn't be read. Try again." }, { status: 500 })));
    await open();
    expect(region("Deadlines")).not.toBeNull();
    await draw("week", "2026-12-21");
    expect(region("Deadlines")).toBeNull();
    expect(sheet().textContent!.replace(/\s/g, " ")).not.toContain("Dec 13 – 19");
    expect(sheet().querySelector("[role='alert']")!.textContent).toBe("Your week couldn't be read. Try again.");
  });

  it("offers nothing to ask when Spector can't be, or nothing is ahead, and says so of a clear week", async () => {
    for (const ahead of [null, []]) {
      read = { week: EMPTY, ahead };
      await open();
      expect(sheet().textContent).toContain("No deadlines, double bookings, full days or tasks of yours this week.");
      expect(region("What needs preparing")).toBeNull();
      act(() => root!.unmount());
    }
  });

  it.each([
    ["nothing", [], "Nothing on file is still open before these events."],
    // Not everything was read, so it can't be said of all of it.
    ["nothing", ["Tasks couldn't be read right now."], "Spector found nothing still open in what it read."],
    ["unread", ["Ridgeway Holdings LLC declined AI use, so Spector didn't read what's on for them."], "Spector didn't read for any of these events."],
    ["unbacked", [], "couldn't show where it comes from"],
    ["refused", [], "Spector couldn't look through this week."],
  ] as const)("says so when it comes back %s, with %j not read", async (status, notRead, words) => {
    prepared = async () => Response.json({ prep: { status }, notRead });
    await open();
    await act(async () => button("Find what's still open")!.click());
    expect(region("What needs preparing")!.textContent).toContain(words);
    for (const line of notRead) expect(region("What needs preparing")!.textContent).toContain(line);
  });

  it("says when as much came back as is listed at once", async () => {
    prepared = async () => Response.json({ ...ANSWER, prep: { ...ANSWER.prep, full: true } });
    await open();
    await act(async () => button("Find what's still open")!.click());
    expect(region("What needs preparing")!.textContent).toContain("there may be more");
  });

  it("says why it couldn't be read or asked, with a way to try again", async () => {
    fetched.mockImplementation(async () => Response.json({ error: "Your week couldn't be read. Try again." }, { status: 500 }));
    await open();
    expect(sheet().querySelector("[role='alert']")!.textContent).toBe("Your week couldn't be read. Try again.");
    fetched.mockImplementation(async (_, init) => (init?.method === "POST" ? Response.json({ error: "You've reached today's limit." }, { status: 429 }) : Response.json(read)));
    await act(async () => button("Try again")!.click());
    expect(region("Deadlines")).not.toBeNull();
    await act(async () => button("Find what's still open")!.click());
    expect(region("What needs preparing")!.textContent).toContain("You've reached today's limit.");
    expect(button("Try again")).toBeDefined();
  });
});
