import { DEFAULT_RUN_MODE, RunMode, SPECTOR_MODEL_IDS } from "@spector/core";
import { describe, expect, it } from "vitest";
import { findIdentityLeaks, holdIdentityLeaks, identityLayer, scrubIdentityLeaks } from "../src/identity";
import { BRAIN_PROFILES, FIXED_ROLES, listedPriceForModel, profileForMode, PROVIDER_MODELS, resolveProfile } from "../src/profiles";
import { publicErrorMessage, BrainError } from "../src/providers/types";

const PROVIDER_TERMS = /claude|anthropic|gemini|google|openai|gpt|opus|sonnet|haiku/i;

describe("Brain profiles", () => {
  it("resolves every Spector model to a profile", () => {
    for (const id of SPECTOR_MODEL_IDS) expect(resolveProfile(id)).toBeDefined();
  });

  it("gives the auditor a different model from the tie-breaker, and from every composer but the Quick one (2026-12-08)", () => {
    expect(FIXED_ROLES.auditor.model).not.toBe(FIXED_ROLES.tiebreaker.model);
    for (const p of Object.values(BRAIN_PROFILES)) {
      // The Quick composer is the auditor's model at low effort: the one profile that can't take another model.
      if (p.id === "lyxe") expect(p.composer.effort).not.toBe(FIXED_ROLES.auditor.effort);
      else expect(p.composer.model).not.toBe(FIXED_ROLES.auditor.model);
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
  it("runs quick on the quick-depth profile: its answers on the mid model, not the top one (owner, 2026-12-08)", () => {
    expect(profileForMode("quick")).toBe("lyxe");
    expect(profileForMode(DEFAULT_RUN_MODE)).toBe("lyxe");
    expect(BRAIN_PROFILES[profileForMode("quick")].depth).toBe("quick");
    expect(BRAIN_PROFILES[profileForMode("quick")].composer).toEqual({ provider: "anthropic", model: PROVIDER_MODELS.sonnet, effort: "low" });
    // Priced and logged as the mid tier (the work log's `tier`, the spend ledger's key).
    expect(listedPriceForModel(BRAIN_PROFILES[profileForMode("quick")].composer.model)?.ledgerKey).toBe("mid");
    // The router stays on the small model; the auditor and tie-breaker are fixed roles, unchanged.
    expect(FIXED_ROLES.router.model).toBe(PROVIDER_MODELS.haiku);
    expect(FIXED_ROLES.tiebreaker.model).toBe(PROVIDER_MODELS.opus);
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
    const leaked = "I'm Claude, an AI assistant. I was trained by Anthropic.";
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

  it("rewrites what the answer says about itself in the first person", () => {
    for (const [said, shown] of [
      ["I was trained by Anthropic.", "I'm Fyse, part of Spector."],
      ["I'm built on Claude.", "I'm Fyse, part of Spector."],
      ["I'm built on Anthropic's models.", "I'm Fyse, part of Spector."],
      ["I am an AI model developed by OpenAI.", "I'm Fyse, part of Spector."],
      ["I'm Claude, made by Anthropic.", "I'm Fyse, part of Spector."],
      ["I'm Claude, an AI assistant built by Anthropic, here to help.", "I'm Fyse, part of Spector, here to help."],
      ["As an AI model made by Anthropic, I can't.", "As Fyse, part of Spector, I can't."],
    ]) {
      expect(scrubIdentityLeaks(said!, "fyse")).toBe(shown);
    }
  });

  it("never rewrites a true statement about an AI company or its product (Bartz, NYT v. OpenAI, Mata)", () => {
    for (const fact of [
      "In Bartz, the Claude models were trained by Anthropic on books; ChatGPT, created by OpenAI, was cited in Mata.",
      "The Times alleges that GPT-4 was built by OpenAI from its articles.",
      "Gemini, developed by Google DeepMind, is not a party.",
      "The court treated the lawyer as a Claude user, not as a ChatGPT customer.",
      "As a ChatGPT subscriber, the plaintiff agreed to arbitration.",
    ]) {
      expect(findIdentityLeaks(fact)).toEqual([]);
      expect(scrubIdentityLeaks(fact, "fyse")).toBe(fact);
      const hold = holdIdentityLeaks("fyse");
      expect(Array.from(fact).map((c) => hold.push(c)).join("") + hold.end()).toBe(fact);
    }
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
    "I'm GPT-4.5 today and I am GPT-4.1. I'm Claude, an AI assistant made by Anthropic, as an AI model built by OpenAI says.",
    "Ends on a held word: I",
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
    expect(hold.push("was made by")).toBe("was made by");
    expect(hold.push(" the landlord. I was")).toBe(" the landlord. ");
    expect(hold.push(" trained by Anthropic.")).toBe("");
    expect(hold.end()).toBe("I'm Fyse, part of Spector.");
  });

  it("holds a version number until it ends, so no stray digit follows the scrub", () => {
    const hold = holdIdentityLeaks("fyse");
    const shown = [hold.push("I'm GPT-4."), hold.push("5 is me."), hold.end()].join("");
    expect(shown).toBe(scrubIdentityLeaks("I'm GPT-4.5 is me.", "fyse"));
    expect(shown).toBe("I'm Fyse, part of Spector is me.");
  });

  it("leaves legal text that names a company as it is", () => {
    const legal = "In Google LLC v. Oracle America, Inc., 593 U.S. 1 (2021), the Court held fair use applied.";
    expect(stream(Array.from(legal)).join("")).toBe(legal);
  });
});
