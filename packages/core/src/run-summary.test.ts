import { describe, expect, it } from "vitest";
import type { Badge } from "./badge";
import type { CheckKind } from "./checks";
import { RunEvent, type RunEventInput } from "./events";
import { reduceRun } from "./run-view";
import { runSummary } from "./run-summary";

interface Spec {
  badge?: Badge;
  /** A check that failed, recorded before the badge. */
  failed?: CheckKind;
  kind?: "case" | "statute" | "record" | "other";
}

function runWith(specs: Array<Badge | Spec>, finish: "done" | "failed" | "running" = "done") {
  const inputs: RunEventInput[] = [{ type: "run_started", task: "t", spectorModel: "auto" }];
  specs.forEach((spec, i) => {
    const { badge, kind, failed } = typeof spec === "string" ? { badge: spec, kind: undefined, failed: undefined } : spec;
    inputs.push({ type: "citation_extracted", citationId: `c${i}`, rawText: `${i} U.S. 1`, ...(kind ? { authorityKind: kind } : {}) });
    if (failed) inputs.push({ type: "check_completed", citationId: `c${i}`, kind: failed, outcome: "fail", reason: "x" });
    if (badge) inputs.push({ type: "badge_assigned", citationId: `c${i}`, badge });
  });
  if (finish === "done") inputs.push({ type: "run_completed", durationMs: 1 });
  if (finish === "failed") inputs.push({ type: "run_failed", error: "boom" });
  return reduceRun(inputs.map((e, seq) => RunEvent.parse({ ...e, runId: "r1", seq, at: "2026-12-04T10:00:00.000Z" })));
}

const rep = (badge: Badge, n: number): Badge[] => Array.from({ length: n }, () => badge);
const AT = "2026-12-04T15:30:00.000Z";

describe("runSummary", () => {
  it("summarises the 30-citation example in the status words, red ones first", () => {
    const red: Spec[] = [
      { badge: "unverified", failed: "existence" },
      { badge: "unverified", failed: "quote_fidelity" },
    ];
    const view = runWith([...red, ...rep("caution", 3), ...rep("out_of_coverage", 1), ...rep("verified", 24)]);
    expect(runSummary(view, AT)).toBe("30 citations: 1 not found, 1 mismatch, 3 need review, 1 unchecked, 24 verified · checked Dec 4, 2026");
  });

  it("pluralises mismatches and calls an unverified citation with no failed check a mismatch", () => {
    expect(runSummary(runWith(rep("unverified", 2)), AT)).toBe("2 citations: 2 mismatches · checked Dec 4, 2026");
    expect(runSummary(runWith([{ badge: "unverified", failed: "existence" }]), AT)).toBe("1 citation: 1 not found · checked Dec 4, 2026");
  });

  it("uses no words outside the status vocabulary", () => {
    const view = runWith([{ badge: "unverified", failed: "existence" }, "unverified", "caution", "out_of_coverage", {}, "verified"]);
    expect(runSummary(view, AT)).not.toMatch(/problem|not covered|not checked|citator/i);
  });

  it("omits zero-count parts", () => {
    expect(runSummary(runWith(rep("verified", 5)), AT)).toBe("5 citations: 5 verified · checked Dec 4, 2026");
    expect(runSummary(runWith([...rep("unverified", 1), ...rep("verified", 1)]), AT)).toBe(
      "2 citations: 1 mismatch, 1 verified · checked Dec 4, 2026",
    );
  });

  it("says so when no case citations were found", () => {
    expect(runSummary(runWith([]), AT)).toBe("No case citations found");
  });

  it("counts only case citations and appends the rest as unchecked", () => {
    const view = runWith([...rep("verified", 2), "caution", { badge: "out_of_coverage", kind: "statute" }, { kind: "record" }]);
    expect(runSummary(view, AT)).toBe("3 citations: 1 needs review, 2 verified · 2 other citations unchecked · checked Dec 4, 2026");
    const one = runWith(["verified", { badge: "out_of_coverage", kind: "statute" }]);
    expect(runSummary(one, AT)).toBe("1 citation: 1 verified · 1 other citation unchecked · checked Dec 4, 2026");
  });

  it("treats a statutes-only run as having no case citations", () => {
    const view = runWith([{ badge: "out_of_coverage", kind: "statute" }, { badge: "out_of_coverage", kind: "statute" }]);
    expect(runSummary(view, AT)).toBe("No case citations found · 2 other citations unchecked");
    expect(runSummary(runWith([{ badge: "out_of_coverage", kind: "statute" }]), AT)).toBe(
      "No case citations found · 1 other citation unchecked",
    );
  });

  it("says a statute was read against the Code, apart from what was not checked at all", () => {
    const view = runWith([{ badge: "unverified", kind: "statute", failed: "existence" }, { badge: "out_of_coverage", kind: "statute" }, "verified"]);
    expect(runSummary(view, AT)).toBe("1 citation: 1 verified · 1 statute, regulation or rule read against the official text · 1 other citation unchecked · checked Dec 4, 2026");
  });

  it("is empty while the run is idle or running", () => {
    expect(runSummary(runWith(["verified"], "running"), AT)).toBe("");
    expect(runSummary(reduceRun([]), AT)).toBe("");
  });

  it("keeps the counts of a failed run, with no checked date, and never claims there were no case citations", () => {
    expect(runSummary(runWith(["verified", "unverified"], "failed"), AT)).toBe("2 citations: 1 mismatch, 1 verified");
    expect(runSummary(runWith(["verified", {}], "failed"), AT)).toBe("2 citations: 1 not finished, 1 verified");
    expect(runSummary(runWith([], "failed"), AT)).toBe("");
    expect(runSummary(runWith([{ badge: "out_of_coverage", kind: "statute" }], "failed"), AT)).toBe("1 other citation unchecked");
  });

  it("says 'not finished' for citations a finished run never badged", () => {
    expect(runSummary(runWith([{}, {}, "verified"]), AT)).toBe("3 citations: 2 not finished, 1 verified · checked Dec 4, 2026");
  });

  it("uses one word for what Spector didn't check and another for what didn't finish (R49)", () => {
    const lines = [
      runSummary(runWith([...rep("out_of_coverage", 2), { kind: "statute", badge: "out_of_coverage" }, {}]), AT),
      runSummary(runWith([{}, { kind: "statute", badge: "out_of_coverage" }], "failed"), AT),
    ];
    for (const line of lines) expect(line).not.toMatch(/not covered|not checked/i);
    expect(lines[0]).toBe("3 citations: 2 unchecked, 1 not finished · 1 other citation unchecked · checked Dec 4, 2026");
  });
});

describe("runSummary of a stopped run", () => {
  it("counts what didn't finish and gives no checked date", () => {
    const view = reduceRun(
      (
        [
          { type: "run_started", task: "t", spectorModel: "auto" },
          { type: "citation_extracted", citationId: "c0", rawText: "1 U.S. 1" },
          { type: "citation_extracted", citationId: "c1", rawText: "2 U.S. 2" },
          { type: "badge_assigned", citationId: "c0", badge: "verified" },
          { type: "run_stopped" },
        ] as RunEventInput[]
      ).map((e, seq) => RunEvent.parse({ ...e, runId: "r1", seq, at: AT })),
    );
    const line = runSummary(view, AT);
    expect(line).toContain("1 not finished");
    expect(line).not.toContain("checked");
  });
});
