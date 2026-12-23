import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { getVolumeIndex, MemoryCache, readVolumeIndex, type SourceDeps } from "../src/index";

const US_347 = readFileSync(new URL("./fixtures/cap/us-347-CasesMetadata.json", import.meta.url), "utf8");

function deps(answer: () => Response | Promise<Response>): SourceDeps & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    cache: new MemoryCache(),
    fetch: (async (input: string | URL | Request) => {
      calls.push(String(input));
      return answer();
    }) as typeof fetch,
  };
}

const entry = (over: Record<string, unknown> = {}) => ({
  name: "ROE et al. v. DOE",
  name_abbreviation: "Roe v. Doe",
  decision_date: "1987-02",
  first_page: "10",
  last_page: "12",
  citations: [{ type: "official", cite: "1 F.2d 10" }],
  court: { name: "United States Court of Appeals for the Fifth Circuit", name_abbreviation: "5th Cir." },
  ...over,
});

describe("getVolumeIndex", () => {
  it("lists what a volume prints on which pages", async () => {
    const d = deps(() => new Response(US_347));
    const res = await getVolumeIndex("us", 347, d);
    expect(d.calls).toEqual(["https://static.case.law/us/347/CasesMetadata.json"]);
    if (!res.ok) throw new Error(res.detail);
    expect(res.value.complete).toBe(true);
    const brown = res.value.cases.find((c) => c.first <= 495 && c.last >= 495);
    expect(brown).toEqual({
      first: 483,
      last: 496,
      name: "Brown v. Board of Education",
      full: "BROWN et al. v. BOARD OF EDUCATION OF TOPEKA et al.",
      year: 1954,
      court: "U.S.",
      also: ["98 L. Ed. 2d 873", "74 S. Ct. 686"],
    });
  });

  it("asks once for a volume it has, and again after a failure", async () => {
    const good = deps(() => new Response(US_347));
    await Promise.all([getVolumeIndex("us", 347, good), getVolumeIndex("us", 347, good)]);
    await getVolumeIndex("us", 347, good);
    expect(good.calls).toHaveLength(1);

    const down = deps(() => new Response("no", { status: 503 }));
    expect(await getVolumeIndex("us", 347, down)).toMatchObject({ ok: false, reason: "unavailable" });
    await getVolumeIndex("us", 347, down);
    expect(down.calls).toHaveLength(2);
  });

  it("tells a volume Harvard doesn't have from a source that didn't answer", async () => {
    expect(await getVolumeIndex("us", 600, deps(() => new Response("no", { status: 404 })))).toMatchObject({ ok: false, reason: "not_found" });
    expect(await getVolumeIndex("us", 347, deps(() => new Response("<html>")))).toMatchObject({ ok: false, reason: "unavailable" });
    expect(await getVolumeIndex("us", 347, deps(() => new Response("{}")))).toMatchObject({ ok: false, reason: "unavailable" });
  });

  it("never asks for a reporter or volume that can't be one", async () => {
    const d = deps(() => new Response(US_347));
    expect(await getVolumeIndex("../secrets", 1, d)).toMatchObject({ ok: false, reason: "unknown_reporter" });
    expect(await getVolumeIndex("us", 0, d)).toMatchObject({ ok: false, reason: "not_found" });
    expect(await getVolumeIndex("us", 1.5, d)).toMatchObject({ ok: false, reason: "not_found" });
    expect(d.calls).toEqual([]);
  });
});

describe("readVolumeIndex", () => {
  it("keeps a case whose page is a range, which the product's own reader leaves out", () => {
    const { cases, complete } = readVolumeIndex([entry({ first_page: "145-155", last_page: "145-155" })])!;
    expect(complete).toBe(true);
    expect(cases[0]).toMatchObject({ first: 145, last: 155 });
  });

  it("says the list isn't complete when a case can't be placed", () => {
    expect(readVolumeIndex([entry(), entry({ first_page: "xxi" })])).toMatchObject({ complete: false, cases: [{ first: 10 }] });
    expect(readVolumeIndex([entry(), "what"])).toMatchObject({ complete: false, cases: [{ first: 10 }] });
  });

  it("puts cases in page order, whatever order they come in", () => {
    const { cases } = readVolumeIndex([entry({ first_page: "90", last_page: "99" }), entry(), entry({ first_page: "12", last_page: "40" })])!;
    expect(cases.map((c) => c.first)).toEqual([10, 12, 90]);
  });

  it("drops a caption that only repeats the short name, and cuts a long one at a word", () => {
    expect(readVolumeIndex([entry({ name: "ROE v. DOE" })])!.cases[0]!.full).toBe("");
    const long = readVolumeIndex([entry({ name: `Roe, ${"on behalf of others and ".repeat(40)}v. Doe` })])!.cases[0]!.full;
    expect(long.length).toBeLessThanOrEqual(241);
    expect(long).toMatch(/ \w+…$/);
  });

  it("reads a decision with no usable date or last page", () => {
    expect(readVolumeIndex([entry({ decision_date: "", last_page: null })])!.cases[0]).toMatchObject({ first: 10, last: 10, year: 0 });
  });
});
