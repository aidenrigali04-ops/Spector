// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PortalAgreement, PortalAsk, PortalFirm, PortalHome, PortalLawyers, PortalUpdate } from "@/server/portal/client";

const seen = vi.fn<(address: string, ids: string[]) => Promise<void>>();
vi.mock("@/app/(paper)/(portal)/portal/[address]/actions", () => ({ seen, signOut: vi.fn() }));
vi.mock("@/lib/brand-fonts", () => ({ BRAND_FONT_VARIABLES: "" }));

const { PortalHomeView } = await import("./portal-home");

// An invented firm and client.
const FIRM: PortalFirm = {
  firm: "Fenwick & Doyle",
  color: "#0f766e",
  font: "inter",
  footer: "12 Mill Lane",
  privacy_url: null,
  logo: null,
  logo_on_brand: null,
  time_zone: "America/New_York",
};
const HARBOR = { id: "c1", name: "Harbor Supply Inc.", as: "Ada Moss" };
const HOME: PortalHome = { email: "ada@example.com", clients: [HARBOR], agreements: [], updates: [] };
const agreement = (over: Partial<PortalAgreement> = {}): PortalAgreement => ({
  id: "r1",
  title: "Engagement letter",
  client_id: "c1",
  state: "theirs",
  role: "signer",
  sent_at: "2026-12-20T15:00:00Z",
  expires_at: null,
  completed_at: null,
  ...over,
});
const update = (over: Partial<PortalUpdate> = {}): PortalUpdate => ({
  id: "u1",
  body: "The hearing is on March 3.",
  sent_at: "2026-12-22T15:00:00Z",
  client_id: "c1",
  matter: { id: "m1", name: "Pier lease" },
  seen: false,
  ...over,
});

const ask = (over: Partial<PortalAsk> = {}): PortalAsk => ({
  id: "q1",
  what: "Pay stubs",
  wants: "file",
  state: "theirs",
  from: "2026-01-01",
  to: "2026-03-31",
  // Midnight in New York: open through January 8.
  open_until: "2027-01-09T05:00:00Z",
  client_id: "c1",
  matter: "Pier lease",
  sent_back: false,
  ...over,
});

/** The browser's own way of saying what's on screen, told by hand. */
let onScreen: (ids: string[]) => void;
class FakeObserver {
  watched: Element[] = [];
  constructor(tell: (entries: { target: Element; isIntersecting: boolean }[]) => void) {
    onScreen = (ids) =>
      tell(
        this.watched
          .filter((el) => !(el as HTMLElement).dataset.update || ids.includes((el as HTMLElement).dataset.update!))
          .map((target) => ({ target, isIntersecting: true })),
      );
  }
  observe(el: Element) {
    this.watched.push(el);
  }
  disconnect() {
    this.watched = [];
  }
}

let root: Root;
let host: HTMLDivElement;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IntersectionObserver", FakeObserver);
  seen.mockResolvedValue(undefined);
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  seen.mockReset();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const show = (home: Partial<PortalHome> = {}, notice: "link" | "agreement" | null = null, lawyers: PortalLawyers | null = null) =>
  act(() => root.render(<PortalHomeView address="fenwick-doyle" firm={FIRM} home={{ ...HOME, ...home }} lawyers={lawyers} now="2026-12-25T15:00:00Z" notice={notice} />));
const region = (name: string) => [...host.querySelectorAll("section")].find((s) => (s.getAttribute("aria-label") ?? s.querySelector("h2")?.textContent) === name);
/** The first thing to do: what's above its name, its name, what's under it, and what there is to press. */
const first = () => [...region("Needs you")!.querySelector("li")!.querySelectorAll("p, h2, a")].map((el) => el.textContent);
/** Everything after it, or anything that's done: its name, its facts and what there is to press. */
const rows = (name: string) =>
  [...region(name)!.querySelectorAll("li")].slice(name === "Needs you" ? 1 : 0).map((li) => [li.querySelector("h2, h3")!.textContent, li.querySelector("p")!.textContent, li.querySelector("a")!.textContent]);

