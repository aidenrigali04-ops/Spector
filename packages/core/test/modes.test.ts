import { describe, expect, it } from "vitest";
import { STATUS_WORDS } from "../src/badge";
import { CHECK_LABELS, STEP_LABELS } from "../src/run-view";
import { RunEvent } from "../src/events";
import {
  DEFAULT_RUN_MODE,
  MODE_HINTS,
  MODE_LABELS,
  NOT_A_CITATOR,
  RunMode,
  modeFromSpectorModel,
} from "../src/modes";
import { SPECTOR_MODEL_IDS } from "../src/spector-models";

describe("run modes", () => {
  it("are quick and thorough, and quick is the default", () => {
    expect(RunMode.options).toEqual(["quick", "thorough"]);
    expect(DEFAULT_RUN_MODE).toBe("quick");
    expect(RunMode.safeParse("deep").success).toBe(false);
  });

  it("have the labels and hints the app shows", () => {
    expect(MODE_LABELS).toEqual({ quick: "Quick", thorough: "Thorough" });
    expect(MODE_HINTS).toEqual({
      quick: "Checks every citation",
      thorough: "Adds a second opinion on every citation",
    });
  });

  it("map an old Spector model to a mode: anton-3 is thorough, everything else quick", () => {
    expect(modeFromSpectorModel("anton-3")).toBe("thorough");
    for (const id of SPECTOR_MODEL_IDS.filter((i) => i !== "anton-3")) expect(modeFromSpectorModel(id)).toBe("quick");
  });
});

describe("the citator statement", () => {
  it("is exactly the owner's sentence", () => {
    expect(NOT_A_CITATOR).toBe("Spector is not a citator. It looks for signs a case was overruled or questioned, and it can miss them.");
  });
});

describe("run_started", () => {
  const base = { runId: "r1", seq: 0, at: "2026-12-06T10:00:00.000Z", type: "run_started", task: "t", spectorModel: "auto" };

  it("carries the mode, and still parses without one (stored and recorded runs)", () => {
    expect(RunEvent.parse({ ...base, mode: "thorough" })).toMatchObject({ mode: "thorough" });
    expect(RunEvent.parse(base)).not.toHaveProperty("mode");
    expect(RunEvent.safeParse({ ...base, mode: "fast" }).success).toBe(false);
  });
});

/**
 * The UI-facing exports of core. The Spector model descriptors in spector-models.ts are not on this list:
 * the old picker uses them and a later task removes it. Everything here may reach the screen.
 */
const UI_FACING: Record<string, unknown> = {
  MODE_LABELS,
  MODE_HINTS,
  NOT_A_CITATOR,
  STATUS_WORDS,
  CHECK_LABELS,
  STEP_LABELS,
};

describe("UI-facing strings", () => {
  const OLD_MODEL_NAMES = /lyxe|fyse|sylis|anton/i;
  const PROVIDER_TERMS = /claude|anthropic|gemini|google|openai|gpt|opus|sonnet|haiku|fable|mythos/i;

  for (const [name, value] of Object.entries(UI_FACING)) {
    it(`${name} names no old model and no provider`, () => {
      const text = JSON.stringify(value);
      expect(text).not.toMatch(OLD_MODEL_NAMES);
      expect(text).not.toMatch(PROVIDER_TERMS);
    });
  }

  it("lists a non-empty set of exports", () => {
    expect(Object.keys(UI_FACING).length).toBeGreaterThanOrEqual(6);
  });
});
