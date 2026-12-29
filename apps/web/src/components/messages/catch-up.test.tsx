// @vitest-environment jsdom
import type { CatchUp, CaughtUp, MessageRow } from "@spector/core/messages";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";

/*
 * Catch me up: what's asked of the server from All unreads and from a New line, and what the card says of what came
 * back, what was left out of it included. The route's own rules are in server/messages/catch-up-route.test.ts.
 */

vi.mock("next/link", () => ({ default: (p: React.ComponentProps<"a">) => <a {...p} /> }));
const { CatchUpCard, useCatchUp } = await import("./catch-up");

const NONE = { direct: 0, declined: 0, messages: 0, further: false };
const place = (over: Partial<CaughtUp> = {}): CaughtUp => ({
  id: "lease",
  where: "#lease-renewal",
  points: [
    { part: "decided", text: "The rent is $13,900.", from: [{ id: "m2", by: "Sam Reyes", at: "Mon, Dec 28, 2:14 PM", text: "Let's go with $13,900." }], unsure: [] },
    { part: "asked", text: "Sam asks you to check the notice dates.", from: [{ id: "m1", by: "Sam Reyes", at: "Mon, Dec 28, 2:10 PM", text: "Can you check the notice dates?" }], unsure: [] },
  ],
  dropped: 0,
  read: 2,
  of: 2,
  ...over,
});
const QUIET = place({ id: "general", where: "#firm-general", points: [] });
const news = (places: CaughtUp[], leftOut = NONE): CatchUp => ({ status: "read", places, to: "2026-12-28T20:00:00Z", leftOut });
const fetched = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const onDone = vi.fn();
let root: Root;
let n = 0;
let me = "";
let api: ReturnType<typeof useCatchUp>;

function Here({ channel = null as string | null, rows = [] as MessageRow[] }) {
  const catchUp = useCatchUp(me, channel);
  // eslint-disable-next-line react-hooks/globals -- how the tests reach it
  api = catchUp;
  return (
    <TooltipProvider>
      <CatchUpCard catchUp={catchUp} inChannel={channel !== null} rows={rows} timeZone="America/New_York" onDone={onDone} />
    </TooltipProvider>
  );
}
const show = (props: Parameters<typeof Here>[0] = {}) => act(() => root.render(<Here {...props} />));
const ask = (since: string | null = null) => act(async () => void (await api.ask(since)));
const answering = (body: CatchUp | { error: string }, status = 200) => fetched.mockImplementation(async () => Response.json(body, { status }));
const card = () => document.querySelector("section");
const said = () => card()!.textContent!;
const button = (name: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent?.trim()) === name);
const click = (name: string) => act(async () => button(name)!.click());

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
  me = `dana${n++}`;
  answering(news([place(), QUIET]));
  vi.stubGlobal("fetch", fetched);
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

describe("everywhere", () => {
  it("says it by conversation, what was asked first, with a link to each message, and names the ones with nothing to tell", async () => {
    show();
    expect(card()).toBeNull();
    await ask();
    expect(fetched.mock.calls[0]![0]).toBe("/api/messages/catch-up");
    expect(JSON.parse(fetched.mock.calls[0]![1].body as string)).toEqual({ at: null });
    expect(said()).toContain("Only you can see this");
    expect(said()).toContain("What's new, as of 3:00 PM");
    expect([...card()!.querySelectorAll("h4, h5")].map((h) => h.textContent)).toEqual(["#lease-renewal", "Asked of you", "Decided"]);
    expect([...card()!.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual(["/messages/lease", "/messages/lease?m=m1", "/messages/lease?m=m2"]);
    expect(said()).toContain("Nothing was asked of you, decided or changed in #firm-general.");
    expect(button("Share here")).toBeUndefined();
  });

  it("says what was left out, and how much of a long one was read", async () => {
    answering(news([place({ read: 100, of: 1_240, dropped: 1 }), place({ ...QUIET, read: 100, of: 300 })], { direct: 2, declined: 1, further: true, messages: 2 }));
    show();
    await ask();
    expect(said()).toContain("Spector read the latest 100 of 1,240 new messages.");
    expect(said()).toContain("Spector read the latest 100 of 300 new messages in #firm-general.");
    expect(said()).toContain("One point was left out");
    expect(said()).toContain("2 direct messages have something new too. Spector reads those only when it's asked in them.");
    expect(said()).toContain("One conversation was left out, because the client declined AI use.");
    expect(said()).toContain("There's more in other conversations.");
  });

  it("says when there's nothing it may read, and why", async () => {
    answering({ status: "nothing", leftOut: { ...NONE, direct: 1 } });
    show();
    await ask();
    expect(said()).toContain("There's nothing new here for Spector to read.");
    expect(said()).toContain("A direct message has something new too.");
  });

  it("offers another try after a failure, but not where the answer would be the same", async () => {
    answering({ error: "Spector isn't available right now." }, 503);
    show();
    await ask();
    expect(said()).toContain("Spector isn't available right now.");
    answering(news([place()]));
    await click("Try again");
    expect(said()).toContain("The rent is $13,900.");
    answering({ error: "This client declined AI use." }, 403);
    await ask();
    expect(said()).toContain("This client declined AI use.");
    expect(button("Try again")).toBeUndefined();
  });

  it("stops, and is gone once dismissed", async () => {
    fetched.mockImplementation((_, init) => new Promise((_ok, no) => init.signal!.addEventListener("abort", () => no(new DOMException("Aborted", "AbortError")))));
    show();
    void act(() => void api.ask(null));
    expect(said()).toContain("Reading what's new…");
    await click("Stop");
    expect(said()).toContain("Stopped.");
    await click("Dismiss");
    expect(card()).toBeNull();
    expect(onDone).toHaveBeenCalled();
  });
});

describe("in a channel", () => {
  it("asks from its New line on, and doesn't name the channel it's in", async () => {
    show({ channel: "lease" });
    await ask("m1");
    expect(JSON.parse(fetched.mock.calls[0]![1].body as string)).toEqual({ at: { channel: "lease", since: "m1" } });
    expect([...card()!.querySelectorAll("h4, h5")].map((h) => h.textContent)).toEqual(["Asked of you", "Decided"]);
    answering(news([{ ...QUIET, id: "lease" }]));
    await ask("m1");
    expect(said()).toContain("Nothing was asked of you, decided or changed.");
  });

  it("says when a message it rests on has been edited since", async () => {
    show({ channel: "lease", rows: [{ id: "m2", editedAt: "2026-12-28T20:05:00Z", deletedAt: null } as MessageRow] });
    await ask("m1");
    expect(said()).toContain("(edited since)");
  });
});
