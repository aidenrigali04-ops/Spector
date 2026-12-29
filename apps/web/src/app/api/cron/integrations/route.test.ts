import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const all = vi.hoisted(() => vi.fn());
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("@/server/crm/hubspot-updates", () => ({ checkHubspotForAll: all }));
const { GET } = await import("./route");

const SECRET = "made-up-schedule-secret";
const ask = (authorization?: string) => GET(new Request("http://localhost/api/cron/integrations", { headers: authorization ? { authorization } : {} }));

beforeEach(() => {
  vi.stubEnv("CRON_SECRET", SECRET);
  all.mockReset().mockResolvedValue({ checked: 2, changed: 1, stopped: 0, failed: 0, waiting: 0 });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("the schedule's check of connected tools", () => {
  it("runs for the schedule alone, with time left for the last check to save", async () => {
    const before = Date.now();
    const answer = await ask(`Bearer ${SECRET}`);
    expect([answer.status, answer.headers.get("cache-control"), await answer.json()]).toEqual([200, "no-store", { hubspot: { checked: 2, changed: 1, stopped: 0, failed: 0, waiting: 0 } }]);
    const until = all.mock.calls[0]![0] as number;
    expect(until).toBeGreaterThan(before);
    expect(until - before).toBeLessThan(200_000);
  });

  it("is refused without the secret, with another one, and where none is set", async () => {
    const said = [await ask(), await ask("Bearer something-else-entirely"), await ask(SECRET)];
    vi.stubEnv("CRON_SECRET", "");
    said.push(await ask("Bearer "));
    // Too short to be one anybody chose with care.
    vi.stubEnv("CRON_SECRET", "short");
    said.push(await ask("Bearer short"));
    expect(said.map((r) => r.status)).toEqual([401, 401, 401, 401, 401]);
    expect(all).not.toHaveBeenCalled();
  });

  it("says only that it failed, and logs no message", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    all.mockRejectedValue(new Error("Tern Marine's phone is 617-555-0100"));
    const answer = await ask(`Bearer ${SECRET}`);
    expect([answer.status, await answer.json()]).toEqual([500, { message: "Failed." }]);
    expect(JSON.stringify(log.mock.calls)).not.toContain("Tern");
  });
});
