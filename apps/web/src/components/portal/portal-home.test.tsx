// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PortalAgreement, PortalAsk, PortalFirm, PortalHome, PortalLawyers, PortalUpdate } from "@/server/portal/client";
import type { PortalMeeting } from "@/server/portal/meetings";

const seen = vi.fn<(address: string, ids: string[]) => Promise<void>>();
vi.mock("@/app/(paper)/(portal)/portal/[address]/actions", () => ({ seen, signOut: vi.fn() }));
vi.mock("@/lib/brand-fonts", () => ({ BRAND_FONT_VARIABLES: "" }));

const { PortalHomeView } = await import("./portal-home");
const { PortalMeetingView } = await import("./portal-meetings");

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

const meeting = (over: Partial<PortalMeeting> = {}): PortalMeeting => ({
  id: "g1",
  title: "Preparing for the hearing",
  client_id: "c1",
  matter: { id: "m1", name: "Pier lease" },
  starts_at: "2026-12-29T15:00:00Z",
  ends_at: "2026-12-29T15:45:00Z",
  days: null,
  state: "scheduled",
  how: "Zoom",
  service: "Zoom",
  with: "Dana Okafor",
  video_url: "https://zoom.example/j/1",
  location: null,
  recaps: [],
  requests: [],
  ...over,
});
const recap = (id: string, body: string, over: Partial<PortalMeeting["recaps"][number]> = {}) => ({ id, body, sent_at: "2026-12-22T15:00:00Z", seen: false, by: "Dana Okafor", after: true, ...over });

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

