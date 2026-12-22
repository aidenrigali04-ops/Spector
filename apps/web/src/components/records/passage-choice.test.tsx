// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const choosePassage = vi.fn();
const refresh = vi.fn();
vi.mock("@/app/(paper)/(app)/matters/[id]/records/actions", () => ({ choosePassage: (...a: unknown[]) => choosePassage(...a) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

const { PassageChoice } = await import("./passage-choice");

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
  vi.clearAllMocks();
});

const PLACES = [
  { start: 10, end: 30, before: "Section 4. ", quote: "The tenant pays rent.", after: " Signed…" },
  { start: 80, end: 101, before: "…Renewal term. ", quote: "The tenant pays rent.", after: "" },
];

function show(picked: { start: number; end: number; byName: string; at: string } | null) {
  const el = document.body.appendChild(document.createElement("div"));
  root = createRoot(el);
  act(() => root!.render(<PassageChoice pageId="p1" revision={2} places={PLACES} picked={picked} timeZone="America/New_York" />));
  return el;
}
const buttons = (el: HTMLElement) => [...el.querySelectorAll("button")];

describe("choosing which place a quote means", () => {
  it("asks, with each place in its own words, and says the answer stays Needs review until someone chooses", () => {
    const el = show(null);
    expect(el.textContent).toContain("These words appear 2 times on this page");
    expect(el.textContent).toContain("stays Needs review");
    expect(el.textContent).toContain("…Renewal term. The tenant pays rent.");
    expect(buttons(el)).toHaveLength(2);
  });

  it("saves the chosen place for the reading on screen, then refreshes", async () => {
    choosePassage.mockResolvedValue({ ok: true });
    const el = show(null);
    await act(async () => buttons(el)[1]!.click());
    expect(choosePassage).toHaveBeenCalledWith({ pageId: "p1", revision: 2, quote: "The tenant pays rent.", start: 80, end: 101 });
    expect(el.querySelector("[role=status]")!.textContent).toBe("Saved: the quote means place 2.");
    expect(refresh).toHaveBeenCalled();
  });

  it("shows a refusal and doesn't refresh", async () => {
    choosePassage.mockResolvedValue({ ok: false, message: "This page's text was corrected after you opened it." });
    const el = show(null);
    await act(async () => buttons(el)[0]!.click());
    expect(el.querySelector("[role=status]")!.textContent).toContain("corrected after you opened it");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("names who chose and when, and still lets another place be chosen", () => {
    const el = show({ start: 80, end: 101, byName: "Dana Okafor", at: "2026-12-21T15:00:00.000Z" });
    expect(el.textContent).toContain("Dana Okafor chose the place the quote means on Dec 21, 2026");
    expect(el.textContent).toContain("Chosen");
    expect(buttons(el)).toHaveLength(1);
  });
});
