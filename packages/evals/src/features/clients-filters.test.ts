import type { RawClientFilters } from "@spector/brain";
import { MATTER_STATUS_OPTIONS, type Condition, type FilterWords, type MatterFact } from "@spector/core";
import { describe, expect, it } from "vitest";
import { buildClientsFiltersCases } from "../../scripts/features/clients-filters";
import { FEATURE_EVALS } from ".";
import { ClientsFiltersCase, loadClientsFiltersCases, scoreClientsFiltersCase } from "./clients-filters";
import { filtersAt } from "./clients-filters-firm";

/** The cases and their scoring, on answers written here. What the model makes of the words is a live run's to measure. */

const cases = loadClientsFiltersCases();
const by = (id: string) => cases.find((c) => c.id === `filters-${id}`)!;

/** What a model would answer for a case's own filters: options by name, days and numbers as text. */
function reply(c: ClientsFiltersCase): RawClientFilters {
  const filters = filtersAt(c.of);
  const values = ({ property, value }: Condition): string[] => {
    const options = filters.find((f) => f.key === property)!.options;
    const name = (v: unknown) => options?.find((o) => o.value === v)?.label ?? String(v);
    if (value === undefined) return [];
    if (typeof value === "boolean") return [value ? "yes" : "no"];
    if (typeof value === "object" && !Array.isArray(value)) {
      const { status, practice } = value as MatterFact;
      return [...status.map((s) => MATTER_STATUS_OPTIONS.find((o) => o.value === s)!.label), ...practice];
    }
    return [value].flat().map(name);
  };
  return {
    groups: c.groups.map((g) => ({ conditions: g.map(([first]) => ({ words: c.words, filter: filters.findIndex((f) => f.key === first!.property) + 1, op: first!.op as Condition["op"], values: values(first as Condition) })) })),
    left: c.left,
  };
}
const run = (c: ClientsFiltersCase) =>
  FEATURE_EVALS["clients-filters"]!.cases()
    .find((x) => x.id === c.id)!
    .run({ generate: async (req) => ({ data: req.schema.parse(reply(c)), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false }) });

describe("the cases for words turned into filters", () => {
  it("are what the build script writes, confirmed by construction, for each of the lists, with two that make none", () => {
    expect(cases).toEqual(buildClientsFiltersCases().map((c) => ClientsFiltersCase.parse(c)));
    for (const c of cases) expect(c).toMatchObject({ labelBasis: "constructed", reviewed: true, reviewer: expect.stringMatching(/^construction-verified:[a-z'-]+$/) });
    for (const of of ["clients", "people", "matters"]) expect(cases.filter((c) => c.of === of).length).toBeGreaterThan(2);
    expect(cases.filter((c) => !c.groups.length)).toHaveLength(2);
  });

  it.each(cases.map((c) => c.id))("%s: its own answer comes through the feature's call as the list's filters", async (id) => {
    expect(await run(cases.find((c) => c.id === id)!)).toMatchObject({ pass: true });
  });
});

describe("scoring", () => {
  const got = (groups: Condition[][], notUsed: string[] = []): FilterWords => ({ status: "filters", groups, notUsed });
  const first = (id: string) => by(id).groups.map((g) => g.map(([c]) => c as Condition));

  it("takes values in any order, the one asking by name or as Me, and another way of saying the same", () => {
    expect(scoreClientsFiltersCase(by("either-value"), got([[{ property: "status", op: "any", value: ["former", "lead"] }]])).pass).toBe(true);
    expect(scoreClientsFiltersCase(by("stalled"), got([[{ property: "lead_id", op: "any", value: ["me"] }, { property: "stalled", op: "is", value: true }]])).pass).toBe(true);
    expect(scoreClientsFiltersCase(by("not-closed"), got([[first("not-closed")[0]![0]!, { property: "status", op: "any", value: ["open", "intake"] }]])).pass).toBe(true);
  });

  it("fails a filter that's missing, wrong, or that nobody asked for", () => {
    const [mine, quiet] = first("mine-quiet")[0]!;
    expect(scoreClientsFiltersCase(by("mine-quiet"), got([[mine!]])).pass).toBe(false);
    expect(scoreClientsFiltersCase(by("mine-quiet"), got([[mine!, { ...quiet!, value: 30 }]])).pass).toBe(false);
    expect(scoreClientsFiltersCase(by("mine-quiet"), got([[mine!, quiet!, { property: "status", op: "any", value: ["client"] }]])).pass).toBe(false);
    expect(scoreClientsFiltersCase(by("two-ways"), got([first("two-ways").flat()])).pass).toBe(false);
    expect(scoreClientsFiltersCase(by("either-value"), got([...first("either-value"), ...first("empty-value")])).pass).toBe(false);
  });

  it("fails words left over that it doesn't say, and ones it did use", () => {
    expect(scoreClientsFiltersCase(by("not-sayable"), got(first("not-sayable"))).pass).toBe(false);
    expect(scoreClientsFiltersCase(by("not-sayable"), got(first("not-sayable"), ["who complain a lot"])).pass).toBe(true);
    expect(scoreClientsFiltersCase(by("either-value"), got(first("either-value"), ["leads"])).pass).toBe(false);
  });

  it("fails filters made of what is none, and none made of what is", () => {
    expect(scoreClientsFiltersCase(by("nothing"), got(first("either-value"))).pass).toBe(false);
    expect(scoreClientsFiltersCase(by("nothing"), { status: "refused" }).pass).toBe(false);
    expect(scoreClientsFiltersCase(by("either-value"), { status: "none" }).pass).toBe(false);
  });
});
