// @vitest-environment jsdom
import type { FoundRecord, RecordSearch as Answer } from "@spector/db";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/** Records searched by what their pages say: the page for every matter, and a matter's Records tab. */

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), usePathname: () => "/matters/records" }));
vi.mock("../crm/record-frame", () => ({ RecordCrumbs: () => null }));
const listMatterRecords = vi.fn();
vi.mock("@/app/(paper)/(app)/matters/[id]/records/actions", () => ({
  listMatterRecords: (...a: unknown[]) => listMatterRecords(...a),
  fileMatterRecord: vi.fn(),
  removeMatterRecord: vi.fn(),
  restoreMatterRecord: vi.fn(),
  readMatterRecordAgain: vi.fn(),
  startMatterRecord: vi.fn(),
}));
vi.mock("./records-review", () => ({ RecordsReview: () => null }));

const { RecordSearch } = await import("./record-search");
const { notCovered } = await import("./record-results");
const { MatterRecords } = await import("./matter-records");

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
let root: Root | undefined;
let asked: { url: string; body: Record<string, unknown> }[];
let answer: (body: Record<string, unknown>) => Response | Promise<Response>;
beforeEach(() => {
  window.history.replaceState(null, "", "/matters/records");
  asked = [];
  answer = () => Response.json(found([record("a", "ER visit.pdf")]));
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      asked.push({ url, body });
      return answer(body);
    }),
  );
});
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const MATTER = { id: "5eed0000-0000-4000-8000-0000000a0001", number: "2026-0001", name: "Bellhaven contract dispute" };
const record = (id: string, name: string, over: Partial<FoundRecord> = {}): FoundRecord => ({
  id,
  name,
  status: "ready",
  byName: false,
  pages: 2,
  matter: MATTER,
  client: { id: "c1", name: "Bellhaven Holdings" },
  best: [
    { page: 4, quality: "ok", unshown: false, words: [{ text: "noted a ", found: false }, { text: "lumbar", found: true }, { text: " strain", found: false }] },
    { page: 9, quality: "low_confidence", unshown: false, words: [{ text: "Lumbar", found: true }] },
  ],
  ...over,
});
const found = (records: FoundRecord[], over: Partial<Answer> = {}): Answer => ({ total: records.length, pages: records.reduce((n, r) => n + r.pages, 0), unread: { pages: 0, waiting: 0, failed: 0 }, records, ...over });

const wait = (ms: number) => act(async () => await new Promise((r) => setTimeout(r, ms)));
async function show(el: React.ReactNode) {
  const host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root!.render(el));
  return host;
}
const box = () => document.querySelector<HTMLInputElement>("input[type=search]")!;
async function type(text: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(box(), text);
    box().dispatchEvent(new Event("input", { bubbles: true }));
  });
  await wait(280);
}
const hrefs = (host: Element) => [...host.querySelectorAll("a")].map((a) => a.getAttribute("href"));
const button = (name: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === name);

