// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { MatterOrders, ScheduleChange } from "@/server/calendar/orders";

/*
 * Amended scheduling orders (M2, Slice 7b): a group of date changes waits, every row old → new, until someone who
 * may change every event approves it, and a row whose event changed meanwhile stops it. The actions are stood in
 * for; the database test runs the real functions.
 */

type Result = { ok: true; id?: string } | { ok: false; message: string };
const prepareScheduleChange = vi.hoisted(() => vi.fn<(raw: unknown) => Promise<Result>>(async () => ({ ok: true, id: "c9" })));
const applyScheduleChange = vi.hoisted(() => vi.fn<(id: string) => Promise<Result>>(async () => ({ ok: true })));
const rejectScheduleChange = vi.hoisted(() => vi.fn<(id: string, reason?: string) => Promise<Result>>(async () => ({ ok: true })));
vi.mock("@/app/(paper)/(app)/calendar/orders/actions", () => ({ prepareScheduleChange, applyScheduleChange, rejectScheduleChange }));
const refresh = vi.hoisted(() => vi.fn());
const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push }) }));
const notify = vi.hoisted(() => vi.fn());
vi.mock("@/components/shell/shell-context", () => ({ useShell: () => ({ notify }) }));

const { AmendedOrders, PrepareOrder } = await import("./amended-orders");

const NY = "America/New_York";
const NOW = "2026-12-16T17:00:00.000Z";
const SAM = { id: "u-sam", name: "Sam Ortiz" };
const DANA = { id: "u-dana", name: "Dana Whitfield" };

const pending: ScheduleChange = {
  id: "c1",
  orderTitle: "Amended scheduling order",
  orderDate: "2026-12-15",
  amends: "Scheduling order of Mar 2",
  kind: "supersedes",
  state: "pending",
  preparedBy: SAM,
  preparedAt: "2026-12-16T15:00:00.000Z",
  decidedBy: null,
  decidedAt: null,
  decidedNote: null,
  rows: [
    { adds: false, title: "Hearing on summary judgment", oldDate: "2027-01-12", newDate: "2027-02-09", eventId: "e1", changed: false, mayChange: true },
    { adds: false, title: "Opposition due", oldDate: "2026-12-29", newDate: "2027-01-26", eventId: "e2", changed: false, mayChange: true },
    { adds: true, title: "Expert disclosures due", oldDate: null, newDate: "2027-03-01", eventId: null, changed: false, mayChange: true },
  ],
  mayApply: true,
  mayReject: true,
};

const applied: ScheduleChange = {
  ...pending,
  id: "c0",
  orderTitle: "Order extending discovery",
  state: "applied",
  decidedBy: DANA,
  decidedAt: "2026-12-10T15:00:00.000Z",
  rows: [{ adds: false, title: "Discovery closes", oldDate: "2026-12-01", newDate: "2026-12-15", eventId: "e3", changed: false, mayChange: true }],
  mayApply: false,
  mayReject: false,
};

const data = (changes: ScheduleChange[], moreMovable = false): MatterOrders => ({
  moreMovable,
  matter: { id: "11111111-1111-4111-8111-111111111111", name: "Harbor Supply v. Kestrel Freight" },
  movable: [
    { id: "e2", kind: "deadline", title: "Opposition due", day: "2026-12-29", mayChange: true },
    { id: "e1", kind: "hearing", title: "Hearing on summary judgment", day: "2027-01-12", mayChange: false },
  ],
  changes,
});

let root: Root | null = null;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  vi.clearAllMocks();
});

function mount(node: React.ReactNode) {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root!.render(<TooltipProvider>{node}</TooltipProvider>));
}

