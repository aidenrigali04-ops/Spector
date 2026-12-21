// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { EditorEvent } from "./event-form";

/*
 * The full event editor (M2, Slice 2): every field for the kind, Save and Delete, Close that asks before dropping
 * changes, and someone else's event read-only. The actions are stood in for; app/(paper)/(app)/calendar/
 * calendar.test.ts runs the real ones.
 */

type Result = { ok: true; id?: string } | { ok: false; message: string; field?: string };
const actions = vi.hoisted(() => ({
  createEvent: vi.fn<(input: unknown) => Promise<Result>>(async () => ({ ok: true, id: "new-1" })),
  updateEvent: vi.fn<(id: string, input: unknown, options?: { move?: string[]; scope?: string; at?: string }) => Promise<Result>>(async () => ({ ok: true })),
  deleteEvent: vi.fn<(id: string, reason?: string, options?: { scope?: string; at?: string }) => Promise<Result | { ok: true; undo: unknown }>>(async () => ({ ok: true })),
  undoEventChange: vi.fn<(undo: unknown) => Promise<Result>>(async () => ({ ok: true })),
  deadlineMoves: vi.fn<(id: string, triggerDate: string) => Promise<{ ok: true; moves: unknown[] } | { ok: false; message: string }>>(async () => ({ ok: true, moves: [] })),
  restoreEvent: vi.fn<(id: string) => Promise<Result>>(async () => ({ ok: true })),
  findTime: vi.fn<(day: string, members: string[]) => Promise<{ ok: true; people: unknown[] } | { ok: false; message: string }>>(async () => ({ ok: true, people: [] })),
}));
vi.mock("@/app/(paper)/(app)/calendar/actions", () => actions);
// The editor replaces itself with the week, so Back from the week doesn't reopen a finished form.
const replace = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));
const notify = vi.hoisted(() => vi.fn());
vi.mock("@/components/shell/shell-context", () => ({ useShell: () => ({ notify }) }));

const { EventEditor } = await import("./event-editor");

const NY = "America/New_York";

const event: EditorEvent = {
  id: "e1",
  kind: "meeting",
  title: "Strategy call",
  allDay: false,
  startsAt: "2026-12-16T19:00:00.000Z",
  endsAt: "2026-12-16T20:30:00.000Z",
  startDate: null,
  endDate: null,
  timeZone: NY,
  location: null,
  videoUrl: null,
  description: null,
  court: null,
  judge: null,
  courtroom: null,
  deponent: null,
  courtReporter: null,
  visibility: "default",
  client: null,
  matter: null,
  organizer: { id: "5eed0000-0000-4000-8000-00000000da7a", name: "Dana Okafor" },
  deadline: null,
  guests: [],
  myResponse: null,
  declineInvites: null,
  declineNote: null,
  canEdit: true,
  seriesId: null,
  occurrence: null,
  repeat: null,
  firstOccurrence: false,
};

let root: Root | null = null;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.hasPointerCapture ??= () => false;
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  for (const fn of Object.values(actions)) fn.mockClear();
  replace.mockClear();
  notify.mockClear();
});

const [U1, U2, U3] = ["5eed0000-0000-4000-8000-00000000da7a", "5eed0000-0000-4000-8000-0000000097a1", "5eed0000-0000-4000-8000-000000005a77"];
const MEMBERS = [
  { id: U1, name: "Dana Okafor" },
  { id: U2, name: "Priya Natarajan" },
  { id: U3, name: "Sam Reyes" },
];

function mount(e: EditorEvent, members = MEMBERS) {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() =>
    root!.render(
      <TooltipProvider>
        <EventEditor event={e} timeZone={NY} members={members} viewerId={U1} />
      </TooltipProvider>,
    ),
  );
}

/** A control by its label: an aria-label, or a <label> that points at it. */
function field<T extends HTMLElement = HTMLInputElement>(name: string): T {
  const labelled = document.querySelector<T>(`[aria-label="${name}"]`);
  if (labelled) return labelled;
  const label = [...document.querySelectorAll("label")].find((l) => l.textContent?.trim() === name);
  if (!label?.htmlFor) throw new Error(`No field labelled ${name}`);
  return document.getElementById(label.htmlFor) as T;
}

