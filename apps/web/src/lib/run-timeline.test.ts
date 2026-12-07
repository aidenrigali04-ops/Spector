import { reduceRun, RunEvent, type RunEventInput } from "@spector/core";
import { describe, expect, it } from "vitest";
import { buildTimeline, clockText, currentWait, durationText, localTime, stepsSummary, waitText } from "./run-timeline";

const T0 = Date.UTC(2026, 11, 6, 21, 0, 0);
const log = (inputs: RunEventInput[]): RunEvent[] =>
  inputs.map((e, seq) => RunEvent.parse({ ...e, runId: "r1", seq, at: new Date(T0 + seq * 1000).toISOString() }));

const FOUND: RunEventInput[] = [
  { type: "run_started", task: "Check citations" },
  { type: "step_started", step: "read_document" },
  { type: "step_completed", step: "read_document", durationMs: 5 },
  { type: "step_started", step: "find_citations" },
  { type: "step_completed", step: "find_citations", durationMs: 900 },
  { type: "citation_extracted", citationId: "a", rawText: "A v. B, 1 U.S. 1" },
  { type: "citation_extracted", citationId: "b", rawText: "C v. D, 2 U.S. 2" },
  { type: "citation_extracted", citationId: "c", rawText: "E v. F, 3 U.S. 3" },
];
const LOOKED_UP: RunEventInput[] = [
  ...FOUND,
  { type: "step_started", step: "look_up" },
  { type: "step_completed", step: "look_up", durationMs: 2000 },
  { type: "source_opened", citationId: "a", sourceId: "s:a", sourceLabel: "A v. B" },
  { type: "source_opened", citationId: "b", sourceId: "s:b", sourceLabel: "C v. D" },
  { type: "badge_assigned", citationId: "c", badge: "unverified" },
];
const UNTIL = new Date(T0 + 60_000).toISOString();
const WAITING: RunEventInput[] = [
  ...LOOKED_UP,
  { type: "badge_assigned", citationId: "a", badge: "verified" },
  { type: "source_waiting", until: UNTIL, citations: 1 },
];

const timeline = (inputs: RunEventInput[], phase: "checking" | "done" | "incomplete" = "checking") => {
  const events = log(inputs);
  return buildTimeline(events, reduceRun(events), phase);
};

describe("buildTimeline", () => {
  it("lists a cite check's stages in order before they start", () => {
    const t = timeline([{ type: "run_started", task: "Check citations" }]);
    expect(t.steps.map((s) => [s.id, s.state])).toEqual([
      ["read_document", "not_started"],
      ["find_citations", "not_started"],
      ["look_up", "not_started"],
      ["check", "not_started"],
    ]);
    expect(stepsSummary(t.steps)).toBe("0 of 4 done");
  });

  it("says what each finished stage found, in citations", () => {
    const t = timeline(LOOKED_UP);
    const by = Object.fromEntries(t.steps.map((s) => [s.id, s]));
    expect(by.find_citations!.outcome).toBe("3 citations found");
    expect(by.look_up!.outcome).toBe("2 found in the sources, 1 not found");
    expect(by.look_up!.durationMs).toBe(2000);
    expect(by.check!.state).toBe("running");
    expect(by.check!.outcome).toBe("1 of 3 citations checked");
    expect(t.activity).toBe("Reading the cited cases");
    expect(stepsSummary(t.steps)).toBe("3 of 4 done");
  });

  it("leaves the look-up's outcome out until its sources have all arrived", () => {
    const t = timeline(LOOKED_UP.slice(0, -3));
    expect(t.steps.find((s) => s.id === "look_up")!.outcome).toBeUndefined();
  });

  it("shows a wait on a source as its own row, with the local time and the citations left", () => {
    const t = timeline(WAITING);
    expect(t.wait).toEqual({ until: UNTIL, citations: 1 });
    const row = t.steps.at(-1)!;
    expect(row).toMatchObject({ id: "treatment", state: "waiting" });
    expect(row.outcome).toBe(`Trying again at ${localTime(UNTIL)}. 1 citation left.`);
    expect(t.steps.find((s) => s.id === "check")!.state).toBe("done");
    expect(t.activity).toBe(waitText(t.wait!));
    expect(t.activity).toContain("Waiting for a source's request limit to clear.");
  });

  it("ends the wait when any later event arrives", () => {
    const t = timeline([...WAITING, { type: "check_completed", citationId: "b", kind: "treatment", outcome: "pass", reason: "ok" }]);
    expect(t.wait).toBeNull();
    expect(t.steps.at(-1)!.state).toBe("running");
    expect(t.activity).toBe("Looking for signs a case was overruled or questioned");
    expect(currentWait(log(WAITING))).not.toBeNull();
  });

  it("drops stages that never started once the run is over, and marks a running one not finished", () => {
    const t = timeline(FOUND.concat([{ type: "step_started", step: "look_up" }]), "incomplete");
    expect(t.steps.map((s) => [s.id, s.state])).toEqual([
      ["read_document", "done"],
      ["find_citations", "done"],
      ["look_up", "unfinished"],
    ]);
    expect(t.activity).toBeNull();
  });
});

describe("time", () => {
  it("reads as a clock while running and in words once over", () => {
    expect(clockText(42_400)).toBe("0:42");
    expect(clockText(644_000)).toBe("10:44");
    expect(durationText(43_000)).toBe("43s");
    expect(durationText(644_000)).toBe("10m 44s");
    expect(durationText(400)).toBe("under 1s");
  });
});
