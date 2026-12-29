// @vitest-environment jsdom
import { act, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const saveNote = vi.fn();
const makeTaskFromNote = vi.fn();
vi.mock("@/app/(paper)/(app)/meetings/actions", () => ({ saveNote, makeTaskFromNote }));
// The Docs editor needs a real browser; a textarea stands in, reporting its text as a one-paragraph document.
vi.mock("@/components/docs/notes-body", async () => {
  const { createElement } = await import("react");
  type Props = { label: string; content: { content?: { content?: { text?: string }[] }[] } | null; onChange?: (doc: object, text: string) => void; onSelect?: (t: string) => void; onBlur?: () => void };
  const textOf = (c: Props["content"]) => (c?.content ?? []).map((b) => (b.content ?? []).map((t) => t.text ?? "").join("")).join("\n");
  return {
    NotesBody: ({ label, content, onChange, onSelect, onBlur }: Props) =>
      createElement("textarea", {
        "aria-label": label,
        defaultValue: textOf(content),
        onChange: (e: { currentTarget: HTMLTextAreaElement }) => onChange?.(docOf(e.currentTarget.value), e.currentTarget.value),
        onSelect: (e: { currentTarget: HTMLTextAreaElement }) => {
          const t = e.currentTarget;
          onSelect?.(t.value.slice(t.selectionStart, t.selectionEnd).trim());
        },
        onBlur,
      }),
  };
});
const docOf = (text: string) => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });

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

type Note = Parameters<typeof NotesEditor>[0]["shared"];
function render(shared: Note = null, members: { id: string; name: string }[] = [], personal: Note = null, readOnly = false) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(<NotesEditor meetingId={MEETING} shared={shared} personal={personal} members={members} viewerId="dana" timeZone="America/New_York" readOnly={readOnly} />));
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

const notepadOf = (host: HTMLElement) => host.querySelector<HTMLTextAreaElement>("textarea[aria-label=Notes]")!;
const privateOf = (host: HTMLElement) => host.querySelector<HTMLTextAreaElement>("textarea[aria-label='Private notes']")!;