const show = (home: Partial<PortalHome> = {}, notice: "link" | "agreement" | "meeting" | null = null, lawyers: PortalLawyers | null = null, meetings: PortalMeeting[] = []) =>
  act(() => root.render(<PortalHomeView address="fenwick-doyle" firm={FIRM} home={{ ...HOME, ...home }} lawyers={lawyers} meetings={meetings} now="2026-12-25T15:00:00Z" notice={notice} />));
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
    show({}, "meeting");
    expect(host.querySelector("[role=status]")!.textContent).toContain("That meeting isn't open to you any more.");
  });

  it("has the meetings to come first, with a way in, then the ones that were, each recap on a page of its own", () => {
    const were = meeting({ id: "g3", title: "First call", starts_at: "2026-12-18T15:00:00Z", ends_at: "2026-12-18T15:30:00Z", state: "completed", video_url: null, recaps: [recap("u1", "Send your lease.")] });
    // A call that ended before its time: its recap is here already, and the way in stays until its time is up.
    const short = meeting({ id: "g6", title: "Quick call", starts_at: "2026-12-25T14:50:00Z", ends_at: "2026-12-25T15:20:00Z", how: "Phone", service: null, video_url: null, recaps: [recap("u6", "As we said.", { sent_at: "2026-12-25T14:58:00Z", seen: true })] });
    show(
      { updates: [update({ id: "u1", body: "Send your lease." }), update({ id: "u2", body: "The hearing is on March 3." })] },
      null,
      { phone: null, lawyers: [{ name: "Dana Okafor", clients: ["c1"], email: null }] },
      // As they're read: the latest first.
      [
        meeting({ id: "g5", title: "Mediation", starts_at: "2027-01-12T15:00:00Z", ends_at: "2027-01-12T17:00:00Z", how: "In person", service: null, video_url: null, location: "12 Mill Lane" }),
        meeting(),
        meeting({ id: "g4", title: "Called off", starts_at: "2026-12-28T15:00:00Z", ends_at: "2026-12-28T15:30:00Z", state: "canceled", video_url: null }),
        short,
        were,
      ],
    );
    const part = region("Meetings")!;
    const [next, rest] = [...part.querySelectorAll("ul")];
    expect([...next!.querySelectorAll("li")].map((li) => [li.querySelector("h3")!.textContent, li.querySelector("p")!.textContent, [...li.querySelectorAll("a")].map((a) => a.textContent)])).toEqual([
      ["Quick call", "Fri, Dec 25 · 9:50 – 10:20 AM EST", ["Recap from Dana Okafor"]],
      ["Preparing for the hearing", "Tue, Dec 29 · 10 – 10:45 AM EST", ["Join on Zoom", "Add to my calendar"]],
      ["Mediation", "Tue, Jan 12, 2027 · 10 AM – 12 PM EST", ["Add to my calendar"]],
    ]);
    expect(next!.textContent).toContain("In person · 12 Mill Lane · With Dana Okafor");
    expect([...rest!.querySelectorAll("li")].map((li) => li.textContent)).toEqual(["Called offDec 28 · Canceled", "First callReadDec 18 · Recap from Dana OkaforNew"]);
    expect([...rest!.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual(["/portal/fenwick-doyle/meetings/g3"]);
    // A recap is read there, and isn't an update as well.
    expect(region("Updates")!.textContent).toContain("The hearing is on March 3.");
    expect(host.textContent).not.toContain("Send your lease.");
    // Beside the updates, over who acts for them.
    expect([...host.querySelectorAll("section")].map((s) => s.getAttribute("aria-label") ?? s.querySelector("h2")!.textContent)).toEqual(["Nothing needs you right now", "Updates", "Meetings", "Your lawyer"]);
    for (const a of host.querySelectorAll("a[aria-label]")) expect(a.getAttribute("aria-label")).toContain(a.textContent!.replace(/New$/, ""));
  });

  it("folds the older meetings away, but never one with something new to read", () => {
    const old = (n: number, seen: boolean) =>
      meeting({ id: `g${n}`, title: `Call ${n}`, starts_at: `2026-12-${24 - n}T15:00:00Z`, ends_at: `2026-12-${24 - n}T15:30:00Z`, state: "completed", video_url: null, recaps: [recap(`u${n}`, "As we said.", { seen, sent_at: "2026-12-24T15:00:00Z" })] });
    show({}, null, null, [old(1, true), old(2, true), old(3, true), old(4, true), old(5, false), old(6, true)]);
    const titles = (el: Element) => [...el.querySelectorAll("h3")].map((h) => h.textContent);
    const folded = region("Meetings")!.querySelector("details")!;
    expect(folded.querySelector("summary")!.textContent).toBe("3 earlier meetings");
    expect(titles(folded)).toEqual(["Call 3", "Call 4", "Call 6"]);
    expect(titles(region("Meetings")!)).toEqual(["Call 1", "Call 2", "Call 5", "Call 3", "Call 4", "Call 6"]);
  });

  it("says at the top that a meeting has something new to read, and goes to it", () => {
    const top = () => host.querySelector("header")!;
    const read = (seen: boolean) => meeting({ recaps: [recap("u1", "Bring the lease.", { seen })] });
    // Not counted as an update as well.
    show({ updates: [update({ id: "u1" })] }, null, null, [read(false)]);
    expect(top().textContent).toContain("Nothing needs you. There's something new about a meeting");
    expect(host.querySelector(top().querySelector("a")!.getAttribute("href")!)).toBe(region("Meetings"));
    show({ updates: [update({ id: "u1", seen: true })] }, null, null, [read(true)]);
    expect(top().textContent).toContain("You're all caught up.");
    expect(top().querySelector("a")).toBeNull();
  });

  it("says the days of one that's all day, and both days of one that ends on another", () => {
    const at = (over: Partial<PortalMeeting>) => {
      show({}, null, null, [meeting(over)]);
      return region("Meetings")!.querySelector("li p")!.textContent;
    };
    // Midnight to midnight in Los Angeles, for a firm in New York.
    const day = { starts_at: "2027-01-06T08:00:00Z", ends_at: "2027-01-07T08:00:00Z", days: { from: "2027-01-06", to: "2027-01-07" } };
    expect(at(day)).toBe("Wed, Jan 6, 2027");
    expect(at({ ...day, days: { from: "2027-01-06", to: "2027-01-09" } })).toBe("Wed, Jan 6, 2027 – Fri, Jan 8, 2027");
    expect(at({ starts_at: "2027-01-12T14:00:00Z", ends_at: "2027-01-13T22:30:00Z" })).toBe("Tue, Jan 12, 2027, 9 AM – Wed, Jan 13, 2027, 5:30 PM EST");
    expect(at({ starts_at: "2026-12-30T03:00:00Z", ends_at: "2026-12-30T05:00:00Z" })).toBe("Tue, Dec 29 · 10 PM – 12 AM EST");
  });

  it("isn't empty when all it has is a meeting", () => {
    show({}, null, null, [meeting()]);
    expect(host.textContent).not.toContain("Nothing here yet");
    expect(region("Updates")).toBeUndefined();
  });
});

