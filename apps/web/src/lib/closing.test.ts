import { describe, expect, it } from "vitest";
import { checkLines, checkSubject, checkTitle, closesOrReopens, leftText, type ClosingCheck, type ClosingItem } from "./closing";
import { matterTab } from "./matter-tabs";

/* The closing checklist in words, and which stage moves have a page of their own. */

const NOW = { timeZone: "America/New_York", now: "2026-12-25T15:00:00.000Z" };
const item = (over: Partial<ClosingItem>): ClosingItem => ({ id: "i1", label: "Something", state: null, at: null, day: null, cents: null, covered: false, ...over });
const check = (over: Partial<ClosingCheck>): ClosingCheck => ({
  kind: "tasks",
  byHand: false,
  state: "open",
  open: over.items?.length ?? 0,
  new: over.items?.length ?? 0,
  hidden: 0,
  seen: "mark",
  groups: [],
  items: [],
  answers: [],
  owner: null,
  ...over,
});

describe("a check's title", () => {
  it("says how many are open, that none are, or that they were left so", () => {
    expect(checkTitle(check({ open: 1 }))).toBe("1 open task");
    expect(checkTitle(check({ open: 3 }))).toBe("3 open tasks");
    expect(checkTitle(check({ open: 0, state: "clear" }))).toBe("No open tasks");
    expect(checkTitle(check({ open: 2, state: "excepted" }))).toBe("2 open tasks, left open");
    expect(checkSubject(check({ open: 2, state: "excepted" }))).toBe("2 open tasks");
    // A reason covers only what its writer can open.
    expect(checkSubject(check({ open: 3, hidden: 1 }))).toBe("2 open tasks");
  });

  it("adds up the money for whoever may see it, and only says it isn't settled for the rest", () => {
    const billing = check({
      kind: "billing",
      open: 4,
      groups: [
        { state: "draft", n: 1, cents: 10_000 },
        { state: "unbilled_expense", n: 1, cents: 5_000 },
        { state: "unbilled_time", n: 1, cents: 45_000 },
        { state: "unpaid", n: 1, cents: 120_000 },
      ].map((g) => ({ ...g, covered: false })),
    });
    expect(checkTitle(billing)).toBe("$600.00 to bill and $1,200.00 to collect");
    const credit = { state: "client_credit", n: 1, cents: 40_000, covered: false };
    expect(checkTitle({ ...billing, open: 5, groups: [...billing.groups, credit] })).toBe("$600.00 to bill, $1,200.00 to collect and $400.00 of the client's credit left");
    expect(checkTitle({ ...billing, open: 1, groups: [credit] })).toBe("$400.00 of the client's credit left");
    expect(checkTitle({ ...billing, open: 1, groups: [{ state: "dispute", n: 1, cents: 90_000, covered: false }] })).toBe("$900.00 disputed");
    expect(checkTitle({ ...billing, open: null, groups: [] })).toBe("Billing isn't settled");
    expect(checkTitle({ ...billing, open: null, groups: [], state: "excepted" })).toBe("Billing isn't settled, and left so");
    expect(checkTitle({ ...billing, groups: [], open: 1 })).toBe("A timer is on");
    expect(checkTitle({ ...billing, groups: [], open: 0, state: "clear" })).toBe("Nothing to bill or collect");
  });

  it("names a legal hold for what it is, and doesn't call it open", () => {
    const hold = check({ kind: "hold", items: [item({ id: "h", label: "A claim is expected", at: "2026-12-03T15:00:00Z" })] });
    expect(checkTitle(hold)).toBe("On legal hold");
    expect(checkTitle({ ...hold, state: "clear", open: 0 })).toBe("No legal hold");
    expect(checkTitle({ ...hold, state: "excepted" })).toBe("On legal hold, left in place");
    expect(checkSubject(hold)).toBe("the legal hold in place");
    // However long ago it was placed, it isn't late.
    expect(checkLines(hold, "m1", NOW).map((l) => [l.text, l.detail, l.late, l.href])).toEqual([["A claim is expected", "since Dec 3", false, "/matters/m1"]]);
  });

  it("asks what only a person knows, and says what they answered", () => {
    const money = { kind: "held_money" as const, open: 0, groups: [] };
    expect(checkTitle({ ...money, state: "open" })).toBe("Money held for this matter");
    expect(checkTitle({ ...money, state: "done" })).toBe("No money is held");
    expect(checkTitle({ ...money, state: "not_needed" })).toBe("Money is held");
  });
});

