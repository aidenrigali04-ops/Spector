import { describe, expect, it } from "vitest";
import { authCookieOptions } from "./auth-cookies";

describe("Supabase Auth's session cookies", () => {
  it("are httpOnly and lax everywhere, and secure on a deployed server", () => {
    expect(authCookieOptions({ NODE_ENV: "development" })).toEqual({ httpOnly: true, secure: false, sameSite: "lax" });
    expect(authCookieOptions({ NODE_ENV: "production" }).secure).toBe(true);
    expect(authCookieOptions({ NODE_ENV: "development", VERCEL: "1" }).secure).toBe(true);
  });
});
