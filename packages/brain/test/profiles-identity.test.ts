import { DEFAULT_RUN_MODE, RunMode, SPECTOR_MODEL_IDS } from "@spector/core";
import { describe, expect, it } from "vitest";
import { findIdentityLeaks, identityLayer, scrubIdentityLeaks } from "../src/identity";
import { BRAIN_PROFILES, FIXED_ROLES, profileForMode, resolveProfile } from "../src/profiles";
import { publicErrorMessage, BrainError } from "../src/providers/types";

const PROVIDER_TERMS = /claude|anthropic|gemini|google|openai|gpt|opus|sonnet|haiku/i;

describe("Brain profiles", () => {
  it("resolves every Spector model to a profile", () => {
    for (const id of SPECTOR_MODEL_IDS) expect(resolveProfile(id)).toBeDefined();
  });

  it("uses a different model family for the auditor than for any composer", () => {
    for (const p of Object.values(BRAIN_PROFILES)) {
      expect(p.composer.provider).not.toBe(FIXED_ROLES.auditor.provider);
    }
  });

  it("auto never escalates to the metered flagship", () => {
    expect(resolveProfile("auto", "complex").id).toBe("sylis");
    expect(resolveProfile("auto", "simple").id).toBe("lyxe");
  });

  it("gives Anton 3 the most rigorous settings", () => {
    const a = BRAIN_PROFILES["anton-3"];
    expect(a.opposingCounselPasses).toBe(2);
    expect(a.draftsForConsistency).toBe(3);
    expect(a.tiebreakEveryDisputedClaim).toBe(true);
  });
});

describe("profileForMode", () => {
  it("runs quick on the profile the app has always run by default", () => {
    // The app default was "auto"; the cite check resolves it with no complexity signal.
    expect(profileForMode("quick")).toBe(resolveProfile("auto").id);
    expect(profileForMode(DEFAULT_RUN_MODE)).toBe("fyse");
  });

  it("runs thorough on the profile that reviews every disputed claim", () => {
    const reviewing = Object.values(BRAIN_PROFILES).filter((p) => p.tiebreakEveryDisputedClaim);
    expect(reviewing.map((p) => p.id)).toEqual(["anton-3"]);
    expect(profileForMode("thorough")).toBe("anton-3");
    expect(BRAIN_PROFILES[profileForMode("thorough")].tiebreakEveryDisputedClaim).toBe(true);
    expect(BRAIN_PROFILES[profileForMode("quick")].tiebreakEveryDisputedClaim).toBe(false);
  });

  it("maps every mode to a profile", () => {
    for (const mode of RunMode.options) expect(BRAIN_PROFILES[profileForMode(mode)]).toBeDefined();
  });
});

describe("identity", () => {
  it("never names a provider in the persona layer", () => {
    for (const id of SPECTOR_MODEL_IDS) expect(identityLayer(id)).not.toMatch(PROVIDER_TERMS);
  });

  it("detects and scrubs identity leaks", () => {
    const leaked = "I'm Claude, an AI assistant. This model was trained by Anthropic.";
    expect(findIdentityLeaks(leaked)).toHaveLength(2);
    const scrubbed = scrubIdentityLeaks(leaked, "sylis");
    expect(scrubbed).not.toMatch(/claude|anthropic/i);
    expect(scrubbed).toContain("Sylis");
  });

  it("never alters legal text that names a company", () => {
    const legal = "In Google LLC v. Oracle America, Inc., 593 U.S. 1 (2021), the Court held fair use applied.";
    expect(findIdentityLeaks(legal)).toEqual([]);
    expect(scrubIdentityLeaks(legal, "fyse")).toBe(legal);
  });

  it("keeps provider names out of user-facing error messages", () => {
    for (const code of ["refusal", "truncated", "unparseable", "config", "provider"] as const) {
      expect(publicErrorMessage(new BrainError("claude-opus-5-5 failed", code))).not.toMatch(PROVIDER_TERMS);
    }
  });
});