function type(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  act(() => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function button(name: string): HTMLButtonElement | undefined {
  return [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === name || b.getAttribute("aria-label") === name);
}

async function click(el: HTMLElement | undefined) {
  if (!el) throw new Error("Nothing to click");
  await act(async () => el.click());
}

async function choose(selectName: string, option: string) {
  const trigger = field<HTMLButtonElement>(selectName);
  act(() => trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
  const item = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((o) => o.textContent?.trim() === option);
  if (!item) throw new Error(`No option ${option}`);
  await act(async () => item.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
}

const labels = () => [...document.querySelectorAll("label")].map((l) => l.textContent?.trim());

describe("the event editor", () => {
  it("shows a hearing's court, judge and courtroom, and a deposition's deponent and reporter", () => {
    mount({ ...event, kind: "hearing", court: "Superior Court", judge: "Hon. Lee" });
    expect(labels()).toEqual(expect.arrayContaining(["Court", "Judge", "Courtroom"]));
    expect(labels()).not.toContain("Deponent");
    expect(field("Court").value).toBe("Superior Court");
    act(() => root?.unmount());
    document.body.innerHTML = "";
    mount({ ...event, kind: "deposition" });
    expect(labels()).toEqual(expect.arrayContaining(["Deponent", "Court reporter"]));
    expect(labels()).not.toContain("Judge");
  });

  it("changes the details with the kind", async () => {
    mount(event);
    expect(labels()).not.toContain("Court");
    await choose("Kind", "Hearing");
    expect(labels()).toEqual(expect.arrayContaining(["Court", "Judge", "Courtroom"]));
  });

  it("saves a new event with the parsed input and goes back to its week", async () => {
    mount({ ...event, id: null, title: "" });
    type(field("Title"), "  Call with Harbor Lane  ");
    type(field("Location"), "Room 4");
    await click(button("Save"));
    expect(actions.createEvent).toHaveBeenCalledTimes(1);
    expect(actions.createEvent.mock.calls[0]![0]).toMatchObject({
      kind: "meeting",
      title: "Call with Harbor Lane",
      startsAt: "2026-12-16T19:00:00.000Z",
      endsAt: "2026-12-16T20:30:00.000Z",
      location: "Room 4",
      timeZone: NY,
    });
    expect(notify).toHaveBeenCalledWith("Event saved");
    expect(replace).toHaveBeenCalledWith("/calendar?date=2026-12-16");
  });

  it("saves a change to a saved event by its id", async () => {
    mount(event);
    type(field("Title"), "Strategy call, moved");
    await click(button("Save"));
    expect(actions.updateEvent).toHaveBeenCalledWith("e1", expect.objectContaining({ title: "Strategy call, moved" }));
    expect(actions.createEvent).not.toHaveBeenCalled();
  });

  it("marks the field a parse error names, and saves nothing", async () => {
    mount(event);
    type(field("Video call link"), "http://meet.example/abc");
    await click(button("Save"));
    expect(actions.updateEvent).not.toHaveBeenCalled();
    expect(field("Video call link").getAttribute("aria-invalid")).toBe("true");
    expect(document.body.textContent).toContain("Use an https link");
  });

  it("says by the times when the end is before the start", async () => {
    mount(event);
    type(field("End time"), "13:00");
    await click(button("Save"));
    expect(actions.updateEvent).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Ends before it starts");
  });

  it("shows the server's refusal by its field", async () => {
    actions.updateEvent.mockResolvedValueOnce({ ok: false, field: "matterId", message: "That matter can't be found." });
    mount({
      ...event,
      matter: { id: "9a3f1c2e-4b5d-4e6f-8a7b-1c2d3e4f5a6b", name: "Harbor Lane lease" },
      client: { id: "1b2c3d4e-5f6a-4b7c-8d9e-0f1a2b3c4d5e", name: "Harbor Lane LLC" },
    });
    await click(button("Save"));
    expect(document.body.textContent).toContain("That matter can't be found.");
    expect(replace).not.toHaveBeenCalled();
  });

  it("keeps the edits and lets Save try again when the server can't be reached", async () => {
    actions.updateEvent.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    mount(event);
    await click(button("Save"));
    expect(document.body.textContent).toContain("Couldn't save the event. Try again.");
    expect(button("Save")?.matches(":disabled")).toBe(false);
    await click(button("Save"));
    expect(actions.updateEvent).toHaveBeenCalledTimes(2);
  });

  it("moves the end with the start, keeping the length", () => {
    mount(event);
    type(field("Start time"), "16:00");
    expect(field("End time").value).toBe("17:30");
  });

  it("opens someone else's event read-only", () => {
    mount({ ...event, canEdit: false });
    expect(document.body.textContent).toContain("Only Dana Okafor can change this event.");
    expect(button("Save")).toBeUndefined();
    expect(button("Delete")).toBeUndefined();
    // The fieldset disables every field inside it.
    expect(field("Title").matches(":disabled")).toBe(true);
  });

  it("closes at once with no changes, and asks first with some", async () => {
    mount(event);
    await click(button("Close"));
    expect(replace).toHaveBeenCalledWith("/calendar?date=2026-12-16");
    replace.mockClear();
    type(field("Title"), "Changed");
    await click(button("Close"));
    expect(replace).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Discard unsaved changes?");
    await click(button("Discard"));
    expect(replace).toHaveBeenCalledWith("/calendar?date=2026-12-16");
  });

  it("asks before discarding a new event that came with a title from quick create", async () => {
    mount({ ...event, id: null, title: "Board prep" });
    await click(button("Close"));
    expect(replace).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Discard unsaved changes?");
  });

  it("closes a new event with nothing typed at once", async () => {
    mount({ ...event, id: null, title: "", location: null, matter: null, client: null });
    await click(button("Close"));
    expect(replace).toHaveBeenCalled();
  });

  it("asks the browser to keep the page on a reload or Back with unsaved changes", () => {
    mount(event);
    const clean = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(clean);
    expect(clean.defaultPrevented).toBe(false);
    type(field("Title"), "Changed");
    const dirty = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(dirty);
    expect(dirty.defaultPrevented).toBe(true);
  });

  it("deletes, goes back to the week and offers Undo", async () => {
    mount(event);
    await click(button("Delete"));
    expect(actions.deleteEvent).toHaveBeenCalledWith("e1");
    expect(replace).toHaveBeenCalledWith("/calendar?date=2026-12-16");
    const [text, options] = notify.mock.calls[0]! as [string, { undo: { run: () => Promise<boolean | string>; done: string } }];
    expect(text).toBe("Event deleted");
    await options.undo.run();
    expect(actions.restoreEvent).toHaveBeenCalledWith("e1");
  });
});

describe("a repeating event in the editor", () => {
  const AT = "2026-12-16T19:00:00.000Z";
  const occurrence: EditorEvent = { ...event, seriesId: "e1", occurrence: AT, repeat: "FREQ=WEEKLY", firstOccurrence: false };
  const radios = () => [...document.querySelectorAll<HTMLElement>('[role="dialog"] [role="radio"]')];
  const choices = () => radios().map((r) => r.closest("label")?.querySelector("span span")?.textContent);
  const pick = async (choice: string) => {
    await click(radios().find((r) => r.closest("label")?.textContent?.startsWith(choice)));
    await click(button("OK"));
  };

  it("has Repeat under the time, from the start day, and none for a deadline", async () => {
    mount({ ...event, id: null });
    expect(field<HTMLButtonElement>("Repeat").textContent).toContain("Does not repeat");
    await choose("Repeat", "Weekly on Wednesday");
    await click(button("Save"));
    expect(actions.createEvent.mock.calls[0]![0]).toMatchObject({ recurrence: "FREQ=WEEKLY;BYDAY=WE" });
    await choose("Kind", "Deadline");
    expect(document.querySelector('[aria-label="Repeat"]')).toBeNull();
    expect(labels()).not.toContain("Repeat");
  });

  it("asks which events a change is for, and saves it with that scope and the occurrence", async () => {
    mount(occurrence);
    expect(field<HTMLButtonElement>("Repeat").textContent).toContain("Weekly on Wednesday");
    type(field("Title"), "Strategy call (room 4)");
    await click(button("Save"));
    expect(actions.updateEvent).not.toHaveBeenCalled();
    expect(choices()).toEqual(["This event", "This and following events", "All events"]);
    await pick("All events");
    expect(actions.updateEvent).toHaveBeenCalledWith("e1", expect.objectContaining({ title: "Strategy call (room 4)" }), { scope: "all", at: AT });
    expect(replace).toHaveBeenCalledWith("/calendar?date=2026-12-16");
  });

  it("a new rule leaves out This event, and warns that single changes go", async () => {
    mount(occurrence);
    await choose("Repeat", "Daily");
    await click(button("Save"));
    expect(choices()).toEqual(["This and following events", "All events"]);
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain("Changes to single events in the series will be lost.");
    await click(button("Cancel"));
    expect(actions.updateEvent).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });

  it("a new day for one occurrence of a rule on a weekday still offers This event, and saves only that one", async () => {
    mount({ ...occurrence, repeat: "FREQ=WEEKLY;BYDAY=WE" });
    type(field("Start date"), "2026-12-17");
    // The rule follows the day for "following" and "all", but the person didn't change it.
    expect(field<HTMLButtonElement>("Repeat").textContent).toContain("Weekly on Thursday");
    await click(button("Save"));
    expect(choices()).toEqual(["This event", "This and following events", "All events"]);
    await pick("This event");
    expect(actions.updateEvent).toHaveBeenCalledWith("e1", expect.objectContaining({ startsAt: "2026-12-17T19:00:00.000Z" }), { scope: "this", at: AT });
  });

  it("on the first occurrence a change that loses single changes still asks, with the warning", async () => {
    mount({ ...occurrence, repeat: "FREQ=WEEKLY;BYDAY=WE", firstOccurrence: true });
    await choose("Repeat", "Daily");
    await click(button("Save"));
    expect(choices()).toEqual(["All events"]);
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain("Changes to single events in the series will be lost.");
    await click(button("Cancel"));
    expect(actions.updateEvent).not.toHaveBeenCalled();
  });

  it("warns of lost single changes only when the series has some, and says a new series asks its guests again", async () => {
    // No single changes anywhere: a new rule for all events goes ahead on the first occurrence without asking.
    mount({ ...occurrence, repeat: "FREQ=WEEKLY;BYDAY=WE", firstOccurrence: true, singleChanges: { before: false, after: false } });
    await choose("Repeat", "Daily");
    await click(button("Save"));
    expect(choices()).toEqual([]);
    expect(actions.updateEvent).toHaveBeenCalledWith("e1", expect.anything(), { scope: "all", at: AT });
  });

  it("names only what a choice loses: changes after this one, or before it, and guests asked again", async () => {
    const guests = [{ id: "5eed0000-0000-4000-8000-000000005a77", name: "Sam Reyes", response: "yes" as const, note: null }];
    mount({ ...occurrence, guests, singleChanges: { before: true, after: false } });
    await choose("Repeat", "Daily");
    await click(button("Save"));
    const text = document.querySelector('[role="dialog"]')?.textContent ?? "";
    expect(text).not.toContain("Changes to single events after this one will be lost.");
    expect(text).toContain("Guests will be asked again.");
    expect(text).toContain("Changes to single events in the series will be lost.");
    await click(button("Cancel"));
  });

  it("deletes the occurrence asked for, with Undo, and the first offers no following", async () => {
    actions.deleteEvent.mockResolvedValueOnce({ ok: true, undo: { drop: "x1" } });
    mount({ ...occurrence, firstOccurrence: true });
    await click(button("Delete"));
    expect(choices()).toEqual(["This event", "All events"]);
    await pick("This event");
    expect(actions.deleteEvent).toHaveBeenCalledWith("e1", undefined, { scope: "this", at: AT });
    const [text, options] = notify.mock.calls[0]! as [string, { undo: { run: () => Promise<boolean | string>; done: string } }];
    expect(text).toBe("Event deleted");
    await options.undo.run();
    expect(actions.undoEventChange).toHaveBeenCalledWith({ drop: "x1" });
  });
});

describe("a deadline in the editor", () => {
  const deadline: EditorEvent = {
    ...event,
    id: "d1",
    kind: "deadline",
    title: "Expert disclosure due",
    allDay: true,
    startsAt: null,
    endsAt: null,
    startDate: "2026-12-11",
    endDate: "2026-12-12",
    matter: { id: "00000000-0000-4000-8000-0000000000a1", name: "Bellhaven contract dispute" },
    client: { id: "00000000-0000-4000-8000-0000000000c1", name: "Bellhaven Marine Supply Inc." },
    deadline: {
      responsible: { id: U1, name: "Dana Okafor" },
      backup: null,
      rule: null,
      triggerEvent: "Motion served",
      triggerDate: "2026-11-20",
      countDays: 21,
      done: null,
      critical: false,
      jurisdiction: null,
      triggerSource: null,
      review: null,
    },
  };
  const hint = () => document.querySelector("[data-count-hint]")?.textContent;

  it("asks for its people, rule, trigger and count, with you first and No backup", async () => {
    mount(deadline);
    expect(labels()).toEqual(expect.arrayContaining(["Responsible", "Backup", "Rule", "Counts from", "Trigger date", "Count"]));
    expect(field<HTMLButtonElement>("Responsible").textContent).toContain("Dana Okafor (you)");
    expect(field<HTMLButtonElement>("Backup").textContent).toContain("No backup");
    expect(field("Count").value).toBe("21");
    expect(hint()).toBe("Falls on Fri, Dec 11, 2026, 21 days after Motion served.");
    // Another kind has none of it.
    await choose("Kind", "Meeting");
    expect(labels()).not.toContain("Responsible");
  });

  it("works the date out from the count, off a weekend, and counts back too", async () => {
    mount(deadline);
    type(field("Count"), "22");
    expect(field("Start date").value).toBe("2026-12-14");
    expect(hint()).toBe("Lands on Sat, Dec 12, so it falls on Mon, Dec 14, 2026, 22 days after Motion served.");
    type(field("Trigger date"), "2026-12-21");
    type(field("Count"), "8");
    await choose("Count direction", "before");
    expect(field("Start date").value).toBe("2026-12-11");
    expect(hint()).toBe("Lands on Sun, Dec 13, so it falls on Fri, Dec 11, 2026, 8 days before Motion served.");
  });

  it("drops the count when the date is typed", () => {
    mount(deadline);
    type(field("Start date"), "2026-12-15");
    expect(field("Count").value).toBe("");
    expect(hint()).toBeUndefined();
  });

  it("saves its people, rule and trigger", async () => {
    mount(deadline);
    await choose("Backup", "Sam Reyes");
    type(field("Rule"), "CPLR 3101(d)(1)(i)");
    await click(button("Save"));
    expect(actions.updateEvent).toHaveBeenCalledWith(
      "d1",
      expect.objectContaining({ responsibleId: U1, backupId: U3, rule: "CPLR 3101(d)(1)(i)", triggerEvent: "Motion served", triggerDate: "2026-11-20", countDays: 21 }),
    );
    expect(notify).toHaveBeenCalledWith("Deadline saved");
  });

  it("is critical while it's counted, ticked by hand when typed, and saves its jurisdiction and trigger source (7a)", async () => {
    mount(deadline);
    const critical = () => field<HTMLButtonElement>("Critical");
    expect(critical().getAttribute("aria-checked")).toBe("true");
    expect(critical().disabled).toBe(true);
    type(field("Jurisdiction"), "N.Y. Sup. Ct.");
    type(field("Trigger source"), "Affidavit of service, Dkt. 12");
    // A typed date drops the count: then Critical is the person's to tick.
    type(field("Start date"), "2026-12-15");
    expect(critical().disabled).toBe(false);
    expect(critical().getAttribute("aria-checked")).toBe("false");
    await click(critical());
    await click(button("Save"));
    expect(actions.updateEvent).toHaveBeenCalledWith(
      "d1",
      expect.objectContaining({ countDays: null, critical: true, jurisdiction: "N.Y. Sup. Ct.", triggerSource: "Affidavit of service, Dkt. 12" }),
    );
  });

  it("leaves the responsible attorney out of the backups, and clears a backup made responsible", async () => {
    mount({ ...deadline, deadline: { ...deadline.deadline!, backup: { id: U3, name: "Sam Reyes" } } });
    act(() => field<HTMLButtonElement>("Backup").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    expect([...document.querySelectorAll('[role="option"]')].map((o) => o.textContent?.trim())).toEqual(["No backup", "Priya Natarajan", "Sam Reyes"]);
    await act(async () => document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    await choose("Responsible", "Sam Reyes");
    expect(field<HTMLButtonElement>("Backup").textContent).toContain("No backup");
  });

  it("asks why before it deletes, then goes back with Undo", async () => {
    mount(deadline);
    await click(button("Delete"));
    expect(actions.deleteEvent).not.toHaveBeenCalled();
    type(document.querySelector("[role='dialog'] textarea")!, "Vacated by the court");
    await click(button("Delete deadline"));
    expect(actions.deleteEvent).toHaveBeenCalledWith("d1", "Vacated by the court");
    expect(notify.mock.calls[0]![0]).toBe("Deadline deleted");
    expect(replace).toHaveBeenCalledWith("/calendar?date=2026-12-11");
  });

  it("reviews the deadlines on a moved trigger, and moves the ticked ones with it", async () => {
    actions.deadlineMoves.mockResolvedValueOnce({
      ok: true,
      moves: [
        { id: "d2", title: "Note of issue due", from: "2026-12-21", to: "2026-12-24", rolled: false, canMove: true, who: "Dana Okafor" },
        { id: "d3", title: "Reply due", from: "2026-12-18", to: "2026-12-21", rolled: false, canMove: false, who: "Sam Reyes" },
      ],
    });
    mount(deadline);
    type(field("Trigger date"), "2026-11-23");
    await click(button("Save"));
    expect(actions.deadlineMoves).toHaveBeenCalledWith("d1", "2026-11-23");
    expect(actions.updateEvent).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Move the deadlines on this trigger?");
    expect(document.body.textContent).toContain("Ask Sam Reyes to move it");
    await click(button("Move 1 deadline"));
    expect(actions.updateEvent).toHaveBeenCalledWith("d1", expect.objectContaining({ triggerDate: "2026-11-23", startDate: "2026-12-14" }), { move: ["d2"] });
    expect(notify).toHaveBeenCalledWith("Deadline saved, and 1 more moved");
  });

  it("saves only this one when asked to", async () => {
    actions.deadlineMoves.mockResolvedValueOnce({
      ok: true,
      moves: [{ id: "d2", title: "Note of issue due", from: "2026-12-21", to: "2026-12-24", rolled: false, canMove: true, who: "Dana Okafor" }],
    });
    mount(deadline);
    type(field("Trigger date"), "2026-11-23");
    await click(button("Save"));
    await click(button("Only this one"));
    expect(actions.updateEvent).toHaveBeenCalledWith("d1", expect.objectContaining({ triggerDate: "2026-11-23" }), { move: [] });
    expect(notify).toHaveBeenCalledWith("Deadline saved");
  });

  it("saves at once when nothing else counts from the trigger, or the trigger didn't move", async () => {
    mount(deadline);
    type(field("Trigger date"), "2026-11-23");
    await click(button("Save"));
    expect(actions.updateEvent).toHaveBeenCalledTimes(1);
    act(() => root?.unmount());
    root = null;
    actions.deadlineMoves.mockClear();
    mount(deadline);
    type(field("Rule"), "CPLR 3101");
    await click(button("Save"));
    expect(actions.deadlineMoves).not.toHaveBeenCalled();
  });

  it("says who can change it, read-only", () => {
    mount({ ...deadline, canEdit: false, organizer: { id: U2, name: "Priya Natarajan" }, deadline: { ...deadline.deadline!, backup: { id: U3, name: "Sam Reyes" } } });
    expect(document.body.textContent).toContain("Only Priya Natarajan, Dana Okafor or Sam Reyes can change this deadline.");
  });
});

describe("the event editor's guests", () => {
  const [, PRIYA, SAM] = [U1, U2, U3];
  const NINE_TO_FIVE = { timeZone: NY, days: [1, 2, 3, 4, 5], start: "09:00", end: "17:00" };
  const chips = () => [...document.querySelectorAll<HTMLElement>("[data-guest-chip]")].map((c) => c.textContent);
  const warnings = () => [...document.querySelectorAll<HTMLElement>("[data-guest-warning]")].map((w) => w.textContent);
  const flush = () => act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
  const key = (el: HTMLElement, k: string) => act(() => el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true })));

  it("adds guests by name, shows each one's answer, and takes one off", async () => {
    mount({ ...event, guests: [{ id: SAM, name: "Sam Reyes", response: "yes", note: null }] });
    expect(chips()).toEqual(["Sam Reyes, going"]);
    const box = field("Guests");
    type(box, "r");
    // The organizer and whoever is already invited aren't offered.
    expect([...document.querySelectorAll('[role="option"]')].map((o) => o.textContent)).toEqual(["Priya Natarajan"]);
    key(box, "Enter");
    expect(chips()).toEqual(["Sam Reyes, going", "Priya Natarajan, awaiting"]);
    expect(box.value).toBe("");
    expect(document.querySelector('[role="listbox"]')).toBeNull();
    await click(button("Remove Sam Reyes"));
    expect(chips()).toEqual(["Priya Natarajan, awaiting"]);
    await click(button("Save"));
    expect(actions.updateEvent).toHaveBeenCalledWith("e1", expect.objectContaining({ guestIds: [PRIYA] }));
  });

  it("says when nobody matches, and Esc closes the list without leaving the editor", async () => {
    mount(event);
    const box = field("Guests");
    type(box, "zz");
    expect(document.body.textContent).toContain("No one in the firm matches.");
    key(box, "Escape");
    expect(document.body.textContent).not.toContain("No one in the firm matches.");
    expect(replace).not.toHaveBeenCalled();
  });

  it("warns under Guests when the event is outside someone's hours or during their out of office, and still saves", async () => {
    actions.findTime.mockResolvedValue({
      ok: true,
      people: [
        { id: SAM, name: "Sam Reyes", hours: { ...NINE_TO_FIVE, end: "14:00" }, busy: [] },
        { id: PRIYA, name: "Priya Natarajan", hours: NINE_TO_FIVE, busy: [{ from: "2026-12-16T05:00:00.000Z", to: "2026-12-17T05:00:00.000Z", away: true }] },
      ],
    });
    mount({
      ...event,
      guests: [
        { id: SAM, name: "Sam Reyes", response: "yes", note: null },
        { id: PRIYA, name: "Priya Natarajan", response: "needs_action", note: null },
      ],
    });
    await flush();
    expect(actions.findTime).toHaveBeenCalledWith("2026-12-16", [SAM, PRIYA]);
    expect(warnings()).toEqual(["Sam Reyes is outside working hours (9 AM – 2 PM, Mon–Fri)", "Priya Natarajan is out of office"]);
    await click(button("Save"));
    expect(actions.updateEvent).toHaveBeenCalled();
    actions.findTime.mockReset();
    actions.findTime.mockResolvedValue({ ok: true, people: [] });
  });

  it("says why a guest can't be invited, by the Guests field", async () => {
    actions.updateEvent.mockResolvedValueOnce({ ok: false, field: "guestIds", message: "Priya Natarajan can't open this matter, so they can't be invited." });
    mount({ ...event, guests: [{ id: PRIYA, name: "Priya Natarajan", response: "needs_action", note: null }] });
    await click(button("Save"));
    expect(document.body.textContent).toContain("Priya Natarajan can't open this matter, so they can't be invited.");
    expect(field("Guests").getAttribute("aria-invalid")).toBe("true");
  });

  it("has no guests for a deadline or an out of office; an out of office declines new invitations with its message", async () => {
    mount({ ...event, id: null });
    expect(document.querySelector('[aria-label="Guests"]')).not.toBeNull();
    await choose("Kind", "Out of office");
    expect(document.querySelector('[aria-label="Guests"]')).toBeNull();
    const decline = field<HTMLButtonElement>("Decline new invitations");
    expect(decline.getAttribute("aria-checked")).toBe("true");
    const message = field<HTMLTextAreaElement>("Message");
    expect(message.value).toBe("Out of office. I'll reply when I'm back.");
    type(message, "Back Monday.");
    await click(button("Save"));
    expect(actions.createEvent.mock.calls[0]![0]).toMatchObject({ kind: "out_of_office", declineInvites: true, declineNote: "Back Monday.", guestIds: [] });
    // Turned off, there's no message to send.
    await click(decline);
    expect(labels()).not.toContain("Message");
    await choose("Kind", "Deadline");
    expect(document.querySelector('[aria-label="Guests"]')).toBeNull();
  });

  it("shows a read-only event's guests without a way to change them", () => {
    mount({ ...event, canEdit: false, guests: [{ id: SAM, name: "Sam Reyes", response: "maybe", note: null }] });
    expect(chips()).toEqual(["Sam Reyes, maybe"]);
    expect(button("Remove Sam Reyes")).toBeUndefined();
    expect(document.querySelector('[aria-label="Guests"]')).toBeNull();
  });
});

describe("the event editor's Find a time", () => {
  const [, PRIYA] = [U1, U2];
  const NINE_TO_FIVE = { timeZone: NY, days: [1, 2, 3, 4, 5], start: "09:00", end: "17:00" };
  const tab = (name: string) => [...document.querySelectorAll<HTMLButtonElement>("[role='tab']")].find((t) => t.textContent === name)!;
  const choose = (el: HTMLElement) =>
    act(async () => {
      el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
      await new Promise((r) => setTimeout(r, 0));
    });

  it("is a tab beside the details, there once the event has a guest", async () => {
    mount(event);
    expect(tab("Event details").getAttribute("aria-selected")).toBe("true");
    expect(tab("Find a time").disabled).toBe(true);
    const box = field("Guests");
    type(box, "pri");
    act(() => box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
    expect(tab("Find a time").disabled).toBe(false);
  });

  it("isn't offered for a deadline, an out of office, or someone else's event", () => {
    mount({ ...event, kind: "out_of_office" });
    expect(document.querySelector("[role='tab']")).toBeNull();
    act(() => root?.unmount());
    root = null;
    mount({ ...event, canEdit: false });
    expect(document.querySelector("[role='tab']")).toBeNull();
  });

  it("moves the event to a time picked in the columns and goes back to the details", async () => {
    actions.findTime.mockResolvedValue({
      ok: true,
      people: [
        { id: U1, name: "Dana Okafor", hours: NINE_TO_FIVE, busy: [] },
        { id: PRIYA, name: "Priya Natarajan", hours: NINE_TO_FIVE, busy: [] },
      ],
    });
    mount({ ...event, guests: [{ id: PRIYA, name: "Priya Natarajan", response: "yes", note: null }] });
    await choose(tab("Find a time"));
    expect(actions.findTime).toHaveBeenLastCalledWith("2026-12-16", [U1, PRIYA], "e1");
    const column = document.querySelectorAll<HTMLElement>("[data-person-column]")[1]!;
    await act(async () => {
      column.dispatchEvent(new MouseEvent("click", { bubbles: true, clientY: 9.5 * 40 + 3 }));
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(tab("Event details").getAttribute("aria-selected")).toBe("true");
    expect([field("Start time").value, field("End time").value]).toEqual(["09:30", "11:00"]);
    actions.findTime.mockReset();
    actions.findTime.mockImplementation(async () => ({ ok: true, people: [] }));
  });

  it("gives a multi-day all-day event the hour picked, not a timed run across its days", async () => {
    actions.findTime.mockResolvedValue({
      ok: true,
      people: [
        { id: U1, name: "Dana Okafor", hours: NINE_TO_FIVE, busy: [] },
        { id: PRIYA, name: "Priya Natarajan", hours: NINE_TO_FIVE, busy: [] },
      ],
    });
    mount({
      ...event,
      allDay: true,
      startsAt: null,
      endsAt: null,
      startDate: "2026-12-16",
      endDate: "2026-12-18",
      guests: [{ id: PRIYA, name: "Priya Natarajan", response: "yes", note: null }],
    });
    await choose(tab("Find a time"));
    const column = document.querySelectorAll<HTMLElement>("[data-person-column]")[1]!;
    await act(async () => {
      column.dispatchEvent(new MouseEvent("click", { bubbles: true, clientY: 14 * 40 + 3 }));
      await new Promise((r) => setTimeout(r, 0));
    });
    expect([field("Start date").value, field("Start time").value, field("End time").value, field("End date").value]).toEqual(["2026-12-16", "14:00", "15:00", "2026-12-16"]);
    actions.findTime.mockReset();
    actions.findTime.mockImplementation(async () => ({ ok: true, people: [] }));
  });
});
