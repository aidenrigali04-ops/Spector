// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { CheckKind } from "@/lib/closing";
import { onOpenHere, openHere } from "@/lib/integrations/return";
import type { Notice } from "@/server/notifications";

/*
 * Notifications in the rail (Slice 7, Task 42): the unread count, the panel's Unread and All, a notice that
 * reads itself as it opens, Mark all as read, and the keyboard. The route and the actions are stood in for;
 * server/notifications.test.ts runs the real ones against the database.
 */

const actions = vi.hoisted(() => ({ markRead: vi.fn(), markUnread: vi.fn(), markAllRead: vi.fn() }));
const notify = vi.hoisted(() => vi.fn());
vi.mock("@/app/(paper)/(app)/notification-actions", () => actions);
vi.mock("@/components/shell/shell-context", () => ({ useShell: () => ({ notify }) }));
const MEMBER = { id: "me", firm: { timezone: "America/New_York" } };
let viewer: typeof MEMBER | null = MEMBER;
vi.mock("@/components/viewer", () => ({ useViewerOrNull: () => viewer }));
vi.mock("next/navigation", () => ({ usePathname: () => "/clients" }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode } & React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href} {...rest} onClick={(e) => (rest.onClick?.(e), e.preventDefault())}>
      {children}
    </a>
  ),
}));

const { NotificationsRow, noticeBy, noticeText } = await import("./notifications");

const notice = ({ actor, ...n }: Partial<Omit<Notice, "key">> & Pick<Notice, "kind"> & { actor: string }): Notice => {
  const shown = {
    count: 1,
    object: "matter" as const,
    recordId: "m1",
    recordName: "Bellhaven contract dispute",
    actorName: "Sam Reyes",
    activity: null,
    task: null,
    deadline: null,
    event: null,
    stage: null,
    agreement: null,
    approval: null,
    ending: null,
    request: null,
    bar: null,
    comment: null,
    reply: null,
    inquiry: null,
    access: null,
    release: null,
    closing: null,
    share: null,
    cover: null,
    dispute: null,
    budget: null,
    at: "2026-12-08T14:55:00.123456+00:00",
    read: false,
    href: "/matters/m1",
    ...n,
  };
  return { ...shown, key: { kind: shown.kind, object: shown.object, actor, at: shown.at } };
};
const MENTION = notice({ actor: "u-sam", kind: "mention", activity: { kind: "note", excerpt: "@Dana Okafor can you review the draft before Friday?" } });
const BULK = notice({
  actor: "u-dana",
  kind: "assigned",
  count: 2,
  object: "client",
  recordId: null,
  recordName: null,
  actorName: "Dana Okafor",
  at: "2026-12-08T13:00:00+00:00",
  href: "/clients?view=mine",
});
const STAGE = notice({
  actor: "u-priya",
  kind: "stage",
  recordId: "m2",
  recordName: "Bellhaven lease renewal",
  actorName: "Priya Natarajan",
  stage: "Engagement",
  at: "2026-12-07T15:00:00+00:00",
  read: true,
  href: "/matters/m2",
});

/** A deadline's reminder: no one sent it, and it's its deadline's own notice. */
const reminder = (title: string, daysLeft: number, recordName: string | null): Notice => {
  const n = notice({ actor: "", kind: "deadline", deadline: { title, daysLeft, unconfirmed: false }, recordName, object: recordName ? "matter" : null, href: "/calendar?date=2026-12-11&event=d1", at: "2026-12-08T12:00:00+00:00" });
  return { ...n, actorName: "Former member", key: { kind: "deadline", object: `d-${title}`, actor: null, at: n.at } };
};
let reminders: Notice[] = [];

/** What the route answers, by address. A count asked for while `holdCount` is set waits until `release`. */
let unread = 2;
let next: string | null = null;
let holdCount = false;
let release: (() => void) | null = null;
const fetchMock = vi.fn(async (url: string) => {
  const params = new URL(url, "http://localhost").searchParams;
  const tab = params.get("tab");
  const body = params.get("cursor")
    ? { notices: [STAGE], next: null, unread }
    : tab === "unread"
      ? { notices: [...reminders, MENTION, BULK], next, unread }
      : tab === "all"
        ? { notices: [MENTION, BULK, STAGE], next, unread }
        : { unread };
  const response = new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
  if (tab === null && holdCount) return new Promise<Response>((done) => (release = () => done(response)));
  return response;
});

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.hasPointerCapture ??= () => false;
});

