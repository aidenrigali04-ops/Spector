import { describe, expect, it, vi } from "vitest";

// Fix round 1: the session secret may call randomBytes, which cacheComponents refuses while prerendering
// (the dev overlay's "Blocking Route" on /). `currentMember` must mark itself request-only first.
const order: string[] = [];
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: "token" }) }) }));
vi.mock("next/server", () => ({
  connection: async () => {
    order.push("connection");
  },
}));
vi.mock("next/navigation", () => ({ redirect: () => {} }));
vi.mock("./local-db", () => ({ localDbOn: () => true, localDbFromEnv: async () => ({}), localDataDir: () => "/tmp" }));
vi.mock("./session", () => ({
  SESSION_COOKIE: "spector_session",
  readSession: () => null,
  sessionSecret: () => {
    order.push("sessionSecret");
    return "x".repeat(32);
  },
}));
vi.mock("@spector/db", () => ({ memberOf: async () => null }));

describe("currentMember", () => {
  it("calls connection() before it reads the session secret", async () => {
    const { currentMember } = await import("./member");
    await currentMember();
    expect(order).toEqual(["connection", "sessionSecret"]);
  });
});
