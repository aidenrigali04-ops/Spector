import { describe, expect, it } from "vitest";
import { RunEvent, isTerminalEvent, type RunEventInput } from "./events";
import { emptyRunView, reduceRun, type RunStatus } from "./run-view";
import { CHECK_STATE_WORDS, checkState, statusCounts } from "./run-summary";

const AT = "2026-12-06T10:00:00.000Z";
const parse = (inputs: RunEventInput[]) => inputs.map((e, seq) => RunEvent.parse({ ...e, runId: "r1", seq, at: AT }));

const stopped = parse([
  { type: "run_started", task: "t", spectorModel: "auto" },
  { type: "citation_extracted", citationId: "c0", rawText: "1 U.S. 1" },
  { type: "citation_extracted", citationId: "c1", rawText: "2 U.S. 2" },
  { type: "badge_assigned", citationId: "c0", badge: "verified" },
  { type: "run_stopped" },
]);

describe("a stopped run", () => {
  it("reduces to status stopped", () => {
    expect(reduceRun(stopped).status).toBe("stopped");
  });

  it("counts one verified and one not finished", () => {
    expect(statusCounts(reduceRun(stopped))).toEqual({
      Verified: 1,
      "Needs review": 0,
      "Not found": 0,
      Mismatch: 0,
      Unchecked: 0,
      "Not finished": 1,
    });
  });
});

describe("checkState", () => {
  const cases: Array<[RunStatus, string]> = [
    ["idle", "running"],
    ["running", "running"],
    ["done", "finished"],
    ["stopped", "stopped"],
    ["failed", "not_finished"],
  ];
  it.each(cases)("%s → %s", (status, state) => {
    expect(checkState({ ...emptyRunView(), status })).toBe(state);
  });

  it("has a word for every state", () => {
    expect(CHECK_STATE_WORDS).toEqual({ running: "Checking", finished: "Finished", stopped: "Stopped", not_finished: "Not finished" });
  });
});

describe("isTerminalEvent", () => {
  it("is true for run_completed, run_failed and run_stopped only", () => {
    const all = parse([
      { type: "run_started", task: "t", spectorModel: "auto" },
      { type: "step_started", step: "find_citations" },
      { type: "step_completed", step: "find_citations", durationMs: 1 },
      { type: "citation_extracted", citationId: "c0", rawText: "1 U.S. 1" },
      { type: "badge_assigned", citationId: "c0", badge: "verified" },
      { type: "run_completed", durationMs: 1 },
      { type: "run_failed", error: "x" },
      { type: "run_stopped" },
    ]);
    expect(all.filter(isTerminalEvent).map((e) => e.type)).toEqual(["run_completed", "run_failed", "run_stopped"]);
  });

  it("still parses an old run_completed log line", () => {
    const old = { runId: "r1", seq: 9, at: AT, type: "run_completed", durationMs: 1200 };
    expect(RunEvent.safeParse(old).success).toBe(true);
  });
});