describe("a client's portal", () => {
  it("says there's nothing yet, and what will be here", () => {
    show();
    expect(host.querySelector("h1")!.textContent).toBe("Hello, Ada");
    expect(host.textContent).toContain("Harbor Supply Inc.");
    expect(host.textContent).toContain("When Fenwick & Doyle sends you something to sign, asks you for something or has an update, you'll find it here.");
  });

  it("says to ask for a new link when their sign-in opens nothing any more", () => {
    show({ clients: [] });
    expect(host.querySelector("h1")!.textContent).toBe("Hello");
    expect(host.textContent).toContain("You need a new linkAsk Fenwick & Doyle for one to see your agreements and updates here");
    expect(host.textContent).not.toContain("Nothing here yet");
  });

  it("puts what's waiting for them first, and opens each without holding its link", () => {
    show({
      agreements: [
        agreement({ expires_at: "2027-01-05T15:00:00Z" }),
        agreement({ id: "r2", title: "Conflict waiver", role: "approver" }),
        agreement({ id: "r3", title: "Fee schedule", state: "others" }),
        agreement({ id: "r4", title: "Mutual NDA", state: "completed", completed_at: "2026-12-21T15:00:00Z" }),
        agreement({ id: "r5", title: "Side letter", state: "completed", role: "cc", completed_at: "2026-12-19T15:00:00Z" }),
      ],
    });
    expect(host.querySelector("header")!.textContent).toContain("Two things need you.");
    expect(first()).toEqual(["Open until Jan 5, 2027", "Engagement letter", "Ready for you to read and sign.", "Review and sign"]);
    expect(rows("Needs you")).toEqual([["Conflict waiver", "Sent Dec 20", "Review and approve"]]);
    expect(rows("Your documents")).toEqual([
      ["Fee schedule", "You signed it. Others still have to.", "View"],
      ["Mutual NDA", "Signed by everyone on Dec 21", "Open signed copy"],
      ["Side letter", "Signed by everyone on Dec 19", "Open signed copy"],
    ]);
    const links = [...host.querySelectorAll("a")].map((a) => a.getAttribute("href"));
    expect(links).toContain("/portal/fenwick-doyle/agreements/r1");
    expect(host.innerHTML).not.toMatch(/\/(sign|copy)\//);
  });

  it("has what the firm asked for beside it, the first to close first, and what they answered apart", () => {
    show({
      agreements: [agreement()],
      requests: [
        ask({ id: "q2", what: "When did you start at Harbor?", wants: "answer", from: null, to: null, sent_back: true, open_until: "2027-01-15T05:00:00Z" }),
        ask(),
        ask({ id: "q3", what: "Bank statements", state: "sent" }),
        ask({ id: "q4", what: "Lease", state: "none" }),
        ask({ id: "q5", what: "Your start date", wants: "answer", state: "help" }),
        ask({ id: "q6", what: "Tax return", state: "accepted" }),
      ],
    });
    expect(first()).toEqual([
      "Open until Jan 8, 2027",
      "Pay stubs",
      "Fenwick & Doyle needs this for Pier lease. It should cover January 1 to March 31, 2026. Photos from your phone are fine.",
      "Add a photo or PDF",
      "I don't have it",
    ]);
    expect([...region("Needs you")!.querySelector("li")!.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual([
      "/portal/fenwick-doyle/requests/q1",
      "/portal/fenwick-doyle/requests/q1?say=none#say-none",
    ]);
    // What never closes is last.
    expect(rows("Needs you")).toEqual([
      ["When did you start at Harbor?", "Pier lease · Open until Jan 14, 2027", "See what they need"],
      ["Engagement letter", "Sent Dec 20", "Review and sign"],
    ]);
    expect(region("Needs you")!.querySelectorAll("li")[1]!.textContent).toContain("Sent back to you, with a reason");
    expect(rows("Your documents and answers").map((r) => r.slice(0, 2))).toEqual([
      ["Bank statements", "Pier lease · Sent. The firm is looking at it"],
      ["Lease", "Pier lease · You said you don't have it"],
      ["Your start date", "Pier lease · You asked for help"],
      ["Tax return", "Pier lease · Done: the firm has what it needs"],
    ]);
    // Each is named by the words on it, for whoever asks for it aloud.
    for (const a of host.querySelectorAll("a[aria-label]")) expect(a.getAttribute("aria-label")).toContain(a.textContent);
  });

  it("says so when nothing needs them", () => {
    show({ agreements: [agreement({ state: "completed", completed_at: "2026-12-21T15:00:00Z" })] });
    expect(host.querySelector("header")!.textContent).toContain("You're all caught up.");
    expect(region("Nothing needs you right now")).toBeDefined();
    expect(region("Needs you")).toBeUndefined();
  });

  it("says whose each thing is, for someone at two clients", () => {
    show({
      clients: [HARBOR, { id: "c2", name: "Moss Family Trust", as: "Ada Moss" }],
      agreements: [agreement({ expires_at: "2027-01-05T15:00:00Z" }), agreement({ id: "r2", title: "Trust deed", client_id: "c2" })],
    });
    expect(host.querySelector("header")!.textContent).toContain("Harbor Supply Inc. · Moss Family Trust");
    expect(first()).toContain("For Harbor Supply Inc.");
    expect(rows("Needs you")).toEqual([["Trust deed", "Moss Family Trust · Sent Dec 20", "Review and sign"]]);
  });

  it("has the latest on each matter, with what was said before under it", () => {
    show({
      clients: [HARBOR, { id: "c2", name: "Moss Family Trust", as: "Ada Moss" }],
      updates: [
        update(),
        update({ id: "u2", body: "Your trust is funded.", client_id: "c2", matter: null, seen: true }),
        update({ id: "u3", body: "We filed the answer.", seen: true, sent_at: "2026-12-10T15:00:00Z" }),
      ],
    });
    const items = [...region("Updates")!.querySelectorAll(":scope > ul > li")];
    expect(items.map((li) => li.querySelector("h2")!.textContent)).toEqual(["Pier lease", "Moss Family Trust"]);
    expect(items[0]!.textContent).toContain("The hearing is on March 3.");
    expect(items[0]!.querySelector("summary")!.textContent).toBe("1 earlier update");
    expect(items[0]!.querySelector("details")!.textContent).toContain("We filed the answer.");
    expect([...host.querySelectorAll("[data-update]")].map((el) => el.textContent!.includes("New"))).toEqual([true, false, false]);
  });

  it("says at the top that there's something new to read, and goes to it", () => {
    const top = () => host.querySelector("header")!;
    show({ agreements: [agreement()], updates: [update(), update({ id: "u2", seen: true })] });
    expect(top().textContent).toContain("One thing needs you. There's a new update");
    expect(host.querySelector(top().querySelector("a")!.getAttribute("href")!)).toBe(region("Updates"));
    show({ updates: [update(), update({ id: "u2" })] });
    expect(top().textContent).toContain("Nothing needs you. There are 2 new updates");
    show({ updates: [update({ seen: true })] });
    expect(top().textContent).toContain("You're all caught up.");
    expect(top().querySelector("a")).toBeNull();
  });

  it("tells the firm once what was on screen long enough to read, and that they looked", async () => {
    show({ updates: [update(), update({ id: "u2", body: "Below the fold." })] });
    act(() => onScreen(["u1"]));
    expect(seen).not.toHaveBeenCalled();
    await act(async () => void vi.advanceTimersByTime(1000));
    expect(seen.mock.calls).toEqual([["fenwick-doyle", ["u1"]]]);
    act(() => onScreen(["u1", "u2"]));
    await act(async () => void vi.advanceTimersByTime(1000));
    expect(seen.mock.calls.at(-1)).toEqual(["fenwick-doyle", ["u2"]]);
    act(() => onScreen(["u1", "u2"]));
    await act(async () => void vi.advanceTimersByTime(1000));
    expect(seen).toHaveBeenCalledTimes(2);
  });

  it("says when a link was someone else's, or an agreement isn't theirs any more", () => {
    show({}, "link");
    expect(host.querySelector("[role=status]")!.textContent).toContain("That link was made for a different email address");
    show({}, "agreement");
    expect(host.querySelector("[role=status]")!.textContent).toContain("That agreement isn't open to you any more.");
  });
});

describe("your lawyer", () => {
  const dana = { name: "Dana Okafor", clients: ["c1"], email: "dana@example.com" };
  const links = (name: string) => [...region(name)!.querySelectorAll("a")].map((a) => [a.textContent, a.getAttribute("href")]);

  it("is there with nothing else on the page: the firm's number, and their email", () => {
    show({}, null, { phone: "(212) 555-0142 x12", lawyers: [dana] });
    expect(region("Your lawyer")!.textContent).toContain("Dana Okafor");
    expect(links("Your lawyer")).toEqual([
      ["(212) 555-0142 x12", "tel:2125550142"],
      ["Email Dana", "mailto:dana@example.com"],
    ]);
  });

  it("is only a name when nothing else is public", () => {
    show({ updates: [update()] }, null, { phone: null, lawyers: [{ ...dana, email: null }] });
    expect(region("Your lawyer")!.querySelector("p")!.textContent).toBe("Dana Okafor");
    expect(links("Your lawyer")).toEqual([]);
  });

  it("is each of them when there are several, by client, with the firm's number once", () => {
    const pier = { id: "c2", name: "Pier Holdings", as: "Ada Moss" };
    show({ clients: [HARBOR, pier] }, null, { phone: "212-555-0142", lawyers: [dana, { name: "Sam Reyes", clients: ["c1", "c2"], email: null }] });
    expect([...region("Your lawyers")!.querySelectorAll("li")].map((li) => [...li.querySelectorAll("p")].map((p) => p.textContent))).toEqual([
      ["Dana Okafor", "For Harbor Supply Inc."],
      ["Sam Reyes", "For Harbor Supply Inc. · Pier Holdings"],
    ]);
    expect(links("Your lawyers")).toEqual([
      ["Email Dana", "mailto:dana@example.com"],
      ["212-555-0142", "tel:2125550142"],
    ]);
  });

  it("isn't there when nobody acts for them yet, or it couldn't be read", () => {
    show({ updates: [update()] }, null, { phone: "212-555-0142", lawyers: [] });
    expect(region("Your lawyer")).toBeUndefined();
    show({ updates: [update()] }, null, null);
    expect(region("Your lawyer")).toBeUndefined();
    expect(region("Updates")).toBeDefined();
  });
});
