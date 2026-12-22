// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const saveNote = vi.fn();
const makeTaskFromNote = vi.fn();
vi.mock("@/app/(paper)/(app)/meetings/actions", () => ({ saveNote, makeTaskFromNote }));

const { NotesEditor } = await import("./notes-editor");

const MEETING = "00000000-0000-4000-8000-0000000000a1";
const NOTE = "00000000-0000-4000-8000-0000000000b1";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = "";
  root = undefined;
  vi.clearAllMocks();
  vi.useRealTimers();
});

function render(note: Parameters<typeof NotesEditor>[0]["note"] = null, members: { id: string; name: string }[] = []) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(<NotesEditor meetingId={MEETING} note={note} members={members} viewerId="dana" timeZone="America/New_York" />));
  return host;
}

/** Selects part of the notes the way React hears it. */
function select(area: HTMLTextAreaElement, from: number, to: number) {
  act(() => {
    area.focus();
    area.setSelectionRange(from, to);
    document.dispatchEvent(new Event("selectionchange"));
  });
}

/** Types into the notes the way React hears it. */
function type(area: HTMLTextAreaElement, value: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
  act(() => {
    set.call(area, value);
    area.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function settle() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1000);
  });
}

describe("NotesEditor", () => {
  it("the first save writes the note and every later one saves that same note", async () => {
    vi.useFakeTimers();
    saveNote.mockResolvedValue({ ok: true, id: NOTE, revision: 1, updatedAt: "2026-12-10T15:00:00Z" });
    const host = render();
    const area = host.querySelector("textarea")!;
    type(area, "Client wants a call back");
    await settle();
    type(area, "Client wants a call back Friday");
    await settle();
    expect(saveNote.mock.calls.map(([a]) => a)).toEqual([
      { meetingId: MEETING, noteId: null, body: "Client wants a call back", visibility: "private" },
      { meetingId: MEETING, noteId: NOTE, body: "Client wants a call back Friday", visibility: "private" },
    ]);
    expect(host.textContent).toContain("Saved");
  });

  it("starts private, and sharing saves the note as shared at once", async () => {
    vi.useFakeTimers();
    saveNote.mockResolvedValue({ ok: true, id: NOTE, revision: 2, updatedAt: "2026-12-10T15:00:00Z" });
    const host = render({ id: NOTE, body: "Agenda", visibility: "private" });
    expect(host.textContent).toContain("Only you can see these notes.");
    const shared = [...host.querySelectorAll("button")].find((b) => b.textContent === "Shared")!;
    act(() => shared.click());
    await settle();
    expect(saveNote).toHaveBeenCalledWith({ meetingId: MEETING, noteId: NOTE, body: "Agenda", visibility: "matter" });
    expect(host.textContent).toContain("Everyone who can open this meeting can read these notes.");
  });

  it("an empty notepad writes nothing, and a failed save offers a retry", async () => {
    vi.useFakeTimers();
    const host = render();
    const area = host.querySelector("textarea")!;
    type(area, "   ");
    await settle();
    expect(saveNote).not.toHaveBeenCalled();
    saveNote.mockResolvedValueOnce({ ok: false, message: "Couldn't save your notes. Try again." });
    type(area, "Witness list");
    await settle();
    expect(host.querySelector("[role=alert]")?.textContent).toBe("Couldn't save your notes. Try again.");
    saveNote.mockResolvedValueOnce({ ok: true, id: NOTE, revision: 1, updatedAt: "2026-12-10T15:00:00Z" });
    const retry = [...host.querySelectorAll("button")].find((b) => b.textContent === "Retry saving")!;
    await act(async () => retry.click());
    await settle();
    expect(saveNote).toHaveBeenLastCalledWith({ meetingId: MEETING, noteId: null, body: "Witness list", visibility: "private" });
    expect(host.querySelector("[role=alert]")).toBeNull();
  });

  it("makes selected words a task, saving the note first so the task links back to it", async () => {
    saveNote.mockResolvedValue({ ok: true, id: NOTE, revision: 2, updatedAt: "2026-12-10T15:00:00Z" });
    const host = render({ id: NOTE, body: "Recap. Priya to send the letter Monday. Next call in two weeks.", visibility: "private" }, [{ id: "dana", name: "Dana Okafor" }]);
    const make = [...host.querySelectorAll("button")].find((b) => b.textContent === "Make a task")!;
    expect(make.disabled).toBe(true);
    expect(host.textContent).toContain("Select words in your notes to make them a task.");
    const area = host.querySelector("textarea")!;
    select(area, 7, 39);
    expect(make.disabled).toBe(false);
    type(area, "Recap. Priya to send the letter Monday. Next call in two weeks!");
    await act(async () => make.click());
    expect(saveNote).toHaveBeenCalled();
    expect(document.querySelector("[role=dialog] blockquote")?.textContent).toBe("Priya to send the letter Monday.");
  });

  it("offers no task where there's no one to give it to", () => {
    const host = render(null);
    expect([...host.querySelectorAll("button")].some((b) => b.textContent === "Make a task")).toBe(false);
  });
});
