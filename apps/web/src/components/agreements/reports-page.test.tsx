// @vitest-environment jsdom
import type { AgreementReport, ReportLine } from "@spector/core/agreements";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import { ReportsPage, valueText } from "./reports-page";

/*
 * Agreements' reports page (Agreements, slice 8): the headline numbers, sent → viewed → signed, where the rest
 * are, the period picker, and the tables by owner and by template. server/agreements/report.test.ts runs the
 * numbers against the database.
 */

const replace = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode } & React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const line = (over: Partial<ReportLine>): ReportLine => ({
  id: null,
  name: "Marrow & Lisle",
  sent: 5,
  viewed: 4,
  completed: 1,
  declined: 1,
  expired: 1,
  voided: 0,
  open: 2,
  medianSeconds: 26 * 3600,
  value: [{ currency: "USD", cents: 500000 }],
  ...over,
});
const REPORT: AgreementReport = {
  period: "90d",
  since: "2026-09-15T10:00:00Z",
  firm: line({}),
  byOwner: [line({ id: "u-dana", name: "Dana Okafor", sent: 3, open: 1 }), line({ id: "u-sam", name: "Sam Reyes", sent: 2, completed: 0, medianSeconds: null, value: [] })],
  byTemplate: [line({ id: "t1", name: "Engagement letter", sent: 1 }), line({ id: null, name: "No template", sent: 1, completed: 0, medianSeconds: null, value: [] })],
};

let host: HTMLDivElement;
let root: Root | null = null;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => replace.mockReset());
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host?.remove();
});

function render(report: AgreementReport) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <TooltipProvider>
        <ReportsPage report={report} />
      </TooltipProvider>,
    ),
  );
}
const text = () => host.textContent ?? "";

describe("Agreements' reports", () => {
  it("leads with what was sent, signed, how long it took and what it was worth", () => {
    render(REPORT);
    const stats = host.querySelector('[aria-label="Headline numbers"]')!.textContent!;
    expect(stats).toContain("Sent5");
    expect(stats).toContain("2 still out for signature");
    expect(stats).toContain("Signed1");
    expect(stats).toContain("20% of those sent");
    expect(stats).toContain("Time to signa day");
    expect(stats).toContain("Value signed$5,000");
    expect(text()).toContain("Agreements sent in the last 90 days, and what has become of them since.");
  });

  it("shows how far they got, each as a share of those sent", () => {
    render(REPORT);
    const steps = [...host.querySelectorAll("ol li")].map((li) => li.textContent);
    expect(steps).toEqual(["Sent5 · 100%", "Viewed4 · 80%", "Signed1 · 20%"]);
    expect(host.querySelector('[aria-label="4 of 5 opened by someone they were sent to"]')).not.toBeNull();
  });

  it("lists by owner and by template, a dash where there's nothing to show", () => {
    render(REPORT);
    const rows = (label: string) =>
      [...host.querySelectorAll(`table[aria-label="${label}"] tbody tr`)].map((tr) => [...tr.querySelectorAll("td")].map((td) => td.textContent));
    expect(rows("By owner")).toEqual([
      ["Dana Okafor", "3", "4", "1", "33%", "1", "a day", "$5,000"],
      ["Sam Reyes", "2", "4", "0", "0%", "2", "—", "—"],
    ]);
    expect(rows("By template").map((r) => r[0])).toEqual(["Engagement letter", "No template"]);
  });

  it("changes the period in the address", () => {
    render(REPORT);
    const all = [...host.querySelectorAll("button")].find((b) => b.textContent === "All time")!;
    act(() => all.click());
    expect(replace).toHaveBeenCalledWith("/agreements/reports?period=all", { scroll: false });
  });

  it("says when nothing was sent in the period", () => {
    render({ ...REPORT, period: "30d", firm: line({ sent: 0, viewed: 0, completed: 0, declined: 0, expired: 0, open: 0, medianSeconds: null, value: [] }), byOwner: [], byTemplate: [] });
    expect(text()).toContain("Nothing sent in this period");
    expect(text()).toContain("Try a longer period, or All time.");
    expect(host.querySelector("table")).toBeNull();
  });

  it("adds up values in more than one currency side by side", () => {
    expect(valueText([])).toBeNull();
    expect(valueText([{ currency: "EUR", cents: 120000 }, { currency: "USD", cents: 500000 }])).toBe("€1,200 + $5,000");
  });
});
