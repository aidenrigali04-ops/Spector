import { describe, expect, it } from "vitest";
import { onboardingPath, signUpOpen } from "./sign-up";

const HOSTED = { NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "pk", SPECTOR_DATABASE_URL: "postgres://x" };

describe("signUpOpen", () => {
  it("stays closed with real sign-in until the owner opens it", () => {
    expect(signUpOpen(HOSTED)).toBe(false);
    expect(signUpOpen({ ...HOSTED, SPECTOR_SIGN_UP: "maybe" })).toBe(false);
    expect(signUpOpen({ ...HOSTED, SPECTOR_SIGN_UP: " open " })).toBe(true);
  });

  it("is open on this computer's development server, and closed on any production server without real sign-in", () => {
    expect(signUpOpen({ NODE_ENV: "development" })).toBe(true);
    expect(signUpOpen({ NODE_ENV: "development", SPECTOR_SIGN_UP: "closed" })).toBe(false);
    expect(signUpOpen({ NODE_ENV: "production" })).toBe(false);
    expect(signUpOpen({ NODE_ENV: "development", VERCEL: "1" })).toBe(false);
  });
});

describe("onboardingPath", () => {
  it("carries claim mode and nothing else", () => {
    expect(onboardingPath("claim")).toBe("/onboarding?intent=claim");
    expect(onboardingPath(undefined)).toBe("/onboarding");
  });
});
