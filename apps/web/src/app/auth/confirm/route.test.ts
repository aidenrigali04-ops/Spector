import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

/** The emailed sign-in link, and proxy.ts's session refresh being off without real sign-in. */

type Answer = { data: { user: { id: string } | null }; error: unknown };
const MEMBER = "11111111-1111-4111-8111-111111111111";
const NOBODY = "22222222-2222-4222-8222-222222222222";
const signedInAs = (id: string): Answer => ({ data: { user: { id } }, error: null });
const auth = {
  verifyOtp: vi.fn<(params: unknown) => Promise<Answer>>(async () => signedInAs(MEMBER)),
  exchangeCodeForSession: vi.fn<(code: string) => Promise<Answer>>(async () => signedInAs(MEMBER)),
};
let on = true;
vi.mock("@/lib/supabase-auth", () => ({ supabaseForRequest: async () => (on ? { auth } : null) }));
// The hosted database: one member (their sign-in is recorded); anyone else is in no firm.
const member = { userId: MEMBER, firmId: "f1" };
const recordSession = vi.fn(async () => undefined);
vi.mock("@/lib/db", () => ({ firmDbFromEnv: async () => ({}) }));
vi.mock("@spector/db", () => ({ firmsOf: async (_db: unknown, id: string) => (id === MEMBER ? [member] : []), recordSession }));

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

  it("verifies a link's token hash: a member goes to the app (recorded), someone in no firm to /sign-in's note", async () => {
    const res = await get("?token_hash=abc&type=email");
    expect(auth.verifyOtp).toHaveBeenCalledWith({ type: "email", token_hash: "abc" });
    expect(res.headers.get("location")).toBe("https://spector.example/");
    expect(recordSession).toHaveBeenCalledWith({}, member, "signed_in");
    auth.verifyOtp.mockResolvedValueOnce(signedInAs(NOBODY));
    expect((await get("?token_hash=abc&type=magiclink")).headers.get("location")).toBe("https://spector.example/sign-in");
  });

  it("a link that didn't work (expired, used, another browser) goes to /sign-in, which says so", async () => {
    auth.verifyOtp.mockResolvedValueOnce({ data: { user: null }, error: { status: 403 } });
    expect((await get("?token_hash=abc&type=email")).headers.get("location")).toBe("https://spector.example/sign-in?link=failed");
    auth.exchangeCodeForSession.mockResolvedValueOnce({ data: { user: null }, error: { status: 400 } });
    expect((await get("?code=xyz")).headers.get("location")).toBe("https://spector.example/sign-in?link=failed");
    expect((await get("")).headers.get("location")).toBe("https://spector.example/sign-in?link=failed");
    expect(recordSession).not.toHaveBeenCalled();
  });

  it("exchanges a default-template code, refuses other link types, and never redirects off-site", async () => {
    await get("?code=xyz&next=https://evil.example");
    expect(auth.exchangeCodeForSession).toHaveBeenCalledWith("xyz");
    const res = await get("?token_hash=abc&type=recovery&next=https://evil.example");
    expect(auth.verifyOtp).not.toHaveBeenCalled();
    expect(res.headers.get("location")).toBe("https://spector.example/sign-in?link=failed");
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