function type(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  act(() => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const button = (name: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === name);
const order = (state: string) => document.querySelector<HTMLElement>(`article[data-state='${state}']`)!;
const rowsOf = (el: HTMLElement) => [...el.querySelectorAll("tbody tr")].map((r) => r.textContent ?? "");

describe("a matter's amended orders", () => {
  it("lists a waiting order's rows old → new, with how far each moves and the deadline it adds", () => {
    mount(<AmendedOrders data={data([pending, applied])} now={NOW} timeZone={NY} />);
    const card = order("pending");
    expect(card.textContent).toContain("Amended scheduling order");
    expect(card.textContent).toContain("Order of Dec 15, 2026 · Supersedes Scheduling order of Mar 2 · Prepared by Sam Ortiz");
    const lines = rowsOf(card);
    expect(lines[0]).toContain("Jan 12, 2027");
    expect(lines[0]).toContain("Feb 9, 2027");
    expect(lines[0]).toContain("+28 days");
    expect(lines[2]).toContain("New deadline");
    expect(button("Approve 3 changes")?.disabled).toBe(false);
    // The history keeps who decided and when.
    expect(order("applied").textContent).toContain("Approved by Dana Whitfield");
  });

  it("approves the whole order at once", async () => {
    mount(<AmendedOrders data={data([pending])} now={NOW} timeZone={NY} />);
    await act(async () => button("Approve 3 changes")!.click());
    expect(applyScheduleChange).toHaveBeenCalledWith("c1");
    expect(notify).toHaveBeenCalledWith("Order approved: 3 changes on the calendar");
    expect(refresh).toHaveBeenCalled();
  });

  it("won't approve an order whose events changed since it was prepared, and says which", () => {
    const stale = { ...pending, rows: pending.rows.map((r, i) => (i === 1 ? { ...r, changed: true } : r)) };
    mount(<AmendedOrders data={data([stale])} now={NOW} timeZone={NY} />);
    expect(button("Approve 3 changes")?.disabled).toBe(true);
    expect(order("pending").textContent).toContain("Opposition due changed on the calendar after this order was prepared");
    expect(rowsOf(order("pending"))[1]).toContain("Changed since it was prepared");
  });

  it("says who approves when the person may not change every event, and still lets the preparer reject it", async () => {
    mount(<AmendedOrders data={data([{ ...pending, mayApply: false, rows: pending.rows.map((r, i) => (i === 0 ? { ...r, mayChange: false } : r)) }])} now={NOW} timeZone={NY} />);
    expect(button("Approve 3 changes")).toBeUndefined();
    expect(document.body.textContent).toContain("Someone who may change every event in it approves it.");
    expect(rowsOf(order("pending"))[0]).toContain("You can't change this");
    await act(async () => button("Reject")!.click());
    type(document.querySelector("textarea")!, "Wrong order: this one is the draft.");
    await act(async () => button("Reject order")!.click());
    expect(rejectScheduleChange).toHaveBeenCalledWith("c1", "Wrong order: this one is the draft.");
    expect(notify).toHaveBeenCalledWith("Order rejected: nothing on the calendar moved");
  });

  it("shows why an approval was refused", async () => {
    applyScheduleChange.mockResolvedValueOnce({ ok: false, message: "Changed since the order was prepared: Opposition due. Prepare it again." });
    mount(<AmendedOrders data={data([pending])} now={NOW} timeZone={NY} />);
    await act(async () => button("Approve 3 changes")!.click());
    expect(document.querySelector("[role='alert']")?.textContent).toBe("Changed since the order was prepared: Opposition due. Prepare it again.");
    expect(notify).not.toHaveBeenCalled();
  });
});

describe("preparing an amended order", () => {
  it("sends the events that move and the deadlines it adds, and nothing that stays", async () => {
    mount(<PrepareOrder data={data([])} today="2026-12-16" />);
    type(document.querySelector<HTMLInputElement>("input[placeholder='Amended scheduling order']")!, "Amended scheduling order");
    type(document.querySelector<HTMLInputElement>("[aria-label='New date for Opposition due']")!, "2027-01-26");
    // A date set back to where it was isn't a change.
    type(document.querySelector<HTMLInputElement>("[aria-label='New date for Hearing on summary judgment']")!, "2027-01-12");
    expect(document.body.textContent).toContain("+28 days");
    act(() => button("Add a deadline")!.click());
    type(document.querySelector<HTMLInputElement>("input[placeholder='Expert disclosures due']")!, "Expert disclosures due");
    const due = [...document.querySelectorAll<HTMLInputElement>("input[type='date']")].at(-1)!;
    type(due, "2027-03-01");
    await act(async () => button("Prepare 2 changes")!.click());
    expect(prepareScheduleChange).toHaveBeenCalledWith({
      matterId: "11111111-1111-4111-8111-111111111111",
      title: "Amended scheduling order",
      orderDate: "2026-12-16",
      amends: null,
      kind: "supersedes",
      changes: [
        { event: "e2", date: "2027-01-26" },
        { title: "Expert disclosures due", date: "2027-03-01" },
      ],
    });
    expect(notify).toHaveBeenCalledWith("Order prepared: 2 changes waiting for approval");
    expect(push).toHaveBeenCalledWith("/calendar/orders?matter=11111111-1111-4111-8111-111111111111");
  });

  it("asks for the order's name, and for at least one change, before sending", async () => {
    mount(<PrepareOrder data={data([])} today="2026-12-16" />);
    await act(async () => button("Prepare changes")!.click());
    expect(document.body.textContent).toContain("Name the order.");
    type(document.querySelector<HTMLInputElement>("input[placeholder='Amended scheduling order']")!, "Amended scheduling order");
    await act(async () => button("Prepare changes")!.click());
    expect(document.querySelector("[role='alert']")?.textContent).toContain("Nothing changes yet");
    expect(prepareScheduleChange).not.toHaveBeenCalled();
  });

  it("says when an event can only be approved by someone else", () => {
    mount(<PrepareOrder data={data([])} today="2026-12-16" />);
    expect(document.body.textContent).toContain("Someone who may change it approves this one.");
  });

  it("says when there are more events than it lists", () => {
    mount(<PrepareOrder data={data([])} today="2026-12-16" />);
    expect(document.body.textContent).not.toContain("more events than");
    act(() => root!.render(<TooltipProvider><PrepareOrder data={data([], true)} today="2026-12-16" /></TooltipProvider>));
    expect(document.body.textContent).toContain("This matter has more events than the 2 listed here. Change one from January 12, 2027 on that isn't listed on the calendar.");
  });
});
