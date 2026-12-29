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
  guests: [],
  myResponse: null,
  seriesId: null,
  occurrence: null,
  repeat: null,
  firstOccurrence: false,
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

const DEADLINE: WeekEvent = {
  ...HEARING,
  id: "e3",
  kind: "deadline",
  title: "Opposition due",
  allDay: true,
  startsAt: null,
  endsAt: null,
  startDate: "2026-12-17",
  endDate: "2026-12-18",
  location: null,
  videoUrl: null,
  description: null,
  court: null,
  judge: null,
  courtroom: null,
  deadline: {
    responsible: { id: DANA, name: "Dana Okafor" },
    backup: { id: SAM, name: "Sam Reyes" },
    rule: "CPLR 2214(b)",
    triggerEvent: "Motion served",
    triggerDate: "2026-11-26",
    countDays: 21,
    done: null,
    critical: false,
    jurisdiction: null,
    triggerSource: null,
    review: null,
  },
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

type CardProps = Partial<Omit<Parameters<typeof EventCard>[0], "target" | "onClose">>;

/** Two event blocks, and the card they open: as the week grid holds them. */
function Harness({ open, props }: { open: (from: HTMLElement) => NonNullable<Target>; props?: CardProps }) {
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
      <EventCard target={target} timeZone={NY} onClose={() => setTarget(null)} {...props} />
    </TooltipProvider>
  );
}

/** A press as a mouse makes one: the card waits for the click before it closes. */
function press(el: Element) {
  for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) el.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0 }));
}

async function openCard(open: (from: HTMLElement) => NonNullable<Target>, props?: CardProps) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(<Harness open={open} props={props} />));
  const block = host.querySelector<HTMLButtonElement>("[data-event-id='a']")!;
  await act(async () => {
    block.focus();
    block.click();
  });
  await settle();
  return { block, card: () => document.querySelector<HTMLElement>("[role='dialog']") };
}

const event = (e: WeekEvent) => (from: HTMLElement) => ({ type: "event" as const, event: e, from });

it("opens beside its event, or below it on a phone, where there's no room beside it", async () => {
  await openCard(event(HEARING));
  expect(document.querySelector("[data-side]")?.getAttribute("data-side")).toBe("right");
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
  const width = vi.spyOn(window, "innerWidth", "get").mockReturnValue(375);
  try {
    await openCard(event(HEARING));
    expect(document.querySelector("[data-side]")?.getAttribute("data-side")).toBe("bottom");
  } finally {
    width.mockRestore();
  }
});

