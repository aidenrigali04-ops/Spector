// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/** Words looked for inside one record, in the page viewer. */

const push = vi.fn();
const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh }), usePathname: () => "/" }));

const { FindBar, FindProvider, FoundPages, PageText, UnshownText, ViewerLink, foundOn } = await import("./find-in-record");

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
const HERE = "/matters/m1/records/r1";
const TEXT: Record<number, string> = { 4: "Noted a lumbar strain.\nLumbar spine tender.", 9: "Follow up: lumbar pain is better.", 5: "Knee exam normal." };
const places = (page: number, word: RegExp) => [...(TEXT[page] ?? "").matchAll(word)].map((m) => ({ start: m.index, end: m.index + m[0].length }));

let root: Root | undefined;
let host: HTMLElement;
let asked: { record: string; q: string; page: number }[];
let answer: (body: { q: string; page: number }) => Response | Promise<Response>;
beforeEach(() => {
  asked = [];
  answer = ({ page }) => Response.json({ pages: [4, 9, 12], spans: places(page, /lumbar/gi), unshown: [] });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      asked.push(body);
      return answer(body);
    }),
  );
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  push.mockReset();
  refresh.mockReset();
});

const wait = (ms: number) => act(async () => await new Promise((r) => setTimeout(r, ms)));
async function open(page: number, over: { revision?: number; passages?: { start: number; end: number; n: number }[]; unreadable?: number; unshown?: string } = {}) {
  await act(async () =>
    root!.render(
      <FindProvider record="r1" page={page} revision={over.revision ?? 1}>
        <FindBar matterId="m1" record="r1" page={page} unreadable={over.unreadable ?? 0} />
        <FoundPages matterId="m1" record="r1" page={page} />
        <ViewerLink href={`${HERE}?p=1`} end="#passage">
          Page 1
        </ViewerLink>
        <PageText text={TEXT[page]!} passages={over.passages ?? []} lead={over.passages?.length ? 0 : null} />
        {over.unshown ? <UnshownText text={over.unshown} /> : null}
      </FindProvider>,
    ),
  );
  await wait(0);
}
const box = () => document.querySelector<HTMLInputElement>("input[type=search]")!;
const marks = () => [...host.querySelectorAll("mark[data-found]")].map((m) => m.textContent);
const link = (name: string) => [...host.querySelectorAll("a")].find((a) => a.textContent === name)?.getAttribute("href");
async function type(text: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(box(), text);
    box().dispatchEvent(new Event("input", { bubbles: true }));
  });
  await wait(280);
}

