import { afterEach, describe, expect, it, vi } from "vitest";
import * as route from "@/app/api/docs/e2e/route";
import { e2eDataOn, e2eOp, e2eRequestAllowed } from "./e2e-data";

const { POST } = route;

/*
 * The test-data route is for Docs' browser tests alone: it answers only in local mode (no SPECTOR_DATABASE_URL)
 * on a server that Playwright started (SPECTOR_E2E_DATA=1), that isn't production, never on Vercel, only to a
 * request addressed to this computer, only with a JSON body, and never from another site. Everywhere else it is
 * a plain 404, which says nothing about what it would have done.
 */

/** What Playwright's web server runs with: development, no hosted database, and the test-data flag. */
const LOCAL = { NODE_ENV: "development", SPECTOR_E2E_DATA: "1" };

const request = (body: unknown, host = "localhost:3200", headers: Record<string, string> = {}) =>
  new Request(`http://${host}/api/docs/e2e`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Host: host, ...headers },
    body: JSON.stringify(body),
  });
const row = { op: "row", id: "00000000-0000-4000-8000-000000000000" };

afterEach(() => vi.unstubAllEnvs());

describe("e2eDataOn", () => {
  it("is on in local mode, for this computer, on the Playwright server", () => {
    expect(e2eDataOn(LOCAL, "localhost:3200")).toBe(true);
    expect(e2eDataOn(LOCAL, "127.0.0.1:3200")).toBe(true);
  });

  it("is off unless Playwright's web server set SPECTOR_E2E_DATA, as on an everyday pnpm dev", () => {
    expect(e2eDataOn({ NODE_ENV: "development" }, "localhost:3200")).toBe(false);
    expect(e2eDataOn({ NODE_ENV: "development", SPECTOR_E2E_DATA: "" }, "localhost:3200")).toBe(
      false,
    );
    expect(e2eDataOn({ NODE_ENV: "development", SPECTOR_E2E_DATA: "0" }, "localhost:3200")).toBe(
      false,
    );
  });

  it("is off when the hosted database is asked for", () => {
    expect(
      e2eDataOn(
        { ...LOCAL, SPECTOR_DATABASE_URL: "postgres://u:p@db.example/postgres" },
        "localhost:3200",
      ),
    ).toBe(false);
  });

  it("is off on a production server, and on Vercel", () => {
    expect(e2eDataOn({ ...LOCAL, NODE_ENV: "production" }, "localhost:3200")).toBe(false);
    expect(e2eDataOn({ ...LOCAL, VERCEL: "1" }, "localhost:3200")).toBe(false);
    expect(
      e2eDataOn({ ...LOCAL, NODE_ENV: "production", VERCEL_ENV: "production" }, "localhost:3200"),
    ).toBe(false);
    expect(
      e2eDataOn({ ...LOCAL, NODE_ENV: "production", SPECTOR_ENV: "production" }, "localhost:3200"),
    ).toBe(false);
  });

  it("is off for a request addressed anywhere but this computer", () => {
    expect(e2eDataOn(LOCAL, "spector.example.com")).toBe(false);
    expect(e2eDataOn(LOCAL, null)).toBe(false);
  });
});

describe("e2eRequestAllowed", () => {
  const h = (init: Record<string, string>) =>
    new Headers({ host: "localhost:3200", "content-type": "application/json", ...init });

  it("lets the tests' own requests in: JSON from Node, with no sec-fetch headers", () => {
    expect(e2eRequestAllowed(LOCAL, h({}))).toBe(true);
    expect(e2eRequestAllowed(LOCAL, h({ "content-type": "application/json; charset=utf-8" }))).toBe(
      true,
    );
    expect(e2eRequestAllowed(LOCAL, h({ "sec-fetch-site": "same-origin" }))).toBe(true);
  });

  it("refuses anything but JSON, which a page can send without a preflight", () => {
    expect(e2eRequestAllowed(LOCAL, h({ "content-type": "text/plain" }))).toBe(false);
    expect(
      e2eRequestAllowed(LOCAL, h({ "content-type": "application/x-www-form-urlencoded" })),
    ).toBe(false);
    expect(e2eRequestAllowed(LOCAL, new Headers({ host: "localhost:3200" }))).toBe(false);
  });

  it("refuses a cross-site request, and a same-site one unless its Origin is this computer", () => {
    expect(e2eRequestAllowed(LOCAL, h({ "sec-fetch-site": "cross-site" }))).toBe(false);
    expect(
      e2eRequestAllowed(
        LOCAL,
        h({ "sec-fetch-site": "cross-site", origin: "http://localhost:3000" }),
      ),
    ).toBe(false);
    expect(e2eRequestAllowed(LOCAL, h({ "sec-fetch-site": "same-site" }))).toBe(false);
    expect(
      e2eRequestAllowed(
        LOCAL,
        h({ "sec-fetch-site": "same-site", origin: "https://evil.example" }),
      ),
    ).toBe(false);
    expect(
      e2eRequestAllowed(
        LOCAL,
        h({ "sec-fetch-site": "same-site", origin: "http://localhost:3000" }),
      ),
    ).toBe(true);
  });

  it("refuses without the flag", () => {
    expect(e2eRequestAllowed({ NODE_ENV: "development" }, h({}))).toBe(false);
  });
});

