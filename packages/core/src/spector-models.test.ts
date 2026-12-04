import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { SPECTOR_MODEL_IDS, SPECTOR_MODELS } from "./spector-models";

const PROVIDER_TERMS = /claude|anthropic|gemini|google|openai|gpt|opus|sonnet|haiku|fable|mythos/i;

describe("public Spector model catalog", () => {
  it("has a descriptor for every id", () => {
    for (const id of SPECTOR_MODEL_IDS) expect(SPECTOR_MODELS[id].id).toBe(id);
  });

  it("never mentions an underlying provider (browser-safe)", () => {
    const source = readFileSync(fileURLToPath(new URL("./spector-models.ts", import.meta.url)), "utf8");
    // Strip the one comment line that explains the rule itself.
    const code = source
      .split("\n")
      .filter((line) => !line.trim().startsWith("*") && !line.trim().startsWith("//"))
      .join("\n");
    expect(code).not.toMatch(PROVIDER_TERMS);
    expect(JSON.stringify(SPECTOR_MODELS)).not.toMatch(PROVIDER_TERMS);
  });
});
