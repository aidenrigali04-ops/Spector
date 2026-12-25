import { afterEach, describe, expect, it, vi } from "vitest";
import * as route from "@/app/api/portal/e2e/route";

/*
 * The portal's test-data route is for its browser tests alone. It has Docs' gate (server/docs/e2e-data.test.ts proves
 * each part of it): anywhere but the local database, on a server Playwright started, it's a plain 404.
 */

const ask = (body: unknown, host = "localhost:3560", headers: Record<string, string> = {}) =>
  route.POST(new Request(`http://${host}/api/portal/e2e`, { method: "POST", headers: { "Content-Type": "application/json", Host: host, ...headers }, body: JSON.stringify(body) }));
const on = (over: Record<string, string> = {}) => {
  for (const [name, value] of Object.entries({ SPECTOR_E2E_DATA: "1", SPECTOR_DATABASE_URL: "", ...over })) vi.stubEnv(name, value);
};

afterEach(() => vi.unstubAllEnvs());

describe("the portal's test-data route", () => {
  it("isn't there on a server Playwright didn't start, with a hosted database, on Vercel, or for another computer or site", async () => {
    const elsewhere: [Record<string, string>, string?, Record<string, string>?][] = [
      [{ SPECTOR_E2E_DATA: "" }],
      [{ SPECTOR_DATABASE_URL: "postgres://u:p@db.example/postgres" }],
      [{ VERCEL: "1" }],
      [{}, "spector.example"],
      [{}, "localhost:3560", { "Sec-Fetch-Site": "cross-site" }],
    ];
    for (const [env, host, headers] of elsewhere) {
      on(env);
      expect((await ask({ op: "open" }, host, headers)).status).toBe(404);
      vi.unstubAllEnvs();
    }
    for (const method of ["GET", "HEAD", "PUT", "PATCH", "DELETE", "OPTIONS"] as const) expect(route[method]().status).toBe(404);
  });

  it("takes only the steps it knows", async () => {
    on();
    expect((await ask({ op: "drop everything" })).status).toBe(400);
    expect((await ask({ op: "invite", client: "Bellhaven Marine Supply Inc.", name: "Marcus Hale", email: "not an address" })).status).toBe(400);
    expect((await ask({ op: "update", matter: "2026-0001", channel: "portal", status: "delivered", body: "It arrived." })).status).toBe(400);
  });
});
