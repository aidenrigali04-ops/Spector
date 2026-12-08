// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { FACT_FAILED_COPY } from "@/lib/fact-sheet-copy";

const approveFactAction = vi.fn();
vi.mock("@/app/(paper)/(app)/matters/[id]/actions", () => ({
  approveFactAction: (...a: unknown[]) => approveFactAction(...a),
}));

const { FactProposals } = await import("./fact-proposals");

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
  approveFactAction.mockReset();
});

const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const button = (t: string, within: ParentNode = document) =>
  [...within.querySelectorAll("button")].find((b) => b.textContent?.trim() === t);
const LEASE = {
  kind: "key_date" as const,
  label: "Lease ends",
  value: "31 March 2027",
  quote: "The lease ends on 31 March 2027.",
};
const COURT = {
  kind: "court" as const,
  label: "Court",
  value: "S.D.N.Y.",
  quote: "the Southern District of New York",
};

function mount(proposals = [LEASE, COURT]) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(<FactProposals matterId="m-1" proposals={proposals} />));
}

describe("fact proposals under a matter chat's answer", () => {
  it("asks, lists each as label: value, and stores nothing until Add", () => {
    mount();
    expect(document.body.textContent).toContain("Add to the fact sheet?");
    const items = [...document.querySelectorAll("li")];
    expect(items.map((li) => li.querySelector("p")!.textContent)).toEqual([
      "Lease ends: 31 March 2027",
      "Court: S.D.N.Y.",
    ]);
    expect(button("Add", items[0]!)).toBeDefined();
    expect(button("Dismiss", items[0]!)).toBeDefined();
    expect(approveFactAction).not.toHaveBeenCalled();
  });

  it("Add approves that one proposal once, then says it was added", async () => {
    approveFactAction.mockResolvedValue({ ok: true });
    mount();
    const first = document.querySelector("li")!;
    act(() => button("Add", first)!.click());
    act(() => button("Add", first)?.click());
    await flush();
    expect(approveFactAction).toHaveBeenCalledExactlyOnceWith("m-1", LEASE);
    expect(document.querySelector("li")!.textContent).toContain("Added to the fact sheet");
    expect(button("Add", document.querySelector("li")!)).toBeUndefined();
    expect(document.querySelector('[role="status"]')!.textContent).toBe("Added to the fact sheet");
  });

  it("Dismiss drops a proposal without a call; dismissing all hides the question", () => {
    mount();
    act(() => button("Dismiss", document.querySelector("li")!)!.click());
    expect(document.querySelectorAll("li")).toHaveLength(1);
    act(() => button("Dismiss", document.querySelector("li")!)!.click());
    expect(document.body.textContent).not.toContain("Add to the fact sheet?");
    expect(approveFactAction).not.toHaveBeenCalled();
  });

  it("a refused add keeps the proposal, with the reason", async () => {
    approveFactAction.mockResolvedValue({ ok: false, error: FACT_FAILED_COPY });
    mount([LEASE]);
    act(() => button("Add")!.click());
    await flush();
    expect(document.querySelector('[role="alert"]')!.textContent).toBe(FACT_FAILED_COPY);
    expect(button("Add")).toBeDefined();
  });
});
