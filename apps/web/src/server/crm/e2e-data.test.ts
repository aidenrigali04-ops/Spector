import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import * as route from "@/app/api/crm/e2e/route";
import { localDataDir } from "@/lib/local-db";
import { readSession, SESSION_COOKIE, sessionSecret } from "@/lib/session";
import { crmE2eOp } from "./e2e-data";

const { POST } = route;

/*
 * The Clients test-data route is for the acceptance list's browser tests alone (e2e/acceptance-*.spec.ts). It has
 * Docs' gate: local mode, a server Playwright started, this computer, JSON, never another site; anywhere else a
 * plain 404. In it, it plants the seeded book of business (Hale & Ortiz LLP, 150 clients, and Northgate Law PLLC
 * on its first day), signs a seeded person in, and reads what a test needs to work out what it expects.
 */

const request = (body: unknown, host = "localhost:3400", headers: Record<string, string> = {}) =>
  new Request(`http://${host}/api/crm/e2e`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Host: host, ...headers },
    body: JSON.stringify(body),
  });

const on = () => {
  vi.stubEnv("SPECTOR_E2E_DATA", "1");
  vi.stubEnv("SPECTOR_DATABASE_URL", "");
};

const call = async (body: unknown) => {
  const res = await POST(request(body));
  return { res, json: (await res.json()) as { result?: unknown; error?: string } };
};

afterEach(() => vi.unstubAllEnvs());

describe("POST /api/crm/e2e: the gate", () => {
  it("is a 404 unless Playwright's server set SPECTOR_E2E_DATA, and when the hosted database is asked for", async () => {
    vi.stubEnv("SPECTOR_E2E_DATA", "");
    vi.stubEnv("SPECTOR_DATABASE_URL", "");
    expect((await POST(request({ op: "seed" }))).status).toBe(404);
    vi.stubEnv("SPECTOR_E2E_DATA", "1");
    vi.stubEnv("SPECTOR_DATABASE_URL", "postgres://u:p@db.example/postgres");
    expect((await POST(request({ op: "seed" }))).status).toBe(404);
  });

  it("is a 404 on Vercel, for another computer, and from another site", async () => {
    on();
    vi.stubEnv("VERCEL", "1");
    expect((await POST(request({ op: "seed" }))).status).toBe(404);
    vi.unstubAllEnvs();
    on();
    expect((await POST(request({ op: "seed" }, "spector.example"))).status).toBe(404);
    expect((await POST(request({ op: "seed" }, "localhost:3400", { "Sec-Fetch-Site": "cross-site" }))).status).toBe(404);
  });

  it("refuses what it doesn't know (400) before it touches a database", async () => {
    on();
    expect((await POST(request({ op: "drop everything" }))).status).toBe(400);
    expect((await POST(request({ op: "signIn", email: "not an email" }))).status).toBe(400);
    expect((await POST(request({ op: "indexRows", view: "profiles" }))).status).toBe(400);
  });

  it("answers only POST", async () => {
    for (const method of ["GET", "HEAD", "PUT", "PATCH", "DELETE", "OPTIONS"] as const) {
      expect((await route[method]()).status).toBe(404);
    }
  });
});

describe("crmE2eOp", () => {
  it("knows the acceptance list's operations, and no others", () => {
    expect(crmE2eOp.safeParse({ op: "seed" }).success).toBe(true);
    expect(crmE2eOp.safeParse({ op: "signIn", email: "rachel.lee@haleortiz.example" }).success).toBe(true);
    expect(crmE2eOp.safeParse({ op: "memberId", email: "rachel.lee@haleortiz.example" }).success).toBe(true);
    expect(crmE2eOp.safeParse({ op: "indexRows", view: "client_index" }).success).toBe(true);
    expect(crmE2eOp.safeParse({ op: "indexRows", view: "matter_index", firm: "Northgate Law PLLC" }).success).toBe(true);
    expect(crmE2eOp.safeParse({ op: "clientId", name: "Acme Corp" }).success).toBe(true);
    expect(crmE2eOp.safeParse({ op: "indexRows", view: "client_index", firm: "Another LLP" }).success).toBe(false);
    expect(crmE2eOp.safeParse({ op: "sql", text: "select 1" }).success).toBe(false);
  });
});

describe("POST /api/crm/e2e: in local mode", () => {
  let seeded: { firmId: string; secondFirmId: string };

  beforeAll(async () => {
    vi.stubEnv("SPECTOR_E2E_DATA", "1");
    vi.stubEnv("SPECTOR_DATABASE_URL", "");
    const { res, json } = await call({ op: "seed" });
    expect(res.status).toBe(200);
    seeded = json.result as typeof seeded;
    vi.unstubAllEnvs();
  }, 180_000);

  it("plants Hale & Ortiz's 150 clients once: seeding again adds nothing", async () => {
    on();
    const again = await call({ op: "seed" });
    expect(again.json.result).toMatchObject({ firmId: seeded.firmId, secondFirmId: seeded.secondFirmId, added: [] });
    const rows = (await call({ op: "indexRows", view: "client_index" })).json.result as { name: string }[];
    expect(rows).toHaveLength(150);
    expect(rows.map((r) => r.name)).toContain("Acme Corp");
    expect((await call({ op: "indexRows", view: "client_index", firm: "Northgate Law PLLC" })).json.result).toEqual([]);
  }, 60_000);

  it("signs a seeded person in at their firm, with the session cookie the app reads", async () => {
    on();
    const rachel = (await call({ op: "memberId", email: "rachel.lee@haleortiz.example" })).json.result as string;
    const res = await POST(request({ op: "signIn", email: "rachel.lee@haleortiz.example" }));
    expect(res.status).toBe(200);
    const cookie = res.headers.getSetCookie().find((c) => c.startsWith(`${SESSION_COOKIE}=`));
    expect(cookie).toMatch(/HttpOnly/i);
    const token = decodeURIComponent(cookie!.split(";")[0]!.slice(SESSION_COOKIE.length + 1));
    const claims = readSession(token, sessionSecret(process.env, localDataDir(process.env)), Math.floor(Date.now() / 1000));
    expect(claims).toMatchObject({ uid: rachel, fid: seeded.firmId });
  });

  it("signs Northgate's owner in at Northgate", async () => {
    on();
    const res = await POST(request({ op: "signIn", email: "avery.chen@northgatelaw.example" }));
    const cookie = res.headers.getSetCookie().find((c) => c.startsWith(`${SESSION_COOKIE}=`))!;
    const token = decodeURIComponent(cookie.split(";")[0]!.slice(SESSION_COOKIE.length + 1));
    expect(readSession(token, sessionSecret(process.env, localDataDir(process.env)), Math.floor(Date.now() / 1000))).toMatchObject({
      fid: seeded.secondFirmId,
    });
  });

  it("won't sign in someone who isn't at a firm, and sets no cookie", async () => {
    on();
    const res = await POST(request({ op: "signIn", email: "nobody@nowhere.example" }));
    expect(res.status).toBe(400);
    expect(res.headers.getSetCookie()).toEqual([]);
  });

  it("finds a client by name at Hale & Ortiz, and says when there isn't exactly one", async () => {
    on();
    expect((await call({ op: "clientId", name: "Acme Corp" })).json.result).toMatch(/^[0-9a-f-]{36}$/);
    expect((await call({ op: "clientId", name: "No Such Client" })).res.status).toBe(400);
  });
});
