import { describe, expect, it } from "vitest";
import { missingProductionEnv, readServerEnv, siteUrl } from "./env";

const PRODUCTION = {
  SPECTOR_ENV: "production",
  NEXT_PUBLIC_SUPABASE_URL: "https://project.example",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "pk",
  SUPABASE_SECRET_KEY: "sk",
  ANTHROPIC_API_KEY: "a",
  GEMINI_API_KEY: "g",
  GEMINI_AUDITOR_MODEL: "m",
  SPECTOR_VERIFY_URL: "https://verify.example",
  SPECTOR_VERIFY_KEY: "k".repeat(16),
  SPECTOR_DATABASE_URL: "postgresql://u:p@db.example:6543/postgres",
  SPECTOR_SESSION_SECRET: "s".repeat(32),
  SPECTOR_SITE_URL: "https://spector.example",
};

describe("the server's settings", () => {
  it("production with every required value is missing nothing", () => {
    expect(missingProductionEnv(readServerEnv(PRODUCTION))).toEqual([]);
  });

  it("an unusable database URL, session secret or site URL reads as missing (health 503), never throws", () => {
    const env = readServerEnv({
      ...PRODUCTION,
      SPECTOR_DATABASE_URL: "mysql://nope",
      SPECTOR_SESSION_SECRET: "short",
      SPECTOR_SITE_URL: "http://spector.example",
    });
    expect(missingProductionEnv(env)).toEqual(["SPECTOR_DATABASE_URL", "SPECTOR_SESSION_SECRET", "SPECTOR_SITE_URL"]);
  });
});

describe("siteUrl", () => {
  it("is the https origin, or http on this computer", () => {
    expect(siteUrl({ SPECTOR_SITE_URL: " https://spector.example/ " })).toBe("https://spector.example");
    expect(siteUrl({ SPECTOR_SITE_URL: "http://localhost:3000" })).toBe("http://localhost:3000");
  });

  it("is null when unset or unusable: http elsewhere, a path, a query, credentials, or not a URL", () => {
    for (const v of [undefined, "", "http://spector.example", "https://spector.example/x", "https://spector.example/?a=1", "https://u:p@spector.example", "nope"]) {
      expect(siteUrl({ SPECTOR_SITE_URL: v })).toBeNull();
    }
  });
});
