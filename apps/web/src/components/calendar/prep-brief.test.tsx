// @vitest-environment jsdom
import type { PrepAnswer, PrepPoint } from "@spector/core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { WeekEvent } from "@/server/calendar/week";

/*
 * The prep brief's sheet (Calendar's AI, part 4): asked for once as it opens, what it says and where each line is from,
 * and what's said when there is none. The route is stood in for; server/calendar/prep-route.test.ts runs the real one.
 */

const startChat = vi.fn();
vi.mock("@/components/shell/shell-context", () => ({ useShell: () => ({ notify: vi.fn(), startChat }) }));
const { PrepBrief } = await import("./prep-brief");

const EVENT = {
  id: "e1",
  kind: "hearing",
  title: "Hearing: motion to compel",
  allDay: false,
  startsAt: "2026-12-16T14:30:00.000Z",
  endsAt: "2026-12-16T15:30:00.000Z",
  startDate: null,
  endDate: null,
  client: { id: "c1", name: "Bellhaven Marine Supply Inc." },
  matter: { id: "m1", name: "Bellhaven contract dispute" },
  occurrence: "2026-12-16T14:30:00.000Z",
} as unknown as WeekEvent;
const POINT = (part: PrepPoint["part"], text: string, title: string): PrepPoint => ({ part, text, unsure: [], records: [{ kind: "document", title, of: "Matter 2026-0001", href: `/docs/${part}` }] });
const ANSWER: PrepAnswer = {
  prep: { status: "answered", dropped: 1, points: [POINT("bring", "The demand letter.", "Demand letter"), POINT("stake", "Whether Coastline turns over its emails.", "Motion")] },
  lastContact: { day: "December 10, 2026", how: "a call", href: "/matters/m1#activity-1" },
  notRead: [],
};

const fetched = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
let root: Root | null = null;
/** Its own person each time: what was read is kept for the tab. */
let who = 0;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});
beforeEach(() => {
  who += 1;
  vi.stubGlobal("fetch", fetched);
  fetched.mockImplementation(async () => Response.json(ANSWER));
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  vi.clearAllMocks();
});

const onClose = vi.fn();
async function open(event = EVENT) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () =>
    root!.render(
      <TooltipProvider>
        <PrepBrief event={event} viewerId={`p${who}`} timeZone="America/New_York" onClose={onClose} />
      </TooltipProvider>,
    ),
  );
}
const sheet = () => document.querySelector<HTMLElement>("[role='dialog']")!;
const button = (name: string) => [...sheet().querySelectorAll("button")].find((b) => b.textContent === name);

describe("the prep brief", () => {
  it("asks once for that meeting as it opens, and says its parts in order, each with its record", async () => {
    await open();
    expect(fetched).toHaveBeenCalledOnce();
    expect(fetched.mock.calls[0]![0]).toBe("/api/calendar/prep");
    expect(JSON.parse(String(fetched.mock.calls[0]![1].body))).toEqual({ id: "e1", at: EVENT.occurrence });
    expect([...sheet().querySelectorAll("h3")].map((h) => h.textContent)).toEqual(["What's at stake", "Have with you", "Last contact with the client"]);
    expect(sheet().textContent).toContain("Whether Coastline turns over its emails.");
    expect(sheet().querySelector("a[href='/docs/bring']")).not.toBeNull();
    expect(sheet().querySelector("a[href='/matters/m1#activity-1']")!.textContent).toContain("A call on December 10, 2026");
    expect(sheet().textContent).toMatch(/Written \w+ \d+, \d{4}, \d+:\d\d [AP]M\. Only you can see this, and it isn't saved\./);
    // Closed and opened, it's still there: nothing is asked again until they say so.
    act(() => root!.unmount());
    await open();
    expect(fetched).toHaveBeenCalledOnce();
    await act(async () => button("Write it again")!.click());
    expect(fetched).toHaveBeenCalledTimes(2);
  });

  it("is written afresh for an event that has changed since: it never shows what was said of another matter", async () => {
    await open();
    for (const [n, change] of [{ matter: { id: "m2", name: "Lease renewal" } }, { startsAt: "2026-12-17T14:30:00.000Z" }, { description: "Bring the ledger." }].entries()) {
      act(() => root!.unmount());
      let answer: (r: Response) => void = () => {};
      fetched.mockImplementation(() => new Promise((r) => (answer = r)));
      await open({ ...EVENT, ...change } as WeekEvent);
      expect(fetched).toHaveBeenCalledTimes(n + 2);
      expect(sheet().textContent).not.toContain("Whether Coastline turns over its emails.");
      await act(async () => answer(Response.json(ANSWER)));
    }
  });

  it("says beside a record what to know before relying on it", async () => {
    const page = { kind: "page" as const, title: "Harbor log.pdf, page 2", of: "Matter 2026-0001", href: "/matters/m1/records/f1?p=2", mark: "Needs review" };
    fetched.mockImplementation(async () => Response.json({ ...ANSWER, prep: { status: "answered", dropped: 0, points: [{ part: "issues", text: "The log puts the barge at berth 2.", unsure: ["berth 2"], records: [page] }, POINT("bring", "The demand letter.", "Demand letter")] } }));
    await open();
    const [first, second] = [...sheet().querySelectorAll("li")];
    expect(first!.textContent).toContain("Needs review");
    expect(first!.textContent).toContain("Check against where it comes from: berth 2");
    expect(second!.textContent).not.toContain("Needs review");
  });

  it("goes on in the chat with the matter", async () => {
    await open();
    await act(async () => button("Ask in chat")!.click());
    expect(onClose).toHaveBeenCalledOnce();
    expect(startChat).toHaveBeenCalledExactlyOnceWith("", [{ kind: "matter", id: "m1", label: "Bellhaven contract dispute", clientId: "c1" }]);
  });

  it("can be stopped while it's written, and closing it stops it", async () => {
    let signal: AbortSignal | null | undefined;
    fetched.mockImplementation((_, init) => {
      signal = init.signal;
      return new Promise((_ok, no) => init.signal!.addEventListener("abort", () => no(new DOMException("Aborted", "AbortError"))));
    });
    await open();
    expect(sheet().textContent).toContain("Reading what's on file…");
    await act(async () => button("Stop")!.click());
    expect(signal!.aborted).toBe(true);
    expect(sheet().textContent).toContain("Stopped.");
    await act(async () => button("Try again")!.click());
    await act(async () => sheet().querySelector<HTMLButtonElement>("button[aria-label='Close']")!.click());
    expect(signal!.aborted).toBe(true);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("says why there is none, and offers to ask again only where it could come out another way", async () => {
    fetched.mockImplementation(async () => Response.json({ ...ANSWER, prep: { status: "nothing" }, lastContact: null }));
    await open();
    expect(sheet().textContent).toContain("There isn't enough on file yet to prepare from.");
    expect(sheet().textContent).toContain("None on file.");
    expect(button("Try again")).toBeTruthy();
    act(() => root!.unmount());
    who += 1;
    fetched.mockImplementation(async () => Response.json({ error: "This client declined AI use." }, { status: 403 }));
    await open();
    expect(sheet().textContent).toContain("This client declined AI use.");
    expect(button("Try again")).toBeUndefined();
  });
});