let root: Root | undefined;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-08T15:00:00Z"));
  unread = 2;
  reminders = [];
  next = null;
  holdCount = false;
  release = null;
  vi.stubGlobal("fetch", fetchMock);
  actions.markRead.mockResolvedValue({ ok: true });
  actions.markAllRead.mockResolvedValue({ ok: true });
});
afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = "";
  root = undefined;
  viewer = MEMBER;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const settle = () => act(async () => new Promise((r) => setTimeout(r, 0)));
async function render(narrow = false) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <TooltipProvider>
        <NotificationsRow narrow={narrow} />
      </TooltipProvider>,
    ),
  );
  await settle();
  await settle();
  return host;
}
const row = () => document.querySelector<HTMLButtonElement>("button[aria-label^='Notifications']")!;
const click = async (el: HTMLElement) => {
  act(() => {
    el.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0 }));
    el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
    el.click();
  });
  await settle();
  await settle();
};
const panel = () => document.querySelector<HTMLElement>("[role=dialog][aria-label='Notifications']");
const items = () => [...(panel()?.querySelectorAll<HTMLAnchorElement>("li a") ?? [])];
const byText = (text: string) => [...document.querySelectorAll<HTMLElement>("button, [role=radio]")].find((b) => b.textContent?.trim().startsWith(text))!;

