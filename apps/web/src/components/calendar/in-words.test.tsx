// @vitest-environment jsdom
import type { EventInWords, ReadInWords, Slot } from "@spector/core";
import { act, createRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { EditorEvent } from "./event-form";

/*
 * An event typed in words (Calendar's AI, part 1), in quick create and in the full editor: when it's offered, what's
 * shown before anything changes, what Apply fills in and leaves, and Undo. The route is stood in for;
 * server/calendar/in-words.test.ts runs the real one.
 */

const actions = vi.hoisted(() => ({ createEvent: vi.fn<(input: unknown) => Promise<{ ok: true; id: string }>>(async () => ({ ok: true, id: "new-1" })), findTime: vi.fn(async () => ({ ok: true, people: [] })) }));
vi.mock("@/app/(paper)/(app)/calendar/actions", () => actions);
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }) }));
vi.mock("@/components/shell/shell-context", () => ({ useShell: () => ({ notify: vi.fn() }) }));

const { QuickCreate } = await import("./quick-create");
const { EventEditor } = await import("./event-editor");

const NY = "America/New_York";
const DAY = "2026-12-16";
const DANA = "5d1e7a40-2b3c-4d5e-8f60-718293a4b5c6";
const SAM = { id: "7f309c62-4d5e-4f70-8182-93a4b5c6d7e8", name: "Sam Reyes" };
const PRIYA = { id: "6e2f8b51-3c4d-4e6f-9071-8293a4b5c6d7", name: "Priya Shah" };
const MEMBERS = [{ id: DANA, name: "Dana Okafor" }, PRIYA, SAM];
const DISPUTE = { id: "8a41ad73-5e6f-4081-9293-a4b5c6d7e8f9", name: "Contract dispute", clientName: "Bellhaven Marine Supply Inc." };
const LEASE = { id: "9b52be84-6f70-4192-a3a4-b5c6d7e8f90a", name: "Lease renewal", clientName: "Bellhaven Marine Supply Inc." };
const WORDS = "Prep Sam for the Bellhaven hearing Thu 10-11 in Room 2";
const READ: EventInWords = {
  kind: "meeting",
  title: "Prep Sam for the Bellhaven hearing",
  when: { day: "2026-12-17", start: 600, end: 660, minutes: null },
  location: "Room 2",
  description: null,
  matter: DISPUTE,
  matters: [],
  guests: [SAM],
  notes: [],
};

