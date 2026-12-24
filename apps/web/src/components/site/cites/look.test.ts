import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** The files fetched, and what each comes back with once the test lets it. */
const asked: { path: string; answer: (res: Response) => void; fail: () => void }[] = [];
let openVolume: typeof import("./look").openVolume;
beforeEach(async () => {
  asked.length = 0;
  vi.stubGlobal("fetch", (path: string) => new Promise<Response>((answer, fail) => asked.push({ path, answer, fail: () => fail(new TypeError("offline")) })));
  vi.resetModules();
  ({ openVolume } = await import("./look"));
});
afterEach(() => vi.unstubAllGlobals());
const settle = () => new Promise((r) => setTimeout(r));

describe("openVolume", () => {
  it("asks for the book and the volume, once, and for nothing else", async () => {
    const [one, two] = [openVolume({ slug: "f3d" }, 925), openVolume({ slug: "f3d" }, 925)];
    expect(asked.map((a) => a.path)).toEqual(["/api/citations/f3d/925"]);
    asked[0]!.answer(Response.json({ complete: true, cases: [] }));
    expect(await one).toEqual({ complete: true, cases: [] });
    expect(await two).toBe(await one);
  });

  it("asks a few at a time", async () => {
    const all = Array.from({ length: 6 }, (_, i) => openVolume({ slug: "us" }, i + 1));
    await settle();
    expect(asked).toHaveLength(4);
    asked[0]!.answer(new Response(null, { status: 404 }));
    expect(await all[0]).toBe("missing");
    await settle();
    expect(asked).toHaveLength(5);
  });

  it("asks again for a volume that didn't come, and not for one that isn't there", async () => {
    const first = openVolume({ slug: "us" }, 1);
    asked[0]!.fail();
    expect(await first).toBe("down");
    void openVolume({ slug: "us" }, 1);
    await settle();
    expect(asked).toHaveLength(2);
    asked[1]!.answer(new Response(null, { status: 404 }));
    await settle();
    expect(await openVolume({ slug: "us" }, 1)).toBe("missing");
    expect(asked).toHaveLength(2);
  });
});
