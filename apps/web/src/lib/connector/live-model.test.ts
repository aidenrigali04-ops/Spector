import { beforeEach, describe, expect, it, vi } from "vitest";

/** The model behind a connector tool's own call: none for a matter whose client declined AI use, asked as it's called. */

const matterClientDeclinedAi = vi.fn();
vi.mock("server-only", () => ({}));
vi.mock("@/server/ai/consent", () => ({ matterClientDeclinedAi: (...a: unknown[]) => matterClientDeclinedAi(...a) }));
vi.mock("@/lib/db", () => ({ firmDbFromEnv: async () => ({ db: true }) }));
vi.mock("@/lib/shared-stores", () => ({ chooseAppSpendStore: () => {}, productionLiveRefusal: async () => null }));
vi.mock("@/lib/work-log", () => ({ workLogged: (model: unknown) => model, flushWorkLog: async () => {} }));
const { liveModelFromEnv } = await import("./live-model");

const member = { userId: "u1", firmId: "f1" };
beforeEach(() => void matterClientDeclinedAi.mockReset().mockResolvedValue(false));

describe("a connector tool's model", () => {
  it("is there for a matter whose client didn't decline, and for the sample", async () => {
    expect(await liveModelFromEnv({})(member, "m1")).not.toBeNull();
    expect(matterClientDeclinedAi).toHaveBeenCalledWith({ db: true }, "f1", "m1");
    expect(await liveModelFromEnv({})(null, "coastline")).not.toBeNull();
    expect(matterClientDeclinedAi).toHaveBeenCalledTimes(1);
  });

  it("isn't there once the client declined, or when that can't be looked up", async () => {
    matterClientDeclinedAi.mockResolvedValue(true);
    expect(await liveModelFromEnv({})(member, "m1")).toBeNull();
    matterClientDeclinedAi.mockRejectedValue(new Error("down"));
    await expect(liveModelFromEnv({})(member, "m1")).rejects.toThrow("down");
  });
});
