import { afterEach, beforeEach, expect, it, vi } from "vitest";

const work = vi.hoisted(() => ({ settle: vi.fn(async () => 1), refunds: vi.fn(async () => 2), disputes: vi.fn(async () => 3), email: vi.fn(async () => 4) }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("@/server/billing/payments", () => ({ settleDueTransfers: work.settle, workRefunds: work.refunds }));
vi.mock("@/server/billing/disputes", () => ({ workDisputes: work.disputes }));
vi.mock("@/server/billing/email", () => ({ runBillingEmail: work.email }));
const { GET } = await import("./route");

const SECRET = "made-up-schedule-secret";
const ask = (authorization?: string) => GET(new Request("http://localhost/api/cron/billing", { headers: authorization ? { authorization } : {} }));
beforeEach(() => vi.stubEnv("CRON_SECRET", SECRET));
afterEach(() => vi.unstubAllEnvs());

it("does billing's work for the schedule alone", async () => {
  expect([(await ask()).status, (await ask("Bearer something-else-entirely")).status]).toEqual([401, 401]);
  vi.stubEnv("CRON_SECRET", "");
  expect((await ask("Bearer ")).status).toBe(401);
  for (const done of Object.values(work)) expect(done).not.toHaveBeenCalled();
  vi.stubEnv("CRON_SECRET", SECRET);
  const answer = await ask(`Bearer ${SECRET}`);
  expect([answer.status, await answer.json()]).toEqual([200, { settled: 1, refunds: 2, disputes: 3, email: 4 }]);
});