describe("NotesEditor", () => {
  it("the first save writes the shared note, with its document, and every later one saves that same note", async () => {
    vi.useFakeTimers();
    saveNote.mockResolvedValue({ ok: true, id: NOTE, revision: 1, updatedAt: "2026-12-10T15:00:00Z" });
    const host = render();
    type(notepadOf(host), "Client wants a call back");
    await settle();
    type(notepadOf(host), "Client wants a call back Friday");
    await settle();
    expect(saveNote.mock.calls.map(([a]) => a)).toEqual([
      { meetingId: MEETING, noteId: null, body: "Client wants a call back", visibility: "matter", doc: docOf("Client wants a call back") },
      { meetingId: MEETING, noteId: NOTE, body: "Client wants a call back Friday", visibility: "matter", doc: docOf("Client wants a call back Friday") },
    ]);
    expect(host.textContent).toContain("Saved");
    expect(host.textContent).toContain("marked privileged and confidential");
  });

  it("keeps private notes apart: they save as the person's own private note", async () => {
    vi.useFakeTimers();
    saveNote.mockResolvedValue({ ok: true, id: NOTE, revision: 2, updatedAt: "2026-12-10T15:00:00Z" });
    const host = render(null, [], { id: NOTE, body: "Floor is $240k", doc: null, visibility: "private" });
    expect(privateOf(host).value).toBe("Floor is $240k");
    expect(host.textContent).toContain("Private notes · only you");
    type(privateOf(host), "Floor is $240k, firm");
    await settle();
    expect(saveNote).toHaveBeenCalledWith({ meetingId: MEETING, noteId: NOTE, body: "Floor is $240k, firm", visibility: "private", doc: docOf("Floor is $240k, firm") });
  });

  it("somebody who can only look at the matter keeps their private notes, and has no notepad or task to make", async () => {
    vi.useFakeTimers();
    saveNote.mockResolvedValue({ ok: true, id: NOTE, revision: 1, updatedAt: "2026-12-10T15:00:00Z" });
    const host = render(null, [{ id: "sam", name: "Sam Reyes" }], null, true);
    expect(notepadOf(host)).toBeNull();
    expect(host.textContent).not.toMatch(/marked privileged|Make a task|Select words/);
    type(privateOf(host), "Ask about the dock");
    await settle();
    expect(saveNote.mock.calls.map(([a]) => [a.body, a.visibility])).toEqual([["Ask about the dock", "private"]]);
  });

  it("an empty notepad writes nothing, and a failed save offers a retry", async () => {
    vi.useFakeTimers();
    const host = render();
    type(notepadOf(host), "   ");
    await settle();
    expect(saveNote).not.toHaveBeenCalled();
    saveNote.mockResolvedValueOnce({ ok: false, message: "Couldn't save your notes. Try again." });
    type(notepadOf(host), "Witness list");
    await settle();
    expect(host.querySelector("[role=alert]")?.textContent).toBe("Couldn't save your notes. Try again.");
    saveNote.mockResolvedValueOnce({ ok: true, id: NOTE, revision: 1, updatedAt: "2026-12-10T15:00:00Z" });
    const retry = [...host.querySelectorAll("button")].find((b) => b.textContent === "Retry saving")!;
    await act(async () => retry.click());
    await settle();
    expect(saveNote).toHaveBeenLastCalledWith({ meetingId: MEETING, noteId: null, body: "Witness list", visibility: "matter", doc: docOf("Witness list") });
    expect(host.querySelector("[role=alert]")).toBeNull();
  });

  it("makes selected words a task, saving the note first so the task links back to it", async () => {
    saveNote.mockResolvedValue({ ok: true, id: NOTE, revision: 2, updatedAt: "2026-12-10T15:00:00Z" });
    const host = render({ id: NOTE, body: "Recap. Priya to send the letter Monday. Next call in two weeks.", doc: null, visibility: "matter" }, [{ id: "dana", name: "Dana Okafor" }]);
    const make = [...host.querySelectorAll("button")].find((b) => b.textContent === "Make a task")!;
    expect(make.disabled).toBe(true);
    expect(host.textContent).toContain("Select words in your notes to make them a task.");
    const area = notepadOf(host);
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

describe("saving before Spector reads", () => {
  it("saves both notes at once, and says whether the shared one is saved: it's the only one Spector reads", async () => {
    const onShared = vi.fn();
    const saves = createRef<() => Promise<boolean>>();
    const host = document.body.appendChild(document.createElement("div"));
    root = createRoot(host);
    act(() => root!.render(<NotesEditor meetingId={MEETING} shared={null} personal={null} saves={saves} onShared={onShared} />));
    expect(await saves.current!()).toBe(true);
    expect(saveNote).not.toHaveBeenCalled();
    const type = (label: string, value: string) =>
      act(() => {
        const area = host.querySelector<HTMLTextAreaElement>(`textarea[aria-label="${label}"]`)!;
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(area, value);
        area.dispatchEvent(new Event("input", { bubbles: true }));
      });
    type("Notes", "Cutoff is March 12.");
    type("Private notes", "Floor is low.");
    const saving = (shared: boolean) =>
      saveNote.mockImplementation(async ({ visibility }: { visibility: string }) => ((visibility === "matter") === shared ? { ok: true, id: visibility === "matter" ? NOTE : "p1" } : { ok: false, message: "Couldn't save your notes." }));
    saving(false);
    await act(async () => expect(await saves.current!()).toBe(false));
    expect(saveNote).toHaveBeenCalledTimes(2);
    expect(onShared).not.toHaveBeenCalled();
    saving(true);
    type("Private notes", "Floor is very low.");
    await act(async () => expect(await saves.current!()).toBe(true));
    // The page is told which note it is, once.
    type("Notes", "Cutoff is March 15.");
    await act(async () => expect(await saves.current!()).toBe(true));
    expect(onShared.mock.calls).toEqual([[NOTE]]);
  });
});
