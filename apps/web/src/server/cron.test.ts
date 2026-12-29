import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const compared = vi.hoisted(() => vi.fn());
vi.mock("node:crypto", async (original) => {
  const real = await original<typeof import("node:crypto")>();
  return { ...real, timingSafeEqual: compared.mockImplementation(real.timingSafeEqual) };
});
const { fromSchedule } = await import("./cron");

const SECRET = "made-up-schedule-secret";
const sent = (authorization?: string) => fromSchedule(new Request("http://localhost/api/cron/x", { headers: authorization === undefined ? {} : { authorization } }));

beforeEach(() => {
  vi.stubEnv("CRON_SECRET", SECRET);
  compared.mockClear();
});
afterEach(() => vi.unstubAllEnvs());

describe("whether a request is the schedule's", () => {
  it("is with the secret, and only as a bearer", () => {
    expect([sent(`Bearer ${SECRET}`), sent(SECRET), sent(`Basic ${SECRET}`), sent(""), sent()]).toEqual([true, false, false, false, false]);
  });

  it("is compared in the same time wherever another one differs", () => {
    const another = [`Bearer X${SECRET.slice(1)}`, `Bearer ${SECRET.slice(0, -1)}X`];
    expect(another.map(sent)).toEqual([false, false]);
    expect(compared).toHaveBeenCalledTimes(2);
    // Letters that take two bytes don't make it throw.
    expect(sent(`Bearer ${SECRET.slice(0, -1)}é`)).toBe(false);
  });

  it("is nobody's where no secret is set, or one too short to be a secret", () => {
    for (const secret of [undefined, "", "   ", "short"]) {
      vi.stubEnv("CRON_SECRET", secret);
      expect([sent(`Bearer ${secret ?? ""}`), sent("Bearer undefined"), sent("Bearer"), sent()]).toEqual([false, false, false, false]);
    }
  });
});
