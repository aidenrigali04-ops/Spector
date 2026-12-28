import { describe, expect, it } from "vitest";
import { liveCaseIndex } from "./live-case-index";

describe("the live run's case index", () => {
  it("is not used when EVALS_CASE_INDEX_URL is unset or blank", () => {
    expect(liveCaseIndex({})).toBeNull();
    expect(liveCaseIndex({ EVALS_CASE_INDEX_URL: "  " })).toBeNull();
  });

  it("answers null, not an error, when the database cannot be reached", async () => {
    const index = liveCaseIndex({ EVALS_CASE_INDEX_URL: "postgres://postgres@127.0.0.1:1/postgres" })!;
    expect(await index.snapshot()).toBeNull();
    await index.close();
  });
});
