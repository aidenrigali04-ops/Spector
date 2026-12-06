import { describe, expect, it } from "vitest";
import { localDbFromEnv, localDbOn } from "./local-db";

describe("localDbFromEnv", () => {
  it("is refused in a production deployment", async () => {
    expect(await localDbFromEnv({ NODE_ENV: "production", SPECTOR_ENV: "production" })).toBeNull();
    expect(localDbOn({ NODE_ENV: "production", SPECTOR_ENV: "production" })).toBe(false);
  });

  it("is refused on Vercel, preview included", async () => {
    expect(await localDbFromEnv({ VERCEL: "1" })).toBeNull();
    expect(await localDbFromEnv({ VERCEL: "1", NODE_ENV: "development" })).toBeNull();
  });

  it("is on in development", () => {
    expect(localDbOn({ NODE_ENV: "development" })).toBe(true);
  });
});
