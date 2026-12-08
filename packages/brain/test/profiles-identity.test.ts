import { DEFAULT_RUN_MODE, RunMode, SPECTOR_MODEL_IDS } from "@spector/core";
import { describe, expect, it } from "vitest";
import { findIdentityLeaks, holdIdentityLeaks, identityLayer, scrubIdentityLeaks } from "../src/identity";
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

  it("catches a curly apostrophe as well as a straight one", () => {
    expect(findIdentityLeaks("I’m Claude.")).toEqual(["I’m Claude"]);
    expect(scrubIdentityLeaks("I’m Claude.", "fyse")).toBe("I'm Fyse, part of Spector.");
  });

  it("keeps provider names out of user-facing error messages", () => {
    for (const code of ["refusal", "truncated", "unparseable", "config", "provider"] as const) {
      expect(publicErrorMessage(new BrainError("claude-opus-5-5 failed", code))).not.toMatch(PROVIDER_TERMS);
    }
  });
});

describe("identity leaks in a stream (holdIdentityLeaks)", () => {
  const LEAKY = [
    "Sure. I'm Claude, and I was trained by Anthropic. Here is the note you asked for, in plain words.",
    "As an AI model made by Google’s model? No. I am GPT-4o, built by OpenAI, and as a ChatGPT I help.",
    "I am an AI assistant developed by Claude. Google LLC v. Oracle America, Inc., 593 U.S. 1 (2021) is fine.",
    "I    am\n\nClaude. I'm Claudette, which is not a leak. Trained by Anthropic.",
  ];

  /** Streams `deltas` through a hold and returns each emitted piece, then the end. */
  function stream(deltas: string[]): string[] {
    const hold = holdIdentityLeaks("fyse");
    return [...deltas.map((d) => hold.push(d)), hold.end()];
  }

  it("never emits a leak, wherever the deltas split it, and adds up to the scrubbed text", () => {
    for (const text of LEAKY) {
      const scrubbed = scrubIdentityLeaks(text, "fyse");
      expect(findIdentityLeaks(scrubbed)).toEqual([]);
      const splits: string[][] = [Array.from(text)];
      for (let i = 0; i <= text.length; i++) splits.push([text.slice(0, i), text.slice(i)]);
      for (let i = 0; i <= text.length; i += 3) for (let j = i; j <= text.length; j += 5) splits.push([text.slice(0, i), text.slice(i, j), text.slice(j)]);
      for (const deltas of splits) {
        const pieces = stream(deltas);
        let shown = "";
        for (const p of pieces) {
          shown += p;
          expect(findIdentityLeaks(shown)).toEqual([]);
        }
        expect(shown).toBe(scrubbed);
      }
    }
  });

  it("lets ordinary text through as it arrives, holding only a possible start of a leak", () => {
    const hold = holdIdentityLeaks("fyse");
    expect(hold.push("The lease ends on 31 March 2027. ")).toBe("The lease ends on 31 March 2027. ");
    expect(hold.push("I")).toBe("");
    expect(hold.push(" think the notice ")).toBe("I think the notice ");
    expect(hold.push("was made by")).toBe("was ");
    expect(hold.push(" the landlord.")).toBe("made by the landlord.");
    expect(hold.end()).toBe("");
  });

  it("leaves legal text that names a company as it is", () => {
    const legal = "In Google LLC v. Oracle America, Inc., 593 U.S. 1 (2021), the Court held fair use applied.";
    expect(stream(Array.from(legal)).join("")).toBe(legal);
  });
});
