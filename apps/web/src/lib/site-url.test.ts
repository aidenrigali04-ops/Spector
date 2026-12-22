import { describe, expect, it } from "vitest";
import { searchEnginesAllowed, siteUrl } from "./site-url";

describe("siteUrl", () => {
  it("prefers SPECTOR_SITE_URL, then Vercel's production address, then this computer", () => {
    expect(siteUrl({ SPECTOR_SITE_URL: "https://spector.example", VERCEL_PROJECT_PRODUCTION_URL: "x.vercel.app" }).origin).toBe(
      "https://spector.example",
    );
    expect(siteUrl({ VERCEL_PROJECT_PRODUCTION_URL: "spector-zeta.vercel.app" }).origin).toBe("https://spector-zeta.vercel.app");
    expect(siteUrl({ PORT: "3200" }).origin).toBe("http://localhost:3200");
  });

  it("adds https to a bare host and ignores a value that isn't a URL", () => {
    expect(siteUrl({ SPECTOR_SITE_URL: "spector.example" }).origin).toBe("https://spector.example");
    expect(siteUrl({ SPECTOR_SITE_URL: "not a url", PORT: "3000" }).origin).toBe("http://localhost:3000");
  });
});

describe("searchEnginesAllowed", () => {
  it("is off until SPECTOR_SITE_URL names a real domain", () => {
    expect(searchEnginesAllowed({})).toBe(false);
    expect(searchEnginesAllowed({ VERCEL_PROJECT_PRODUCTION_URL: "spector.example" })).toBe(false);
    expect(searchEnginesAllowed({ SPECTOR_SITE_URL: "https://spector-zeta.vercel.app" })).toBe(false);
    expect(searchEnginesAllowed({ SPECTOR_SITE_URL: "http://localhost:3200" })).toBe(false);
    expect(searchEnginesAllowed({ SPECTOR_SITE_URL: "https://spector.example" })).toBe(true);
  });
});
