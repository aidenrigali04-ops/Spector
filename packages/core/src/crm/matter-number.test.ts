import { describe, expect, it } from "vitest";
import { suggestMatterNumber, type NumberedMatter } from "./matter-number";

describe("suggestMatterNumber", () => {
  const firm = (...matters: [string, string][]): NumberedMatter[] => matters.map(([client, number]) => ({ client, number }));
  const next = (client: string, matters: NumberedMatter[], year = 2026) => suggestMatterNumber(client, matters, year);

  it("goes on with a client's own numbering", () => {
    const matters = firm(["acme", "1001.001"], ["beta", "1002.001"], ["acme", "1001.002"], ["beta", "1002.007"]);
    expect(next("acme", matters)).toEqual({ number: "1001.003", follows: "client" });
    expect(next("beta", matters)).toEqual({ number: "1002.008", follows: "client" });
  });

  it("keeps the zeros in front, and counts past what a number can hold exactly", () => {
    const only = (...numbers: string[]) => next("acme", numbers.map((number) => ({ client: "acme", number })))?.number;
    expect(only("1001.009", "1001.014")).toBe("1001.015");
    expect(only("1001.099")).toBe("1001.100");
    expect(only("1001.999")).toBe("1001.1000");
    expect(only("1001.9", "1001.10")).toBe("1001.11");
    expect(only("42")).toBe("43");
    expect(only("9007199254740993")).toBe("9007199254740994");
    expect(only("ABC", "DEF.")).toBeUndefined();
  });

  it("follows the numbering most of a client's matters are in, and the latest one's on a tie", () => {
    const only = (...numbers: string[]) => next("acme", numbers.map((number) => ({ client: "acme", number })))?.number;
    expect(only("1001.009", "LIT-7", "1001.014")).toBe("1001.015");
    expect(only("AB1-1", "AB1-2", "CD2-7", "CD2-8")).toBe("CD2-9");
    expect(only("CD2-7", "CD2-8", "AB1-1", "AB1-2")).toBe("AB1-3");
  });

  it("skips what other clients have taken in a numbering they share", () => {
    const matters = firm(["acme", "2026-0001"], ["beta", "2026-0002"], ["cole", "2026-0003"]);
    for (const client of ["acme", "beta", "cole", "new"]) expect(next(client, matters)).toEqual({ number: "2026-0004", follows: "firm" });
  });

  it("follows the kind of work the client's matters are numbered by", () => {
    const matters = firm(["acme", "LIT-2026-0041"], ["beta", "LIT-2026-0042"], ["beta", "RE-2026-0007"], ["cole", "RE-2026-0008"]);
    expect(next("acme", matters)?.number).toBe("LIT-2026-0043");
    expect(next("cole", matters)?.number).toBe("RE-2026-0009");
    // A client with none takes the firm's latest.
    expect(next("new", matters)?.number).toBe("RE-2026-0009");
  });

  it("counts on across the letters where they share one count", () => {
    const initials = firm(["acme", "JD-0041"], ["beta", "MK-0042"], ["cole", "JD-0043"], ["dune", "MK-0044"]);
    expect(next("acme", initials)).toEqual({ number: "JD-0045", follows: "firm" });
    expect(next("beta", initials)?.number).toBe("MK-0045");
    const practices = firm(["acme", "LIT-2026-0041"], ["beta", "RE-2026-0042"], ["cole", "LIT-2026-0043"], ["dune", "RE-2026-0044"]);
    expect(next("acme", practices)?.number).toBe("LIT-2026-0045");
  });

  describe("by the year", () => {
    const inYear = (write: (year: number, count: number) => string, upTo: Record<number, number>) =>
      Object.entries(upTo).flatMap(([year, n]) => Array.from({ length: n }, (_, i) => ({ client: ["acme", "beta", "cole", "dune", "elm"][(i * 3 + Number(year)) % 5]!, number: write(Number(year), i + 1) })));
    const pad = (n: number) => String(n).padStart(4, "0");
    const ways: [string, (year: number, count: number) => string][] = [
      ["2026-0001", (y, n) => `${y}-${pad(n)}`],
      ["26-0001", (y, n) => `${y % 100}-${pad(n)}`],
      ["0001-26", (y, n) => `${pad(n)}-${y % 100}`],
      ["0001/2026", (y, n) => `${pad(n)}/${y}`],
      ["M2026.0001", (y, n) => `M${y}.${pad(n)}`],
    ];

    it.each(ways)("goes on this year, whoever's matters are last year's, and starts a new year at 1 (%s)", (_, write) => {
      const begun = inYear(write, { 2024: 21, 2025: 26, 2026: 8 });
      for (const client of ["acme", "beta", "cole", "dune", "elm", "new"]) expect(next(client, begun)).toEqual({ number: write(2026, 9), follows: "firm" });
      // One client's only matters are last year's.
      const old = [{ client: "fern", number: write(2025, 27) }, ...inYear(write, { 2026: 8 })];
      expect(next("fern", [...inYear(write, { 2025: 26 }), ...old])?.number).toBe(write(2026, 9));
      // Nobody has begun the new year.
      for (const client of ["acme", "new"]) expect(next(client, begun, 2027)).toEqual({ number: write(2027, 1), follows: "firm" });
    });

    it("counts on into the new year where last year's went on from the year before", () => {
      const matters = firm(["acme", "2025-0410"], ["beta", "2025-0411"], ["cole", "2026-0412"], ["acme", "2026-0413"]);
      expect(next("beta", matters)?.number).toBe("2026-0414");
      expect(next("beta", matters, 2027)?.number).toBe("2027-0414");
      // A firm that came in June says nothing of how its years begin, nor does somebody who can't open the first few.
      const joined = firm(["acme", "2026-0057"], ["beta", "2026-0058"], ["acme", "2026-0059"]);
      expect(next("acme", joined)?.number).toBe("2026-0060");
      for (const client of ["acme", "new"]) expect(next(client, joined, 2027)?.number).toBe("2027-0001");
      expect(next("acme", firm(["acme", "2025-0040"], ["beta", "2025-0071"], ...joined.map((m): [string, string] => [m.client, m.number])), 2027)?.number).toBe("2027-0001");
    });

    it("isn't moved by an old matter brought in later, nor by a slip", () => {
      const matters = firm(["acme", "2026-0001"], ["beta", "2026-0002"], ["cole", "2027-0001"], ["beta", "2019-0088"], ["cole", "2019-0089"]);
      expect(next("acme", matters, 2027)?.number).toBe("2027-0002");
      expect(next("new", matters, 2027)?.number).toBe("2027-0002");
      // A year still to come, and a count far ahead: the ones after it go on as they were.
      expect(next("acme", [...matters, ...firm(["cole", "2072-0001"])], 2027)?.number).toBe("2027-0002");
      const slipped = [...inYear((y, n) => `${y}-${pad(n)}`, { 2025: 9, 2026: 12 }), ...firm(["acme", "2026-0130"], ["beta", "2026-0013"], ["cole", "2026-0014"])];
      expect(next("new", slipped)?.number).toBe("2026-0015");
    });
  });

  it("doesn't take a client's number for a year", () => {
    const matters = firm(["acme", "2004.001"], ["beta", "2005.001"], ["beta", "2005.002"]);
    expect(next("acme", matters)).toEqual({ number: "2004.002", follows: "client" });
    expect(next("beta", matters)).toEqual({ number: "2005.003", follows: "client" });
    expect(next("new", matters)).toBeNull();
    // Not when it's this year's or the last one's either, though two records share one.
    const many = Array.from({ length: 30 }, (_, i) => [`c${2001 + i}`, `${2001 + i}.001`] as [string, string]);
    const all = firm(...many, ["c2026", "2026.002"], ["annex", "2004.002"]);
    expect(next("c2026", all)).toEqual({ number: "2026.003", follows: "client" });
    expect(next("c2004", all)).toEqual({ number: "2004.003", follows: "firm" });
    expect(next("new", all)).toBeNull();
    // Offices are no years.
    const offices = firm(["acme", "10-0001"], ["beta", "20-0001"], ["cole", "10-0002"], ["dune", "20-0002"], ["elm", "10-0003"]);
    expect(next("beta", offices)?.number).toBe("20-0003");
  });

  it("goes on with a client's own code and its year", () => {
    const matters = firm(["bell", "BEL-2025-01"], ["ridge", "RID-2025-01"], ["bell", "BEL-2026-01"], ["bell", "BEL-2026-02"], ["ridge", "RID-2025-02"]);
    expect(next("bell", matters)).toEqual({ number: "BEL-2026-03", follows: "client" });
    expect(next("ridge", matters)).toEqual({ number: "RID-2026-01", follows: "client" });
    expect(next("new", matters)).toBeNull();
  });

  it("has nothing for a new client where each has its own numbering, though a few share one", () => {
    expect(next("new", firm(["acme", "1001.001"], ["beta", "1002.001"]))).toBeNull();
    expect(next("new", firm(["acme", "Harbor lease"]))).toBeNull();
    // A subsidiary under its parent's number, and two old matters typed in after the others.
    const byClient = Array.from({ length: 12 }, (_, i) => [`c${i}`, `${1001 + i}.001`] as [string, string]);
    expect(next("new", firm(...byClient, ["annex", "1005.002"]))).toBeNull();
    expect(next("new", firm(["acme", "2025-0009"], ["beta", "2026-0001"], ["cole", "2026-0002"], ["dune", "2026-0003"], ["acme", "1040"], ["beta", "1041"]))?.number).toBe("2026-0004");
  });

  it("goes on from the only client's when it's numbered by the year, and starts there with no matters at all", () => {
    expect(next("new", firm(["acme", "2026-0001"]))).toEqual({ number: "2026-0002", follows: "firm" });
    expect(next("new", [])).toEqual({ number: "2026-0001", follows: "firm" });
  });

  it("never suggests a number that's taken", () => {
    let seed = 7;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let i = 0; i < 400; i++) {
      const matters = Array.from({ length: random(12) }, () => ({
        client: `c${random(4)}`,
        number: [`202${random(3) + 5}-${String(random(20)).padStart(4, "0")}`, `100${random(3)}.${random(12)}`, `LIT-${random(9)}`, "Harbor lease"][random(4)]!,
      }));
      for (const client of ["c0", "c1", "new"]) {
        const got = next(client, matters);
        if (got) expect(matters.map((m) => m.number)).not.toContain(got.number);
      }
    }
  });
});
