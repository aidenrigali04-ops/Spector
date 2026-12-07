import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

/** The retired emailed-link address, and proxy.ts's session refresh being off without real sign-in. */

// Any Supabase call here would use up a code: none may happen.
const supabaseForRequest = vi.fn();
const supabaseAuthCall = vi.fn();
let on = true;
vi.mock("@/lib/supabase-auth", () => ({ supabaseAuthOn: () => on, supabaseForRequest, supabaseAuthCall }));

const { GET } = await import("./route");
const { proxy } = await import("@/proxy");

const get = (query: string) => GET(new NextRequest(`https://spector.example/auth/confirm${query}`));

afterEach(() => {
  on = true;
  vi.clearAllMocks();
});

describe("/auth/confirm (retired)", () => {
  it("is not found without real sign-in", () => {
    on = false;
    expect(get("?token_hash=t&type=email").status).toBe(404);
  });

  it("a GET uses up nothing: no Supabase call, whatever the link carries, and it says how to sign in now", () => {
    for (const query of ["?token_hash=abc&type=email", "?token_hash=abc&type=magiclink", "?code=xyz", "", "?next=https://evil.example"]) {
      const res = get(query);
      expect(res.headers.get("location"), query).toBe("https://spector.example/sign-in?link=retired");
    }
    expect(supabaseForRequest).not.toHaveBeenCalled();
    expect(supabaseAuthCall).not.toHaveBeenCalled();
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
