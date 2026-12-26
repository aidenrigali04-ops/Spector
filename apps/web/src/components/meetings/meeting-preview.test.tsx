// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import type { MeetingGlance } from "@/server/meetings/glance";

/** A meeting beside what led to it (redesign R5): what it says, where it leads, and what it says when it can't be read. */

const openRecord = vi.fn();
const dismissRecord = vi.fn();
vi.mock("@/components/shell/shell-context", () => ({ useShell: () => ({ openRecord, dismissRecord }) }));
vi.mock("next/link", () => ({ default: (p: React.ComponentProps<"a">) => <a {...p} /> }));

const { MeetingPreview } = await import("./meeting-preview");

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const glance = (id: string, more: Partial<MeetingGlance> = {}): MeetingGlance => ({
  id,
  title: "Deposition prep",
  startsAt: "2026-12-18T15:00:00Z",
  endsAt: "2026-12-18T15:45:00Z",
  timeZone: "America/New_York",
  clock: "12",
  state: "scheduled",
  how: "Phone",
  needsReview: true,
  client: { id: "c1", name: "Bellhaven Holdings" },
  matter: { id: "m1", name: "Contract dispute", number: "2026-0007" },
  organizer: "Dana Okafor",
  people: [
    { id: "p1", name: "Priya Natarajan", role: null, member: true },
    { id: "p2", name: "Nora Quinn", role: "opposing_counsel", member: false },
  ],
  notes: [
    { id: "n1", author: "Dana Okafor", mine: true, private: true, text: "Ask about March." },
    { id: "n2", author: "Sam Reyes", mine: false, private: false, text: "The witness is ready." },
  ],
  tasks: [
    { id: "t1", title: "Send the exhibit list", owner: "Priya Natarajan", dueAt: null, done: false },
    { id: "t2", title: "Book the room", owner: "Sam Reyes", dueAt: null, done: true },
  ],
  ...more,
});

async function show(id: string, answer: Response) {
  vi.stubGlobal("fetch", vi.fn(async () => answer));
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(<MeetingPreview id={id} nonce={0} />));
  await act(async () => await new Promise((r) => setTimeout(r, 0)));
  return host;
}

it("says when and how it was, whose notes say what, what came of it and who was there", async () => {
  const host = await show("meeting-1", Response.json(glance("meeting-1")));
  expect(host.querySelector("h2")!.textContent).toBe("Deposition prep");
  const text = host.textContent!;
  for (const said of ["Dec 18", "10", "Phone", "Needs review", "Dana Okafor", "Your private note", "Ask about March.", "Sam Reyes", "The witness is ready.", "Send the exhibit list", "Nora Quinn", "Opposing counsel"]) expect(text).toContain(said);
  expect(host.querySelector(".line-through")!.textContent).toBe("Book the room");
  expect([...host.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual(["/meetings/meeting-1"]);
});

it("opens the matter it's filed under beside the page, and closes itself when the meeting opens", async () => {
  const host = await show("meeting-2", Response.json(glance("meeting-2")));
  act(() => [...host.querySelectorAll("button")].find((b) => b.textContent === "Bellhaven Holdings · Contract dispute")!.click());
  expect(openRecord).toHaveBeenCalledWith({ kind: "matter", id: "m1", label: "Contract dispute", clientId: "c1" });
  const link = host.querySelector("a")!;
  link.addEventListener("click", (e) => e.preventDefault());
  act(() => link.click());
  expect(dismissRecord).toHaveBeenCalledOnce();
  // In a new tab, the preview stays.
  act(() => void link.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, metaKey: true })));
  expect(dismissRecord).toHaveBeenCalledOnce();
});

it("says so when there's nothing filed, written or listed, and when it was canceled", async () => {
  const host = await show("meeting-3", Response.json(glance("meeting-3", { client: null, matter: null, notes: [], tasks: [], people: [], state: "canceled", needsReview: false })));
  for (const said of ["Not filed", "No notes you can read yet.", "Nobody is listed on this meeting yet.", "Canceled"]) expect(host.textContent).toContain(said);
  expect(host.textContent).not.toContain("Action items");
});

it("names nothing of a meeting the person can't open", async () => {
  const host = await show("meeting-4", Response.json({ error: "not_found" }, { status: 404 }));
  expect(host.textContent).toBe("This record was removed, or you no longer have access to it.");
});