describe("searching every matter's records", () => {
  it("shows each record with its matter and the words on its pages, and opens it there with them", async () => {
    const host = await show(<RecordSearch />);
    expect(host.textContent).toContain("Every word has to be on the same page.");
    expect(host.textContent).toContain("Common words, like “the”, count only by themselves or in quotes.");
    expect(asked).toEqual([]);
    await type("lumbar");
    expect(asked).toEqual([{ url: "/api/crm/records/search", body: { q: "lumbar" } }]);
    expect(host.querySelector("h2")!.textContent).toBe("ER visit.pdf");
    expect(host.textContent).toContain("1 record, 2 pages");
    expect(host.textContent).toContain("2026-0001 Bellhaven contract dispute · Bellhaven Holdings");
    expect([...host.querySelectorAll("mark")].map((m) => m.textContent)).toEqual(["lumbar", "Lumbar"]);
    expect(host.textContent).toContain("Needs review");
    expect(hrefs(host)).toEqual([
      `/matters/${MATTER.id}/records/a?p=4#find=lumbar`,
      `/matters/${MATTER.id}`,
      `/matters/${MATTER.id}/records/a?p=4#find=lumbar`,
      `/matters/${MATTER.id}/records/a?p=9#find=lumbar`,
    ]);
  });

  it("keeps the words where a browser never sends them, and brings them back from there", async () => {
    await show(<RecordSearch />);
    await type('"lumbar strain"');
    expect(window.location.pathname + window.location.search).toBe("/matters/records");
    expect(window.location.hash).toBe("#find=%22lumbar%20strain%22");
    // Back from a record, the page is there again with its search.
    act(() => root!.unmount());
    document.body.innerHTML = "";
    asked = [];
    await show(<RecordSearch />);
    await wait(0);
    expect(box().value).toBe('"lumbar strain"');
    expect(asked.map((a) => a.body.q)).toEqual(['"lumbar strain"']);
  });

  it("says when nothing was found, and what it couldn't look through", async () => {
    answer = () => Response.json(found([], { unread: { pages: 2, waiting: 1, failed: 3 } }));
    const host = await show(<RecordSearch />);
    await type("lumbr");
    expect(host.querySelector("h2")!.textContent).toBe("Nothing found for “lumbr”");
    expect(host.textContent).toContain("2 pages couldn't be read, 1 record hasn't been read yet, and 3 records couldn't be read, so this doesn't cover them.");
    expect([notCovered({ pages: 0, waiting: 0, failed: 1 }), notCovered({ pages: 1, waiting: 2, failed: 0 }), notCovered({ pages: 0, waiting: 0, failed: 0 })]).toEqual([
      "1 record couldn't be read, so this doesn't cover it.",
      "1 page couldn't be read and 2 records haven't been read yet, so this doesn't cover them.",
      null,
    ]);
  });

  it("says when the words aren't on the page, but deleted, hidden or in a comment", async () => {
    answer = () => Response.json(found([record("a", "Lease draft.docx", { best: [{ page: 4, quality: "ok", unshown: true, words: [{ text: "Deleted: the ", found: false }, { text: "penthouse", found: true }] }] })]));
    const host = await show(<RecordSearch />);
    await type("penthouse");
    expect(host.querySelector("li li")!.textContent).toBe("Page 4Deleted, hidden or in a comment Deleted: the penthouse");
  });

  it("finds a record by its name alone, and opens it at no page", async () => {
    answer = () => Response.json(found([record("a", "Lumbar MRI.pdf", { byName: true, pages: 0, best: [], status: "processing" })]));
    const host = await show(<RecordSearch />);
    await type("lumbar mri");
    expect(host.textContent).toContain("1 record with this name");
    expect(host.textContent).toContain("Reading pages");
    expect(hrefs(host)[0]).toBe(`/matters/${MATTER.id}/records/a`);
  });

  it("reads the next records under these, each once", async () => {
    answer = (body) =>
      Response.json(body.skip ? found([record("b", "Billing.pdf"), record("c", "PT notes.pdf")], { total: 3, pages: 6 }) : found([record("a", "ER visit.pdf"), record("b", "Billing.pdf")], { total: 3, pages: 6 }));
    const host = await show(<RecordSearch />);
    await type("lumbar");
    await act(async () => button("Show more records")!.click());
    await wait(0);
    expect(asked[1]!.body).toEqual({ q: "lumbar", skip: 2 });
    expect([...host.querySelectorAll("h2")].map((h) => h.textContent)).toEqual(["ER visit.pdf", "Billing.pdf", "PT notes.pdf"]);
    expect(button("Show more records")).toBeUndefined();
  });

  it("says why there's no answer, and asks again", async () => {
    answer = () => Response.json({ error: "not_yet" }, { status: 503 });
    const host = await show(<RecordSearch />);
    await type("lumbar");
    expect(host.textContent).toContain("Searching records isn't ready yet. Try again in a few minutes.");
    answer = () => Response.json({ error: "too_long" }, { status: 504 });
    await act(async () => button("Try again")!.click());
    await wait(0);
    expect(host.textContent).toContain("That took too long. Try fewer words, or longer ones.");
    expect(host.textContent).not.toContain("connection");
    answer = () => Response.json({ error: "unavailable" }, { status: 500 });
    await act(async () => button("Try again")!.click());
    await wait(0);
    expect(host.querySelector('[role="alert"]')!.textContent).toContain("The search didn't finish.");
    answer = () => Response.json(found([record("a", "ER visit.pdf")]));
    await act(async () => button("Try again")!.click());
    await wait(0);
    expect(host.querySelector("h2")!.textContent).toBe("ER visit.pdf");
  });

  it("shows only the answer to the words in the box", async () => {
    const slow = new Map<string, (r: Response) => void>();
    answer = (body) => new Promise((done) => slow.set(String(body.q), done));
    const host = await show(<RecordSearch />);
    await type("lum");
    await type("lumbar");
    await act(async () => slow.get("lumbar")!(Response.json(found([record("a", "ER visit.pdf")]))));
    await act(async () => slow.get("lum")!(Response.json(found([record("z", "Column.pdf")]))));
    expect([...host.querySelectorAll("h2")].map((h) => h.textContent)).toEqual(["ER visit.pdf"]);
    // Emptied, nothing is left of it, and the next search doesn't begin with the last one's records.
    await act(async () => document.querySelector<HTMLButtonElement>('button[aria-label="Clear search"]')!.click());
    expect(host.querySelector("h2")).toBeNull();
    expect(window.location.hash).toBe("");
    await type("knee");
    expect(host.querySelector("h2")).toBeNull();
    expect(host.querySelector('[aria-busy="true"]')).not.toBeNull();
  });
});

describe("a matter's Records tab", () => {
  const LISTED = { id: "a", name: "ER visit.pdf", type: "application/pdf", bytes: 100, status: "ready", failure: null, pageCount: 9, pagesText: 9, pagesOcr: 0, pagesFlagged: 0, createdAt: "2026-12-20T10:00:00Z", uploadedByName: "Dana Okafor", removedAt: null };

  it("puts what was found in the list's place, from this matter only, and the list back after", async () => {
    window.history.replaceState(null, "", `/matters/${MATTER.id}`);
    listMatterRecords.mockResolvedValue([LISTED]);
    const host = await show(<MatterRecords matterId={MATTER.id} access="open" aiDeclined={false} readOnly={false} timeZone="America/New_York" />);
    await wait(0);
    expect(host.querySelector("table")).not.toBeNull();
    await type("lumbar");
    expect(asked).toEqual([{ url: "/api/crm/records/search", body: { q: "lumbar", matter: MATTER.id } }]);
    expect(host.querySelector("table")).toBeNull();
    expect(host.querySelector("h3")!.textContent).toBe("ER visit.pdf");
    expect(host.textContent).not.toContain("Bellhaven Holdings");
    // A reload, or Back from a page, opens this tab with the same search.
    expect(window.location.search + window.location.hash).toBe("?tab=records#find=lumbar");
    await type("");
    expect(host.querySelector("table")).not.toBeNull();
    expect(window.location.hash).toBe("");
  });

  it("has no box while there's nothing to search", async () => {
    listMatterRecords.mockResolvedValue([]);
    await show(<MatterRecords matterId={MATTER.id} access="open" aiDeclined={false} readOnly={false} timeZone="America/New_York" />);
    await wait(0);
    expect(box()).toBeNull();
  });
});
