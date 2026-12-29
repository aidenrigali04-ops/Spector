// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/** A page's image, with the passage marked on it where its words stand. */

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), usePathname: () => "/" }));
const { FindProvider } = await import("./find-in-record");
const { PageImage } = await import("./page-image");

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
const WORDS = [
  [0, 4, 1000, 1000, 1400, 1100],
  [5, 10, 1500, 1000, 2000, 1100],
  [11, 15, 1000, 1200, 1400, 1300],
];
let root: Root;
let host: HTMLElement;
let answer: () => Response | Promise<Response>;
const asked = vi.fn();
beforeEach(() => {
  answer = () => Response.json({ words: WORDS, unplaced: [], printedPage: "SMITH 000123" });
  vi.stubGlobal("fetch", async (url: string) => {
    asked(url);
    return answer();
  });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  asked.mockReset();
});

const show = (over: Partial<React.ComponentProps<typeof PageImage>> = {}) =>
  act(async () =>
    root.render(
      <FindProvider record="r1" page={4} revision={2}>
        <PageImage record="r1" pageNo={4} revision={2} ownText src="/p4.png" passages={[{ start: 5, end: 15, n: 0 }]} lead={0} alone={false} {...over} />
      </FindProvider>,
    ),
  );
const marks = () => [...host.querySelectorAll<HTMLElement>("[data-testid=passage-on-image]")];

describe("a page's image", () => {
  it("has the passage marked line by line, and gives the number printed on the page", async () => {
    await show();
    expect(asked).toHaveBeenCalledWith("/api/crm/records/r1/places?page=4&r=2");
    expect(marks().map((m) => [m.style.left, m.style.top, m.style.width, m.style.height])).toEqual([
      ["15%", "10%", "5%", "1%"],
      ["10%", "12%", "4%", "1%"],
    ]);
    expect(host.textContent).toContain("The number printed on it is SMITH 000123.");
    expect(host.textContent).toContain("The passage is marked on it.");
  });

  it("numbers the places of words that stand there more than once", async () => {
    await show({ passages: [{ start: 0, end: 4, n: 1 }, { start: 11, end: 15, n: 2 }] });
    expect(marks().map((m) => m.textContent)).toEqual(["1", "2"]);
  });

  it("says why nothing is marked on a page a person typed in", async () => {
    await show({ ownText: false, typed: true });
    expect(asked).not.toHaveBeenCalled();
    expect(marks()).toEqual([]);
    expect(host.textContent).toContain("A person typed in its text, so the passage is marked only in the text.");
  });

  it("says when only part of the passage could be marked, and not for a word outside it", async () => {
    answer = () => Response.json({ words: WORDS, unplaced: [[16, 22]], printedPage: null });
    await show();
    expect(host.textContent).toContain("The passage is marked on it.");
    await show({ revision: 3, passages: [{ start: 5, end: 22, n: 0 }] });
    expect(marks()).toHaveLength(2);
    expect(host.textContent).toContain("Part of the passage is marked on it. All of it is marked in the text.");
    await show({ revision: 4, passages: [{ start: 16, end: 22, n: 0 }] });
    expect(host.textContent).toContain("The passage couldn't be marked on it. It's marked in the text.");
  });

  it("says why a scan or a corrected page has no mark, and asks nothing about a scan", async () => {
    await show({ ownText: false });
    expect(host.textContent).toContain("Its text was read from the image, so the passage is marked only in the text.");
    expect(asked).not.toHaveBeenCalled();
    answer = () => Response.json({ words: null, unplaced: [], printedPage: null });
    await show();
    expect(host.textContent).toContain("The page's text was corrected, so the passage is marked only in the text.");
    expect(marks()).toEqual([]);
  });

  it("is shown all the same when the places can't be had", async () => {
    answer = () => new Response(null, { status: 503 });
    await show();
    expect(host.querySelector("img")!.getAttribute("src")).toBe("/p4.png");
    expect(host.textContent).toContain("The passage couldn't be marked on it. It's marked in the text.");
    answer = () => Promise.reject(new TypeError("offline"));
    await show({ revision: 3 });
    expect(host.textContent).toContain("couldn't be marked on it");
  });

  it("says nothing of a passage when there's none, or of a number that's the page's place in the file", async () => {
    answer = () => Response.json({ words: WORDS, unplaced: [], printedPage: "4" });
    await show({ passages: [], lead: null });
    expect(host.querySelector("figcaption")!.textContent).toBe("The page as it is in the record.");
  });
});
