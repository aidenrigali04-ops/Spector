import { beforeEach, describe, expect, it, vi } from "vitest";

/** Disconnecting HubSpot: updates go off before the connection ends, so nobody is told that what they ended has stopped. */
const done: string[] = [];
const updates = { on: true, saves: true };
let ends = true;
vi.mock("@/server/viewer", () => ({ getViewer: async () => ({ id: "u1", role: "attorney", firm: { id: "f1", timezone: "UTC" } }) }));
vi.mock("@/server/crm/hubspot-updates", () => ({
  updatesMember: () => ({ userId: "u1", firmId: "f1" }),
  readUpdates: async () => ({ on: updates.on }),
  setUpdates: async (_: unknown, on: boolean) => {
    done.push(on ? "on" : "off");
    return updates.saves ? { ok: true, now: null } : { ok: false, keeper: null };
  },
}));
vi.mock("./pipes", () => ({
  pipesFromEnv: () => ({}),
  endConnection: async () => {
    done.push("end");
    if (!ends) throw new Error("no answer");
  },
}));
process.env.WORKOS_API_KEY = "sk_test_stand_in";
process.env.SPECTOR_INTEGRATIONS = "hubspot";
const { disconnectTool } = await import("./actions");

beforeEach(() => {
  done.length = 0;
  Object.assign(updates, { on: true, saves: true });
  ends = true;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("disconnecting HubSpot", () => {
  it("turns updates off, then ends the connection", async () => {
    expect(await disconnectTool("hubspot")).toEqual({ ok: true });
    expect(done).toEqual(["off", "end"]);
  });

  it("leaves both as they were when either can't be done", async () => {
    ends = false;
    expect(await disconnectTool("hubspot")).toEqual({ ok: false });
    expect(done).toEqual(["off", "end", "on"]);
    done.length = 0;
    updates.on = false;
    expect(await disconnectTool("hubspot")).toEqual({ ok: false });
    expect(done).toEqual(["off", "end"]);
    done.length = 0;
    updates.saves = false;
    expect(await disconnectTool("hubspot")).toEqual({ ok: false });
    expect(done).toEqual(["off"]);
  });

  it("does nothing for a tool that isn't turned on", async () => {
    expect(await disconnectTool("gmail")).toEqual({ ok: false });
    expect(done).toEqual([]);
  });
});
