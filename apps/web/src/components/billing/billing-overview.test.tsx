// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Overview } from "@/server/billing/overview";

/** The billing Overview on the page (M5, Slice 5b): what each figure opens, the chart as a table, and what it says with nothing to show. */

const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace, refresh: vi.fn() }), usePathname: () => "/invoices/overview" }));

const { BillingOverview } = await import("./billing-overview");
const { TooltipProvider } = await import("../ui");

let host: HTMLDivElement;
let root: Root;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});
beforeEach(() => {
  vi.clearAllMocks();
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const MONTHS = ["2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"];
const none = { count: 0, cents: 0 };
const nothing: Overview = {
  today: "2026-12-28",
  aging: { current: none, d1_30: none, d31_60: none, d61_90: none, over_90: none },
  owing: [],
  owingClients: 0,
  collected: MONTHS.map((month) => ({ month, cents: 0 })),
  unbilled: { w0_30: { items: 0, cents: 0 }, w31_60: { items: 0, cents: 0 }, w61_90: { items: 0, cents: 0 }, over_90: { items: 0, cents: 0 } },
  byLead: [],
  byArea: [],
};
const busy: Overview = {
  ...nothing,
  aging: { ...nothing.aging, current: { count: 2, cents: 100_000 }, d31_60: { count: 1, cents: 25_050 } },
  owing: [{ clientId: "c1", clientName: "Bellhaven", cents: { current: 100_000, d1_30: 0, d31_60: 25_050, d61_90: 0, over_90: 0 }, totalCents: 125_050 }],
  owingClients: 40,
  collected: MONTHS.map((month, i) => ({ month, cents: i === 11 ? 90_000 : i === 3 ? 180_000 : 0 })),
  unbilled: { ...nothing.unbilled!, w31_60: { items: 3, cents: 42_000 } },
  byLead: [
    { key: "sam", name: "Sam Reyes", workedCents: 40_000, timeBilledCents: 27_000, invoicedCents: 81_000, collectedCents: 50_000 },
    { key: null, name: null, workedCents: 0, timeBilledCents: 0, invoicedCents: 19_000, collectedCents: 0 },
  ],
  byArea: [{ key: "Contracts", name: "Contracts", workedCents: 40_000, timeBilledCents: 27_000, invoicedCents: 100_000, collectedCents: 50_000 }],
};
const show = (overview: Overview) =>
  act(() =>
    root.render(
      <TooltipProvider>
        <BillingOverview overview={overview} period="months12" />
      </TooltipProvider>,
    ),
  );
const text = () => host.textContent ?? "";
const link = (name: string, within: ParentNode = host) => [...within.querySelectorAll("a")].find((a) => a.textContent === name);
const table = (name: string) => host.querySelector(`table[aria-label="${name}"]`);
const rowsOf = (name: string) => [...(table(name)?.querySelectorAll("tbody tr") ?? [])].map((r) => [...r.querySelectorAll("td")].map((c) => c.textContent));
const choose = (name: string) =>
  act(async () => {
    const el = [...host.querySelectorAll<HTMLElement>("button, [role=radio]")].find((b) => b.textContent === name);
    if (!el) throw new Error(`no ${name}`);
    el.click();
  });

describe("the billing overview on the page", () => {
  it("opens the invoices behind an age, by their due dates", () => {
    show(busy);
    const aging = host.querySelector("section[aria-labelledby=aging]")!;
    const url = new URL(link("$250.50", aging.querySelector("ul")!)!.href);
    expect([url.pathname, url.searchParams.get("tab"), url.searchParams.get("due_from"), url.searchParams.get("due_to")]).toEqual(["/invoices", "outstanding", "2026-10-29", "2026-11-27"]);
    // An age with nothing in it has nothing to open.
    expect([...aging.querySelectorAll("ul li")].map((li) => li.querySelector("a") !== null)).toEqual([true, false, true, false, false]);
  });

  it("says that the client list stops at those who owe most", () => {
    show(busy);
    expect(rowsOf("What each client owes, by age")).toEqual([["Bellhaven", "$1,000.00", "—", "$250.50", "—", "—", "$1,250.50"]]);
    expect(text()).toContain("of 40");
  });

  it("shows the chart as a table, latest month first", async () => {
    show(busy);
    expect(table("Collected by month")).toBeNull();
    expect(host.querySelector("[role=img]")!.getAttribute("aria-label")).toContain("Dec 2026: $900.00. The most in a month: $1,800.00.");
    await choose("Table");
    const rows = rowsOf("Collected by month");
    expect(rows).toHaveLength(12);
    expect(rows[0]).toEqual(["Dec 2026", "$900.00"]);
    expect(rows[8]).toEqual(["Apr 2026", "$1,800.00"]);
  });

  it("gives realization and collection by lead attorney, then by practice area", async () => {
    show(busy);
    expect(rowsOf("Realization and collection by lead attorney")).toEqual([
      ["Sam Reyes", "$400.00", "$270.00", "67.5%", "$810.00", "$500.00", "61.7%"],
      ["No lead attorney", "$0.00", "$0.00", "—", "$190.00", "$0.00", "0%"],
      ["All", "$400.00", "$270.00", "67.5%", "$1,000.00", "$500.00", "50%"],
    ]);
    await choose("Practice area");
    // One row needs no total under it.
    expect(rowsOf("Realization and collection by practice area")).toEqual([["Contracts", "$400.00", "$270.00", "67.5%", "$1,000.00", "$500.00", "50%"]]);
  });

  it("says so where there is nothing to show", () => {
    show(nothing);
    for (const words of ["Nothing is owed", "Nothing collected in the last 12 months", "Everything is billed", "No invoices issued in this period"]) expect(text()).toContain(words);
    expect(host.querySelector("[role=img]")).toBeNull();
  });

  it("doesn't call work with no rate yet billed", () => {
    show({ ...nothing, unbilled: { ...nothing.unbilled!, w0_30: { items: 30, cents: 0 } } });
    expect(text()).not.toContain("Everything is billed");
    expect(text()).toContain("30 items");
  });

  it("leaves unbilled work out until the database has billing runs", () => {
    show({ ...busy, unbilled: null });
    expect(text()).not.toContain("Not billed yet");
    expect(link("Bill clients")).toBeUndefined();
  });
});
