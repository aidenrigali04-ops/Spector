import { describe, expect, it } from "vitest";
import { alikeCompanies, alikePairs, alikePeople, companyKeys, personKeys, within, type PersonName } from "./cleanup";

/** Which records Cleanup reads: names that may be the same one, and never every pair in the firm. */

describe("companies' names", () => {
  it.each([
    ["Bellhaven Marine Supply Inc.", "Bellhaven Marine Suply", "letters"],
    ["Bellhaven Marine Supply Inc.", "BELLHAVEN MARINE SUPPLY, LLC", "letters"],
    ["Blue Heron Café", "Blueheron Cafe LLC", "letters"],
    ["Hale & Sons", "Hale and Sons, Inc.", "letters"],
    ["O'Brien Dental P.C.", "OBrien Dental", "letters"],
    ["Quarry Lane Builders", "Builders Quarry Lane", "order"],
    ["Northern Tidewater Ports", "NTP", "initials"],
    ["Bellhaven Marine", "Bellhaven Marine Supply Inc.", "shorter"],
    ["Fernwood", "Fernwood Nurseries", "shorter"],
  ] as const)("%s and %s: %s", (a, b, how) => {
    expect(alikeCompanies(a, b)).toBe(how);
    expect(alikeCompanies(b, a)).toBe(how);
    // Each is found beside the other, so the two are read.
    expect(companyKeys(a).some((k) => companyKeys(b).includes(k))).toBe(true);
  });

  it.each([
    ["Harbor 12 LLC", "Harbor 14 LLC"],
    ["Harbor Street", "Harbor Street 2"],
    ["Ridgeway Holdings LLC", "Bellhaven Holdings LLC"],
    ["Hale", "Hale Street Dental"],
    ["Acme", "Acne"],
    ["LLC", "Inc."],
    ["", "Bellhaven"],
  ])("%s and %s don't look alike", (a, b) => {
    expect(alikeCompanies(a, b)).toBeNull();
  });
});

describe("people's names", () => {
  const p = (first: string | null, last: string | null): PersonName => ({ first, last });
  it.each([
    [p("Marcus", "Hale"), p("Markus", "Hale"), "letters"],
    [p("Ana", "Whitcombe"), p("Anna", "Whitcombe"), "letters"],
    [p("Rob", "Ito"), p("Robert", "Ito"), "shorter"],
    [p("J.", "Whitcombe"), p("Jane", "Whitcombe"), "shorter"],
    [p("Marcus", "Hale"), p("Hale", "Marcus"), "order"],
    [p("Priscilla", "Whitcombe"), p("Priscilla", "Whitcomb"), "letters"],
    [p("José", "Núñez"), p("Jose", "Nunez"), "letters"],
  ] as const)("%o and %o: %s", (a, b, how) => {
    expect(alikePeople(a, b, false)).toBe(how);
    expect(personKeys(a).some((k) => personKeys(b).includes(k))).toBe(true);
  });

  it("asks about two of one last name and other first names only at the same client", () => {
    expect(alikePeople(p("Bob", "Ito"), p("Robert", "Ito"), true)).toBe("last_name");
    expect(alikePeople(p("Bob", "Ito"), p("Robert", "Ito"), false)).toBeNull();
  });

  it("doesn't pair people with nothing but a first name in common, or no name", () => {
    expect(alikePeople(p("Marcus", "Hale"), p("Marcus", "Reed"), true)).toBeNull();
    expect(alikePeople(p("Marcus", null), p("Marcus", "Hale"), true)).toBeNull();
    expect(alikePeople(p(null, null), p(null, null), true)).toBeNull();
  });
});

describe("a slip apart", () => {
  it("counts a letter put in, left out, changed or swapped with the next", () => {
    for (const [a, b] of [["supply", "suply"], ["supply", "supplly"], ["supply", "sipply"], ["supply", "spuply"]] as const) expect(within(a, b, 1)).toBe(true);
    expect(within("supply", "sipplly", 1)).toBe(false);
    expect(within("supply", "sipplly", 2)).toBe(true);
    expect(within("abc", "abcdef", 2)).toBe(false);
  });
});

describe("pairs among many", () => {
  const pairs = (names: string[]) => alikePairs(names, companyKeys, alikeCompanies).map(({ a, b, how }) => [a, b, how]);

  it("lists the surest first, and each pair once", () => {
    expect(pairs(["Bellhaven Marine", "Quarry Lane", "Bellhaven Marine Supply", "Quary Lane"])).toEqual([
      ["Quarry Lane", "Quary Lane", "letters"],
      ["Bellhaven Marine", "Bellhaven Marine Supply", "shorter"],
    ]);
  });

  it("finds one pair in five thousand names, fast, whatever word they share", () => {
    const code = (i: number) => Array.from({ length: 6 }, (_, k) => String.fromCharCode(97 + (Math.floor(i / 26 ** (k % 4)) * (k + 3) + i * (k + 1)) % 26)).join("");
    const names = Array.from({ length: 5000 }, (_, i) => `${code(i)}${code(i * 7 + 13)} ${code(i * 31 + 5)} Holdings LLC`);
    names.push("Bellhaven Marine Holdings", "Belhaven Marine Holdings LLC");
    const at = performance.now();
    const found = pairs(names);
    expect(performance.now() - at).toBeLessThan(5_000);
    expect(found).toContainEqual(["Bellhaven Marine Holdings", "Belhaven Marine Holdings LLC", "letters"]);
  });
});