describe("what Spector does for a meeting", () => {
  const labels = (card: HTMLElement) => [...card.querySelectorAll("button")].map((b) => b.textContent);
  const button = (card: HTMLElement, name: string) => [...card.querySelectorAll("button")].find((b) => b.textContent === name);
  const RECAP = "A recap, and what it left to do, can be drafted from its notes.";
  /** The browser's clock, which the card goes by once it's open. */
  const openAt = (e: WeekEvent, props: CardProps) => {
    vi.setSystemTime(new Date(props.now!));
    return openCard(event(e), props);
  };
  beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"] }));
  afterEach(() => void vi.useRealTimers());
  const BEFORE = { now: "2026-12-16T14:00:00.000Z", today: "2026-12-16" };
  const AFTER = { now: "2026-12-16T15:31:00.000Z", today: "2026-12-16" };

  it("offers the prep brief of one that isn't over and is on a matter or a client, and gives way to it", async () => {
    const onPrep = vi.fn();
    const { card } = await openAt(HEARING, { onPrep, onMeeting: vi.fn(), recap: true, ...BEFORE });
    expect(card()!.textContent).not.toContain(RECAP);
    await act(async () => button(card()!, "Prep brief")!.click());
    expect(onPrep).toHaveBeenCalledExactlyOnceWith(HEARING);
  });

  it("offers it while the meeting is going on, and on its last day when it's all day", async () => {
    const { card } = await openAt(HEARING, { onPrep: vi.fn(), now: "2026-12-16T15:29:00.000Z", today: "2026-12-16" });
    expect(labels(card()!)).toContain("Prep brief");
    act(() => root!.unmount());
    host.remove();
    const allDay: WeekEvent = { ...HEARING, allDay: true, startsAt: null, endsAt: null, startDate: "2026-12-16", endDate: "2026-12-17" };
    const again = await openAt(allDay, { onPrep: vi.fn(), ...AFTER });
    expect(labels(again.card()!)).toContain("Prep brief");
  });

  it.each<[string, WeekEvent, CardProps]>([
    ["is over", HEARING, { onPrep: vi.fn(), ...AFTER }],
    ["is on nothing", { ...HEARING, matter: null, client: null }, { onPrep: vi.fn(), ...BEFORE }],
    ["is a deadline", DEADLINE, { onPrep: vi.fn(), ...BEFORE }],
    ["is there while the switch is off", HEARING, { onMeeting: vi.fn(), ...BEFORE }],
  ])("doesn't for one that %s", async (_, e, props) => {
    const { card } = await openAt(e, props);
    expect(labels(card()!)).not.toContain("Prep brief");
  });

  it("goes by the time now, not when the page was read", async () => {
    vi.setSystemTime(new Date(AFTER.now));
    const { card } = await openCard(event(HEARING), { onPrep: vi.fn(), onMeeting: vi.fn(), recap: true, ...BEFORE });
    expect(labels(card()!)).not.toContain("Prep brief");
    expect(card()!.textContent).toContain(RECAP);
  });

  it("says what the notes of one that's over are for, only when Meetings drafts a recap", async () => {
    const { card } = await openAt(HEARING, { onMeeting: vi.fn(), recap: true, ...AFTER });
    expect(card()!.textContent).toContain(RECAP);
    expect(labels(card()!)).toContain("Meeting notes");
    act(() => root!.unmount());
    host.remove();
    const off = await openAt(HEARING, { onMeeting: vi.fn(), ...AFTER });
    expect(off.card()!.textContent).not.toContain(RECAP);
    expect(labels(off.card()!)).toContain("Meeting notes");
  });
});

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

  it("says how a repeating event repeats, under its time", async () => {
    const { card } = await openCard(event(HEARING));
    expect(card()!.querySelector("[data-repeat]")).toBeNull();
    act(() => root?.unmount());
    document.body.innerHTML = "";
    // Wednesday, Dec 16: a series that leaves its weekday to the start says Wednesday.
    const weekly = await openCard(event({ ...HEARING, seriesId: "e1", occurrence: HEARING.startsAt, repeat: "FREQ=WEEKLY" }));
    expect(weekly.card()!.querySelector("[data-repeat]")!.textContent).toBe("Weekly on Wednesday");
    act(() => root?.unmount());
    document.body.innerHTML = "";
    const custom = await openCard(event({ ...HEARING, seriesId: "e1", occurrence: HEARING.startsAt, repeat: "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;COUNT=6" }));
    expect(custom.card()!.querySelector("[data-repeat]")!.textContent).toBe("Every 2 weeks on Monday and Wednesday, 6 times");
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

describe("EventCard, Duplicate", () => {
  const duplicate = (dialog: HTMLElement) => dialog.querySelector<HTMLButtonElement>("[aria-label='Duplicate event']");

  it("copies any event the person can read, theirs or not, but never a deadline", async () => {
    const onDuplicate = vi.fn();
    const { card } = await openCard(event(HEARING), { onDuplicate });
    await act(async () => duplicate(card()!)!.click());
    expect(onDuplicate).toHaveBeenCalledWith(HEARING);
    act(() => root?.unmount());
    host.remove();
    const again = await openCard(event(DEADLINE), { onDuplicate, today: "2026-12-14" });
    expect(again.card()!.querySelector("[aria-label^='Duplicate']")).toBeNull();
  });
});

describe("EventCard, Meeting notes (M7, slice 3)", () => {
  const notesButton = (dialog: HTMLElement) => [...dialog.querySelectorAll("button")].find((b) => b.textContent === "Meeting notes");

  it("opens a meeting's, hearing's, deposition's or consultation's notes, never a deadline's", async () => {
    const onMeeting = vi.fn();
    const { card } = await openCard(event(HEARING), { onMeeting });
    await act(async () => notesButton(card()!)!.click());
    expect(onMeeting).toHaveBeenCalledWith(HEARING);
    act(() => root?.unmount());
    host.remove();
    const again = await openCard(event(DEADLINE), { onMeeting, today: "2026-12-14" });
    expect(notesButton(again.card()!)).toBeUndefined();
  });

  it("offers nothing when the calendar doesn't open meetings", async () => {
    const { card } = await openCard(event(HEARING));
    expect(notesButton(card()!)).toBeUndefined();
  });
});

describe("EventCard, for a deadline", () => {
  const text = (el: Element) => el.textContent!.replace(/\s+/g, " ");
  const button = (name: string) => [...document.querySelectorAll("button")].find((b) => b.textContent === name || b.getAttribute("aria-label") === name);

  it("says how far off it is, what it counts from, its rule, its people and its reminders", async () => {
    const { card } = await openCard(event(DEADLINE), { today: "2026-12-14" });
    const dialog = text(card()!);
    expect(dialog).toContain("Thursday, December 17");
    expect(dialog).toContain("Due in 3 days");
    expect(dialog).toContain("21 days after Motion served (Nov 26, 2026)");
    expect(dialog).toContain("CPLR 2214(b)");
    expect(dialog).toContain("Dana Okafor, responsible. Sam Reyes, backup.");
    expect(dialog).toContain("Reminders 7, 3 and 1 days before, and that morning");
    // Read only: no Mark done, no Edit or Delete.
    expect(button("Mark done")).toBeUndefined();
    expect([...card()!.querySelectorAll("button")].map((b) => b.getAttribute("aria-label")).filter(Boolean)).toEqual(["Close"]);
  });

  it("says when it's overdue, and when it has no backup or count", async () => {
    const lone = { ...DEADLINE, deadline: { ...DEADLINE.deadline!, backup: null, triggerEvent: null, triggerDate: null, countDays: null, rule: null } };
    const { card } = await openCard(event(lone), { today: "2026-12-19" });
    const dialog = card()!;
    expect(dialog.querySelector("[data-due]")!.textContent).toBe("2 days overdue");
    expect(dialog.querySelector("[data-due]")!.className).toContain("text-danger");
    expect(text(dialog)).toContain("Dana Okafor, responsible. No backup.");
    expect(text(dialog)).not.toContain("days after");
  });

  it("offers Mark done to its people", async () => {
    const onDone = vi.fn();
    await openCard(event(DEADLINE), { today: "2026-12-14", canEdit: () => true, onDone });
    expect(button("Edit deadline")).toBeDefined();
    await act(async () => button("Mark done")!.click());
    expect(onDone).toHaveBeenCalledWith(DEADLINE, true);
  });

  it("says who marked it done and when, with Mark not done, and stops saying it reminds", async () => {
    const onDone = vi.fn();
    const done = { ...DEADLINE, deadline: { ...DEADLINE.deadline!, done: { at: "2026-12-10T20:00:00.000Z", by: { id: SAM, name: "Sam Reyes" } } } };
    const { card } = await openCard(event(done), { today: "2026-12-14", viewerId: DANA, canEdit: () => true, onDone });
    expect(text(card()!)).toContain("Done by Sam Reyes on Dec 10");
    expect(card()!.querySelector("[data-due]")).toBeNull();
    expect(text(card()!)).not.toContain("Reminders");
    await act(async () => button("Mark not done")!.click());
    expect(onDone).toHaveBeenCalledWith(done, false);
  });

  it("says you, when you marked it done", async () => {
    const done = { ...DEADLINE, deadline: { ...DEADLINE.deadline!, done: { at: "2026-12-10T20:00:00.000Z", by: { id: SAM, name: "Sam Reyes" } } } };
    const { card } = await openCard(event(done), { today: "2026-12-14", viewerId: SAM });
    expect(text(card()!)).toContain("Done by you on Dec 10");
  });

  it("asks why before it deletes, from the button or the Delete key", async () => {
    const onDelete = vi.fn();
    const { card } = await openCard(event(DEADLINE), { today: "2026-12-14", canEdit: () => true, onDelete });
    const ask = () => [...document.querySelectorAll("[role='dialog']")].find((d) => d.textContent!.includes("Delete deadline?")) ?? null;

    await act(async () => button("Delete deadline")!.click());
    await settle();
    expect(ask()).not.toBeNull();
    expect(onDelete).not.toHaveBeenCalled();
    // Cards float above dialogs, so the card steps out of sight while its dialog asks.
    expect(card()!.style.visibility).toBe("hidden");
    // Cancel leaves the deadline and its card as they were.
    await act(async () => button("Cancel")!.click());
    await settle();
    expect(ask()).toBeNull();
    expect(card()).not.toBeNull();
    expect(card()!.style.visibility).toBe("");

    await act(async () => {
      card()!.focus();
      card()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true }));
    });
    await settle();
    const reason = ask()!.querySelector("textarea")!;
    const confirm = [...ask()!.querySelectorAll("button")].find((b) => b.textContent === "Delete deadline")!;
    expect(confirm.disabled).toBe(true);
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
      set.call(reason, "  Entered twice  ");
      reason.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(confirm.disabled).toBe(false);
    await act(async () => confirm.click());
    expect(onDelete).toHaveBeenCalledWith(DEADLINE, "Entered twice");
  });
});

