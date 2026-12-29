import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { newVerifier, PENDING_COOKIE, writePending } from "@/lib/integrations/pending";

const call = vi.hoisted(() => ({ finishConnection: vi.fn(async () => ({ account: null, expired: false })), currentMember: vi.fn() }));
vi.mock("@/lib/integrations/pipes", () => ({ finishConnection: call.finishConnection, pipesFromEnv: () => ({}) }));
vi.mock("@/lib/member", () => ({ currentMember: call.currentMember }));
import { GET } from "./route";

const dana = { userId: "dana", firmId: "hale" };
const { verifier } = newVerifier();
const started = writePending({ tool: "hubspot", ...dana, state: "s1", verifier });

const come = async (query: string, cookie: string | null = started) => {
  const res = await GET(new NextRequest(`https://spector.example/api/integrations/callback?${query}`, { headers: cookie ? { cookie: `${PENDING_COOKIE}=${cookie}` } : {} }));
  return { to: res.headers.get("location"), cleared: (res.headers.get("set-cookie") ?? "").includes(`${PENDING_COOKIE}=;`), res };
};

beforeEach(() => {
  vi.stubEnv("WORKOS_API_KEY", "sk");
  vi.stubEnv("SPECTOR_INTEGRATIONS", "hubspot");
  call.currentMember.mockResolvedValue(dana);
  call.finishConnection.mockClear();
});
afterEach(() => vi.unstubAllEnvs());

describe("coming back from a tool's consent screen", () => {
  it("saves the connection for the member who started it", async () => {
    const { to, cleared, res } = await come("connect_code=k&state=s1");
    expect(call.finishConnection).toHaveBeenCalledWith({}, { code: "k", verifier, state: "s1" });
    expect(to).toBe("/dashboard?integration=hubspot&result=connected");
    expect(cleared).toBe(true);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("saves nothing for someone else, or the same person in another firm, or nobody", async () => {
    for (const who of [{ ...dana, userId: "ravi" }, { ...dana, firmId: "other" }, null]) {
      call.currentMember.mockResolvedValueOnce(who);
      expect((await come("connect_code=k&state=s1")).to).toBe("/dashboard?integration=hubspot&result=failed");
    }
    expect(call.finishConnection).not.toHaveBeenCalled();
  });

  it("leaves a connection in progress alone when the state isn't its own", async () => {
    expect((await come("connect_code=k&state=other")).cleared).toBe(false);
    expect((await come("error=access_denied")).cleared).toBe(false);
    expect((await come("connect_code=k&state=s1", null)).to).toBe("/dashboard?integration=all&result=failed");
    expect((await come("connect_code=k&state=s1", "nonsense")).to).toBe("/dashboard?integration=all&result=failed");
    expect(call.finishConnection).not.toHaveBeenCalled();
  });

  it("says a cancel is a cancel, and anything else failed", async () => {
    expect((await come("error=access_denied&state=s1")).to).toContain("result=cancelled");
    expect((await come("error=server_error&state=s1")).to).toContain("result=failed");
    expect((await come("state=s1")).to).toContain("result=failed");
    call.finishConnection.mockRejectedValueOnce(new Error("500"));
    expect((await come("connect_code=k&state=s1")).to).toContain("result=failed");
  });

  it("does nothing once the tool is turned off", async () => {
    vi.stubEnv("SPECTOR_INTEGRATIONS", "");
    await come("connect_code=k&state=s1");
    expect(call.finishConnection).not.toHaveBeenCalled();
  });
});
