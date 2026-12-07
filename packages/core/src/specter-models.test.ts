import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { SPECTER_MODEL_IDS, SPECTER_MODELS } from "./specter-models";

const PROVIDER_TERMS = /claude|anthropic|gemini|google|openai|gpt|opus|sonnet|haiku|fable|mythos/i;

describe("public Specter model catalog", () => {
  it("has a descriptor for every id", () => {
    for (const id of SPECTER_MODEL_IDS) expect(SPECTER_MODELS[id].id).toBe(id);
  });

  it("never mentions an underlying provider (browser-safe)", () => {
    const source = readFileSync(fileURLToPath(new URL("./specter-models.ts", import.meta.url)), "utf8");
    // Strip the one comment line that explains the rule itself.
    const code = source
      .split("\n")
      .filter((line) => !line.trim().startsWith("*") && !line.trim().startsWith("//"))
      .join("\n");
    expect(code).not.toMatch(PROVIDER_TERMS);
    expect(JSON.stringify(SPECTER_MODELS)).not.toMatch(PROVIDER_TERMS);
  });
});