describe("EventCard, with guests", () => {
  const PRIYA = "5eed0000-0000-4000-8000-0000000097a1";
  const RAVI = "5eed0000-0000-4000-8000-00000000ab12";
  const INVITED: WeekEvent = {
    ...HEARING,
    guests: [
      { id: PRIYA, name: "Priya Natarajan", response: "no", note: "In court all morning" },
      { id: RAVI, name: "Ravi Shah", response: "needs_action", note: null },
      { id: SAM, name: "Sam Reyes", response: "yes", note: null },
    ],
  };
  const text = (el: Element) => el.textContent!.replace(/\s+/g, " ");
  const button = (name: string) => [...document.querySelectorAll("button")].find((b) => b.textContent === name || b.getAttribute("aria-label") === name);
  const noteBox = () => document.querySelector<HTMLInputElement>("input[aria-label='Note for Dana Okafor']");
  const type = (input: HTMLInputElement, value: string) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  };

  it("lists the guests under the organizer, each with their answer and note, and how many said what", async () => {
    const { card } = await openCard(event(INVITED), { viewerId: DANA });
    expect(text(card()!)).toContain("3 guests: 1 yes, 1 no, 1 awaiting");
    const rows = [...card()!.querySelectorAll<HTMLElement>("[data-guest]")];
    expect(rows.map((r) => r.querySelector("[data-guest-name]")!.textContent)).toEqual(["Priya Natarajan, not going", "Ravi Shah, awaiting", "Sam Reyes, going"]);
    expect(rows[0]!.querySelector("[data-guest-note]")!.textContent).toBe("In court all morning");
    // Each answer is a mark: a cross, a clock, a check.
    expect(rows.map((r) => r.querySelector("[data-answer]")!.getAttribute("data-answer"))).toEqual(["no", "needs_action", "yes"]);
    // The organizer isn't asked.
    expect(card()!.querySelector("[aria-label='Going?']")).toBeNull();
  });

  it("says nothing about guests when there are none", async () => {
    const { card } = await openCard(event(HEARING), { viewerId: DANA });
    expect(card()!.querySelector("[data-guest]")).toBeNull();
    expect(text(card()!)).not.toContain("guests");
  });

  it("asks a guest Going?, with the answer they gave pressed, and answers at once", async () => {
    const onRespond = vi.fn();
    const mine: WeekEvent = { ...INVITED, myResponse: "yes" };
    const { card } = await openCard(event(mine), { viewerId: SAM, onRespond });
    const going = card()!.querySelector("[role='group'][aria-label='Going?']")!;
    expect([...going.querySelectorAll("button")].map((b) => [b.textContent, b.getAttribute("aria-pressed")])).toEqual([
      ["Yes", "true"],
      ["No", "false"],
      ["Maybe", "false"],
    ]);
    await act(async () => button("Maybe")!.click());
    expect(onRespond).toHaveBeenCalledWith(mine, "maybe");
  });

  it("adds a note to the answer; Esc puts the note away and leaves the card open", async () => {
    const onRespond = vi.fn();
    const mine: WeekEvent = { ...INVITED, myResponse: "needs_action" };
    const { card } = await openCard(event(mine), { viewerId: RAVI, onRespond });
    await act(async () => button("Add a note")!.click());
    expect(document.activeElement).toBe(noteBox());
    await act(async () => {
      noteBox()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    });
    await settle();
    expect(card()).not.toBeNull();
    expect(noteBox()).toBeNull();
    expect(document.activeElement).toBe(button("Add a note"));

    await act(async () => button("Add a note")!.click());
    await act(async () => type(noteBox()!, "  Running ten minutes late  "));
    await act(async () => noteBox()!.form!.requestSubmit());
    expect(onRespond).toHaveBeenCalledWith(mine, "needs_action", "Running ten minutes late");
    expect(noteBox()).toBeNull();
  });

  it("offers Edit note when they left one, filled in, and an empty note clears it", async () => {
    const onRespond = vi.fn();
    const mine: WeekEvent = { ...INVITED, myResponse: "no" };
    await openCard(event(mine), { viewerId: PRIYA, onRespond });
    expect(button("Add a note")).toBeUndefined();
    await act(async () => button("Edit note")!.click());
    expect(noteBox()!.value).toBe("In court all morning");
    expect(noteBox()!.maxLength).toBe(300);
    await act(async () => type(noteBox()!, ""));
    await act(async () => button("Save note")!.click());
    expect(onRespond).toHaveBeenCalledWith(mine, "no", "");
  });
});