describe("a page opened from a search", () => {
  it("marks the words, lists every page with them, and goes from one to the next", async () => {
    window.history.replaceState(null, "", `${HERE}?p=4#find=lumbar`);
    await open(4);
    expect(asked).toEqual([{ record: "r1", q: "lumbar", page: 4 }]);
    expect(box().value).toBe("lumbar");
    expect(marks()).toEqual(["lumbar", "Lumbar"]);
    expect(host.querySelector("pre")!.textContent).toBe(TEXT[4]);
    expect(host.querySelector('[role="status"]')!.textContent).toBe("On 3 pages, this one included");
    expect(link("Next match")).toBe(`${HERE}?p=9#find=lumbar`);
    expect(link("Previous match")).toBe(`${HERE}?p=12#find=lumbar`);
    expect(["Page 4", "Page 9", "Page 12"].map(link)).toEqual([`${HERE}?p=4#find=lumbar`, `${HERE}?p=9#find=lumbar`, `${HERE}?p=12#find=lumbar`]);
    // Every link in the viewer takes the words along.
    expect(link("Page 1")).toBe(`${HERE}?p=1#find=lumbar`);
  });

  it("never marks the next page with the last page's places", async () => {
    window.history.replaceState(null, "", `${HERE}?p=4#find=lumbar`);
    await open(4);
    let arrive!: (answered: Response) => void;
    answer = () => new Promise((done) => (arrive = done));
    window.history.replaceState(null, "", `${HERE}?p=9#find=lumbar`);
    await open(9);
    // The pages are known already; where the words are on this one isn't yet.
    expect(marks()).toEqual([]);
    expect(host.querySelector('[role="status"]')!.textContent).toBe("On 3 pages, this one included");
    await act(async () => arrive(Response.json({ pages: [4, 9, 12], spans: places(9, /lumbar/g), unshown: [] })));
    expect(marks()).toEqual(["lumbar"]);
  });

  it("looks again when the page's text has been corrected", async () => {
    window.history.replaceState(null, "", `${HERE}?p=4#find=lumbar`);
    await open(4);
    answer = () => Response.json({ pages: [9], spans: [], unshown: [] });
    await open(4, { revision: 2 });
    expect(asked).toHaveLength(2);
    expect(marks()).toEqual([]);
    expect(host.querySelector('[role="status"]')!.textContent).toBe("Only on page 9");
  });

  it("draws the marks only on the text they were found in, and fetches a page that was corrected since it was opened", async () => {
    TEXT[7] = "Noted a lumbar strain.";
    // A colleague has put a word before it, so the place is the new text's.
    answer = () => Response.json({ pages: [7], revision: 2, spans: [{ start: 12, end: 18 }], unshown: [] });
    window.history.replaceState(null, "", `${HERE}?p=7#find=lumbar`);
    await open(7);
    expect(marks()).toEqual([]);
    expect(host.querySelector('[role="status"]')!.textContent).toBe("Only on this page");
    expect(refresh).toHaveBeenCalledTimes(1);
    TEXT[7] = "Noted a new lumbar strain.";
    await open(7, { revision: 2 });
    expect(marks()).toEqual(["lumbar"]);
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});

describe("what the file holds beside the page", () => {
  it("is in a box of its own, with the words marked there and not on the page", async () => {
    answer = () => Response.json({ pages: [5], spans: [], unshown: [{ start: 13, end: 19 }] });
    window.history.replaceState(null, "", `${HERE}?p=5#find=lumbar`);
    await open(5, { unshown: "Deleted: the lumbar exam." });
    expect(host.querySelector('[data-testid="page-text"]')!.textContent).toBe(TEXT[5]);
    const beside = host.querySelector('[data-testid="unshown-text"]')!;
    expect(beside.textContent).toBe("Deleted: the lumbar exam.");
    expect([...beside.querySelectorAll("mark")].map((m) => m.textContent)).toEqual(["lumbar"]);
    expect(marks()).toEqual(["lumbar"]);
    expect(host.querySelector("section")!.textContent).toContain("Changes, comments and hidden text");
  });
});

describe("the box in the viewer", () => {
  it("finds what's typed, and Enter goes to the next page with it", async () => {
    window.history.replaceState(null, "", `${HERE}?p=5&s=0-4&r=1#passage`);
    await open(5, { passages: [{ start: 0, end: 4, n: 0 }] });
    expect(asked).toEqual([]);
    expect(link("Page 1")).toBe(`${HERE}?p=1#passage`);
    await type("lumbar");
    expect(window.location.pathname + window.location.search).toBe(`${HERE}?p=5&s=0-4&r=1`);
    expect(window.location.hash).toBe("#find=lumbar");
    expect(host.querySelector('[role="status"]')!.textContent).toBe("On 3 pages, not this one");
    act(() => void box().closest("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    expect(push).toHaveBeenCalledWith(`${HERE}?p=9#find=lumbar`);
    // The cited passage is still marked.
    expect(host.querySelector("#passage")!.textContent).toBe("Knee");
  });

  it("marks words inside a cited passage and over its edge, and loses none of the text", async () => {
    window.history.replaceState(null, "", `${HERE}?p=4#find=lumbar`);
    // The passage starts in the middle of a word that was found.
    await open(4, { passages: [{ start: 11, end: 22, n: 1 }] });
    expect(host.querySelector("pre")!.textContent).toBe(TEXT[4]!.slice(0, 11) + "1" + TEXT[4]!.slice(11));
    expect(marks()).toEqual(["lum", "bar", "Lumbar"]);
    expect([...host.querySelectorAll("#passage mark")].map((m) => m.textContent)).toEqual(["bar"]);
  });

  it("says when it can't answer, and asks again", async () => {
    answer = () => Response.json({ error: "not_found" }, { status: 404 });
    window.history.replaceState(null, "", `${HERE}?p=4#find=lumbar`);
    await open(4);
    expect(host.querySelector('[role="status"]')!.textContent).toBe("This record was removed, or you no longer have access to it.");
    answer = () => Response.json({ pages: [4], spans: places(4, /lumbar/gi), unshown: [] });
    await act(async () => [...host.querySelectorAll("button")].find((b) => b.textContent === "Try again")!.click());
    await wait(0);
    expect(host.querySelector('[role="status"]')!.textContent).toBe("Only on this page");
    expect(link("Next match")).toBeUndefined();
  });
});

describe("a page's text", () => {
  it("shows the hyphen that a line's end hid in a number, and marks the same words as before", async () => {
    TEXT[7] = "Claim CLM\u00ad00123 was reopened by the de\u00adfendant.";
    await open(7, { passages: [{ start: 6, end: 15, n: 0 }] });
    expect(host.textContent).toContain("Claim CLM-00123 was reopened by the de\u00adfendant.");
    expect(host.querySelector("#passage")!.textContent).toBe("CLM-00123");
  });
});

describe("what the box says", () => {
  it("doesn't call a record searched when some of it couldn't be read", () => {
    expect(foundOn([], 1, 0)).toBe("Not in this record.");
    expect(foundOn([], 1, 2)).toBe("Not found, but 2 pages couldn't be read.");
    expect(foundOn([3], 3, 0)).toBe("Only on this page");
    expect(foundOn([3], 1, 0)).toBe("Only on page 3");
    expect(foundOn([3, 4], 1, 0)).toBe("On 2 pages, not this one");
    // Said with every answer: the words can be on those pages too.
    expect(foundOn([3], 3, 1)).toBe("Only on this page. 1 page couldn't be read.");
    expect(foundOn([3], 1, 2)).toBe("Only on page 3. 2 pages couldn't be read.");
    expect(foundOn([3, 4, 5], 4, 12)).toBe("On 3 pages, this one included. 12 pages couldn't be read.");
  });
});
