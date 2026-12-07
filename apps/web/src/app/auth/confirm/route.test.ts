import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

/** The emailed sign-in link, and proxy.ts's session refresh being off without real sign-in. */

const auth = {
  verifyOtp: vi.fn<(params: unknown) => Promise<{ error: unknown }>>(async () => ({ error: null })),
  exchangeCodeForSession: vi.fn<(code: string) => Promise<{ error: unknown }>>(async () => ({ error: null })),
};
let on = true;
vi.mock("@/lib/supabase-auth", () => ({ supabaseForRequest: async () => (on ? { auth } : null) }));

const { GET } = await import("./route");
const { proxy } = await import("@/proxy");

const get = (query: string) => GET(new NextRequest(`https://spector.example/auth/confirm${query}`));

afterEach(() => {
  on = true;
  vi.clearAllMocks();
});

describe("/auth/confirm", () => {
  it("is not found without real sign-in", async () => {
    on = false;
    expect((await get("?token_hash=t&type=email")).status).toBe(404);
  });

  it("verifies a link's token hash and goes to the app; a failed one goes to /sign-in", async () => {
    const res = await get("?token_hash=abc&type=email");
    expect(auth.verifyOtp).toHaveBeenCalledWith({ type: "email", token_hash: "abc" });
    expect(res.headers.get("location")).toBe("https://spector.example/");
    auth.verifyOtp.mockResolvedValueOnce({ error: { status: 403 } });
    expect((await get("?token_hash=abc&type=email")).headers.get("location")).toBe("https://spector.example/sign-in");
  });

  it("exchanges a default-template code, refuses other link types, and never redirects off-site", async () => {
    await get("?code=xyz&next=https://evil.example");
    expect(auth.exchangeCodeForSession).toHaveBeenCalledWith("xyz");
    const res = await get("?token_hash=abc&type=recovery&next=https://evil.example");
    expect(auth.verifyOtp).not.toHaveBeenCalled();
    expect(res.headers.get("location")).toBe("https://spector.example/sign-in");
  });
});

describe("proxy", () => {
  it("passes every request through untouched without the hosted database and Supabase's keys", async () => {
    vi.stubEnv("SPECTOR_DATABASE_URL", "");
    const res = await proxy(new NextRequest("https://spector.example/matters"));
    expect(res.headers.get("x-middleware-next")).toBe("1");
    expect(res.headers.get("set-cookie")).toBeNull();
    vi.unstubAllEnvs();
  });
});
