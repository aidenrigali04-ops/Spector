import type { CleanupRead, RawClientCleanup } from "@spector/brain";
import { ALIKE_WORDS } from "@spector/core";
import { describe, expect, it } from "vitest";
import { buildClientsCleanupCases } from "../../scripts/features/clients-cleanup";
import { FEATURE_EVALS } from ".";
import { ClientsCleanupCase, loadClientsCleanupCases, scoreClientsCleanupCase } from "./clients-cleanup";

/** The cases and their scoring, on answers written here. What the model says of the records is a live run's to measure. */

const cases = loadClientsCleanupCases();
const by = (id: string) => cases.find((c) => c.id === `cleanup-${id}`)!;

/** What a model would answer for a case's own labels. */
const reply = (c: ClientsCleanupCase): RawClientCleanup => ({
  pairs: c.pairs.flatMap((p, i) => (p.same === true ? [{ n: i + 1, why: "One is the other, written another way." }] : [])),
  companies: c.companies.flatMap((p, i) => (p.same === true ? [i + 1] : [])),
  jobs: c.jobs.flatMap((j, i) => (j.roles[0] ? [{ n: i + 1, role: j.roles[0] }] : [])),
});
const run = (c: ClientsCleanupCase) =>
  FEATURE_EVALS["clients-cleanup"]!.cases()
    .find((x) => x.id === c.id)!
    .run({ generate: async (req) => ({ data: req.schema.parse(reply(c)), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false }) });

describe("the cases for cleaning up", () => {
  it("are what the build script writes, confirmed by construction, with as many that aren't the same as are", () => {
    expect(cases).toEqual(buildClientsCleanupCases().map((c) => ClientsCleanupCase.parse(c)));
    for (const c of cases) expect(c).toMatchObject({ labelBasis: "constructed", reviewed: true, reviewer: expect.stringMatching(/^construction-verified:[a-z-]+$/) });
    const pairs = cases.flatMap((c) => c.pairs);
    expect(pairs.filter((p) => p.same === false).length).toBeGreaterThanOrEqual(pairs.filter((p) => p.same === true).length);
  });

  it.each(cases.map((c) => c.id))("%s: its own answer comes through the feature's call and passes", async (id) => {
    expect(await run(cases.find((c) => c.id === id)!)).toMatchObject({ pass: true });
  });
});

describe("scoring", () => {
  const read = (over: Partial<Extract<CleanupRead, { status: "read" }>> = {}): CleanupRead => ({ status: "read", pairs: [], companies: [], jobs: [], ...over });
  const why = "One is misspelled.";

  it("fails a pair that isn't one, and one that was missed", () => {
    expect(scoreClientsCleanupCase(by("family"), read()).pass).toBe(true);
    expect(scoreClientsCleanupCase(by("family"), read({ pairs: [{ at: 0, why }] }))).toMatchObject({ pass: false, why: expect.stringContaining("Robert Ito and Naomi Ito") });
    expect(scoreClientsCleanupCase(by("slips"), read({ pairs: [{ at: 0, why }] }))).toMatchObject({ pass: false, why: expect.stringContaining("missed: Quarry Lane Builders LLC") });
  });

  it("lets a pair the records don't settle go either way", () => {
    expect(scoreClientsCleanupCase(by("both-kinds"), read({ pairs: [{ at: 0, why }] })).pass).toBe(true);
    expect(scoreClientsCleanupCase(by("both-kinds"), read({ pairs: [{ at: 0, why }, { at: 1, why }] })).pass).toBe(true);
  });

  it("fails a reason that code had to replace", () => {
    expect(scoreClientsCleanupCase(by("initials"), read({ pairs: [{ at: 0, why: ALIKE_WORDS.initials }] })).pass).toBe(false);
  });

  it("fails another company for a client's, and a role a title doesn't say", () => {
    expect(scoreClientsCleanupCase(by("company-others"), read({ companies: [1] })).pass).toBe(false);
    expect(scoreClientsCleanupCase(by("company-writings"), read({ companies: [0, 1] })).pass).toBe(false);
    expect(scoreClientsCleanupCase(by("titles-none"), read({ jobs: [{ at: 0, role: "decision_maker" }, { at: 3, role: "billing_contact" }] })).pass).toBe(false);
    expect(scoreClientsCleanupCase(by("titles-none"), read({ jobs: [{ at: 3, role: "decision_maker" }] })).pass).toBe(false);
    expect(scoreClientsCleanupCase(by("titles-none"), read()).pass).toBe(false);
  });

  it("fails an answer that was refused", () => {
    expect(scoreClientsCleanupCase(by("chance"), { status: "refused" }).pass).toBe(false);
  });
});