describe("a meeting's own page", () => {
  const open = (m: PortalMeeting, asked: PortalAsk[] = []) =>
    act(() => root.render(<PortalMeetingView address="fenwick-doyle" firm={FIRM} meeting={m} asked={asked} now="2026-12-25T15:00:00Z" />));

  it("has the recap, what's still needed, and tells the firm once the recap is read", async () => {
    open(
      meeting({ title: "First call", starts_at: "2026-12-18T15:00:00Z", ends_at: "2026-12-18T15:30:00Z", state: "completed", video_url: null, recaps: [recap("u2", "One more thing."), recap("u1", "Send your lease.", { seen: true })] }),
      [ask()],
    );
    expect(host.querySelector("h1")!.textContent).toBe("First call");
    expect([...host.querySelector("h1")!.parentElement!.children].map((el) => el.textContent)).toEqual(["Fri, Dec 18 · 10 – 10:30 AM EST", "First call", "Pier lease", "Zoom · 30 min · With Dana Okafor"]);
    expect(host.textContent).toContain("Please don't forward it.");
    expect([...region("Recap")!.querySelectorAll("li")].map((li) => [...li.querySelectorAll("p")].map((p) => p.textContent))).toEqual([
      ["Dec 22New", "One more thing.", "Dana Okafor"],
      ["Dec 22", "Send your lease.", "Dana Okafor"],
    ]);
    expect(region("What we need from you")!.querySelector("a")!.getAttribute("href")).toBe("/portal/fenwick-doyle/requests/q1");
    expect(host.textContent).not.toContain("Add to my calendar");
    act(() => onScreen(["u2", "u1"]));
    await act(async () => void vi.advanceTimersByTime(1000));
    expect(seen.mock.calls).toEqual([["fenwick-doyle", ["u2"]]]);
  });

  it("says how long it is only in hours", () => {
    const facts = (over: Partial<PortalMeeting>) => {
      open(meeting(over));
      return host.querySelector("h1")!.parentElement!.querySelector("p:nth-of-type(3)")!.textContent;
    };
    expect(facts({})).toBe("Zoom · 45 min · With Dana Okafor");
    expect(facts({ days: { from: "2027-01-06", to: "2027-01-07" } })).toBe("Zoom · All day · With Dana Okafor");
    expect(facts({ ends_at: "2026-12-30T22:00:00Z" })).toBe("Zoom · With Dana Okafor");
  });

  it("is a way in while it's still to come, and says when it was called off", () => {
    open(meeting({ recaps: [recap("u1", "Bring the lease.", { after: false })] }));
    expect(region("Before the meeting")!.textContent).toContain("Bring the lease.");
    expect(host.querySelector<HTMLAnchorElement>("a[target=_blank]")!.href).toBe("https://zoom.example/j/1");
    expect(host.querySelector("a[href$='/meetings/g1/calendar']")).not.toBeNull();
    open(meeting({ state: "canceled", video_url: null }));
    expect(host.textContent).toContain("Canceled · Tue, Dec 29");
    expect(host.textContent).not.toContain("Add to my calendar");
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
