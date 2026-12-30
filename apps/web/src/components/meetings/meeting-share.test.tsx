// @vitest-environment jsdom
import type { RecapDraft } from "@spector/core/meetings";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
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

const settle = vi.fn(async () => true);
const fetched = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const { recapLines, ShareWithClient } = await import("./meeting-share");

const note = (body: string, visibility: "matter" | "private"): MeetingNote => ({ id: body, author: { id: "d", name: "Dana Okafor" }, body, doc: null, visibility, revision: 1, updatedAt: "2026-12-18T16:00:00Z" });
const MEETING: MeetingDetail = {
  id: "g1",
  title: "Bellhaven: weak on notice",
  startsAt: "2026-12-18T15:00:00Z",
  timeFromCalendar: false,
  endsAt: "2026-12-18T15:30:00Z",
  timeZone: "America/New_York",
  state: "completed",
  client: { id: "c1", name: "Bellhaven" },
  matter: { id: "m1", name: "Contract dispute" },
  organizer: { id: "d", name: "Dana Okafor" },
  event: null,
  mine: true,
  viewOnly: null,
  template: null,
  how: "Phone",
  medium: "phone",
  completedAt: null,
  completedBy: null,
  notes: [note("Decisions\n  Send the lease by Friday  \n\nHearing is March 3", "matter"), note("They may settle low", "private")],
  participants: [],
  tasks: [],
};
const WHEN = { startsAt: MEETING.startsAt, endsAt: MEETING.endsAt, state: "completed" as const };
const ID = /^[0-9a-f-]{36}$/;
const NOT_SHARED: MeetingSharing = { place: null, when: WHEN, share: null, recaps: [] };
const SHARED: MeetingSharing = { place: "link", when: WHEN, share: { title: "First call", withPlace: false, by: "Dana Okafor", at: "2026-12-18T17:00:00Z" }, recaps: [] };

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
  settle.mockReset().mockResolvedValue(true);
  fetched.mockReset();
  vi.stubGlobal("fetch", fetched);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

const show = (sharing: MeetingSharing, meeting: Partial<MeetingDetail> = {}, drafts = false) =>
  act(() => root.render(<ShareWithClient meeting={{ ...MEETING, ...meeting }} sharing={sharing} drafts={drafts} settle={settle} now="2026-12-25T15:00:00Z" actionClass="" subClass="" />));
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
    attempt: expect.stringMatching(ID),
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

it("sends once, however often Enter is pressed, and survives a lost connection as the same recap", async () => {
  let answer!: (r: { ok: true }) => void;
  shareMeeting.mockReset().mockRejectedValueOnce(new TypeError("Failed to fetch")).mockImplementationOnce(() => new Promise((r) => (answer = r)));
  show(SHARED);
  await press("Write a recap");
  type(dialog().querySelector("textarea")!, "The hearing is March 3.");
  await submit();
  expect(dialog().textContent).toContain("Couldn't reach Spector. Check your connection and try again.");
  await submit();
  await submit();
  expect(shareMeeting).toHaveBeenCalledTimes(2);
  await act(async () => answer({ ok: true }));
  expect(dialog()).toBeNull();
  const [first, second] = shareMeeting.mock.calls.map((c) => c[1] as { attempt: string; title: string | null; withPlace: boolean | null });
  expect(first!.attempt).toBe(second!.attempt);
  // What a colleague may have changed since isn't put back.
  expect([first!.title, first!.withPlace]).toEqual([null, null]);
  // The next recap is another one.
  await press("Write a recap");
  expect(dialog().querySelector("textarea")!.value).toBe("");
});

it("never carries one client's words to another", async () => {
  show(NOT_SHARED);
  await act(async () => host.querySelector("button")!.click());
  type(dialog().querySelector("textarea")!, "For Bellhaven only.");
  // Refiled by someone else, which the page learns as the dialog is open.
  const elsewhere = { client: { id: "c2", name: "Ridgeway" }, matter: { id: "m2", name: "Acquisition" } };
  show(NOT_SHARED, elsewhere);
  expect(dialog().textContent).toContain("Share with Bellhaven");
  expect(dialog().textContent).toContain("isn't filed with Bellhaven the same way any more");
  expect(button("Share", dialog()).disabled).toBe(true);
  await press("Cancel", dialog());
  await act(async () => host.querySelector("button")!.click());
  expect(dialog().textContent).toContain("Share with Ridgeway");
  expect(dialog().querySelector("textarea")!.value).toBe("");
  await press("Cancel", dialog());
  // Filed back, the words are there.
  show(NOT_SHARED);
  await act(async () => host.querySelector("button")!.click());
  expect(dialog().querySelector("textarea")!.value).toBe("For Bellhaven only.");
});

