import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/server", () => ({ connection: async () => {} }));

const VOLUME = [
  { name: "ROE v. DOE", name_abbreviation: "Roe v. Doe", decision_date: "1999-01-12", first_page: "10", last_page: "20", citations: [], court: { name: "", name_abbreviation: "9th Cir." } },
];
const upstream = vi.fn<typeof fetch>();

/** The route with nothing remembered from the test before. */
async function route() {
  vi.resetModules();
  const { GET } = await import("./route");
  return (book: string, volume: string) => GET(new Request(`http://localhost/api/citations/${book}/${volume}`), { params: Promise.resolve({ book, volume }) });
}

beforeEach(() => {
  upstream.mockReset().mockImplementation(async () => Response.json(VOLUME));
  vi.stubGlobal("fetch", upstream);
});
afterEach(() => vi.unstubAllGlobals());

describe("GET /api/citations/[book]/[volume]", () => {
  it("lists what a volume prints, and has it kept at the edge", async () => {
    const res = await (await route())("f3d", "174");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ complete: true, cases: [{ first: 10, last: 20, name: "Roe v. Doe", full: "", year: 1999, court: "9th Cir.", also: [] }] });
    expect(res.headers.get("cache-control")).toContain("s-maxage=2592000");
    expect(upstream.mock.calls.map(([url]) => url)).toEqual(["https://static.case.law/f3d/174/CasesMetadata.json"]);
  });

  it("asks Harvard once for a volume", async () => {
    const get = await route();
    await Promise.all([get("f3d", "174"), get("f3d", "174")]);
    await get("f3d", "174");
    expect(upstream).toHaveBeenCalledTimes(1);
  });

  it("tells a volume that isn't there from a library that isn't answering", async () => {
    const get = await route();
    upstream.mockResolvedValueOnce(new Response("no", { status: 404 }));
    const missing = await get("f3d", "936");
    expect([missing.status, missing.headers.get("cache-control")]).toEqual([404, "public, max-age=3600, s-maxage=86400"]);
    upstream.mockRejectedValueOnce(new Error("down"));
    const down = await get("f3d", "935");
    expect([down.status, down.headers.get("cache-control")]).toEqual([503, "no-store"]);
    // And the next ask is a fresh one.
    expect((await get("f3d", "935")).status).toBe(200);
  });

  it.each([["zzz", "1"], ["F3D", "1"], ["..", "1"], ["f3d", "0"], ["f3d", "12345"], ["f3d", "1a"], ["f3d", "%2e%2e"]])("never asks Harvard for %s %s", async (book, volume) => {
    expect((await (await route())(book, volume)).status).toBe(404);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("reads four volumes at a time", async () => {
    let open = 0;
    let most = 0;
    upstream.mockImplementation(async () => {
      most = Math.max(most, ++open);
      await new Promise((r) => setTimeout(r, 5));
      open -= 1;
      return Response.json(VOLUME);
    });
    const get = await route();
    const all = await Promise.all(Array.from({ length: 12 }, (_, i) => get("f3d", String(i + 1))));
    expect(all.every((r) => r.status === 200)).toBe(true);
    expect(most).toBeLessThanOrEqual(4);
  });

  it("asks a visitor who takes hundreds to wait", async () => {
    vi.resetModules();
    const { mayAsk, VOLUMES_PER_VISITOR } = await import("@/server/law-volumes");
    const now = 1_000_000;
    for (let i = 0; i < VOLUMES_PER_VISITOR; i++) expect(mayAsk("203.0.113.7", now)).toBe(true);
    expect(mayAsk("203.0.113.7", now)).toBe(false);
    expect(mayAsk("203.0.113.8", now)).toBe(true);
    expect(mayAsk("203.0.113.7", now + 10 * 60 * 1000)).toBe(true);
  });
});
