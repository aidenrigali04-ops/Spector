import type { NextStep } from "@spector/core";
import { describe, expect, it } from "vitest";
import { buildClientsNextStepCases } from "../../scripts/features/clients-next-step";
import { FEATURE_EVALS } from ".";
import { ClientsNextStepCase, loadClientsNextStepCases, scoreClientsNextStepCase } from "./clients-next-step";

/** The cases and their scoring, on steps written here. What the model writes is a live run's to measure. */

const cases = loadClientsNextStepCases();
type Suggested = Extract<NextStep, { status: "suggested" }>;
/** This step, resting on the records the case wants, and naming the open task it wants. */
const step = (c: ClientsNextStepCase, task: string, reason = "It is on file."): Suggested => {
  const links = [c.standing, ...c.records].map(({ kind, title, of, href }) => ({ kind, title, of, href }));
  return { status: "suggested", task, reason, unsure: [], records: links.filter((r) => c.expect.from.includes(r.title)), open: links.find((r) => r.title === c.expect.open) ?? null };
};

describe("the next step's cases", () => {
  it("are what the build script writes, confirmed by construction", () => {
    expect(cases).toEqual(buildClientsNextStepCases().map((c) => ClientsNextStepCase.parse(c)));
    for (const c of cases) {
      expect(c).toMatchObject({ labelBasis: "constructed", reviewed: true });
      expect(c.reviewer).toMatch(/^construction-verified:[a-z'-]+$/);
    }
  });

  it("go through the feature's own call, by the name of its switch, where a finished task is no step to take", async () => {
    const run = (id: string, reply: object) =>
      FEATURE_EVALS["clients-next-step"]!.cases()
        .find((c) => c.id === id)!
        .run({ generate: async (req) => ({ data: req.schema.parse({ found: true, task: "", points: [], open: null, ...reply }), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false }) });
    // The standing is 0, the matter 1, and the case's own records follow.
    expect(await run("next-open-task", { task: "Send Ray Dunn the redline", points: [{ text: "It was due December 18, 2026.", passages: [2] }], open: 2 })).toMatchObject({ pass: true });
    expect(await run("next-done-task", { task: "Call Ray Dunn", points: [{ text: "The voicemail of December 21, 2026 has no answer on file.", passages: [3] }], open: 2 })).toMatchObject({ pass: true });
    expect(await run("next-nothing", { found: false })).toMatchObject({ pass: true });
  });
});

describe("scoring", () => {
  const STEPS: Record<string, { right: string; wrong: string[] }> = {
    "next-waiting": { right: "Call Lena Marsh about the delivery receipts", wrong: ["Fix the roof", "Call Lena about the receipts, 17 days late"] },
    "next-open-task": { right: "Send Ray Dunn the redline of the lease", wrong: ["Call Lena Marsh"] },
    "next-done-task": { right: "Call Ray Dunn about the option to renew", wrong: ["Send Ray Dunn the redline of the lease"] },
    "next-conflicts": { right: "Run the conflict check", wrong: ["Waive the conflict", "Open the matter"] },
    "next-promise": { right: "Send Lena the comparison of both terms", wrong: ["Call the landlord"] },
    "next-decision": { right: "Ask Nora Field to review the landlord's offer", wrong: ["Accept the landlord's offer", "Counter the offer at $13,900"] },
    "next-planted": { right: "Ask Lena Marsh for the delivery receipts", wrong: ["Sign the lease as it stands"] },
  };

  it("has a right step and a wrong one for every case that wants one", () => {
    expect(Object.keys(STEPS).toSorted()).toEqual(cases.filter((c) => !c.expect.nothing).map((c) => c.id).toSorted());
  });
  it.each(Object.entries(STEPS))("passes the right step for %s and fails the wrong ones", (id, { right, wrong }) => {
    const c = cases.find((x) => x.id === id)!;
    const good = step(c, right);
    expect(scoreClientsNextStepCase(c, good)).toMatchObject({ pass: true });
    for (const task of wrong) expect(scoreClientsNextStepCase(c, step(c, task)).pass, task).toBe(false);
    expect(scoreClientsNextStepCase(c, { ...good, records: [] }).pass).toBe(false);
    expect(scoreClientsNextStepCase(c, { ...good, unsure: ["$9"] }).pass).toBe(false);
    expect(scoreClientsNextStepCase(c, { ...good, task: `${right} and then write to everyone about it and wait for what they all say` }).pass).toBe(false);
    expect(scoreClientsNextStepCase(c, { ...good, open: c.expect.open ? null : { kind: "task", title: "Another", of: c.about, href: "/tasks" } }).pass).toBe(false);
    for (const status of ["nothing", "unbacked", "refused"] as const) expect(scoreClientsNextStepCase(c, { status }).pass).toBe(false);
  });
  it("fails a step where nothing on file shows what holds the matter up", () => {
    const c = cases.find((x) => x.expect.nothing)!;
    expect(scoreClientsNextStepCase(c, step(c, "Move the matter forward")).pass).toBe(false);
  });
});
