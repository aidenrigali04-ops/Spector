// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { MeetingDetail, MeetingNote } from "@/server/meetings/queries";
import type { MeetingSharing } from "@/server/meetings/share";

/** Sharing a meeting with its client, from its panel (redesign R4): what's offered, what's sent, and where it stands. */

const shareMeeting = vi.fn();
const unshareMeeting = vi.fn();
const sendHeldRecap = vi.fn();
const notify = vi.fn();
const refresh = vi.fn();
let role = "paralegal";
vi.mock("@/app/(paper)/(app)/meetings/actions", () => ({ shareMeeting, unshareMeeting, sendHeldRecap }));
vi.mock("@/components/shell/shell-context", () => ({ useShell: () => ({ notify }) }));
vi.mock("@/components/viewer", () => ({ useViewer: () => ({ role }) }));
vi.mock("@/components/portal/portal-audience", () => ({ PortalAudience: () => <>Jordan Pike sees it there once it&apos;s sent.</> }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

const { recapLines, ShareWithClient } = await import("./meeting-share");

const note = (body: string, visibility: "matter" | "private"): MeetingNote => ({ id: body, author: { id: "d", name: "Dana Okafor" }, body, doc: null, visibility, revision: 1, updatedAt: "2026-12-18T16:00:00Z" });
const MEETING: MeetingDetail = {
  id: "g1",
  title: "Bellhaven: weak on notice",
  startsAt: "2026-12-18T15:00:00Z",
  endsAt: "2026-12-18T15:30:00Z",
  timeZone: "America/New_York",
  state: "completed",
  client: { id: "c1", name: "Bellhaven" },
  matter: { id: "m1", name: "Contract dispute" },
  organizer: { id: "d", name: "Dana Okafor" },
  event: null,
  mine: true,
  template: null,
  how: "Phone",
  medium: "phone",
  completedAt: null,
  completedBy: null,
  notes: [note("Decisions\n  Send the lease by Friday  \n\nHearing is March 3", "matter"), note("They may settle low", "private")],
  participants: [],
  tasks: [],
};
const NOT_SHARED: MeetingSharing = { place: null, share: null, recaps: [] };
const SHARED: MeetingSharing = { place: "link", share: { title: "First call", withPlace: false, by: "Dana Okafor", at: "2026-12-18T17:00:00Z" }, recaps: [] };

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});
let root: Root;
let host: HTMLElement;
beforeEach(() => {
  role = "paralegal";
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  for (const f of [shareMeeting, unshareMeeting, sendHeldRecap]) f.mockReset().mockResolvedValue({ ok: true });
  notify.mockReset();
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

const show = (sharing: MeetingSharing, meeting: Partial<MeetingDetail> = {}) =>
  act(() => root.render(<ShareWithClient meeting={{ ...MEETING, ...meeting }} sharing={sharing} now="2026-12-25T15:00:00Z" actionClass="" subClass="" />));
const button = (name: string, within: ParentNode = document) => [...within.querySelectorAll("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent) === name)!;
const press = (name: string, within?: ParentNode) => act(async () => button(name, within).click());
const dialog = () => document.querySelector<HTMLElement>("[role=dialog]")!;
const type = (el: HTMLInputElement | HTMLTextAreaElement, value: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
const submit = () => act(async () => dialog().querySelector("form")!.requestSubmit());

it("offers lines of the shared notes, once each, and never a private one's", () => {
  expect(recapLines({ notes: [...MEETING.notes, note("Hearing is March 3", "matter")] })).toEqual(["Decisions", "Send the lease by Friday", "Hearing is March 3"]);
});

it("waits for the meeting to be filed", () => {
  show(NOT_SHARED, { client: null, matter: null });
  expect(host.querySelector("button")!.disabled).toBe(true);
  expect(host.textContent).toContain("File the meeting first");
});

it("starts from a name that says nothing of the firm's own, and sends the recap that was written", async () => {
  show(NOT_SHARED);
  await act(async () => host.querySelector("button")!.click());
  // What was typed in the notes since the page opened is in the lines.
  expect(refresh).toHaveBeenCalled();
  expect(dialog().textContent).toContain("Jordan Pike sees it there once it's sent.");
  expect(dialog().textContent).not.toContain("They may settle low");
  expect(dialog().querySelector<HTMLInputElement>("input[maxlength='200']")!.value).toBe("Meeting with Dana Okafor");
  expect(dialog().querySelector("[role=checkbox]")).toBeNull();
  await press("Add “Send the lease by Friday”");
  await press("Add “Hearing is March 3”");
  const box = dialog().querySelector("textarea")!;
  expect(box.value).toBe("Send the lease by Friday\nHearing is March 3");
  expect(document.activeElement).toBe(box);
  expect(button("Add “Hearing is March 3”")).toBeUndefined();
  await act(async () => dialog().querySelector<HTMLElement>("[role=checkbox]")!.click());
  await submit();
  expect(shareMeeting).toHaveBeenCalledWith("g1", {
    title: "Meeting with Dana Okafor",
    withPlace: true,
    recap: "Send the lease by Friday\nHearing is March 3",
    hold: true,
    clientId: "c1",
    matterId: "m1",
  });
  expect(notify).toHaveBeenCalledWith("The recap is waiting for an attorney");
  expect(dialog()).toBeNull();
});

it("keeps what was written when it closes by accident, or can't be sent", async () => {
  shareMeeting.mockResolvedValue({ ok: false, message: "Couldn't share the meeting. Try again." });
  show(SHARED);
  await press("Write a recap");
  type(dialog().querySelector("textarea")!, "The hearing is March 3.");
  await submit();
  expect(dialog().textContent).toContain("Couldn't share the meeting. Try again.");
  await press("Cancel", dialog());
  expect(dialog()).toBeNull();
  await press("Write a recap");
  expect(dialog().querySelector("textarea")!.value).toBe("The hearing is March 3.");
  // As it was shared: its name, and without the link.
  expect(dialog().querySelector<HTMLInputElement>("input[maxlength='200']")!.value).toBe("First call");
  expect(dialog().querySelector("[role=checkbox]")!.getAttribute("aria-checked")).toBe("false");
});

it("says where each recap stands, and lets an attorney send one that's held", async () => {
  const recaps: MeetingSharing["recaps"] = [
    { id: "u3", body: "We may settle.", status: "held", at: "2026-12-24T15:00:00Z", by: "Priya Natarajan" },
    { id: "u2", body: "Bring the lease.", status: "sent", at: "2026-12-23T15:00:00Z", by: "Dana Okafor" },
    { id: "u1", body: "Hello.", status: "delivered", at: "2026-12-22T15:00:00Z", by: "Dana Okafor" },
  ];
  show({ ...SHARED, recaps });
  const said = () => [...host.querySelectorAll("summary")].map((s) => s.textContent);
  expect(said()).toEqual([
    "Recap · Waiting for an attorney to read it",
    expect.stringMatching(/^Recap · Sent .*Dec 23.*\. Not read yet$/),
    expect.stringMatching(/^Recap · Reached them .*Dec 22/),
  ]);
  expect(button("Approve and send")).toBeUndefined();
  role = "attorney";
  show({ ...SHARED, recaps });
  await press("Approve and send");
  expect(sendHeldRecap).toHaveBeenCalledWith("u3");
});

it("asks before it's taken out, and says what stays", async () => {
  show({ ...SHARED, recaps: [{ id: "u2", body: "Bring the lease.", status: "sent", at: "2026-12-23T15:00:00Z", by: "Dana Okafor" }] });
  await press("Take it out");
  expect(unshareMeeting).not.toHaveBeenCalled();
  expect(dialog().textContent).toContain("What you've sent them about it stays with their updates.");
  await press("Take it out", dialog());
  expect(unshareMeeting).toHaveBeenCalledWith("g1");
  expect(notify).toHaveBeenCalledWith("Taken out of their portal");
  expect(dialog()).toBeNull();
});
