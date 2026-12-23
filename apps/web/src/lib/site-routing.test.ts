import { describe, expect, it } from "vitest";
import { SESSION_COOKIE } from "./session";
import { hasSessionCookie } from "./site-routing";

describe("hasSessionCookie", () => {
  it("sees the local session and Supabase's, whole or split", () => {
    expect(hasSessionCookie([SESSION_COOKIE])).toBe(true);
    expect(hasSessionCookie(["sb-abcdefgh-auth-token"])).toBe(true);
    expect(hasSessionCookie(["sb-abcdefgh-auth-token.0", "sb-abcdefgh-auth-token.1"])).toBe(true);
  });

  it("ignores every other cookie, so a visitor gets the landing page", () => {
    expect(hasSessionCookie([])).toBe(false);
    expect(hasSessionCookie(["spector_theme", "sb-abcdefgh-code-verifier", "spector_visitor"])).toBe(false);
  });
});