const fetched = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const answers = (read: ReadInWords) => fetched.mockImplementation(async () => Response.json(read));
let root: Root | null = null;
// A date in the current year is written without its year, so the clock stays on the day these dates are near.
beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${DAY}T15:00:00.000Z`));
});
afterAll(() => {
  vi.useRealTimers();
});

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});
beforeEach(() => {
  vi.stubGlobal("fetch", fetched);
  answers({ status: "read", event: READ });
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  vi.clearAllMocks();
});

function mount(ui: React.ReactNode) {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root!.render(<TooltipProvider>{ui}</TooltipProvider>));
}
const onDraft = vi.fn();
function Quick({ inWords = true }: { inWords?: boolean }) {
  const [draft, setDraft] = useState<Slot>({ allDay: false, day: DAY, start: 14 * 60, end: 15 * 60 });
  const [anchor] = useState(() => createRef<HTMLDivElement>());
  const move = (next: Slot) => {
    onDraft(next);
    setDraft(next);
  };
  return (
    <>
      <div ref={anchor} />
      <QuickCreate draft={draft} anchor={anchor} timeZone={NY} onClose={() => {}} onSaved={() => {}} onMore={() => {}} members={MEMBERS} organizerId={DANA} inWords={inWords} onDraft={move} />
    </>
  );
}

const box = (name: string) => document.querySelector<HTMLInputElement>(`[aria-label="${name}"]`)!;
const type = (el: HTMLInputElement, value: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
const button = (name: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === name);
const press = (name: string) => act(async () => button(name)!.click());
const ASK = "Fill in with Spector";
const preview = () => document.querySelector("section[aria-labelledby]");
const page = () => document.body.textContent!;

describe("an event in words, in quick create", () => {
  it("is offered for a title that says more than one, and only where Spector may read it", () => {
    mount(<Quick />);
    type(box("Title"), "Lunch");
    expect(button(ASK)).toBeUndefined();
    type(box("Title"), WORDS);
    expect(button(ASK)).toBeDefined();
    act(() => root!.render(<TooltipProvider><Quick inWords={false} /></TooltipProvider>));
    expect(button(ASK)).toBeUndefined();
  });

  it("sends the title and where the event is, and shows how it reads it before anything changes", async () => {
    mount(<Quick />);
    type(box("Title"), WORDS);
    expect(fetched).not.toHaveBeenCalled();
    await press(ASK);
    expect(fetched.mock.calls[0]![0]).toBe("/api/calendar/in-words");
    expect(JSON.parse(fetched.mock.calls[0]![1].body as string)).toEqual({ text: WORDS, matterId: null, clientId: null, kind: null, slot: { allDay: false, day: DAY, start: 840, end: 900 } });
    expect(preview()!.textContent).toContain("Thursday, December 17 · 10 – 11 AM");
    expect(preview()!.textContent).toContain("Contract dispute · Bellhaven Marine Supply Inc.");
    expect(preview()!.textContent).toContain("Sam Reyes");
    expect(box("Title").value).toBe(WORDS);
    expect(onDraft).not.toHaveBeenCalled();
    expect(actions.createEvent).not.toHaveBeenCalled();
  });

  it("fills the form in on Apply, saves nothing by itself, and takes it all back on Undo", async () => {
    mount(<Quick />);
    type(box("Title"), WORDS);
    await press(ASK);
    await press("Apply");
    expect(box("Title").value).toBe(READ.title);
    expect(onDraft).toHaveBeenLastCalledWith({ allDay: false, day: "2026-12-17", start: 600, end: 660 });
    expect(page()).toContain("Filled in by Spector.");
    expect(document.activeElement).toBe(box("Title"));
    expect(actions.createEvent).not.toHaveBeenCalled();
    await press("Undo");
    expect(box("Title").value).toBe(WORDS);
    expect(onDraft).toHaveBeenLastCalledWith({ allDay: false, day: DAY, start: 840, end: 900 });
    expect(page()).not.toContain("Sam Reyes");
    await press("Save");
    expect(actions.createEvent.mock.calls[0]![0]).toMatchObject({ title: WORDS, location: null, matterId: null, guestIds: [] });
  });

  it("saves what it filled in when the person presses Save", async () => {
    mount(<Quick />);
    type(box("Title"), WORDS);
    await press(ASK);
    await press("Apply");
    await press("Save");
    expect(actions.createEvent.mock.calls[0]![0]).toMatchObject({ kind: "meeting", title: READ.title, location: "Room 2", matterId: DISPUTE.id, guestIds: [SAM.id], startsAt: "2026-12-17T15:00:00.000Z", endsAt: "2026-12-17T16:00:00.000Z" });
  });

  it("keeps what the person typed, before it and after it", async () => {
    mount(<Quick />);
    type(box("Location"), "Main office");
    type(box("Title"), WORDS);
    await press(ASK);
    expect(preview()!.textContent).toContain("Main office (what you typed stays)");
    await press("Apply");
    expect(box("Location").value).toBe("Main office");
    type(box("Description"), "Bring the exhibits");
    await press("Undo");
    expect(box("Title").value).toBe(WORDS);
    expect(box("Description").value).toBe("Bring the exhibits");
  });

  it("asks which matter when the words fit more than one, and leaves it out unless one is picked", async () => {
    answers({ status: "read", event: { ...READ, matter: null, matters: [DISPUTE, LEASE] } });
    mount(<Quick />);
    type(box("Title"), WORDS);
    await press(ASK);
    const choice = document.querySelector("[role='radiogroup'][aria-label='Which matter?']")!;
    expect(choice.textContent).toContain("Lease renewal");
    await act(async () => [...choice.querySelectorAll<HTMLElement>("[role='radio']")][1]!.click());
    await press("Apply");
    await press("Save");
    expect(actions.createEvent.mock.calls[0]![0]).toMatchObject({ matterId: LEASE.id });
  });

  it("makes a hearing on the Event tab, and says where its court goes", async () => {
    answers({ status: "read", event: { ...READ, kind: "hearing" } });
    mount(<Quick />);
    type(box("Title"), WORDS);
    await press(ASK);
    await press("Apply");
    expect(page()).toContain("Hearing · Thursday, December 17");
    expect(page()).toContain("The court and the judge have their own places in More options.");
    await press("Save");
    expect(actions.createEvent.mock.calls[0]![0]).toMatchObject({ kind: "hearing", guestIds: [SAM.id] });
  });

  it("says what it couldn't read, and an hour that isn't in the words stays as it was", async () => {
    answers({ status: "read", event: { ...READ, when: { day: "2026-12-17", start: null, end: null, minutes: null }, notes: ["“Morgan” isn't a colleague here, so nobody was invited for it."] } });
    mount(<Quick />);
    type(box("Title"), WORDS);
    await press(ASK);
    expect(preview()!.textContent).toContain("No start time was read, so it stays at 2 PM.");
    expect(preview()!.textContent).toContain("“Morgan” isn't a colleague here");
    await press("Dismiss");
    expect(preview()).toBeNull();
    expect(button(ASK)).toBeDefined();
  });

  it("keeps the Deadline tab, and asks for the line to be read as one", async () => {
    answers({ status: "read", event: { ...READ, kind: "deadline", guests: [], when: { day: "2026-12-18", start: null, end: null, minutes: null } } });
    mount(<Quick />);
    await act(async () => [...document.querySelectorAll<HTMLElement>("[role='radio'], [role='tab'], button")].find((b) => b.textContent === "Deadline")!.click());
    type(box("Title"), WORDS);
    await press(ASK);
    expect(JSON.parse(fetched.mock.calls[0]![1].body as string)).toMatchObject({ kind: "deadline" });
    await press("Apply");
    await press("Save");
    expect(actions.createEvent.mock.calls[0]![0]).toMatchObject({ kind: "deadline", allDay: true, startDate: "2026-12-18" });
  });

  it("says the year when it isn't this one, and a length that can't be used", async () => {
    answers({ status: "read", event: { ...READ, when: { day: "2031-01-08", start: 600, end: 660, minutes: null } } });
    mount(<Quick />);
    type(box("Title"), WORDS);
    await press(ASK);
    expect(preview()!.textContent).toContain("January 8, 2031 · 10 – 11 AM");
    await press("Dismiss");
    answers({ status: "read", event: { ...READ, when: { day: null, start: null, end: null, minutes: 11 * 60 } } });
    await press(ASK);
    expect(preview()!.textContent).toContain("It would go on past midnight, so it ends at midnight here.");
  });

  it("says aloud that it has read it, from the line that said it was reading", async () => {
    mount(<Quick />);
    type(box("Title"), WORDS);
    const status = document.querySelector("[role='status']")!;
    await press(ASK);
    expect(status.isConnected).toBe(true);
    expect(status.textContent).toBe("Spector has read it. Check it, then apply it.");
  });

  it("drops an answer once the title is another one, and says when there's nothing in it or it can't be asked", async () => {
    mount(<Quick />);
    type(box("Title"), WORDS);
    await press(ASK);
    expect(preview()).not.toBeNull();
    type(box("Title"), `${WORDS} downstairs`);
    expect(preview()).toBeNull();
    answers({ status: "none" });
    await press(ASK);
    expect(page()).toContain("Spector found nothing to put on the calendar in this.");
    type(box("Title"), WORDS);
    fetched.mockImplementation(async () => Response.json({ error: "This client declined AI use." }, { status: 403 }));
    await press(ASK);
    expect(page()).toContain("This client declined AI use.");
    expect(button(ASK)).toBeUndefined();
  });
});

const EVENT: EditorEvent = {
  id: null,
  kind: "meeting",
  title: "",
  allDay: false,
  startsAt: "2026-12-16T19:00:00.000Z",
  endsAt: "2026-12-16T20:00:00.000Z",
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
  organizer: { id: DANA, name: "Dana Okafor" },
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
const editor = (event: Partial<EditorEvent> = {}, inWords = true) => mount(<EventEditor event={{ ...EVENT, ...event }} timeZone={NY} members={MEMBERS} viewerId={DANA} inWords={inWords} />);

describe("an event in words, in the full editor", () => {
  it("fills a new event in, and Undo leaves what was changed since", async () => {
    editor();
    type(box("Title"), WORDS);
    await press(ASK);
    await press("Apply");
    expect(box("Title").value).toBe(READ.title);
    expect(page()).toContain("Contract dispute");
    const place = document.getElementById([...document.querySelectorAll("label")].find((l) => l.textContent === "Location")!.htmlFor) as HTMLInputElement;
    expect(place.value).toBe("Room 2");
    type(place, "Room 3");
    await press("Undo");
    expect(box("Title").value).toBe(WORDS);
    expect(place.value).toBe("Room 3");
    expect(page()).not.toContain("Contract dispute");
    expect(actions.createEvent).not.toHaveBeenCalled();
  });

  it("isn't offered on a saved event, for time away, on another zone's clock, or with the switch off", () => {
    for (const [event, on] of [[{ id: "e1" }, true], [{ kind: "out_of_office" }, true], [{ timeZone: "America/Chicago" }, true], [{}, false]] as const) {
      editor({ ...event, title: WORDS }, on);
      expect(button(ASK)).toBeUndefined();
      act(() => root!.unmount());
      document.body.innerHTML = "";
    }
    editor({ title: WORDS });
    expect(button(ASK)).toBeDefined();
  });

  it("sends the client and the kind that are on it, and shows what stays", async () => {
    const client = { id: "ac63cf95-7081-42a3-b4b5-c6d7e8f90a1b", name: "Ridgeway Holdings LLC" };
    answers({ status: "read", event: { ...READ, kind: "hearing", matter: null } });
    editor({ client, kind: "hearing", court: "Superior Court" });
    type(box("Title"), WORDS);
    await press(ASK);
    expect(JSON.parse(fetched.mock.calls[0]![1].body as string)).toMatchObject({ matterId: null, clientId: client.id, kind: "hearing" });
    expect(preview()!.textContent).toContain("Ridgeway Holdings LLC (stays)");
    act(() => root!.unmount());
    document.body.innerHTML = "";
    editor({ client: { id: client.id, name: DISPUTE.clientName }, matter: { id: DISPUTE.id, name: DISPUTE.name } as EditorEvent["matter"] });
    type(box("Title"), WORDS);
    await press(ASK);
    expect(preview()!.textContent).toContain("Contract dispute · Bellhaven Marine Supply Inc. (stays)");
  });
});
