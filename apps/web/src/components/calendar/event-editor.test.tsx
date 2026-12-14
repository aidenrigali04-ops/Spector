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
  updateEvent: vi.fn<(id: string, input: unknown) => Promise<Result>>(async () => ({ ok: true })),
  deleteEvent: vi.fn<(id: string) => Promise<Result>>(async () => ({ ok: true })),
  restoreEvent: vi.fn<(id: string) => Promise<Result>>(async () => ({ ok: true })),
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
  organizer: { id: "u1", name: "Dana Okafor" },
  deadline: null,
  canEdit: true,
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

function mount(e: EditorEvent) {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() =>
    root!.render(
      <TooltipProvider>
        <EventEditor event={e} timeZone={NY} />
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
