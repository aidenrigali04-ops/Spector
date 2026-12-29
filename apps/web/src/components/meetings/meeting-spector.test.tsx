// @vitest-environment jsdom
import type { MeetingAnswer, MeetingReading, MeetingTasks, ProposedTask } from "@spector/core/meetings";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { MeetingDetail } from "@/server/meetings/queries";

/** Spector on a meeting's panel: what it asks for, what it says of each answer, and that only the person adds or makes anything. */

const makeTaskFromNote = vi.fn();
const notify = vi.fn();
const refresh = vi.fn();
vi.mock("@/app/(paper)/(app)/meetings/actions", () => ({ makeTaskFromNote }));
vi.mock("@/components/shell/shell-context", () => ({ useShell: () => ({ notify }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
const { MeetingSpector } = await import("./meeting-spector");

const LINE = { note: "n1", of: "mine" as const, by: "Dana Okafor", index: 0, label: null, text: "Judge set the discovery cutoff for March 12." };
const THEIRS = { ...LINE, note: "n2", of: "team" as const, by: "Sam Reyes", text: "Coastline wants a mediator." };
const SUMMED: MeetingReading = {
  status: "answered",
  points: [
    { part: "decided", text: "The cutoff is March 12.", from: [LINE], unsure: [] },
    { part: "open", text: "Nobody has answered on the mediator.", from: [THEIRS], unsure: ["$400"] },
  ],
  dropped: 1,
};
const TASK: ProposedTask = {
  text: "Serve the amended disclosures",
  from: [{ ...LINE, index: 2, text: "Sam to serve the amended disclosures by January 15." }],
  unsure: [],
  words: "Sam to serve the amended disclosures by January 15.",
  who: "Sam",
  whose: "firm",
  owner: { id: "sam", name: "Sam Reyes" },
  due: { words: "by January 15", day: "2099-01-15" },
};
const MARCUS: ProposedTask = { ...TASK, text: "Send the receipts", words: "Marcus will send the receipts.", from: [{ ...LINE, index: 1, text: "Marcus will send the receipts." }], who: "Marcus", whose: "client", owner: null, due: null };

const notes = { settle: vi.fn(async () => true), goTo: vi.fn(() => true), add: vi.fn<(note: string, blocks: object[]) => "added" | "there" | "failed">(() => "added") };
const fetched = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const answers = (reading: MeetingReading, more: Partial<MeetingAnswer> = {}) => fetched.mockImplementation(async () => Response.json({ reading, keep: "matter", filed: false, notRead: [], ...more }));
const finds = (found: MeetingTasks) => fetched.mockImplementation(async () => Response.json(found));

let root: Root;
let id = "";
let n = 0;
const show = (over: Partial<MeetingDetail> = {}, ai = { read: true, tasks: true, recap: false }) =>
  act(() =>
    root.render(
      <TooltipProvider>
        <MeetingSpector
          meeting={{ id, viewOnly: null, client: { id: "c1", name: "Bellhaven" }, participants: [], tasks: [], timeZone: "America/New_York", ...over } as unknown as MeetingDetail}
          ai={ai}
          notes={notes}
          viewerId="dana"
          members={[
            { id: "dana", name: "Dana Okafor" },
            { id: "sam", name: "Sam Reyes" },
          ]}
          headingClass=""
        />
      </TooltipProvider>,
    ),
  );
const button = (name: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent?.trim()) === name);
const click = (name: string) => act(async () => button(name)!.click());
const sent = (i = 0) => ({ url: fetched.mock.calls[i]![0], body: JSON.parse(fetched.mock.calls[i]![1].body as string) as unknown });
const ask = async (text: string) => {
  const box = document.querySelector("textarea")!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(box, text);
    box.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
};
const page = () => document.body.textContent!;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});
beforeEach(() => {
  vi.clearAllMocks();
  notes.settle.mockResolvedValue(true);
  notes.goTo.mockReturnValue(true);
  notes.add.mockReturnValue("added");
  id = `m${n++}`;
  vi.stubGlobal("fetch", fetched);
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

describe("a summary", () => {
  it("is asked for once the notes are saved, and is under its parts, each point going to its line", async () => {
    answers(SUMMED);
    show();
    await click("Summarize");
    expect(notes.settle).toHaveBeenCalledOnce();
    expect(sent()).toEqual({ url: `/api/meetings/${id}/spector`, body: { kind: "summary" } });
    expect([...document.querySelectorAll("h4")].map((h) => h.textContent)).toEqual(["Decided", "Still open"]);
    expect(page()).toContain("Only you can see this");
    expect(page()).toContain("Check against where it comes from: $400");
    expect(page()).toContain("One point was left out");
    await click("Go to the line in Your notes: “Judge set the discovery cutoff for March 12.”");
    expect(notes.goTo).toHaveBeenLastCalledWith(LINE);
    notes.goTo.mockReturnValue(false);
    await click("Go to the line in Sam Reyes's notes: “Coastline wants a mediator.”");
    expect(notify).toHaveBeenCalledWith("That line isn't in the notes any more.");
  });

  it("goes in the person's own notes when they say so, once", async () => {
    answers(SUMMED);
    show();
    await click("Summarize");
    expect(notes.add).not.toHaveBeenCalled();
    await click("Add to my notes");
    expect(notes.add).toHaveBeenCalledWith("matter", expect.arrayContaining([expect.objectContaining({ type: "heading" })]));
    expect(page()).toContain("Added to your notes.");
    expect(button("Add to my notes")).toBeUndefined();
    notes.add.mockReturnValue("there");
    await click("Summarize");
    await click("Add to my notes");
    expect(page()).toContain("It's already in your notes.");
  });

  it("isn't asked for while the latest notes can't be saved", async () => {
    notes.settle.mockResolvedValue(false);
    show();
    await click("Summarize");
    expect(fetched).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith(expect.stringContaining("aren't saved yet"));
    // A question stays where it was typed, to be asked again.
    await ask("Who pays?");
    expect(fetched).not.toHaveBeenCalled();
    expect(document.querySelector("textarea")!.value).toBe("Who pays?");
  });

  it("says there's nothing to sum up without offering it again", async () => {
    answers({ status: "nothing" });
    show();
    await click("Summarize");
    expect(page()).toContain("There's nothing in these notes to sum up yet.");
    expect(button("Try again")).toBeUndefined();
  });

  it("gives way, while the notes are being saved, to what's asked after it", async () => {
    answers(SUMMED);
    let save = () => {};
    notes.settle.mockImplementationOnce(() => new Promise<boolean>((r) => (save = () => r(true))));
    show();
    await ask("Who pays?");
    await click("Summarize");
    await act(async () => save());
    expect(fetched).toHaveBeenCalledOnce();
    expect(sent().body).toEqual({ kind: "summary" });
    expect(document.querySelector("textarea")!.value).toBe("Who pays?");
  });
});

describe("a question", () => {
  it("is kept in the private notes when records were given, links them, and takes the one before it along", async () => {
    answers(
      { status: "answered", points: [{ text: "The rate is $450 per hour.", from: [], unsure: [], records: [{ kind: "agreement", title: "Engagement letter", of: "Bellhaven", href: "/agreements/1" }] }], dropped: 0 },
      { keep: "private", filed: true, notRead: ["Documents couldn't be read right now."] },
    );
    show();
    await ask("What is our rate?");
    expect(sent().body).toEqual({ kind: "question", question: "What is our rate?", earlier: [] });
    expect(document.querySelector('a[href="/agreements/1"]')).not.toBeNull();
    expect(page()).toContain("so it's kept in your private notes");
    expect(page()).toContain("Documents couldn't be read right now.");
    await click("Add to my private notes");
    expect(notes.add).toHaveBeenCalledWith("private", expect.anything());
    await ask("Since when?");
    expect(sent(1).body).toEqual({ kind: "question", question: "Since when?", earlier: [{ question: "What is our rate?", answer: "The rate is $450 per hour." }] });
  });

  it("that has no answer says so, and one that failed can be tried again", async () => {
    answers({ status: "not_noted" }, { filed: true, keep: "private" });
    show();
    await ask("Any sanctions?");
    expect(page()).toContain("The notes and records Spector read don't say.");
    expect(button("Add to my private notes")).toBeUndefined();
    fetched.mockImplementation(async () => Response.json({ error: "You've reached today's limit for Spector. Try again tomorrow." }, { status: 429 }));
    await ask("Any sanctions?");
    expect(page()).toContain("today's limit");
    answers(SUMMED);
    await click("Try again");
    expect(sent(2).body).toEqual(sent(1).body);
    // Refused for good: asked again it would be the same.
    fetched.mockImplementation(async () => Response.json({ error: "This client declined AI use." }, { status: 403 }));
    await ask("Any sanctions?");
    expect(page()).toContain("This client declined AI use.");
    expect(button("Try again")).toBeUndefined();
  });
});

describe("tasks", () => {
  it("are offered with who, when and whose they are, and made in the dialog, filled in", async () => {
    finds({ status: "found", items: [TASK, MARCUS], dropped: 0, full: true });
    makeTaskFromNote.mockResolvedValue({ ok: true, id: "t1" });
    show();
    await click("Find tasks");
    expect(sent()).toEqual({ url: `/api/meetings/${id}/tasks`, body: {} });
    expect(page()).toContain("Sam Reyes, “by January 15”, ");
    expect(page()).toContain("Marcus, no date");
    expect(page()).toContain("Client's promise");
    expect(page()).toContain("there may be more");
    expect(makeTaskFromNote).not.toHaveBeenCalled();
    await click("Make task: Serve the amended disclosures");
    const dialog = document.querySelector("[role=dialog]")!;
    expect([...dialog.querySelectorAll("input")].map((i) => i.value)).toEqual(expect.arrayContaining(["Serve the amended disclosures", "2099-01-15"]));
    await click("Make task");
    expect(makeTaskFromNote).toHaveBeenCalledWith(expect.objectContaining({ meetingId: id, noteId: "n1", text: TASK.words, title: TASK.text, assigneeId: "sam", commitment: "firm" }));
  });

  it("leave empty what the notes don't say, and aren't offered twice", async () => {
    finds({ status: "found", items: [TASK, MARCUS], dropped: 0 });
    show({ tasks: [{ id: "t1", title: "Serve disclosures", owner: "Sam Reyes", dueAt: null, done: false, commitment: "firm", fromText: TASK.words }] as unknown as MeetingDetail["tasks"] });
    await click("Find tasks");
    expect(button("Make task: Serve the amended disclosures")).toBeUndefined();
    expect(page()).toContain("Already a task: Serve disclosures, Sam Reyes");
    await click("Make task: Send the receipts");
    expect(document.querySelector<HTMLInputElement>("[role=dialog] input[type=date]")!.value).toBe("");
    expect(document.querySelector("[role=dialog]")!.textContent).toContain("Marcus will send the receipts.");
  });

  it("can still be made when their line has a task that may be another thing, which is said", async () => {
    const line = "Dana to call the clerk; Marcus will send the receipts.";
    finds({ status: "found", items: [{ ...MARCUS, words: line, from: [{ ...LINE, index: 1, text: line }] }], dropped: 0 });
    show({ tasks: [{ id: "t1", title: "Call the clerk", owner: "Dana Okafor", dueAt: null, done: true, commitment: "firm", fromText: "Dana to call the clerk" }] as unknown as MeetingDetail["tasks"] });
    await click("Find tasks");
    expect(page()).toContain("This line has a task: Call the clerk, Dana Okafor, done");
    expect(page()).not.toContain("Already a task");
    expect(button("Make task: Send the receipts")).toBeDefined();
  });

  it("are none when the notes leave nothing to do, which isn't said when something was left out", async () => {
    finds({ status: "found", items: [], dropped: 0 });
    show();
    await click("Find tasks");
    expect(page()).toContain("The shared notes leave nothing to do.");
    finds({ status: "found", items: [], dropped: 2 });
    await click("Find tasks");
    expect(page()).not.toContain("leave nothing to do");
    expect(page()).toContain("2 items were left out");
  });
});

describe("what it offers", () => {
  it("is one card at a time: what was asked last", async () => {
    answers(SUMMED);
    show();
    await click("Summarize");
    finds({ status: "empty" });
    await click("Find tasks");
    expect(page()).not.toContain("The cutoff is March 12.");
    expect(page()).toContain("Nothing is written in the shared notes yet.");
  });

  it("is only what's switched on", () => {
    show({}, { read: false, tasks: true, recap: true });
    expect(document.querySelector("textarea")).toBeNull();
    expect(button("Find tasks")).toBeDefined();
    show({}, { read: true, tasks: false, recap: false });
    expect(button("Find tasks")).toBeUndefined();
    expect(button("Summarize")).toBeDefined();
    show({}, { read: false, tasks: false, recap: true });
    expect(page()).toBe("");
  });

  it("is reading alone for somebody who can only look at the matter: what they keep is their own", async () => {
    answers(SUMMED);
    show({ viewOnly: { ask: "Dana Okafor", request: null } });
    expect(button("Find tasks")).toBeUndefined();
    await click("Summarize");
    await click("Add to my private notes");
    expect(notes.add).toHaveBeenCalledWith("private", expect.anything());
    show({ viewOnly: { ask: null, request: null } }, { read: false, tasks: true, recap: true });
    expect(page()).toBe("");
  });

  it("is nothing once someone in the meeting says no to AI use, an answer that's showing included", async () => {
    answers(SUMMED);
    show();
    await click("Summarize");
    show({ participants: [{ id: "p1", name: "Marcus Hale", consent: { ai_use: { state: "withdrawn" } } }] as unknown as MeetingDetail["participants"] });
    expect(page()).toContain("Marcus Hale said no to AI use in this meeting");
    expect(page()).not.toContain("The cutoff is March 12.");
    expect(button("Summarize")).toBeUndefined();
  });
});