it("says when the client sees it, once Calendar has moved on from what the meeting says", () => {
  const next = { startsAt: "2026-12-30T15:00:00Z", endsAt: "2026-12-30T15:30:00Z", state: "scheduled" as const };
  const coming = { state: "scheduled" as const, startsAt: "2026-12-29T15:00:00Z", endsAt: "2026-12-29T15:30:00Z" };
  show({ ...SHARED, when: next }, coming);
  expect(host.textContent).toMatch(/It moved on Calendar: they see it at .*Dec 30/);
  show({ ...SHARED, when: { ...coming, state: "canceled" } }, coming);
  expect(host.textContent).toContain("It was deleted from Calendar, so they see it as canceled.");
  show({ ...SHARED, when: null }, coming);
  expect(host.textContent).toContain("Its time changed on Calendar, so they don't see it now.");
  show({ ...SHARED, when: coming }, coming);
  expect(host.textContent).not.toContain("Calendar");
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

describe("a draft from Spector", () => {
  const DRAFT: RecapDraft = { status: "drafted", text: "The hearing is March 3.\n\nWe will send the lease by Friday.", unsure: ["March 3"], leftOut: ["They may settle low"], dropped: 0 };
  const replies = (draft: RecapDraft) => fetched.mockImplementation(async () => Response.json(draft));
  const box = () => dialog().querySelector("textarea")!;
  /** "Have an attorney read it first": the last of the form's boxes to tick. */
  const held = () => [...dialog().querySelectorAll("[role=checkbox]")].at(-1)!.getAttribute("aria-checked");

  it("fills the empty box, asks for an attorney's reading, and says what to check and what was kept out", async () => {
    replies(DRAFT);
    show(SHARED, {}, true);
    await press("Write a recap");
    await press("Draft with Spector");
    expect(settle).toHaveBeenCalledOnce();
    expect(fetched).toHaveBeenCalledWith("/api/meetings/g1/recap", expect.objectContaining({ body: "{}" }));
    expect(box().value).toBe("The hearing is March 3.\n\nWe will send the lease by Friday.");
    expect(held()).toBe("true");
    expect(dialog().textContent).toContain("Check against the notes: March 3");
    expect(dialog().textContent).toContain("One line was kept out as the firm's own");
    expect(shareMeeting).not.toHaveBeenCalled();
    // Closed and opened again, it still asks for an attorney.
    await press("Cancel", dialog());
    await press("Write a recap");
    expect(held()).toBe("true");
    await submit();
    expect(shareMeeting).toHaveBeenCalledWith("g1", expect.objectContaining({ recap: DRAFT.status === "drafted" ? DRAFT.text : "", hold: true }));
  });

  it("never writes over words that are there", async () => {
    replies(DRAFT);
    show(SHARED, {}, true);
    await press("Write a recap");
    type(box(), "My own words.");
    expect(button("Draft with Spector")).toBeUndefined();
    type(box(), "");
    let come = (_: Response) => {};
    fetched.mockImplementation(() => new Promise<Response>((r) => (come = r)));
    await press("Draft with Spector");
    type(box(), "My own words.");
    await act(async () => come(Response.json(DRAFT)));
    expect(box().value).toBe("My own words.");
    expect(held()).toBe("false");
    expect(dialog().textContent).toContain("You wrote something first, so the draft wasn't put in.");
  });

  it("isn't asked for, or put in, once the dialog was closed on it: the words there now are the person's", async () => {
    replies(DRAFT);
    show(SHARED, {}, true);
    for (const at of ["saving", "writing"] as const) {
      let go = () => {};
      if (at === "saving") settle.mockImplementationOnce(() => new Promise<boolean>((r) => (go = () => r(true))));
      else fetched.mockImplementationOnce(() => new Promise<Response>((r) => (go = () => r(Response.json(DRAFT)))));
      await press("Write a recap");
      await press("Draft with Spector");
      await press("Cancel", dialog());
      await press("Write a recap");
      type(box(), "My own words.");
      await act(async () => go());
      expect(fetched).toHaveBeenCalledTimes(at === "saving" ? 0 : 1);
      expect(box().value).toBe("My own words.");
      type(box(), "");
      await press("Cancel", dialog());
    }
  });

  it("reads only notes that are saved, and says why there's no draft", async () => {
    settle.mockResolvedValue(false);
    show(SHARED, {}, true);
    await press("Write a recap");
    await press("Draft with Spector");
    expect(fetched).not.toHaveBeenCalled();
    expect(dialog().textContent).toContain("Your latest notes aren't saved yet");
    settle.mockResolvedValue(true);
    replies({ status: "nothing", leftOut: ["They may settle low"] });
    await press("Draft with Spector");
    expect(box().value).toBe("");
    expect(dialog().textContent).toContain("Spector found nothing in the shared notes for the client.");
    expect(dialog().textContent).toContain("They may settle low");
    replies({ status: "unbacked" });
    await press("Draft with Spector");
    expect(dialog().textContent).toContain("couldn't point to where it comes from");
    expect(dialog().textContent).not.toContain("found nothing");
  });

  it("leaves off what a recap can't hold, and says so", async () => {
    replies({ status: "drafted", text: `${"a".repeat(3000)}\n\n${"b".repeat(3000)}`, unsure: [], leftOut: [], dropped: 2, full: true });
    show(SHARED, {}, true);
    await press("Write a recap");
    await press("Draft with Spector");
    expect(box().value).toBe("a".repeat(3000));
    expect(dialog().textContent).toContain("its last part was left off");
    expect(dialog().textContent).toContain("2 paragraphs were left out");
    expect(dialog().textContent).toContain("the notes may have more for the client");
  });

  it("isn't offered while it's off, before the meeting, or when someone in it said no to AI use", async () => {
    const guest = { id: "p1", name: "Marcus Hale", consent: { ai_use: { state: "refused" } } } as MeetingDetail["participants"][number];
    const soon = { startsAt: "2027-01-05T15:00:00Z", endsAt: "2027-01-05T16:00:00Z", state: "scheduled" as const };
    for (const [sharing, over, on] of [[SHARED, {}, false], [{ ...SHARED, when: soon }, soon, true], [SHARED, { participants: [guest] }, true]] as const) {
      show(sharing, over as Partial<MeetingDetail>, on);
      await press("Write a recap");
      expect(dialog()).not.toBeNull();
      expect(button("Draft with Spector")).toBeUndefined();
      await press("Cancel", dialog());
    }
  });
});
