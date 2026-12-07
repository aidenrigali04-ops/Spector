import { describe, expect, it, vi } from "vitest";

/** The visitor's address for the sign-in limits, the keyed hashes, the minimum answer time, and Supabase forwarding. */

const createClient = vi.fn((url: string, key: string, options: unknown) => ({ url, key, options }));
vi.mock("@supabase/supabase-js", () => ({ createClient }));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], set: () => {} }) }));

const { addressKey, atLeast, authHash, clientIp } = await import("./auth-limits");
const { supabaseAuthCall } = await import("./supabase-auth");

const headers = (h: Record<string, string>) => new Headers(h);

describe("clientIp", () => {
  it("on Vercel, the address Vercel sets (x-real-ip), then x-forwarded-for's first entry", () => {
    expect(clientIp(headers({ "x-real-ip": "203.0.113.7", "x-forwarded-for": "198.51.100.1" }), { VERCEL: "1" })).toBe("203.0.113.7");
    expect(clientIp(headers({ "x-forwarded-for": "198.51.100.1, 10.0.0.1" }), { VERCEL: "1" })).toBe("198.51.100.1");
    expect(clientIp(headers({ "x-real-ip": "2001:db8::1" }), { VERCEL: "1" })).toBe("2001:db8::1");
    expect(clientIp(headers({ "x-real-ip": "not an <address>" }), { VERCEL: "1" })).toBe("unknown");
    expect(clientIp(headers({}), { VERCEL: "1" })).toBe("unknown");
  });

  it("anywhere else the headers could be typed by anyone: one shared bucket", () => {
    expect(clientIp(headers({ "x-real-ip": "203.0.113.7", "x-forwarded-for": "198.51.100.1" }), {})).toBe("local");
  });
});

describe("addressKey", () => {
  it("keeps IPv4 as is, unwraps IPv4-mapped IPv6, and keys other IPv6 by its /64", () => {
    expect(addressKey("203.0.113.7")).toBe("203.0.113.7");
    expect(addressKey("::ffff:203.0.113.7")).toBe("203.0.113.7");
    expect(addressKey("2001:db8:1:2::10")).toBe(addressKey("2001:DB8:1:2:ffff:ffff:ffff:fffe"));
    expect(addressKey("2001:db8:1:2::10")).not.toBe(addressKey("2001:db8:1:3::10"));
    expect(addressKey("2001:db8::1")).toBe(addressKey("2001:db8:0:0:abcd::1"));
    expect(addressKey("::1")).toBe(addressKey("0:0:0:0:0:0:0:1"));
    expect(addressKey("local")).toBe("local");
    expect(addressKey("unknown")).toBe("unknown");
  });
});

describe("authHash", () => {
  it("is keyed by the server's secret: no plain email or address, and not a bare hash of one", () => {
    const a = authHash({ SPECTOR_SESSION_SECRET: "a".repeat(40) }, "email:sam@example.com");
    const b = authHash({ SPECTOR_SESSION_SECRET: "b".repeat(40) }, "email:sam@example.com");
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).not.toBe(b);
  });
});

describe("atLeast", () => {
  it("waits out the minimum after a quick answer or a failure, and passes the answer or error on", async () => {
    let start = Date.now();
    expect(await atLeast(40, async () => "done")).toBe("done");
    expect(Date.now() - start).toBeGreaterThanOrEqual(35);
    start = Date.now();
    await expect(atLeast(40, async () => Promise.reject(new Error("no")))).rejects.toThrow("no");
    expect(Date.now() - start).toBeGreaterThanOrEqual(35);
  });
});

describe("supabaseAuthCall", () => {
  const ON = { SPECTOR_DATABASE_URL: "postgresql://u:p@db.invalid:6543/postgres", NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_k" };
  const last = () => createClient.mock.lastCall as unknown as [string, string, { auth: Record<string, boolean>; global?: { headers: Record<string, string> } }];

  it("keeps nothing: no stored session, no refresh", () => {
    supabaseAuthCall(ON, "203.0.113.7");
    expect(last()[2].auth).toEqual({ persistSession: false, autoRefreshToken: false, detectSessionInUrl: false });
  });

  it("forwards the visitor's address only with a secret key (Supabase honours it only then)", () => {
    supabaseAuthCall({ ...ON, SUPABASE_SECRET_KEY: "sb_secret_k" }, "203.0.113.7");
    expect(last()[1]).toBe("sb_secret_k");
    expect(last()[2].global?.headers).toEqual({ "sb-forwarded-for": "203.0.113.7" });
    supabaseAuthCall(ON, "203.0.113.7");
    expect(last()[1]).toBe("sb_publishable_k");
    expect(last()[2].global).toBeUndefined();
    // A legacy service-role key isn't honoured for forwarding, and "local" is no address.
    supabaseAuthCall({ ...ON, SUPABASE_SECRET_KEY: "eyJhbGciOi.legacy" }, "203.0.113.7");
    expect(last()[1]).toBe("sb_publishable_k");
    supabaseAuthCall({ ...ON, SUPABASE_SECRET_KEY: "sb_secret_k" }, "local");
    expect(last()[2].global).toBeUndefined();
  });

  it("is null with real sign-in off or unconfigured", () => {
    expect(supabaseAuthCall({}, "203.0.113.7")).toBeNull();
    expect(supabaseAuthCall({ SPECTOR_DATABASE_URL: ON.SPECTOR_DATABASE_URL }, "203.0.113.7")).toBeNull();
  });
});