describe("a check's lines", () => {
  it("says when a task was due in the firm's own day, and links to where it's done", () => {
    // 11:30 at night in New York is already the 25th in London.
    const [late, today] = checkLines(check({ items: [item({ id: "a", at: "2026-12-25T04:30:00Z" }), item({ id: "b", at: "2026-12-26T04:30:00Z" })] }), "m1", NOW);
    expect(late).toMatchObject({ detail: "Was due Dec 24", late: true, href: "/matters/m1" });
    expect(today).toMatchObject({ detail: "Due Dec 25", late: false });
  });

  it("tells a deadline that has passed from a hearing to come", () => {
    const lines = checkLines(
      check({ kind: "dates", items: [item({ id: "a", state: "deadline", day: "2025-06-02" }), item({ id: "b", state: "hearing", at: "2027-01-04T15:00:00Z" })] }),
      "m1",
      NOW,
    );
    expect(lines.map((l) => [l.detail, l.late, l.href])).toEqual([
      ["Was due Jun 2, 2025", true, "/calendar/event/a"],
      ["Jan 4, 2027", false, "/calendar/event/b"],
    ]);
  });

  it("says when a repeating event stops, and that an order isn't approved yet, with where to approve it", () => {
    const lines = checkLines(
      check({
        kind: "dates",
        items: [
          item({ id: "a", label: "Weekly call", state: "repeats", day: "2027-03-01" }),
          item({ id: "b", label: "Monthly review", state: "repeats" }),
          item({ id: "c", label: "Amended scheduling order", state: "order" }),
        ],
      }),
      "m1",
      NOW,
    );
    expect(lines.map((l) => [l.text, l.detail, l.late, l.href])).toEqual([
      ["Weekly call", "Repeats until Mar 1, 2027", false, "/calendar/event/a"],
      ["Monthly review", "Repeats", false, "/calendar/event/b"],
      ["Amended scheduling order", "Not approved yet", false, "/calendar/orders?matter=m1"],
    ]);
  });

  it("says a meeting planned in Meetings is one, and opens it there", () => {
    const [line] = checkLines(check({ kind: "dates", items: [item({ id: "s", label: "Settlement conference", state: "session", at: "2027-01-04T15:00:00Z" })] }), "m1", NOW);
    expect(line).toMatchObject({ text: "Settlement conference", detail: "Meeting on Jan 4, 2027", late: false, href: "/meetings/s" });
  });

  it("says what an update to the client waits for, and opens the matter where its updates are", () => {
    const waiting = check({
      kind: "waiting",
      items: [
        item({ id: "u", label: "The court granted your motion.", state: "held" }),
        item({ id: "v", label: "The hearing is on Friday.", state: "failed" }),
        item({ id: "p", label: "A copy of the order", state: "promise", day: "2026-12-24" }),
      ],
    });
    expect(checkTitle(waiting)).toBe("3 things still asked for, promised or undelivered");
    expect(checkTitle({ ...waiting, state: "clear", open: 0 })).toBe("Nothing still asked for, promised or undelivered");
    expect(checkLines(waiting, "m1", NOW).map((l) => [l.text, l.detail, l.late, l.href])).toEqual([
      ["The court granted your motion.", "Held for review", false, "/matters/m1#client-updates"],
      ["The hearing is on Friday.", "Didn't go through", false, "/matters/m1#client-updates"],
      ["A copy of the order", "Promised to the client · Was due Dec 24", true, "/matters/m1"],
    ]);
  });

  it("says a package was sent back for changes", () => {
    const [line] = checkLines(check({ kind: "releases", items: [item({ id: "r", label: "Advice letter", state: "changes", at: "2026-12-20T15:00:00Z" })] }), "m1", NOW);
    expect(line).toMatchObject({ text: "Advice letter", detail: "Sent back for changes", late: false, href: "/matters/m1/outbox" });
  });

  it("has no link for what nobody is left to settle, and tells two of them apart", () => {
    for (const [kind, label] of [
      ["dates", "A private event of someone who can't open this matter any more"],
      ["tasks", "A task nobody left at the firm can open"],
      ["waiting", "A promise nobody left at the firm can open"],
    ] as const) {
      const gone = item({ id: null, label });
      const lines = checkLines(check({ kind, items: [gone, { ...gone }] }), "m1", NOW);
      expect(lines.map((l) => [l.text, l.detail, l.href])).toEqual([
        [label, null, null],
        [label, null, null],
      ]);
      expect(new Set(lines.map((l) => l.key)).size).toBe(2);
    }
    const timer = (n: number) =>
      check({ kind: "billing", groups: [{ state: "former_timer", n, cents: null, covered: false }], items: [item({ id: null, label: "The timer of someone who can't open this matter any more", state: "former_timer" })] });
    expect(checkTitle(timer(1))).toBe("A timer is on");
    expect([1, 2].map((n) => checkLines(timer(n), "m1", NOW).map((l) => [l.text, l.href]))).toEqual([
      [["1 timer of someone who can't open this matter any more", null]],
      [["2 timers of people who can't open this matter any more", null]],
    ]);
  });

  it("says a discovery set has no requests yet", () => {
    const [line] = checkLines(check({ kind: "discovery", items: [item({ id: "s", label: "Second set", state: "empty", day: "2027-01-04" })] }), "m1", NOW);
    expect(line).toMatchObject({ text: "Second set", detail: "No requests added yet · Due Jan 4, 2027", href: "/matters/m1?tab=discovery" });
  });

  it("puts unbilled work in one line each, and an invoice in its own", () => {
    const lines = checkLines(
      check({
        kind: "billing",
        groups: [
          { state: "timer", n: 1, cents: null, covered: false },
          { state: "unbilled_time", n: 7, cents: 210_000, covered: true },
          { state: "unpaid", n: 1, cents: 90_000, covered: false },
          { state: "client_credit", n: 1, cents: 40_000, covered: false },
          { state: "dispute", n: 2, cents: 70_000, covered: false },
        ],
        items: [item({ id: "t", label: "Your timer", state: "timer" }), item({ id: "inv", label: "INV-0007", state: "unpaid", cents: 90_000, day: "2026-12-01" }), item({ id: "c", label: "Credit from INV-0003", state: "client_credit", cents: 40_000 }), item({ id: "d", label: "Payment on INV-0004", state: "dispute", cents: 50_000, day: "2026-12-30" }), item({ id: "e", label: "Payment on INV-0005", state: "dispute", cents: 20_000 })],
      }),
      "m1",
      NOW,
    );
    expect(lines.map((l) => [l.text, l.detail, l.href, l.late, l.covered])).toEqual([
      ["Your timer is on this matter", null, "/invoices/time", false, false],
      ["7 time entries not billed", "$2,100.00", "/invoices/time", false, true],
      ["INV-0007", "Not paid · $900.00 · was due Dec 1", "/invoices/inv", true, false],
      ["Credit from INV-0003", "$400.00 left", "/invoices/payments", false, false],
      ["Payment on INV-0004", "$500.00 disputed · answer the client's bank by Dec 30", "/invoices/payments", false, false],
      ["Payment on INV-0005", "$200.00 disputed · the client's bank is deciding", "/invoices/payments", false, false],
    ]);
  });
});