describe("POST /api/docs/e2e", () => {
  it("is a 404 when the hosted database is asked for", async () => {
    vi.stubEnv("SPECTOR_E2E_DATA", "1");
    vi.stubEnv("SPECTOR_DATABASE_URL", "postgres://u:p@db.example/postgres");
    const res = await POST(request(row));
    expect(res.status).toBe(404);
    expect(await res.text()).toBe("");
  });

  it("is a 404 on a production server", async () => {
    vi.stubEnv("SPECTOR_E2E_DATA", "1");
    vi.stubEnv("SPECTOR_DATABASE_URL", "");
    vi.stubEnv("NODE_ENV", "production");
    const res = await POST(request(row));
    expect(res.status).toBe(404);
    expect(await res.text()).toBe("");
  });

  it("is a 404 on Vercel, preview included", async () => {
    vi.stubEnv("SPECTOR_E2E_DATA", "1");
    vi.stubEnv("SPECTOR_DATABASE_URL", "");
    vi.stubEnv("VERCEL", "1");
    expect((await POST(request(row))).status).toBe(404);
  });

  it("is a 404 for a request addressed to another host, even in local mode", async () => {
    vi.stubEnv("SPECTOR_E2E_DATA", "1");
    vi.stubEnv("SPECTOR_DATABASE_URL", "");
    expect((await POST(request(row, "spector.example.com"))).status).toBe(404);
  });

  it("is a 404 without the Playwright flag: an everyday pnpm dev doesn't serve it", async () => {
    vi.stubEnv("SPECTOR_E2E_DATA", "");
    vi.stubEnv("SPECTOR_DATABASE_URL", "");
    expect((await POST(request(row))).status).toBe(404);
  });

  it("is a 404 for text/plain, a cross-site request, and a same-site one from another origin", async () => {
    vi.stubEnv("SPECTOR_E2E_DATA", "1");
    vi.stubEnv("SPECTOR_DATABASE_URL", "");
    const from = (headers: Record<string, string>) => POST(request(row, "localhost:3200", headers));
    expect((await from({ "Content-Type": "text/plain" })).status).toBe(404);
    expect((await from({ "Sec-Fetch-Site": "cross-site" })).status).toBe(404);
    expect(
      (await from({ "Sec-Fetch-Site": "same-site", Origin: "https://evil.example" })).status,
    ).toBe(404);
  });

  it("in local mode, for this computer, refuses what it doesn't know (400) before it touches a database", async () => {
    vi.stubEnv("SPECTOR_E2E_DATA", "1");
    vi.stubEnv("SPECTOR_DATABASE_URL", "");
    expect((await POST(request({ op: "drop everything" }))).status).toBe(400);
    expect((await POST(request({ op: "row", id: "not-a-uuid" }))).status).toBe(400);
    expect((await POST(request({ op: "deleteDocuments", titleStartsWith: "" }))).status).toBe(400);
  });
});

describe("the route's other methods", () => {
  it("answer 404, not Next's 405, so the route doesn't show itself", async () => {
    for (const method of [
      route.GET,
      route.HEAD,
      route.PUT,
      route.PATCH,
      route.DELETE,
      route.OPTIONS,
    ]) {
      const res = method();
      expect(res.status).toBe(404);
      expect(await res.text()).toBe("");
    }
  });
});

describe("e2eOp", () => {
  it("has no op that runs SQL it is given", () => {
    expect(e2eOp.safeParse({ op: "sql", text: "select 1" }).success).toBe(false);
    expect(e2eOp.safeParse(row).success).toBe(true);
  });

  it("deletes documents only by ids or by a title prefix that isn't empty", () => {
    expect(e2eOp.safeParse({ op: "deleteDocuments", titleStartsWith: "" }).success).toBe(false);
    expect(e2eOp.safeParse({ op: "deleteDocuments", titleStartsWith: "e2e " }).success).toBe(true);
  });
});
