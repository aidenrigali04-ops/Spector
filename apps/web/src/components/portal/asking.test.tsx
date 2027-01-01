// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { WaitingItem, WaitingPart } from "@/server/crm/follow-through";
import type { Ask, AskedFile, AskResult, PortalAsked } from "@/server/portal/asks";
import type { PortalPeople, PortalPerson } from "@/server/portal/people";

/*
 * The firm's side of asking a client for one thing: the sheet that asks, the link to pass on, and what came back, under
 * the part of the matter that waits for it.
 */

type Change = { ok: true } | { ok: false; message: string };
const ask = vi.fn<(a: Ask) => Promise<AskResult>>();
const link = vi.fn<(id: string) => Promise<AskResult>>();
const until = vi.fn<(id: string, day: string) => Promise<Change>>();
const answer = vi.fn<(id: string, words: string) => Promise<Change>>();
const stop = vi.fn<(id: string) => Promise<Change>>();
const review = vi.fn<(id: string, to: string, note: string, seen: string | null) => Promise<Change>>();
const receive = vi.fn<(id: string, note: string) => Promise<Change>>();
const [notify, refresh] = [vi.fn(), vi.fn()];
vi.mock("@/app/(paper)/(app)/clients/request-actions", () => ({ askClient: ask, askedLink: link, keepOpen: until, answerClient: answer, stopAskingClient: stop }));
vi.mock("@/app/(paper)/(app)/clients/follow-through-actions", () => ({ reviewPart: review, receivePart: receive }));
vi.mock("@/components/shell/shell-context", () => ({ useShell: () => ({ notify }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

const { WaitingCard } = await import("../crm/follow-through");
const { AskClient } = await import("./ask-client");

// Invented people at an invented firm and client.
const [MATTER, CLIENT, DANA] = ["m1", "c1", "u1"];
const NOW = "2026-12-20T15:00:00.000Z";
const file = (over: Partial<AskedFile> = {}): AskedFile => ({ id: "f1", name: "Pay stubs.pdf", bytes: 1000, pages: 3, checks: [], covers: null, sent_at: NOW, record: null, already: false, ...over });
const request = (over: Partial<PortalAsked> = {}): PortalAsked => ({
  id: "r1",
  part_id: "p1",
  person: "Ada Moss",
  been: true,
  shows: true,
  off: false,
  wants: "file",
  what: "Pay stubs",
  example: null,
  from: "2026-01-01",
  to: "2026-03-31",
  asked_by: DANA,
  asked_at: "2026-12-15T15:00:00.000Z",
  // To the end of the 29th, in New York.
  open_until: "2026-12-30T05:00:00.000Z",
  state: "theirs",
  opened_at: null,
  notes: [],
  files: [],
  ...over,
});
const item = (part: Partial<WaitingPart> = {}): WaitingItem => ({
  id: "w1",
  matter: { id: MATTER, name: "Harbor lease", number: null },
  client: { id: CLIENT, name: "Harbor Supply Inc." },
  taskId: null,
  expectedResult: "Pay stubs",
  counterparty: "Ada Moss",
  proofRequired: null,
  ownerId: DANA,
  backupId: null,
  reviewOn: "2026-12-29",
  state: "open",
  partsTotal: 1,
  partsAccepted: 0,
  partsToReview: 0,
  parts: [{ id: "p1", label: "Pay stubs", receivedAt: null, receivedNote: null, review: "pending", reviewNote: null, asked: null, ...part }],
});
const person = (over: Partial<PortalPerson> = {}): PortalPerson => ({
  id: "a1",
  name: "Ada Moss",
  email: "ada@harbor.example",
  granted_at: "2026-12-01T15:00:00Z",
  seen_at: "2026-12-02T15:00:00Z",
  link_expires_at: null,
  joined: true,
  member: false,
  sees: true,
  stopped: null,
  hidden: [],
  ...over,
});
const people = (over: Partial<PortalPeople> = {}): PortalPeople => ({ firm: "Fenwick & Doyle", people: [person()], address: "fenwick-doyle", canInvite: true, canPublish: false, ...over });
const way = (over: object = {}): AskResult => ({
  ok: true,
  link: { path: "/portal/fenwick-doyle/requests/r1", name: "Ada Moss", email: "ada@harbor.example", firm: "Fenwick & Doyle", openUntil: "2027-01-04T05:00:00.000Z", signsInUntil: null, ...over },
});

let root: Root;
let host: HTMLDivElement;
let who: PortalPeople | number;
// A date in the current year is written without its year, so the clock stays on the day these dates are near.
beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(NOW));
});
afterAll(() => {
  vi.useRealTimers();
});

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  who = people();
  vi.stubGlobal("fetch", async () => (typeof who === "number" ? new Response("{}", { status: who }) : Response.json(who)));
  // jsdom has none, and a radio button measures itself.
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
  for (const fn of [until, answer, stop, review, receive]) fn.mockResolvedValue({ ok: true });
});
afterEach(() => {
  // Wherever a test left it, each button is named by the words on it, for whoever asks for it aloud.
  for (const b of document.querySelectorAll("button[aria-label]")) expect(b.getAttribute("aria-label")).toContain(b.textContent);
  act(() => root.unmount());
  document.body.innerHTML = "";
  for (const fn of [ask, link, until, answer, stop, review, receive, notify, refresh]) fn.mockReset();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const card = (part: Partial<WaitingPart>, canReview = true) =>
  act(async () =>
    root.render(
      <TooltipProvider>
        <WaitingCard item={item(part)} context={{ members: [{ id: DANA, name: "Dana Reyes" }], canReview, timeZone: "America/New_York", now: NOW }} readOnly={false} showMatter={false} />
      </TooltipProvider>,
    ),
  );
const closed = vi.fn();
const sheet = (part: { id: string; label: string } | null = null) =>
  act(async () =>
    root.render(
      <TooltipProvider>
        <AskClient about={{ matterId: MATTER, clientId: CLIENT, part }} today="2026-12-20" timeZone="America/New_York" onClose={closed} />
      </TooltipProvider>,
    ),
  );
const nameOf = (e: Element) => e.getAttribute("aria-label") ?? e.textContent;
const buttons = () => [...document.querySelectorAll<HTMLButtonElement>("button")].map(nameOf);
const press = (name: string) => act(async () => [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => nameOf(b) === name)!.click());
const dialog = () => document.querySelector<HTMLElement>("[role=dialog]");
const labelled = <T extends HTMLElement>(label: string): T => {
  const l = [...document.querySelectorAll("label")].find((x) => x.textContent!.startsWith(label));
  return (l ? document.getElementById(l.htmlFor) : document.querySelector(`[aria-label="${label}"]`)) as T;
};
const type = (label: string, value: string) =>
  act(async () => {
    const field = labelled<HTMLInputElement | HTMLTextAreaElement>(label);
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")!.set!.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
const openMenu = () => act(async () => void document.querySelector("[aria-haspopup=menu][aria-label^='More for Pay stubs, asked']")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
const choose = async (name: string) => {
  await openMenu();
  await act(async () => [...document.querySelectorAll<HTMLElement>("[role=menuitem]")].find((i) => i.textContent === name)!.click());
};
const whom = () => [...document.querySelectorAll<HTMLButtonElement>("[aria-label='Who to ask'] [role=radio]")];
const submit = () => act(async () => dialog()!.querySelector("form")!.requestSubmit());

describe("asking", () => {
  it("asks the one person who has the portal, from what clients are asked for most, and gives the link to pass on", async () => {
    ask.mockResolvedValue(way());
    await sheet();
    expect(whom().map((r) => r.getAttribute("aria-checked"))).toEqual(["true"]);
    await press("Pay stubs");
    expect(labelled<HTMLTextAreaElement>("What it should show").value).toContain("the pay before deductions");
    await type("First day", "2026-01-01");
    await type("Last day", "2026-03-31");
    expect(labelled<HTMLInputElement>("Open until").value).toBe("2027-01-03");
    await submit();
    expect(ask).toHaveBeenCalledExactlyOnceWith({
      matterId: MATTER,
      partId: null,
      accessId: "a1",
      wants: "file",
      what: "Pay stubs",
      example: expect.stringContaining("One for each time you were paid"),
      from: "2026-01-01",
      to: "2026-03-31",
      until: "2027-01-03",
    });
    expect(refresh).toHaveBeenCalled();
    expect(dialog()!.textContent).toContain("Pass this link on to Ada Moss");
    expect(labelled<HTMLInputElement>("Their link").value).toBe(`${window.location.origin}/portal/fenwick-doyle/requests/r1`);
    // What's asked for, and the matter, stay out of the message.
    const mail = decodeURIComponent(dialog()!.querySelector<HTMLAnchorElement>("a[href^='mailto:']")!.href);
    expect(mail).toContain("We need something from you by Jan 3, 2027.");
    expect(mail).not.toMatch(/pay stubs|harbor lease/i);
  });

  it("says that a link which signs them in works once", async () => {
    ask.mockResolvedValue(way({ path: "/portal/fenwick-doyle/join/abc?to=r1", signsInUntil: "2026-12-27T15:00:00.000Z" }));
    who = people({ people: [person({ joined: false, sees: false })] });
    await sheet();
    expect(document.querySelector("label")!.textContent).toContain("Your link lets them see this matter");
    await type("What you need", "Your lease");
    await submit();
    expect(dialog()!.textContent).toContain("It works once, until Dec 27, and only for ada@harbor.example.");
    expect(decodeURIComponent(dialog()!.querySelector<HTMLAnchorElement>("a[href^='mailto:']")!.href)).toContain("it works once, until Dec 27:");
  });

  it("has someone choose who, with more than one, and leaves out who has joined the firm", async () => {
    who = people({ people: [person(), person({ id: "a2", name: "Ben Ito", email: "ben@harbor.example" }), person({ id: "a3", name: "Cy Vance", member: true })] });
    await sheet({ id: "p1", label: "Pay stubs" });
    expect(whom().map((r) => [r.closest("label")!.textContent, r.getAttribute("aria-checked")])).toEqual([
      ["Ada Mossada@harbor.example", "false"],
      ["Ben Itoben@harbor.example", "false"],
    ]);
    // Asked for something the matter waits for, its name is there, and what a good one shows.
    expect(labelled<HTMLInputElement>("What you need").value).toBe("Pay stubs");
    expect(labelled<HTMLTextAreaElement>("What it should show").value).toContain("One for each time you were paid");
    await submit();
    expect(ask).not.toHaveBeenCalled();
    expect(dialog()!.textContent).toContain("Choose who to ask.");
    await act(async () => whom()[1]!.click());
    ask.mockResolvedValue({ ok: false, message: "Someone has been asked for that already." });
    await submit();
    expect(ask.mock.calls[0]![0]).toMatchObject({ partId: "p1", accessId: "a2" });
    expect(dialog()!.textContent).toContain("Someone has been asked for that already.");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("asks for words without dates", async () => {
    ask.mockResolvedValue(way());
    await sheet();
    await type("What you need", "Who else saw it?");
    await type("First day", "2026-01-01");
    await act(async () => [...document.querySelectorAll<HTMLElement>("[role=radio]")].find((r) => r.textContent === "A few words")!.click());
    expect(labelled("First day")).toBeNull();
    await submit();
    expect(ask.mock.calls[0]![0]).toMatchObject({ wants: "answer", what: "Who else saw it?", from: "", to: "" });
  });

  it("says what's missing before anyone can be asked", async () => {
    who = people({ people: [person({ sees: false })], canInvite: false });
    await sheet();
    expect(whom()[0]!.disabled).toBe(true);
    expect(document.querySelector("label")!.textContent).toContain("An attorney has to make them a link to this matter first");
    act(() => root.unmount());
    root = createRoot(host);
    who = people({ people: [] });
    await sheet();
    expect(dialog()!.querySelector(`a[href='/clients/${CLIENT}']`)).not.toBeNull();
    expect(buttons()).not.toContain("Ask");
    act(() => root.unmount());
    root = createRoot(host);
    who = people({ people: [], address: null, canPublish: true });
    await sheet();
    expect(dialog()!.querySelector("a[href='/settings/brand']")).not.toBeNull();
    act(() => root.unmount());
    root = createRoot(host);
    who = 500;
    await sheet();
    expect(dialog()!.textContent).toContain("Could not load who has the portal.");
  });
});

describe("a part of what a matter waits for", () => {
  it("can be asked for while nothing has come", async () => {
    await card({});
    expect(buttons()).toEqual(expect.arrayContaining(["Received: Pay stubs", "Ask client for Pay stubs"]));
    expect(host.textContent).toContain("Outstanding");
    await press("Ask client for Pay stubs");
    expect(dialog()!.textContent).toContain("Ask the client for Pay stubs");
  });

  it("says who was asked, for which days, and until when", async () => {
    await card({ asked: request() });
    expect(host.textContent).toContain("Asked Ada Moss Dec 15 by Dana Reyes · January 1 to March 31, 2026 · not opened yet · open until Dec 29");
    expect(buttons()).not.toContain("Ask client for Pay stubs");
    await openMenu();
    expect([...document.querySelectorAll("[role=menuitem]")].map((i) => i.textContent)).toEqual(["Get their link", "Change how long it's open", "Received another way", "Stop asking"]);
  });

  it("names what they were asked for when the matter calls it something else", async () => {
    await card({ asked: request({ what: "January's pay stub", opened_at: "2026-12-16T15:00:00.000Z" }) });
    expect(host.textContent).toContain("Asked Ada Moss for “January's pay stub” Dec 15");
    expect(host.textContent).toContain("opened Dec 16");
  });

  it("gives their link again, or says why it can't", async () => {
    link.mockResolvedValue(way());
    await card({ asked: request() });
    await choose("Get their link");
    expect(link).toHaveBeenCalledWith("r1");
    expect(labelled<HTMLInputElement>("Their link").value).toContain("/portal/fenwick-doyle/requests/r1");
    await press("Done");
    link.mockResolvedValue({ ok: false, message: "An attorney can make them a link." });
    await choose("Get their link");
    expect(notify).toHaveBeenCalledWith("An attorney can make them a link.", { tone: "danger" });
  });

  it("is open for longer, or not asked for any more", async () => {
    await card({ asked: request({ open_until: "2026-12-20T05:00:00.000Z" }) });
    expect(host.textContent).toContain("Ran out");
    expect(host.textContent).toContain("ran out Dec 19");
    await press("Keep open longer: Pay stubs");
    expect(labelled<HTMLInputElement>("Open until").value).toBe("2027-01-03");
    await type("Open until", "2027-01-10");
    await submit();
    expect(until).toHaveBeenCalledWith("r1", "2027-01-10");
    await choose("Stop asking");
    expect(stop).toHaveBeenCalledWith("r1");
    expect(notify).toHaveBeenLastCalledWith("Stopped asking Ada Moss");
  });

  it("answers someone who needs help", async () => {
    await card({ asked: request({ state: "help", notes: [{ id: "n1", kind: "help", body: "Which ones?", at: "2026-12-18T15:00:00.000Z", by: null }] }) });
    expect(host.textContent).toContain("Needs help");
    expect(host.textContent).toContain("Ada Moss needs help Dec 18Which ones?");
    await press("Answer Ada Moss about Pay stubs");
    await type("Your answer", "The last three.");
    await submit();
    expect(answer).toHaveBeenCalledWith("r1", "The last three.");
  });

  it("says when they can't see it there", async () => {
    await card({ asked: request({ shows: false }) });
    expect(host.textContent).toContain("They can't see it there: whoever made their link can't open this matter. Get a new link and pass it on.");
    // Before their first link is used, that's all there is to say.
    await card({ asked: request({ shows: false, been: false }) });
    expect(host.textContent).toContain("hasn't used their link yet");
    expect(host.textContent).not.toContain("They can't see it there");
  });

  const sent = {
    receivedAt: NOW,
    asked: request({
      state: "sent",
      notes: [
        { id: "n1", kind: "help" as const, body: "Which ones?", at: "2026-12-18T15:00:00.000Z", by: null },
        { id: "n2", kind: "reply" as const, body: "The last three.", at: "2026-12-18T16:00:00.000Z", by: DANA },
        { id: "n3", kind: "files" as const, body: "March is coming.", at: "2026-12-19T15:00:00.000Z", by: null },
      ],
      files: [
        file({ checks: [{ kind: "hard_to_read", pages: [2] }, { kind: "no_dates" }], covers: "part" }),
        file({ id: "f2", name: "Pay stubs 2.pdf", pages: 1, record: "e9", already: true }),
      ],
    }),
  };

  it("shows what they sent with what was found in it, and files it once an attorney accepts", async () => {
    await card(sent);
    expect(host.textContent).toContain("Needs review");
    expect(host.textContent).toContain("Ada Moss sent files Dec 19March is coming.");
    const [first, second] = [...host.querySelectorAll("ul[aria-label='Files from Ada Moss'] li")];
    expect(first!.textContent).toBe("Pay stubs.pdf · 3 pagesPage 2 looks too blurred, dark or faint to read.No dates could be read in it.They say it covers part of January 1 to March 31, 2026.");
    expect(first!.querySelector("a")!.getAttribute("href")).toBe("/api/portal/uploads/f1");
    expect(second!.textContent).toContain("The same file is in Records already.");
    expect(second!.querySelector(`a[href='/matters/${MATTER}/records/e9']`)).not.toBeNull();
    // What was said before is a press away.
    expect(host.querySelector("details")!.textContent).toContain("Dana Reyes answered Dec 18The last three.");
    await press("Accept and file Pay stubs");
    // On what's here, by the last thing said.
    expect(review).toHaveBeenCalledWith("p1", "accepted", "", "n3");
    expect(notify).toHaveBeenCalledWith("Accepted, and filed in Records");
  });

  it("reads the page again when more has been sent than it shows", async () => {
    await card(sent);
    review.mockResolvedValue({ ok: false, message: "They've sent something since you opened this page. Look at it first." });
    await press("Accept and file Pay stubs");
    expect(notify).toHaveBeenCalledWith("They've sent something since you opened this page. Look at it first.", { tone: "danger" });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("is still there to review once they don't have the portal, and says who won't read why it's sent back", async () => {
    await card({ ...sent, asked: { ...sent.asked, off: true, shows: false } });
    expect(host.textContent).toContain("Ada Moss doesn't have the portal any more.");
    expect(buttons()).toContain("Accept and file Pay stubs");
    await press("Send back Pay stubs");
    expect(dialog()!.textContent).toContain("so this doesn't reach them. You can ask someone else for it after.");
  });

  it("keeps what they said once they aren't asked any more, and can be asked for again", async () => {
    await card({ asked: request({ state: "closed", notes: sent.asked.notes.slice(0, 1) }) });
    expect(host.textContent).toContain("not asked any more");
    expect(host.textContent).toContain("Ada Moss needs help Dec 18Which ones?");
    expect(host.textContent).toContain("Outstanding");
    expect(buttons()).toContain("Ask client for Pay stubs");
    // Nothing said, nothing to keep.
    await card({ asked: request({ state: "closed" }) });
    expect(host.textContent).not.toContain("Asked Ada Moss");
  });

  it("tells whoever sends it back that the client reads why", async () => {
    await card(sent);
    await press("Send back Pay stubs");
    expect(dialog()!.textContent).toContain("Ada Moss reads this in the portal.");
    await type("Why it's sent back", "Page 2 is blurred.");
    await submit();
    expect(review).toHaveBeenCalledWith("p1", "returned", "Page 2 is blurred.", "n3");
  });

  it("isn't a paralegal's to accept", async () => {
    await card(sent, false);
    expect(host.textContent).toContain("Needs review");
    expect(buttons().filter((b) => /accept|send back/i.test(b!))).toEqual([]);
  });

  it("leads to the records it became", async () => {
    await card({
      ...sent,
      review: "accepted",
      asked: { ...sent.asked, state: "accepted", notes: [...sent.asked.notes, { id: "n4", kind: "accepted", body: null, at: NOW, by: DANA }], files: [file({ record: "e1", checks: [{ kind: "no_dates" }] })] },
    });
    expect(host.querySelector(`a[href='/matters/${MATTER}/records/e1']`)!.textContent).toBe("Pay stubs.pdf");
    expect(host.textContent).not.toContain("No dates could be read in it.");
    expect(host.textContent).toContain("March is coming.");
    expect(buttons()).toEqual(["More for Pay stubs"]);
  });
});