describe("which moves have a page of their own", () => {
  it("closing a matter that is or was open, and opening a closed one again", () => {
    expect(closesOrReopens({ status: "open", openedOn: "2026-01-02" }, "closed")).toBe(true);
    // Back in intake after being open.
    expect(closesOrReopens({ status: "intake", openedOn: "2026-01-02" }, "closed")).toBe(true);
    expect(closesOrReopens({ status: "closed", openedOn: "2026-01-02" }, "open")).toBe(true);
    expect(closesOrReopens({ status: "closed", openedOn: "2026-01-02" }, "active")).toBe(true);
  });

  it("not turning a new matter down, taking it up again, or any other move", () => {
    expect(closesOrReopens({ status: "intake", openedOn: null }, "closed")).toBe(false);
    expect(closesOrReopens({ status: "closed", openedOn: null }, "active")).toBe(false);
    expect(closesOrReopens({ status: "intake", openedOn: null }, "open")).toBe(false);
    expect(closesOrReopens({ status: "open", openedOn: "2026-01-02" }, "active")).toBe(false);
  });
});

it("counts what's left", () => {
  expect(leftText([{ state: "open" }, { state: "clear" }])).toBe("1 thing left");
  expect(leftText([{ state: "open" }, { state: "open" }])).toBe("2 things left");
  expect(leftText([{ state: "excepted" }, { state: "done" }])).toBeNull();
});

it("opens the tab an address asks for, and Overview for one there isn't", () => {
  expect(matterTab("discovery")).toBe("discovery");
  expect([matterTab(undefined), matterTab("billing"), matterTab(["events", "records"])]).toEqual(["overview", "overview", "overview"]);
});
