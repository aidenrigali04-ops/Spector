import { describe, expect, it } from "vitest";
import { SETUP_STEPS, isSetupStep, setupProgress, stepAfter, stepBefore } from "./setup";

const none = { profile: false, brand: false, data: false, team: false };

describe("the guided setup's steps", () => {
  it("runs profile, brand, data, team, in that order", () => {
    expect(SETUP_STEPS.map((s) => s.id)).toEqual(["profile", "brand", "data", "team"]);
    expect(SETUP_STEPS.map((s) => s.title)).toEqual(["Firm profile", "Brand kit", "Bring in your clients", "Invite your team"]);
    for (const s of SETUP_STEPS) expect(s.blurb).toMatch(/\.$/);
  });

  it("knows its own step ids and nothing else", () => {
    expect(isSetupStep("data")).toBe(true);
    expect(isSetupStep("billing")).toBe(false);
    expect(isSetupStep("")).toBe(false);
  });

  it("goes forward and back, and stops at each end", () => {
    expect(stepAfter("profile")).toBe("brand");
    expect(stepAfter("team")).toBeNull();
    expect(stepBefore("brand")).toBe("profile");
    expect(stepBefore("profile")).toBeNull();
  });
});

describe("setupProgress", () => {
  it("starts with nothing done and the profile next", () => {
    const p = setupProgress(none);
    expect(p).toMatchObject({ doneCount: 0, total: 4, complete: false, next: "profile" });
    expect(p.steps.map((s) => s.done)).toEqual([false, false, false, false]);
  });

  it("names the first undone step next, past the done ones", () => {
    const p = setupProgress({ ...none, profile: true, data: true });
    expect(p.doneCount).toBe(2);
    expect(p.next).toBe("brand");
    expect(p.steps.find((s) => s.id === "data")?.done).toBe(true);
  });

  it("is complete with every step done, and has nothing next", () => {
    const p = setupProgress({ profile: true, brand: true, data: true, team: true });
    expect(p).toMatchObject({ doneCount: 4, complete: true, next: null });
  });
});
