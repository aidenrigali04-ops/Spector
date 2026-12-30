// @vitest-environment jsdom
import type { NoteLink } from "@spector/core/meetings";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { MeetingDetail } from "@/server/meetings/queries";
import type { NotesOnPage } from "./meeting-spector";

/** The notes on a meeting's page, as Spector's links go to them: the notepad, the team's, and one's own that isn't in the notepad. */

const saveNote = vi.fn();
const goToPassage = vi.fn(() => true);
let onPage: NotesOnPage;
vi.mock("@/app/(paper)/(app)/meetings/actions", () => ({ saveNote, makeTaskFromNote: vi.fn(), setMeetingTemplate: vi.fn() }));
vi.mock("@/components/docs/go-to-passage", () => ({ goToPassage }));
vi.mock("@/components/shell/shell-context", () => ({ useShell: () => ({ notify: vi.fn() }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("./meeting-panel", () => ({
  MeetingPanel: ({ notes }: { notes: NotesOnPage }) => {
    onPage = notes;
    return null;
  },
}));
vi.mock("./people-section", () => ({ PeopleSection: () => null }));
// The Docs editor needs a real browser: a textarea stands in, and the editor it hands over is its name.
vi.mock("@/components/docs/notes-body", async () => {
  const { createElement, useEffect } = await import("react");
  const NotesBody = ({ label, onChange, onReady }: { label: string; onChange?: (doc: object, text: string) => void; onReady?: (editor: object) => void }) => {
    useEffect(() => onReady?.({ label, isDestroyed: false }), []); // eslint-disable-line react-hooks/exhaustive-deps
    return createElement("textarea", { "aria-label": label, onChange: (e: { currentTarget: HTMLTextAreaElement }) => onChange?.({ type: "doc" }, e.currentTarget.value) });
  };
  return { NotesBody };
});
const { MeetingPage } = await import("./meeting-page");

const note = (id: string, author: string, name: string) => ({ id, author: { id: author, name }, visibility: "matter", body: id, doc: null, revision: 1, updatedAt: "2026-12-22T15:00:00Z" });
const line = (id: string, of: NoteLink["of"]): NoteLink => ({ note: id, of, by: "", index: 0, label: null, text: "Cutoff is March 12." });
const wentTo = () => (goToPassage.mock.calls as unknown as [{ label: string }, NoteLink][]).map(([editor]) => editor.label);

let root: Root;
const show = (notes: object[]) =>
  act(async () =>
    root.render(
      <MeetingPage
        meeting={
          {
            id: "g1", title: "Conference", state: "open", startsAt: "2026-12-22T15:00:00Z", endsAt: "2026-12-22T16:00:00Z", timeZone: "America/New_York", timeFromCalendar: false, how: null, medium: null, mine: true, viewOnly: null,
            organizer: { id: "dana", name: "Dana Okafor" }, client: null, matter: null, event: null, template: null, participants: [], tasks: [], notes,
          } as unknown as MeetingDetail
        }
        now="2026-12-22T17:00:00Z"
        viewerId="dana"
        members={[]}
      />,
    ),
  );

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.clearAllMocks();
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

it("goes to a line in the notepad, in a colleague's note, and in one's own that isn't in the notepad", async () => {
  await show([note("n1", "dana", "Dana Okafor"), note("n2", "dana", "Dana Okafor"), note("n3", "sam", "Sam Reyes")]);
  await act(async () => void onPage.goTo(line("n1", "mine")));
  await act(async () => void onPage.goTo(line("n2", "mine")));
  await act(async () => void onPage.goTo(line("n3", "team")));
  expect(wentTo()).toEqual(["Notes", "Your other notes", "Sam Reyes's notes"]);
  expect(document.body.textContent).toContain("You, in another note");
});

it("knows the note first saved here as the notepad's, whichever other one there is", async () => {
  await show([]);
  saveNote.mockResolvedValue({ ok: true, id: "n2" });
  const pad = document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Notes"]')!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(pad, "Cutoff is March 12.");
    pad.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => void (await onPage.settle()));
  // Another tab had started one before it.
  await show([note("n1", "dana", "Dana Okafor"), note("n2", "dana", "Dana Okafor")]);
  await act(async () => void onPage.goTo(line("n2", "mine")));
  await act(async () => void onPage.goTo(line("n1", "mine")));
  expect(wentTo()).toEqual(["Notes", "Your other notes"]);
});
