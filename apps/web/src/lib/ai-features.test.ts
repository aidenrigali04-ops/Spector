import { describe, expect, it } from "vitest";
import { aiFeatureOn, aiRecorded } from "./ai-features";

/** A deployment where the chat answers live: the hosted database, its spend ledger and a cap. Nothing is called with it. */
const LIVE = {
  NODE_ENV: "production",
  VERCEL: "1",
  VERCEL_ENV: "production",
  SPECTOR_CHAT_LIVE: "true",
  SPECTOR_DATABASE_URL: "postgresql://db.invalid:6543/postgres",
  SPECTOR_SPEND_CAP_USD: "25",
};

describe("a feature's switch", () => {
  it("is on in a local copy that answers from recordings, and not in one without them", () => {
    expect(aiRecorded({ NODE_ENV: "development", SPECTOR_FIXTURE_MODE: "true" })).toBe(true);
    expect(aiFeatureOn({ NODE_ENV: "development", SPECTOR_FIXTURE_MODE: "true" }, "docs-read")).toBe(true);
    expect(aiFeatureOn({ NODE_ENV: "development", SPECTOR_AI_FEATURES: "docs-read" }, "docs-read")).toBe(false);
  });

  it("is on in a deployment only when it's named and the chat answers live there", () => {
    expect(aiFeatureOn(LIVE, "docs-read")).toBe(false);
    expect(aiFeatureOn({ ...LIVE, SPECTOR_AI_FEATURES: "docs-reading" }, "docs-read")).toBe(false);
    expect(aiFeatureOn({ ...LIVE, SPECTOR_AI_FEATURES: "other, docs-read" }, "docs-read")).toBe(true);
    for (const missing of ["SPECTOR_CHAT_LIVE", "SPECTOR_DATABASE_URL", "SPECTOR_SPEND_CAP_USD"] as const)
      expect(aiFeatureOn({ ...LIVE, SPECTOR_AI_FEATURES: "docs-read", [missing]: undefined }, "docs-read")).toBe(false);
  });

  it("never answers from recordings in a deployment", () => {
    expect(aiRecorded({ ...LIVE, SPECTOR_FIXTURE_MODE: "true" })).toBe(false);
  });
});
