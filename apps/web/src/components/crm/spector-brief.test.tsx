// @vitest-environment jsdom
import type { Brief, BriefAnswer } from "@spector/core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import { SpectorBrief } from "./spector-brief";

/** The brief's card: written only when asked for, what it says of each way it can end, and where each sentence goes. */

const HEARING = { kind: "event" as const, title: "Hearing: motion to compel", of: "Matter 2026-0001 Bellhaven", href: "/calendar/event/e1" };
const LETTER = { kind: "agreement" as const, title: "Engagement letter", of: "Matter 2026-0001 Bellhaven", href: "/agreements/a1" };
const WRITTEN: Brief = {
  status: "answered",
  points: [
    { part: "next", text: "The motion to compel is heard on January 6.", records: [HEARING], unsure: ["January 6"] },
    { part: "changed", text: "Everyone has signed the engagement letter.", records: [LETTER], unsure: [] },
  ],
  dropped: 1,
};
const CONTACT = { day: "December 15, 2026", how: "a call" };

const onAsk = vi.fn();
const fetched = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const answers = (brief: Brief, more: Partial<BriefAnswer> = {}) => fetched.mockImplementation(async () => Response.json({ brief, lastContact: CONTACT, notRead: [], ...more }));

let root: Root;
let host: HTMLElement;
let n = 0;
let id = "";
const show = (over: Partial<Parameters<typeof SpectorBrief>[0]> = {}) =>
  act(() =>
    root.render(
      <TooltipProvider>
        <SpectorBrief object="matter" id={id} viewerId="dana" timeZone="America/New_York" onAsk={onAsk} {...over} />
      </TooltipProvider>,
    ),
  );
const page = () => host.textContent ?? "";
const button = (name: string) => [...host.querySelectorAll("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent)?.trim() === name);
const click = (name: string) => act(async () => button(name)!.click());

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  id = `m${++n}`;
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  vi.stubGlobal("fetch", fetched);
  vi.stubGlobal("requestAnimationFrame", (fn: () => void) => setTimeout(fn, 0));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  fetched.mockReset();
  onAsk.mockReset();
});

describe("the brief's card", () => {
  it("asks nothing as the page opens, and for this record alone once it's pressed", async () => {
    answers(WRITTEN);
    show();
    expect(fetched).not.toHaveBeenCalled();
    await click("Write the brief");
    expect(fetched).toHaveBeenCalledTimes(1);
    expect(fetched.mock.calls[0]![0]).toBe("/api/crm/brief");
    expect(JSON.parse(fetched.mock.calls[0]![1].body as string)).toEqual({ object: "matter", id });
  });

  it("says each part with its sentences, where each is from, what to check, and what was left out", async () => {
    answers(WRITTEN, { notRead: ["The calendar couldn't be read right now."] });
    show();
    await click("Write the brief");
    expect([...host.querySelectorAll("h4")].map((h) => h.textContent)).toEqual(["What's next", "Since the last contact, a call on December 15, 2026"]);
    expect([...host.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual(["/calendar/event/e1", "/agreements/a1"]);
    expect(page()).toContain("Check against where it comes from: January 6");
    expect(page()).toContain("One point was left out");
    expect(page()).toContain("The calendar couldn't be read right now.");
    expect(page()).toMatch(/Brief of this matter, \w{3} \d+, \d{4}, \d+:\d{2} [AP]M/);
  });

  it("says when no contact is on file, so nobody takes its silence for no change", async () => {
    answers(WRITTEN, { lastContact: null });
    show();
    await click("Write the brief");
    expect(page()).toContain("No contact with the client is on file");
  });

  it("is still there when the page is drawn again, and is another record's nowhere", async () => {
    answers(WRITTEN);
    show();
    await click("Write the brief");
    act(() => root.render(null));
    show();
    expect(page()).toContain("Everyone has signed the engagement letter.");
    show({ id: "another" });
    expect(page()).not.toContain("Everyone has signed");
    show({ viewerId: "sam" });
    expect(page()).not.toContain("Everyone has signed");
    show();
    await click("Dismiss");
    await act(() => new Promise<void>((done) => setTimeout(done, 5)));
    expect(button("Write the brief")).toBe(document.activeElement);
  });

  it("goes on in the chat, before and after it's written", async () => {
    answers(WRITTEN);
    show();
    await click("Ask in chat");
    await click("Write the brief");
    await click("Ask in chat");
    expect(onAsk).toHaveBeenCalledTimes(2);
  });
});

describe("a brief that isn't one", () => {
  it.each([
    ["nothing", "There isn't enough on this matter yet to write a brief.", false],
    ["unbacked", "couldn't show where it comes from, so it isn't shown", true],
    ["refused", "Spector couldn't write this brief.", false],
  ] as const)("says why: %s", async (status, words, again) => {
    answers({ status } as Brief);
    show();
    await click("Write the brief");
    expect(page()).toContain(words);
    expect(Boolean(button("Try again"))).toBe(again);
    // The chat is still a way to ask.
    expect(button("Ask in chat")).toBeDefined();
  });

  it("says a failure in its own words, and tries again only where that could help", async () => {
    fetched.mockImplementation(async () => Response.json({ error: "You've reached today's limit for Spector. Try again tomorrow." }, { status: 429 }));
    show();
    await click("Write the brief");
    expect(page()).toContain("You've reached today's limit for Spector.");
    answers(WRITTEN);
    await click("Try again");
    expect(page()).toContain("Everyone has signed");
    fetched.mockImplementation(async () => Response.json({ error: "This client declined AI use." }, { status: 403 }));
    await click("Write it again");
    expect(page()).toContain("This client declined AI use.");
    expect(button("Try again")).toBeUndefined();
  });

  it("can be stopped while it's read, which stops the request, and the network going says so", async () => {
    fetched.mockImplementation((_, init) => new Promise((_, no) => init.signal!.addEventListener("abort", () => no(new Error("aborted")))));
    show();
    await click("Write the brief");
    expect(page()).toContain("Reading what's on file…");
    await click("Stop");
    expect(page()).toContain("Stopped.");
    fetched.mockRejectedValue(new Error("offline"));
    await click("Try again");
    expect(page()).toContain("Spector couldn't be reached.");
  });

  it("isn't offered for a client who declined AI use", () => {
    show({ object: "client", declined: true });
    expect(page()).toContain("This client declined AI use");
    expect(host.querySelectorAll("button")).toHaveLength(0);
  });
});
