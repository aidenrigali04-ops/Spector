// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { RecordBilling as Loaded } from "@/server/billing/record";

/*
 * A record's Billing section (M5, Slice 5b): the amounts, the newest invoices and where they link, and nothing at all for
 * someone who doesn't see billing. The route is stood in for; server/billing/record.test.ts runs the real read.
 */
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode } & React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const CLIENT = "5eed0000-0000-4000-8000-0000000c11e1";
const MATTER = "5eed0000-0000-4000-8000-00000000a771";
const LOADED: Loaded = {
  dueCents: 1_421_510,
  overdueCents: 1_065_510,
  overdueCount: 2,
  unbilledCents: 120_000,
  creditCents: 5_000,
  invoices: [
    { id: "i2", number: null, status: "draft", daysPastDue: 0, totalCents: 192_500, on: "2026-12-27", matterName: "Bellhaven contract dispute" },
    { id: "i1", number: "ML-2026-0145", status: "past_due", daysPastDue: 9, totalCents: 315_000, on: "2026-11-17", matterName: "Bellhaven contract dispute" },
  ],
  invoiceCount: 7,
  budget: null,
  retainers: null,
  canAskRetainer: false,
};

let RecordBilling: typeof import("./record-billing").RecordBilling;
let root: Root;
let host: HTMLElement;
const fetched = vi.fn();
const answer = (body: unknown, ok = true) => fetched.mockResolvedValue({ ok, status: ok ? 200 : 500, json: async () => body });
const show = async (kind: "client" | "matter", id: string, record: object = {}) => {
  await act(async () => root.render(<TooltipProvider><RecordBilling kind={kind} id={id} record={record} /></TooltipProvider>));
};
const hrefs = () => [...host.querySelectorAll("a")].map((a) => a.getAttribute("href"));

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(async () => {
  vi.resetModules();
  ({ RecordBilling } = await import("./record-billing"));
  vi.stubGlobal("fetch", fetched);
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  fetched.mockReset();
  vi.unstubAllGlobals();
});

describe("the Billing section", () => {
  it("says what a client owes, and links to each invoice and to all of theirs", async () => {
    answer(LOADED);
    await show("client", CLIENT);
    expect(fetched).toHaveBeenCalledWith(`/api/billing/records/client/${CLIENT}`);
    const figures = [...host.querySelectorAll("dt")].map((dt) => [dt.textContent, dt.nextElementSibling!.textContent]);
    expect(figures).toEqual([["Amount due", "$14,215.10"], ["Overdue, 2 invoices", "$10,655.10"], ["Not billed yet", "$1,200.00"], ["Client's credit", "$50.00"]]);
    expect(host.textContent).toContain("Draft invoice$1,925.00Started Dec 27, 2026 · Bellhaven contract dispute");
    expect(host.textContent).toContain("ML-2026-0145Past due$3,150.00Issued Nov 17, 2026");
    expect(hrefs()).toEqual(["/invoices/i2", "/invoices/i1", `/invoices?client=${CLIENT}`]);
  });

  it("on a matter leaves out its name, and what is nothing", async () => {
    answer({ ...LOADED, overdueCents: 0, overdueCount: 0, unbilledCents: null, creditCents: 0 });
    await show("matter", MATTER);
    expect([...host.querySelectorAll("dt")].map((dt) => dt.textContent)).toEqual(["Amount due"]);
    expect(host.textContent).not.toContain("Bellhaven contract dispute");
    expect(hrefs().at(-1)).toBe(`/invoices?matter=${MATTER}`);
  });

  it("reads again when the page sent the record again, and keeps the amounts until then", async () => {
    const unbilled = () => host.querySelector("dt:nth-of-type(3)")!.nextElementSibling!.textContent;
    const sent = {};
    answer(LOADED);
    await show("matter", MATTER, sent);
    await show("matter", MATTER, sent);
    expect(fetched).toHaveBeenCalledTimes(1);
    let done!: (v: unknown) => void;
    fetched.mockReturnValue(new Promise((r) => (done = r)));
    await show("matter", MATTER, {});
    expect(fetched).toHaveBeenCalledTimes(2);
    expect(unbilled()).toBe("$1,200.00");
    await act(async () => done({ ok: true, json: async () => ({ ...LOADED, unbilledCents: 0 }) }));
    expect(unbilled()).toBe("$0.00");
  });

  it("isn't there for someone who doesn't see billing, while it loads or after", async () => {
    let done!: (v: unknown) => void;
    fetched.mockReturnValue(new Promise((r) => (done = r)));
    await show("client", CLIENT);
    expect(host.textContent).toBe("");
    await act(async () => done({ ok: true, json: async () => null }));
    expect(host.textContent).toBe("");
    // Once a record had it, the next one keeps its place while it loads.
    answer(LOADED);
    await show("client", MATTER);
    fetched.mockReturnValue(new Promise(() => {}));
    await show("matter", MATTER);
    expect(host.textContent).toBe("Billing");
  });

  it("says when it couldn't be read, and when there is nothing yet", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    answer(null, false);
    await show("client", CLIENT);
    expect(host.textContent).toContain("Could not load billing.");
    answer({ ...LOADED, dueCents: 0, overdueCents: 0, overdueCount: 0, unbilledCents: 0, creditCents: 0, invoices: [], invoiceCount: 0 });
    await show("matter", MATTER);
    expect(host.textContent).toContain("No invoices yet.");
    expect(hrefs()).toEqual([]);
  });
});
