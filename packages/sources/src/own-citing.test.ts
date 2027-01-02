import { describe, expect, it, vi } from "vitest";
import { MemoryCache } from "./cache";
import type { CaseText, CaseTextCiter, CaseTextCiting } from "./case-text";
import { COURTS_ABOVE } from "./cl-courts";
import { findCitingOpinions, getClOpinionText, OWN_TEXT_WAIT_MS } from "./courtlistener";
import type { SourceDeps } from "./http";

/** The treatment check's reading list from our own citation map, with one live search for what came after it. */

const citer = (id: number, year: number): CaseTextCiter => ({ clusterId: id, caseName: `Case ${id}`, dateFiled: `${year}-01-02`, courtId: "ca2", citations: [`${id} A.2d 1`, `${id} Conn. 5`] });
const map = (over: Partial<CaseTextCiting> = {}): CaseTextCiting => ({ through: "2026-09-30", opinionIds: [70, 71], recent: [citer(1, 2020), citer(2, 2019)], cited: [citer(3, 1990), citer(1, 2020)], binding: [], overruling: [], history: [citer(9, 1980)], found: 4, ...over });

function setup(store: Partial<CaseText> | null, live: (url: string) => Response) {
  const urls: string[] = [];
  const deps: SourceDeps = {
    fetch: (async (input: string | URL | Request) => {
      urls.push(decodeURIComponent(String(input)).replace(/\+/g, " "));
      return live(String(input));
    }) as typeof fetch,
    cache: new MemoryCache(),
    courtListenerToken: "test-token",
    ...(store ? { caseText: { search: async () => null, read: async () => null, ...store } } : {}),
  };
  return { deps, urls };
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const none = () => json({ count: 0, results: [] });

describe("findCitingOpinions with our own citation map", () => {
  it("tells the map which courts sit above each court", async () => {
    const asked: unknown[] = [];
    const { deps } = setup({ citing: async (_id, opts) => (asked.push(opts), map()) }, none);
    await findCitingOpinions(1, deps, { history: true });
    expect(asked).toEqual([{ history: true, above: COURTS_ABOVE }]);
  });

  it("reads the list from the map and asks CourtListener once, for what was filed after the snapshot", async () => {
    const { deps, urls } = setup({ citing: async () => map() }, none);
    const got = await findCitingOpinions(7, deps, { history: true });
    expect(got.ok).toBe(true);
    if (!got.ok) return;
    // History first, then most cited and most recent in turn, each case once.
    expect(got.value.opinions.map((o) => [o.clusterId, o.from])).toEqual([[9, "history"], [3, "citing"], [1, "citing"], [2, "citing"]]);
    expect(got.value.opinions[2]).toMatchObject({ caseName: "Case 1", citation: "1 Conn. 5", url: "https://www.courtlistener.com/opinion/1/", snippet: "" });
    expect(got.value.found).toBe(4);
    expect(urls).toHaveLength(1);
    expect(urls[0]).toContain("cites:(70 OR 71)");
    // The search starts 120 days before the snapshot, for opinions that reached CourtListener after the file was cut.
    expect(urls[0]).toContain("dateFiled:[2026-06-02T00:00:00Z TO *]");
    expect(urls[0]).not.toContain("/clusters/");
  });

  it("puts an opinion filed after the snapshot ahead of the map's own, and counts it", async () => {
    const fresh = { cluster_id: 50, caseName: "New v. Case", citation: ["600 U.S. 1"], dateFiled: "2026-11-02", court_id: "scotus", absolute_url: "/opinion/50/new-v-case/", opinions: [{ snippet: "Case 7 is overruled." }] };
    const { deps } = setup({ citing: async () => map({ history: [] }) }, () => json({ count: 1, results: [fresh] }));
    const got = await findCitingOpinions(7, deps, { history: false });
    expect(got.ok && got.value.opinions.map((o) => o.clusterId)).toEqual([50, 3, 1, 2]);
    expect(got.ok && got.value.found).toBe(5);
  });

  it("reads a later opinion of a court that can overrule the case before the most cited and the most recent", async () => {
    const { deps } = setup({ citing: async () => map({ history: [], binding: [citer(8, 2024)] }) }, none);
    const got = await findCitingOpinions(7, deps, { history: false });
    expect(got.ok && got.value.opinions.map((o) => o.clusterId)).toEqual([8, 3, 1, 2]);
  });

  it("reads first the opinions that say overrule beside the case's name, two at most", async () => {
    const { deps } = setup({ citing: async () => map({ history: [], overruling: [citer(30, 2024), citer(31, 1992), citer(32, 1980)] }) }, none);
    const got = await findCitingOpinions(7, deps, { history: false });
    expect(got.ok && got.value.opinions.map((o) => o.clusterId)).toEqual([30, 31, 3, 1, 2]);
  });

  it("reads a case held under two ids once, though one list holds one id and another the other", async () => {
    const twin: CaseTextCiter = { ...citer(1, 2020), clusterId: 41 };
    const { deps } = setup({ citing: async () => map({ history: [], binding: [twin], cited: [citer(3, 1990)] }) }, none);
    const got = await findCitingOpinions(7, deps, { history: false });
    expect(got.ok && got.value.opinions.map((o) => o.clusterId)).toEqual([41, 3, 2]);
  });

  it("keeps the map's most cited opinion on the list however many were filed since the snapshot", async () => {
    const fresh = Array.from({ length: 20 }, (_, i) => ({ cluster_id: 100 + i, caseName: `Recent ${i}`, citation: [`${i} F.4th 1`], dateFiled: "2026-11-02", court_id: "ca2", absolute_url: `/opinion/${100 + i}/x/`, opinions: [{ snippet: "reversed" }] }));
    const { deps } = setup({ citing: async () => map() }, () => json({ count: 20, results: fresh }));
    const got = await findCitingOpinions(7, deps, { history: true });
    // History, then in turn: newest since the snapshot, the map's most cited (3), the map's most recent (1).
    expect(got.ok && got.value.opinions.map((o) => o.clusterId)).toEqual([9, 100, 3, 1, 101, 2]);
  });

  it("fails the read when that one search fails, so a stale map alone never clears a case", async () => {
    const { deps } = setup({ citing: async () => map() }, () => new Response("slow down", { status: 429, headers: { "retry-after": "120" } }));
    expect(await findCitingOpinions(7, deps, { history: false })).toMatchObject({ ok: false, reason: "rate_limited" });
  });

  it("uses the live searches as before when the map cannot answer, fails, or holds no opinion of the case", async () => {
    const live = (url: string) => (url.includes("/clusters/") ? json({ id: 7, sub_opinions: ["https://www.courtlistener.com/api/rest/v4/opinions/70/"] }) : none());
    for (const citing of [async () => null, async () => Promise.reject(new Error("down")), async () => map({ opinionIds: [] })]) {
      const { deps, urls } = setup({ citing }, live);
      expect((await findCitingOpinions(7, deps, { history: false })).ok).toBe(true);
      expect(urls.some((u) => u.includes("/clusters/7/"))).toBe(true);
      expect(urls.filter((u) => u.includes("/search/"))).toHaveLength(2);
    }
  });
});

describe("getClOpinionText with our own text", () => {
  const live = () => json({ results: [{ id: 5, plain_text: "live text" }] });

  it("reads a later opinion from our own text with no request, and from CourtListener when we hold none", async () => {
    const own = setup({ read: async () => "our own text" }, live);
    expect(await getClOpinionText(5, own.deps, { group: "treatment" })).toMatchObject({ ok: true, value: { text: "our own text", sourceId: "cl:5", pages: null } });
    expect(own.urls).toEqual([]);
    for (const read of [async () => "", async () => null, async () => Promise.reject(new Error("down"))]) {
      const missing = setup({ read }, live);
      expect(await getClOpinionText(5, missing.deps, { group: "treatment" })).toMatchObject({ ok: true, value: { text: "live text" } });
    }
  });

  it("reads the quote check's opinion from our own text too, and from CourtListener when we hold none", async () => {
    // Switched on 2027-01-02 after scripts/compare-own-text.ts in @spector/evals: 813 cases, 74 opinions read from
    // the store, no quote, pin cite, existence or metadata result differed from the recorded CourtListener text.
    const own = setup({ read: async () => "our own text" }, live);
    expect(await getClOpinionText(5, own.deps)).toMatchObject({ ok: true, value: { text: "our own text", sourceId: "cl:5", pages: null } });
    expect(own.urls).toEqual([]);
    // Research asks the store itself, within its own wait, before it calls this: it is not asked twice.
    const read = vi.fn(async () => "our own text");
    expect(await getClOpinionText(5, setup({ read }, live).deps, { group: "research" })).toMatchObject({ ok: true, value: { text: "live text" } });
    expect(read).not.toHaveBeenCalled();
    for (const read of [async () => "", async () => null, async () => Promise.reject(new Error("down"))]) {
      const missing = setup({ read }, live);
      expect(await getClOpinionText(5, missing.deps)).toMatchObject({ ok: true, value: { text: "live text" } });
      expect(missing.urls).toHaveLength(1);
    }
    // A store that never answers does not hang the check: after the wait, the live source.
    vi.useFakeTimers();
    try {
      const hung = setup({ read: () => new Promise<never>(() => {}) }, live);
      const pending = getClOpinionText(5, hung.deps);
      await vi.advanceTimersByTimeAsync(OWN_TEXT_WAIT_MS + 1);
      expect(await pending).toMatchObject({ ok: true, value: { text: "live text" } });
    } finally {
      vi.useRealTimers();
    }
    // No store at all: the live source, as before.
    expect(await getClOpinionText(5, setup(null, live).deps)).toMatchObject({ ok: true, value: { text: "live text" } });
  });
});
