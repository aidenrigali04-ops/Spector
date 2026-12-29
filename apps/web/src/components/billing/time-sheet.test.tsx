// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { WorkItem } from "@/lib/billing-time";

/* A time entry's task and activity codes on screen (M5, Slice 5d). The action is stood in for; server/billing/task-codes.test.ts runs it. */
const { notify, saveTimeEntry } = vi.hoisted(() => ({ notify: vi.fn(), saveTimeEntry: vi.fn() }));
vi.mock("../shell/shell-context", () => ({ useShell: () => ({ notify }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/invoices/time" }));
vi.mock("@/app/(paper)/(app)/invoices/time/actions", () => ({ saveTimeEntry, deleteTimeEntry: vi.fn(), timerAction: vi.fn() }));
vi.mock("@/app/(paper)/(app)/invoices/export-actions", () => ({ exportBilling: vi.fn(), exportLedes: vi.fn() }));
const { TimeSheet } = await import("./time-sheet");

const days = ["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27"];
const matters = [
  { id: "m1", number: "2026-0001", name: "Contract dispute", clientName: "Bellhaven" },
  { id: "m2", number: "2026-0002", name: "Office lease", clientName: "Halden" },
];
const entry = (more: Partial<WorkItem> = {}): WorkItem => ({
  kind: "time",
  id: "e1",
  matterId: "m2",
  matterNumber: "2026-0002",
  matterName: "Office lease",
  clientName: "Halden",
  personId: "u1",
  personName: "Sam Reyes",
  day: "2026-12-22",
  minutes: 60,
  quantity: null,
  rateCents: 40_000,
  amountCents: 40_000,
  description: "Read the lease",
  billable: "billable",
  expenseType: null,
  hasReceipt: false,
  taskCode: null,
  activityCode: null,
  state: "unbilled",
  invoiceId: null,
  invoiceNumber: null,
  version: 3,
  ...more,
});

let root: Root;
let host: HTMLElement;
const show = (items: WorkItem[]) =>
  act(async () =>
    root.render(
      <TooltipProvider>
        <TimeSheet days={days} today={days[1]!} prevWeek="2026-12-14" nextWeek="2026-12-28" items={items} matters={matters} timekeepers={[]} viewer={{ id: "u1", name: "Sam Reyes" }} seesBilling={false} administers={false} everyone={false} codeMatters={["m1"]} />
      </TooltipProvider>,
    ),
  );
const sheet = () => document.querySelector('[role="dialog"]')!;
const button = (text: string, within: ParentNode = document) => [...within.querySelectorAll("button")].find((b) => b.textContent!.includes(text));
const select = (label: string) => {
  const found = [...sheet().querySelectorAll("label")].find((l) => l.textContent!.startsWith(label));
  return found ? (document.getElementById(found.htmlFor) as HTMLSelectElement) : null;
};
const choose = (label: string, value: string) =>
  act(async () => {
    const el = select(label)!;
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
const click = (el: HTMLElement) => act(async () => el.click());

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
  saveTimeEntry.mockResolvedValue({ ok: true, id: "e1", version: 4 });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe("a time entry's codes", () => {
  it("are asked for on a matter that takes them, and a button away on any other", async () => {
    await show([entry()]);
    await click(button("Read the lease")!);
    expect(select("Task code")).toBeNull();
    await click(button("Add task code", sheet())!);
    expect(select("Task code")!.value).toBe("");
    expect(select("Task code")!.querySelector("option")!.textContent).toBe("None");
    expect([...select("Task code")!.querySelectorAll("optgroup")].map((g) => g.label)).toEqual(["Litigation", "Counseling", "Project", "Bankruptcy"]);
    await choose("Task code", "C300");
    await click(button("Save", sheet())!);
    // The activity wasn't touched, so nothing is said about it.
    expect(saveTimeEntry).toHaveBeenCalledWith("e1", 3, expect.objectContaining({ taskCode: "C300" }));
    expect(saveTimeEntry.mock.calls[0]![2]).not.toHaveProperty("activityCode");
  });

  it("show where they already are, and None clears one", async () => {
    await show([entry({ taskCode: "L330", activityCode: "A104" })]);
    expect(button("Read the lease")!.textContent).toContain("L330 · A104");
    await show([entry({ taskCode: "L330" })]);
    await click(button("Read the lease")!);
    expect(select("Task code")!.selectedOptions[0]!.textContent).toBe("L330 Depositions");
    await choose("Task code", "");
    // Still there to change back: the fields don't go away while the sheet is open.
    expect(select("Task code")).not.toBeNull();
    await click(button("Save", sheet())!);
    expect(saveTimeEntry).toHaveBeenCalledWith("e1", 3, expect.objectContaining({ taskCode: null }));
  });

  it("one the lists don't have stays a choice, and isn't sent back", async () => {
    await show([entry({ matterId: "m1", taskCode: "L100" })]);
    await click(button("Read the lease")!);
    expect(select("Task code")!.value).toBe("L100");
    await click(button("Save", sheet())!);
    expect(saveTimeEntry.mock.calls[0]![2]).not.toHaveProperty("taskCode");
  });
});
