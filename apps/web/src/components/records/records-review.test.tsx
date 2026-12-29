// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { ReviewView } from "@/app/(paper)/(app)/matters/[id]/records/review-actions";

const latestMatterReview = vi.fn();
const startMatterReview = vi.fn();
const continueMatterReview = vi.fn();
const retryMatterReview = vi.fn();
vi.mock("@/app/(paper)/(app)/matters/[id]/records/review-actions", () => ({
  latestMatterReview: (...a: unknown[]) => latestMatterReview(...a),
  startMatterReview: (...a: unknown[]) => startMatterReview(...a),
  continueMatterReview: (...a: unknown[]) => continueMatterReview(...a),
  retryMatterReview: (...a: unknown[]) => retryMatterReview(...a),
}));

const { RecordsReview, outcomeNote } = await import("./records-review");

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

const MATTER = "5eed0000-0000-4000-8000-00000000a001";
type Page = ReviewView["pages"][number];
const page = (n: number, over: Partial<Page> = {}): Page => ({
  pageId: `p${n}`,
  fileId: "f1",
  fileName: "Chart.pdf",
  typed: false,
  pageNo: n,
  seq: n,
  pageKey: `f1:${n}`,
  outcome: "pending",
  excludedReason: null,
  canonicalPageId: null,
  canonical: null,
  matched: null,
  failure: null,
  ...over,
});
/** A review of eight pages with the first `done` analyzed. */
function view(done: number, over: Partial<ReviewView["review"]> = {}): ReviewView {
  const pages = Array.from({ length: 8 }, (_, i) => page(i + 1, i < done ? { outcome: "analyzed" } : {}));
  return {
    review: {
      id: "rv1",
      matterId: MATTER,
      question: null,
      status: done === 8 ? "finished" : "running",
      pagesTotal: 8,
      counts: { analyzed: done, excluded: 0, pending: 8 - done, failed: 0 },
      recordsNotReady: 0,
      newRecords: 0,
      changedPages: 0,
      removedRecords: 0,
      createdAt: "2026-12-21T15:00:00.000Z",
      finishedAt: done === 8 ? "2026-12-21T15:01:00.000Z" : null,
      ...over,
    } as ReviewView["review"],
    pages,
  };
}

async function mount(readOnly = false) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(<RecordsReview matterId={MATTER} readOnly={readOnly} timeZone="America/New_York" />);
    await new Promise((r) => setTimeout(r, 0));
  });
}
const button = (t: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === t);
const click = (t: string) =>
  act(async () => {
    button(t)!.click();
    await new Promise((r) => setTimeout(r, 0));
  });
const status = () => document.querySelector('[data-testid="review-status"]')!.textContent;
const count = (k: string) => document.querySelector(`[data-testid="review-count-${k}"]`)!.textContent;

describe("Review all records", () => {
  it("reads every page in batches and says each one is accounted for", async () => {
    latestMatterReview.mockResolvedValue(null);
    startMatterReview.mockResolvedValue({ ok: true, view: view(0) });
    continueMatterReview.mockResolvedValueOnce({ ok: true, view: view(6) }).mockResolvedValueOnce({ ok: true, view: view(8) });
    await mount();
    await click("Review all records");
    expect(continueMatterReview).toHaveBeenCalledTimes(2);
    expect(status()).toMatch(/^Every page accounted for: 8 pages read, 0 pages excluded\. Finished /);
    expect([count("analyzed"), count("pending"), count("failed")]).toEqual(["8", "0", "0"]);
    // Each page links to itself, page 7 included.
    const links = [...document.querySelectorAll<HTMLAnchorElement>('[data-testid="review-page"] a')].map((a) => a.getAttribute("href"));
    expect(links).toHaveLength(8);
    expect(links[6]).toBe(`/matters/${MATTER}/records/f1?p=7`);
  });

  it("a review stopped after page 6 says so and resumes from there", async () => {
    latestMatterReview.mockResolvedValue(view(6));
    continueMatterReview.mockResolvedValue({ ok: true, view: view(8) });
    await mount();
    expect(status()).toBe("6 of 8 pages accounted for. Stopped; resume to finish.");
    await click("Resume");
    expect(continueMatterReview).toHaveBeenCalledExactlyOnceWith("rv1");
    expect(count("pending")).toBe("0");
  });

  it("a record added since makes the review stale, and Refresh starts from it", async () => {
    latestMatterReview.mockResolvedValue(view(8, { newRecords: 1 }));
    startMatterReview.mockResolvedValue({ ok: true, view: view(8) });
    await mount();
    expect(document.body.textContent).toContain("A record was added since this review.");
    await click("Refresh");
    expect(startMatterReview).toHaveBeenCalledExactlyOnceWith(MATTER, "rv1");
  });

  it("a page typed in or corrected since makes it stale too, and Refresh starts from it", async () => {
    latestMatterReview.mockResolvedValue(view(8, { changedPages: 2 }));
    startMatterReview.mockResolvedValue({ ok: true, view: view(8) });
    await mount();
    expect(document.body.textContent).toContain("The text of 2 pages has changed since this review.");
    expect(document.body.textContent).toContain("Refresh to read them as they are now; what was already read is kept.");
    await click("Refresh");
    expect(startMatterReview).toHaveBeenCalledExactlyOnceWith(MATTER, "rv1");
    expect(document.body.textContent).not.toContain("since this review");
  });

  it("a failed page offers another try, a refusal is said in place, and a reader gets no buttons", async () => {
    latestMatterReview.mockResolvedValue(view(7, { status: "running", counts: { analyzed: 7, excluded: 0, pending: 0, failed: 1 } }));
    retryMatterReview.mockResolvedValue({ ok: false, message: "This matter was deleted, or you no longer have access to it." });
    await mount();
    await click("Try failed pages again");
    expect(status()).toBe("This matter was deleted, or you no longer have access to it.");
    act(() => root!.unmount());
    root = undefined;
    document.body.innerHTML = "";
    await mount(true);
    expect(document.querySelectorAll("section > div button")).toHaveLength(0);
  });

  it("a record removed mid-review offers Refresh, not another try at pages that can't be read", async () => {
    latestMatterReview.mockResolvedValue(view(7, { status: "running", removedRecords: 1, counts: { analyzed: 7, excluded: 0, pending: 0, failed: 1 } }));
    startMatterReview.mockResolvedValue({ ok: true, view: view(8) });
    await mount();
    expect(button("Try failed pages again")).toBeUndefined();
    await click("Refresh");
    expect(startMatterReview).toHaveBeenCalledExactlyOnceWith(MATTER, "rv1");
  });

  it("a double click starts one review", async () => {
    latestMatterReview.mockResolvedValue(null);
    let answer!: (v: unknown) => void;
    startMatterReview.mockReturnValue(new Promise((r) => (answer = r)));
    await mount();
    const start = button("Review all records")!;
    await act(async () => {
      start.click();
      start.click();
      await new Promise((r) => setTimeout(r, 0));
    });
    await act(async () => {
      answer({ ok: true, view: view(8) });
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(startMatterReview).toHaveBeenCalledOnce();
  });

  it("says why a page was excluded or failed", () => {
    expect(outcomeNote(page(2, { outcome: "excluded", excludedReason: "blank" }))).toBe("Blank page");
    expect(outcomeNote(page(3, { outcome: "excluded", excludedReason: "duplicate", canonical: { fileName: "Chart.pdf", pageNo: 1 } }))).toBe("Repeats Chart.pdf, page 1");
    expect(outcomeNote(page(4, { outcome: "failed", failure: "The record was removed." }))).toBe("The record was removed.");
  });
});