describe("Notifications in the rail", () => {
  it("shows how many notices are unread, as 99+ past 99", async () => {
    await render();
    expect(row().getAttribute("aria-label")).toBe("Notifications, 2 unread");
    expect(row().textContent).toContain("2");
    unread = 120;
    act(() => window.dispatchEvent(new Event("focus")));
    await settle();
    await settle();
    expect(row().textContent).toContain("99+");
  });

  it("opens on Unread with each notice in words, and All shows the read ones too", async () => {
    await render();
    await click(row());
    expect(fetchMock).toHaveBeenCalledWith("/api/notifications?tab=unread", expect.anything());
    expect(items().map((a) => a.textContent)).toEqual([
      expect.stringContaining("Sam Reyes mentioned you in a note on Bellhaven contract dispute"),
      expect.stringContaining("Dana Okafor made you responsible for 2 clients"),
    ]);
    expect(items()[0]!.textContent).toContain("@Dana Okafor can you review the draft before Friday?");
    expect(items()[0]!.getAttribute("href")).toBe("/matters/m1");

    await click(byText("All"));
    expect(fetchMock).toHaveBeenCalledWith("/api/notifications?tab=all", expect.anything());
    expect(items()).toHaveLength(3);
    expect(items()[2]!.textContent).toContain("Priya Natarajan moved Bellhaven lease renewal to Engagement");
  });

  it("a mention in a document's comment says so, quotes it, and opens the document at its thread", async () => {
    const mention = notice({
      actor: "u-sam",
      kind: "comment",
      comment: { document: "Bellhaven demand", excerpt: "@Dana Okafor is clause 4 right?" },
      href: "/docs/d1?comment=c1",
    });
    expect(noticeText(mention)).toBe("mentioned you in a comment on Bellhaven demand");
    reminders = [mention];
    await render();
    await click(row());
    const [first] = items();
    expect(first!.textContent).toContain("Sam Reyes mentioned you in a comment on Bellhaven demand");
    expect(first!.textContent).toContain("“@Dana Okafor is clause 4 right?”");
    expect(first!.getAttribute("href")).toBe("/docs/d1?comment=c1");
  });

  it("what a client sent is from them, with their words and its matter, and opens the matter at what it's for", async () => {
    const reply = (over: Partial<NonNullable<Notice["reply"]>>) =>
      notice({ actor: "", kind: "client_reply", href: "/matters/m1#waiting-w1", reply: { from: "Marcus Hale", what: "Pay stubs", wants: "file", kind: "files", words: null, ...over } });
    const say = (n: Notice) => `${noticeBy(n)} ${noticeText(n)}`;
    expect(say(reply({}))).toBe("Marcus Hale sent files: Pay stubs");
    expect(say(reply({ kind: "none" }))).toBe("Marcus Hale doesn't have it: Pay stubs");
    expect(say(reply({ kind: "help" }))).toBe("Marcus Hale needs help with: Pay stubs");
    const moved = { what: "When did you move out?", wants: "answer" } as const;
    expect(say(reply({ ...moved, kind: "none" }))).toBe("Marcus Hale doesn't know: When did you move out?");
    expect(say(reply({ ...moved, kind: "answer" }))).toBe("Marcus Hale answered: When did you move out?");

    reminders = [reply({ words: "March is still to come." })];
    await render();
    await click(row());
    const [first] = items();
    expect(first!.textContent).toContain("Marcus Hale sent files: Pay stubs");
    expect(first!.textContent).toContain("Bellhaven contract dispute");
    expect(first!.textContent).toContain("“March is still to come.”");
    expect(first!.textContent).not.toContain("Former member");
    expect(first!.getAttribute("href")).toBe("/matters/m1#waiting-w1");
  });

  it("a request for access says who asks, for which matter and why; the answer names the matter only when it's yes", async () => {
    const at = (minute: number) => `2026-12-08T14:${minute}:00+00:00`;
    reminders = [
      notice({ actor: "u-sam", kind: "access_request", href: "/settings/access", at: at(59), access: { answer: null, why: "Covering the Pier 4 closing", until: null } }),
      notice({ actor: "u-dana", kind: "access_answer", actorName: "Dana Okafor", href: "/matters/m1", at: at(58), access: { answer: "approved", why: "Covering the Pier 4 closing", until: "2027-06-30" } }),
      notice({
        actor: "", kind: "access_answer", actorName: "Former member", object: null, recordId: null, recordName: null, href: "/settings/access", at: at(57),
        access: { answer: "declined", why: "Diligence binder index", until: null },
      }),
    ];
    await render();
    await click(row());
    const [asked, approved, declined] = items();
    expect(asked!.textContent).toContain("Sam Reyes asked for access to Bellhaven contract dispute");
    expect(asked!.querySelector("[data-notice-note]")?.textContent).toBe("“Covering the Pier 4 closing”");
    expect(asked!.getAttribute("href")).toBe("/settings/access");
    expect(approved!.textContent).toContain("Dana Okafor gave you access to Bellhaven contract dispute until June 30, 2027");
    expect(approved!.querySelector("[data-notice-note]")).toBeNull();
    expect(approved!.getAttribute("href")).toBe("/matters/m1");
    // Not who said no, nor what about; their own words tell them which it was, and aren't taken for the reason.
    expect(declined!.textContent).toMatch(/^Your request for access was declined/);
    expect(declined!.querySelector("[data-notice-note]")?.textContent).toBe("You wrote: “Diligence binder index”");
    expect(declined!.textContent).not.toMatch(/Former member|Dana|Bellhaven/);
  });

  it("an answer that comes with no name, and a kind the page doesn't know, say so without one", async () => {
    reminders = [
      notice({ actor: "", kind: "access_answer", actorName: "Former member", href: "/matters/m1", at: "2026-12-08T14:59:00+00:00", access: { answer: "approved", why: "Covering the Pier 4 closing", until: null } }),
      notice({ actor: "", kind: "from_a_newer_page" as Notice["kind"], actorName: "Former member", href: "/matters/m1", at: "2026-12-08T14:58:00+00:00" }),
    ];
    await render();
    await click(row());
    const [open, newer] = items();
    expect(open!.textContent).toMatch(/^You can open the matter you asked for nowBellhaven contract dispute/);
    expect(open!.getAttribute("href")).toBe("/matters/m1");
    expect(newer!.textContent).toMatch(/^There's something new here\. Reload the page to see what it is\.Bellhaven contract dispute/);
    for (const item of [open, newer]) expect(item!.textContent).not.toContain("Former member");
  });

  it("a share says what and until when", () => {
    const share = (n: Partial<Notice>, until: string | null) => noticeText(notice({ actor: "u-dana", kind: "share", actorName: "Dana Okafor", share: { until }, ...n }));
    expect(share({}, "2027-06-30")).toBe("shared Bellhaven contract dispute with you until June 30, 2027");
    expect(share({ object: "client", recordId: "c1", recordName: "Ridgeway Holdings LLC" }, null)).toBe("shared the matters of Ridgeway Holdings LLC with you");
  });

  it("a share says when it's to view, and when what it lets them do has changed", () => {
    const share = (of: Partial<NonNullable<Notice["share"]>>, n: Partial<Notice> = {}) =>
      noticeText(notice({ actor: "u-dana", kind: "share", actorName: "Dana Okafor", share: { until: null, ...of }, ...n }));
    expect(share({ toView: true, until: "2027-06-30" })).toBe("shared Bellhaven contract dispute with you to view until June 30, 2027");
    expect(share({ toView: true, changed: true })).toBe("changed your share of Bellhaven contract dispute to view only");
    expect(share({ toView: false, changed: true })).toBe("let you work on Bellhaven contract dispute");
    expect(share({ toView: true }, { object: "client", recordId: "c1", recordName: "Ridgeway Holdings LLC" })).toBe("shared the matters of Ridgeway Holdings LLC with you to view");
  });

  it("asking to work on a matter reads as that, and so does the answer", () => {
    const said = (kind: "access_request" | "access_answer", of: Partial<NonNullable<Notice["access"]>>, actor = "u-dana") =>
      noticeText(notice({ actor, kind, access: { answer: null, why: null, until: null, ...of } }));
    expect(said("access_request", { toWork: true })).toBe("asked to work on Bellhaven contract dispute");
    expect(said("access_answer", { toWork: true, answer: "approved" })).toBe("let you work on Bellhaven contract dispute");
    expect(said("access_answer", { toWork: true, answer: "declined" })).toBe("declined your request to work on Bellhaven contract dispute");
    expect(said("access_answer", { toView: true, answer: "approved" })).toBe("gave you access to view Bellhaven contract dispute");
    // Whoever answered can't be named: nor is the matter.
    expect(said("access_answer", { toWork: true, answer: "approved" }, "")).toBe("You can work on the matter you asked about now");
  });

  it("a cover says who covers for whom and until when, with what came with it, and names no matter", async () => {
    const cover = (of: Partial<NonNullable<Notice["cover"]>>) =>
      notice({
        actor: "u-dana", kind: "cover", object: null, recordId: null, recordName: null, actorName: "Dana Okafor", href: "/settings/cover",
        cover: { covering: true, colleague: null, from: null, until: "2027-01-08", note: null, ...of },
      });
    expect(noticeText(cover({ colleague: "Priya Natarajan" }))).toBe("asked you to cover for Priya Natarajan until January 8, 2027");
    expect(noticeText(cover({ covering: false, colleague: "Sam Reyes" }))).toBe("arranged for Sam Reyes to cover for you until January 8, 2027");
    expect(noticeText(cover({ covering: false }))).toBe("arranged to cover for you until January 8, 2027");
    expect(noticeText(cover({ covering: false, from: "2027-01-04" }))).toBe("arranged to cover for you from January 4, 2027 until January 8, 2027");
    reminders = [cover({ from: "2027-01-04", note: "The landlord calls on Fridays." })];
    await render();
    await click(row());
    const [item] = items();
    expect(item!.textContent).toContain("Dana Okafor asked you to cover for them from January 4, 2027 until January 8, 2027");
    expect(item!.querySelector("[data-notice-note]")?.textContent).toBe("“The landlord calls on Fridays.”");
    expect(item!.getAttribute("href")).toBe("/settings/cover");
  });

  it("a package says what's asked or what was answered, on which matter, with their words", async () => {
    const release = (outcome: "asked" | "approved" | "changes", note: string | null, minute: number) =>
      notice({ actor: "u-sam", kind: "release", href: "/matters/m1/outbox#release-r1", at: `2026-12-08T14:${minute}:00+00:00`, release: { title: "Demand letter", outcome, note } });
    reminders = [release("asked", "Ready for you", 59), release("changes", "Name the clause", 58), release("approved", null, 57)];
    await render();
    await click(row());
    const [asked, changes, approved] = items();
    expect(asked!.textContent).toContain("Sam Reyes asked you to approve Demand letter before it goes out");
    expect(asked!.textContent).toContain("Bellhaven contract dispute");
    expect(asked!.querySelector("[data-notice-note]")?.textContent).toBe("“Ready for you”");
    expect(asked!.getAttribute("href")).toBe("/matters/m1/outbox#release-r1");
    expect(changes!.textContent).toContain("Sam Reyes asked for changes to Demand letter");
    expect(changes!.querySelector("[data-notice-note]")?.textContent).toBe("“Name the clause”");
    expect(approved!.textContent).toContain("Sam Reyes approved Demand letter: it can go out");
    expect(approved!.querySelector("[data-notice-note]")).toBeNull();
  });

  it("a check on a closing says which, and on what matter", () => {
    const check = (kind: CheckKind) => noticeText(notice({ actor: "u-sam", kind: "closing_check", closing: { check: kind } }));
    expect(check("closing_letter")).toBe("asked you to see to the closing letter so Bellhaven contract dispute can close");
    expect(check("waiting")).toBe("asked you to see to what's still asked for or promised so Bellhaven contract dispute can close");
    expect(check("from_a_newer_page" as CheckKind)).toBe("asked you to see to a check so Bellhaven contract dispute can close");
  });

  it("a dispute says which invoice, how much and by when, and what the bank decided", async () => {
    const dispute = (state: "opened" | "won" | "lost", minute: number) => {
      const n = notice({ actor: "u-sam", kind: "dispute", actorName: "Former member", href: "/invoices/i1", at: `2026-12-08T14:${minute}:00+00:00`, dispute: { state, invoice: "HO-2026-0412", cents: 100000, respondBy: "2026-12-22" } });
      return { ...n, key: { ...n.key, actor: null } };
    };
    reminders = [dispute("opened", 59), dispute("won", 58), dispute("lost", 57)];
    await render();
    await click(row());
    const [opened, won, lost] = items();
    expect(opened!.textContent).toMatch(/^A client's bank disputes \$1,000\.00 on HO-2026-0412\. Answer by Tue, Dec 22Bellhaven contract dispute/);
    expect(opened!.getAttribute("href")).toBe("/invoices/i1");
    expect(won!.textContent).toMatch(/^You won the dispute on HO-2026-0412: the firm keeps \$1,000\.00/);
    expect(lost!.textContent).toMatch(/^You lost the dispute on HO-2026-0412: the client's bank took back \$1,000\.00/);
    for (const item of [opened, won, lost]) expect(item!.textContent).not.toContain("Former member");
    // Somebody who doesn't see billing any more is told no amount.
    expect(noticeText({ ...reminders[0]!, dispute: { state: "opened", invoice: null, cents: null, respondBy: null } })).toBe("A client's bank disputes a payment");
  });

  it("a fee budget's notice says the mark, names the matter and opens it", async () => {
    const at = (mark: 80 | 100, more: object = {}) => notice({ actor: "", kind: "budget", actorName: "Former member", budget: { mark }, ...more });
    expect(noticeText(at(80))).toBe("80% of the fee budget is used");
    expect(noticeText(at(100))).toBe("The fee budget is all used");
    expect(noticeText(at(100, { count: 2, recordName: null }))).toBe("2 matters have used all of their fee budgets");
  });

  it("a retainer that couldn't be asked for says why, from no one", () => {
    const n = (more: object = {}) => notice({ actor: "", kind: "retainer_unasked", actorName: "Former member", unasked: "closed", ...more });
    expect(noticeText(n())).toBe("The retainer in a signed agreement wasn't asked for: the matter was closed");
    expect(noticeText(n({ count: 2 }))).toBe("2 signed agreements didn't ask for their retainers. Ask for them yourself");
  });

  it("a tool that stopped is from no one, and opens the tool's page over this one where there's a chat box", async () => {
    reminders = [notice({ actor: "", kind: "tool_stopped", actorName: "Former member", object: null, recordId: null, recordName: null, tool: { id: "hubspot", name: "HubSpot" }, href: "/dashboard?integration=hubspot" })];
    await render();
    await click(row());
    expect(items()[0]!.textContent).toContain("Changes from HubSpot have stopped coming in. Connect it again to carry on");
    expect(items()[0]!.textContent).not.toContain("Former member");
    expect(items()[0]!.getAttribute("href")).toBe("/dashboard?integration=hubspot");
    const opened: string[] = [];
    const stop = onOpenHere((tool) => opened.push(tool));
    await click(items()[0]!);
    stop();
    expect(opened).toEqual(["hubspot"]);
    expect(openHere("hubspot")).toBe(false);
  });

  it("a deadline's reminder says how far off it is and on which matter, and opens its week with its card", async () => {
    reminders = [reminder("Opposition due", 3, "Bellhaven contract dispute"), reminder("Notice of claim due", 0, null), reminder("Answer due", 1, null)];
    await render();
    await click(row());
    const [inThree, today, tomorrow] = items();
    expect(inThree!.textContent).toContain("Deadline in 3 days: Opposition due");
    expect(inThree!.textContent).toContain("Bellhaven contract dispute");
    // No one sent it: no name, no avatar of a "Former member".
    expect(inThree!.textContent).not.toContain("Former member");
    expect(inThree!.getAttribute("href")).toBe("/calendar?date=2026-12-11&event=d1");
    expect(today!.textContent).toContain("Deadline today: Notice of claim due");
    expect(tomorrow!.textContent).toContain("Deadline tomorrow: Answer due");
  });

  it("an invitation says who invited you to what, and an answer says how they answered, with their note", async () => {
    const event = (kind: "invite" | "rsvp", actorName: string, answer: "yes" | "no" | "maybe" | null, note: string | null, at: string) => {
      const n = notice({ actor: `u-${kind}`, kind, actorName, event: { title: "Lunch with Bellhaven's GC", answer, note, occurrence: null, day: null }, href: "/calendar?date=2026-12-15&event=e1", at });
      return { ...n, key: { ...n.key, object: `e-${kind}-${answer}` } };
    };
    reminders = [
      event("invite", "Dana Okafor", null, null, "2026-12-08T14:59:00+00:00"),
      event("rsvp", "Sam Reyes", "no", "In court that morning.", "2026-12-08T14:58:00+00:00"),
      event("rsvp", "Priya Natarajan", "yes", null, "2026-12-08T14:57:00+00:00"),
      event("rsvp", "Sam Reyes", "maybe", null, "2026-12-08T14:56:00+00:00"),
    ];
    await render();
    await click(row());
    const [invited, declined, accepted, maybe] = items();
    expect(invited!.textContent).toContain("Dana Okafor invited you: Lunch with Bellhaven's GC");
    expect(invited!.getAttribute("href")).toBe("/calendar?date=2026-12-15&event=e1");
    expect(declined!.textContent).toContain("Sam Reyes declined: Lunch with Bellhaven's GC");
    expect(declined!.querySelector("[data-notice-note]")?.textContent).toBe("“In court that morning.”");
    expect(accepted!.textContent).toContain("Priya Natarajan accepted: Lunch with Bellhaven's GC");
    expect(accepted!.querySelector("[data-notice-note]")).toBeNull();
    expect(maybe!.textContent).toContain("Sam Reyes said maybe: Lunch with Bellhaven's GC");
  });

  it("an answer to one occurrence of a repeating event names its date", async () => {
    const n = notice({
      actor: "u-sam",
      kind: "rsvp",
      actorName: "Sam Reyes",
      event: { title: "Bellhaven: week in review", answer: "no", note: null, occurrence: "2026-12-25T21:00:00.000Z", day: "2026-12-25" },
      href: "/calendar?date=2026-12-25&event=e1&at=2026-12-25T21%3A00%3A00.000Z",
      at: "2026-12-08T14:58:00+00:00",
    });
    reminders = [{ ...n, key: { ...n.key, object: "e1" } }];
    await render();
    await click(row());
    const [declined] = items();
    expect(declined!.textContent).toContain("Sam Reyes declined: Bellhaven: week in review (Fri, Dec 25)");
    expect(declined!.getAttribute("href")).toBe("/calendar?date=2026-12-25&event=e1&at=2026-12-25T21%3A00%3A00.000Z");
  });

  it("opening a notice reads it, and the count drops", async () => {
    await render();
    await click(row());
    await click(items()[1]!);
    expect(actions.markRead).toHaveBeenCalledWith(BULK.key);
    expect(row().getAttribute("aria-label")).toBe("Notifications, 1 unread");
  });

  it("a count asked for before a notice was read can't put the old number back", async () => {
    await render();
    await click(row());
    holdCount = true;
    act(() => window.dispatchEvent(new Event("focus")));
    await settle();
    holdCount = false;
    await click(items()[0]!);
    expect(row().getAttribute("aria-label")).toBe("Notifications, 1 unread");
    // The count the server gave before the read lands now: it's older than what the rail knows.
    await act(async () => release!());
    await settle();
    expect(row().getAttribute("aria-label")).toBe("Notifications, 1 unread");
  });

  it("Show older asks for the page after the last one shown", async () => {
    next = "c1";
    await render();
    await click(row());
    await click(byText("Show older"));
    expect(fetchMock).toHaveBeenCalledWith("/api/notifications?tab=unread&cursor=c1", expect.anything());
    expect(items()).toHaveLength(3);
    expect(document.body.textContent).not.toContain("Show older");
  });

  it("puts a notice back and says so when it couldn't be marked read", async () => {
    actions.markRead.mockResolvedValue({ ok: false });
    await render();
    await click(row());
    await click(items()[0]!);
    expect(notify).toHaveBeenCalledWith("Couldn't mark it read. Try again.");
    expect(row().getAttribute("aria-label")).toBe("Notifications, 2 unread");
  });

  it("Mark all as read reads the notices shown and the pages after them", async () => {
    next = "c1";
    await render();
    await click(row());
    // What the server counts once they're read: the rail asks again, since older pages had unread ones too.
    unread = 0;
    await click(byText("Mark all as read"));
    expect(actions.markAllRead).toHaveBeenCalledWith({ shown: [MENTION.key, BULK.key], after: "c1" });
    expect(items()).toEqual([]);
    expect(panel()!.textContent).toContain("You're all caught up.");
    expect(row().getAttribute("aria-label")).toBe("Notifications");
  });

  it("moves through the notices with the arrow keys", async () => {
    await render();
    await click(row());
    act(() => items()[0]!.focus());
    act(() => {
      items()[0]!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    });
    expect(document.activeElement).toBe(items()[1]);
    act(() => {
      items()[1]!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
    });
    expect(document.activeElement).toBe(items()[0]);
  });
});

describe("Notifications for a visitor", () => {
  it("asks for no count when no one is signed in, not as the rail mounts nor when the window comes back", async () => {
    viewer = null;
    await render();
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    await settle();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(row()).toBeNull();
  });
});

describe("a turn to sign", () => {
  const turn = (agreement: Notice["agreement"], count = 1) =>
    notice({ actor: "u-sam", kind: "sign", count, agreement, href: "/agreements/a1" });

  it("says who asked, or who signed just before, and what to do", () => {
    const asked = turn({ title: "Engagement letter", role: "signer", after: null, afterApproved: false });
    expect(`${noticeBy(asked)} ${noticeText(asked)}`).toBe("Sam Reyes asked you to sign Engagement letter");
    const after = turn({ title: "Engagement letter", role: "approver", after: "Ada Moss", afterApproved: false });
    expect(`${noticeBy(after)} ${noticeText(after)}`).toBe("Ada Moss signed Engagement letter. It's your turn to approve");
    // After an approver, it says so.
    const approved = turn({ title: "Engagement letter", role: "signer", after: "Lee Park", afterApproved: true });
    expect(`${noticeBy(approved)} ${noticeText(approved)}`).toBe("Lee Park approved Engagement letter. It's your turn to sign");
    expect(noticeText(turn(null, 2))).toBe("asked you to sign 2 agreements");
  });
});

describe("an approval to send", () => {
  const approval = (outcome: "asked" | "approved" | "changes", count = 1) =>
    notice({
      actor: "u-priya",
      actorName: "Priya Natarajan",
      kind: "approval",
      count,
      approval: { title: "Engagement letter", outcome },
      href: "/agreements/a1",
    });

  it("an intake form is from whoever sent it, with what they wrote and any time they booked, and opens the lead", async () => {
    const sent = (booked: { at: string; timeZone: string } | null) =>
      notice({ actor: "", kind: "inquiry", object: "client", recordId: "c9", recordName: "Theo Marsh (web inquiry)", href: "/clients/c9", inquiry: { from: "Theo Marsh", sent: false, about: "My landlord changed the locks.", booked } });
    const say = (n: Notice) => `${noticeBy(n)} ${noticeText(n)}`;
    expect(say(sent(null))).toBe("Theo Marsh sent your intake form");
    expect(say(sent({ at: "2027-01-05T14:30:00Z", timeZone: "America/New_York" }))).toBe("Theo Marsh sent your intake form and booked a consultation for Tue, Jan 5 at 9:30 AM");

    const asked = sent(null);
    expect(say({ ...asked, inquiry: { ...asked.inquiry!, sent: true } })).toBe("Theo Marsh answered your intake form");

    reminders = [asked];
    await render();
    await click(row());
    const [first] = items();
    expect(first!.textContent).toContain("“My landlord changed the locks.”");
    expect(first!.getAttribute("href")).toBe("/clients/c9");
  });

  it("say who asked through the person's page, how a student answered, and what the bar check found", () => {
    const say = (n: Notice) => `${noticeBy(n)} ${noticeText(n)}`;
    const request = (kind: "request" | "request_answer", about: "consultation" | "interview", status: "new" | "accepted" | "declined") =>
      notice({ actor: "", kind, object: null, recordId: null, recordName: null, request: { from: "Maya Chen", kind: about, status, time: null } });
    expect(say(request("request", "consultation", "new"))).toBe("Maya Chen asked you for a consultation");
    expect(say(request("request", "interview", "new"))).toBe("Maya Chen invited you to interview");
    expect(say(request("request_answer", "interview", "accepted"))).toBe("Maya Chen picked a time for your interview");
    expect(say(request("request_answer", "interview", "declined"))).toBe("Maya Chen declined your interview");
    const bar = (verified: boolean) => noticeText(notice({ actor: "", kind: "bar_check", object: null, recordId: null, recordName: null, bar: { state: "NY", verified, note: null } }));
    expect(bar(true)).toBe("Your New York bar admission is verified");
    expect(bar(false)).toBe("We couldn't verify your New York bar admission");
  });

  it("says who asked for it, and what the approver decided", () => {
    const asked = approval("asked");
    expect(`${noticeBy(asked)} ${noticeText(asked)}`).toBe(
      "Priya Natarajan asked you to approve Engagement letter before it's sent",
    );
    expect(noticeText(approval("approved"))).toBe("approved Engagement letter: it can be sent");
    expect(noticeText(approval("changes"))).toBe("asked for changes to Engagement letter");
    expect(noticeText(approval("asked", 3))).toBe("asked you to approve 3 agreements");
  });
});

describe("how an agreement ended", () => {
  const ended = (kind: Notice["kind"], ending: Partial<NonNullable<Notice["ending"]>> = {}, count = 1) =>
    notice({
      actor: "",
      actorName: "Former member",
      kind,
      count,
      ending: { title: "Engagement letter", by: "Ada Moss", approver: false, reason: null, ...ending },
      href: "/agreements/a1",
    });
  const reads = (n: Notice) => `${noticeBy(n)} ${noticeText(n)}`;

  it("says who signed last or declined, as a signer or an approver", () => {
    expect(reads(ended("agreement_signed"))).toBe("Ada Moss signed Engagement letter: it's complete");
    expect(reads(ended("agreement_signed", { approver: true }))).toBe("Ada Moss approved Engagement letter: it's complete");
    expect(reads(ended("agreement_declined"))).toBe("Ada Moss declined to sign Engagement letter");
    expect(reads(ended("agreement_declined", { approver: true }))).toBe("Ada Moss declined to approve Engagement letter");
  });

  it("an expiry is from no one, and several read as one", () => {
    expect(noticeText(ended("agreement_expired", { by: null }))).toBe("Expired before it was finished: Engagement letter");
    expect(noticeText(ended("agreement_expired", { by: null }, 3))).toBe("3 agreements expired before they were finished");
  });

  it("the panel quotes the reason someone declined, and names no one for an expiry", async () => {
    reminders = [ended("agreement_declined", { reason: "The fee is higher than we agreed." }), ended("agreement_expired", { by: null })];
    await render();
    await click(row());
    await settle();
    const [declined, expired] = [...document.querySelectorAll("a[data-notice]")];
    expect(declined!.textContent).toContain("Ada Moss declined to sign Engagement letter");
    expect(declined!.textContent).toContain("“The fee is higher than we agreed.”");
    expect(expired!.textContent).toContain("Expired before it was finished: Engagement letter");
    expect(expired!.textContent).toContain("Bellhaven contract dispute");
    expect(expired!.textContent).not.toContain("Former member");
  });
});