describe("EventCard, a critical deadline (7a)", () => {
  const text = (el: Element) => el.textContent!.replace(/\s+/g, " ");
  const button = (name: string) => [...document.querySelectorAll("button")].find((b) => b.textContent === name);
  const fill = (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const inputs = {
    triggerEvent: "Motion served",
    triggerDate: "2026-11-26",
    triggerSource: "Affidavit of service, Dkt. 12",
    jurisdiction: "N.Y. Sup. Ct.",
    rule: "CPLR 2214(b)",
    countDays: 21,
    due: "2026-12-17",
  };
  type Review = NonNullable<NonNullable<WeekEvent["deadline"]>["review"]>;
  const critical = (review: Partial<Review> = {}): WeekEvent => ({
    ...DEADLINE,
    deadline: {
      ...DEADLINE.deadline!,
      critical: true,
      jurisdiction: "N.Y. Sup. Ct.",
      triggerSource: "Affidavit of service, Dkt. 12",
      review: {
        state: "pending",
        hash: "0123456789abcdef0123456789abcdef",
        inputs,
        preparedBy: { id: DANA, name: "Dana Okafor" },
        confirmed: null,
        disagreed: null,
        confirmers: 3,
        mayConfirm: true,
        ...review,
      },
    },
  });

  it("is pending verification, says how it was counted and what it comes from", async () => {
    const { card } = await openCard(event(critical({ mayConfirm: false })), { today: "2026-12-14", viewerId: SAM });
    const panel = card()!.querySelector("[data-review='pending']")!;
    expect(text(panel)).toContain("Pending verification");
    expect(text(panel)).toContain("Not yet confirmed by a second attorney.");
    expect(text(panel)).toContain("Calendar days.");
    expect(text(panel)).toContain("Court holidays aren't counted in: check them.");
    expect(text(card()!)).toContain("From Affidavit of service, Dkt. 12");
    expect(text(card()!)).toContain("CPLR 2214(b), N.Y. Sup. Ct.");
    // Sam may not confirm it here (not an attorney, say): no form.
    expect(button("Confirm date")).toBeUndefined();
  });

  it("tells whoever prepared it that someone else confirms it", async () => {
    const { card } = await openCard(event(critical({ mayConfirm: false })), { today: "2026-12-14", viewerId: DANA });
    expect(text(card()!)).toContain("You prepared it, so another attorney confirms it.");
    expect(button("Confirm date")).toBeUndefined();
  });

  it("takes the date the attorney counted and its basis, never showing the date it checks against in the form", async () => {
    const onConfirm = vi.fn().mockResolvedValue({ ok: true, verdict: "confirmed" });
    const { card } = await openCard(event(critical()), { today: "2026-12-14", viewerId: SAM, onConfirm });
    await act(async () => button("Confirm date")!.click());
    const form = card()!.querySelector("form")!;
    const date = form.querySelector<HTMLInputElement>("input[type='date']")!;
    expect(date.value).toBe("");
    await act(async () => form.requestSubmit());
    expect(text(form)).toContain("Enter the date you counted.");
    expect(onConfirm).not.toHaveBeenCalled();

    await act(async () => {
      fill(date, "2026-12-17");
      fill(form.querySelector("textarea")!, "21 days from the affidavit; a Thursday.");
    });
    await act(async () => form.requestSubmit());
    expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({ id: "e3" }), { date: "2026-12-17", basis: "21 days from the affidavit; a Thursday." });
    expect(card()!.querySelector("form")).toBeNull();
  });

  it("says why the database refused", async () => {
    const onConfirm = vi.fn().mockResolvedValue({ ok: false, message: "The deadline changed since it was opened. Look at it again.", stale: true });
    const { card } = await openCard(event(critical()), { today: "2026-12-14", viewerId: SAM, onConfirm });
    await act(async () => button("Confirm date")!.click());
    const form = card()!.querySelector("form")!;
    await act(async () => {
      fill(form.querySelector<HTMLInputElement>("input[type='date']")!, "2026-12-17");
      fill(form.querySelector("textarea")!, "Counted again.");
    });
    await act(async () => form.requestSubmit());
    expect(form.querySelector("[role='alert']")!.textContent).toBe("The deadline changed since it was opened. Look at it again.");
  });

  it("shows a disagreement, both dates once its inputs change, and a confirmation without the form", async () => {
    const { card } = await openCard(event(critical({ state: "disagree", disagreed: { date: "2026-12-21", by: { id: SAM, name: "Sam Reyes" }, at: "2026-12-14T15:00:00Z", basis: "Mail" } })), {
      today: "2026-12-14",
    });
    expect(text(card()!.querySelector("[data-review='disagree']")!)).toContain("Dates disagree: Sam Reyes counted Dec 21, 2026.");
    act(() => root?.unmount());
    host.remove();

    const moved = await openCard(
      event(
        critical({
          inputs: { ...inputs, triggerDate: "2026-11-30", due: "2026-12-21" },
          confirmed: { date: "2026-12-17", by: { id: SAM, name: "Sam Reyes" }, at: "2026-12-10T15:00:00Z", basis: "21 days", inputs },
        }),
      ),
      { today: "2026-12-14" },
    );
    expect(text(moved.card()!)).toContain("Confirmed Dec 17, 2026 by Sam Reyes. Now Dec 21, 2026 (trigger moved): not yet confirmed.");
    act(() => root?.unmount());
    host.remove();

    const done = await openCard(
      event(critical({ state: "confirmed", confirmed: { date: "2026-12-17", by: { id: SAM, name: "Sam Reyes" }, at: "2026-12-10T15:00:00Z", basis: "21 days", inputs } })),
      { today: "2026-12-14", viewerId: SAM },
    );
    const panel = done.card()!.querySelector("[data-review='confirmed']")!;
    expect(text(panel)).toContain("Confirmed by Sam Reyes.");
    expect(text(panel)).not.toContain("Calendar days.");
    expect(button("Confirm date")).toBeUndefined();
  });
});
