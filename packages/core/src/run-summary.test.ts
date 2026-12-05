import { describe, expect, it } from "vitest";
import type { Badge } from "./badge";
import { RunEvent, type RunEventInput } from "./events";
import { reduceRun } from "./run-view";
import { runSummary } from "./run-summary";

function runWith(badges: Badge[]) {
  const inputs: RunEventInput[] = [{ type: "run_started", task: "t", spectorModel: "auto" }];
  badges.forEach((badge, i) => {
    inputs.push({ type: "citation_extracted", citationId: `c${i}`, rawText: `${i} U.S. 1` });
    inputs.push({ type: "badge_assigned", citationId: `c${i}`, badge });
  });
  inputs.push({ type: "run_completed", durationMs: 1 });
  return reduceRun(inputs.map((e, seq) => RunEvent.parse({ ...e, runId: "r1", seq, at: "2026-12-04T10:00:00.000Z" })));
}

const rep = (badge: Badge, n: number): Badge[] => Array.from({ length: n }, () => badge);
const AT = "2026-12-04T15:30:00.000Z";

describe("runSummary", () => {
  it("summarises the 30-citation example", () => {
    const view = runWith([...rep("unverified", 2), ...rep("caution", 3), ...rep("out_of_coverage", 1), ...rep("verified", 24)]);
    expect(runSummary(view, AT)).toBe("30 citations: 2 problems, 3 need review, 1 not covered, 24 verified · checked Dec 4, 2026");
  });

  it("omits zero-count parts", () => {
    expect(runSummary(runWith(rep("verified", 5)), AT)).toBe("5 citations: 5 verified · checked Dec 4, 2026");
    expect(runSummary(runWith([...rep("unverified", 1), ...rep("verified", 1)]), AT)).toBe(
      "2 citations: 1 problem, 1 verified · checked Dec 4, 2026",
    );
  });

  it("says so when no case citations were found", () => {
    expect(runSummary(runWith([]), AT)).toBe("No case citations found");
  });

  it("counts citations still being checked on a running view", () => {
    const pending = reduceRun(
      [
        { type: "run_started", task: "t", spectorModel: "auto" },
        { type: "citation_extracted", citationId: "a", rawText: "A" },
        { type: "citation_extracted", citationId: "b", rawText: "B" },
        { type: "citation_extracted", citationId: "c", rawText: "C" },
        { type: "badge_assigned", citationId: "c", badge: "verified" },
      ].map((e, seq) => RunEvent.parse({ ...e, runId: "r1", seq, at: "2026-12-04T10:00:00.000Z" })),
    );
    expect(pending.status).toBe("running");
    expect(runSummary(pending, AT)).toBe("3 citations: 2 still checking, 1 verified · checked Dec 4, 2026");
  });
});
