import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/docs/e2e/route";
import { e2eDataOn, e2eOp } from "./e2e-data";

/*
 * The test-data route is for Docs' browser tests alone: it answers only in local mode (no SPECTOR_DATABASE_URL)
 * on a server that isn't production, never on Vercel, and only to a request addressed to this computer.
 * Everywhere else it is a plain 404, which says nothing about what it would have done.
 */

const request = (body: unknown, host = "localhost:3200") =>
  new Request(`http://${host}/api/docs/e2e`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Host: host },
    body: JSON.stringify(body),
  });
const row = { op: "row", id: "00000000-0000-4000-8000-000000000000" };

afterEach(() => vi.unstubAllEnvs());

describe("e2eDataOn", () => {
  it("is on in local mode, for this computer", () => {
    expect(e2eDataOn({ NODE_ENV: "development" }, "localhost:3200")).toBe(true);
    expect(e2eDataOn({ NODE_ENV: "development" }, "127.0.0.1:3200")).toBe(true);
  });

  it("is off when the hosted database is asked for", () => {
    expect(
      e2eDataOn(
        { NODE_ENV: "development", SPECTOR_DATABASE_URL: "postgres://u:p@db.example/postgres" },
        "localhost:3200",
      ),
    ).toBe(false);
  });

  it("is off on a production server, and on Vercel", () => {
    expect(e2eDataOn({ NODE_ENV: "production" }, "localhost:3200")).toBe(false);
    expect(e2eDataOn({ NODE_ENV: "development", VERCEL: "1" }, "localhost:3200")).toBe(false);
    expect(e2eDataOn({ NODE_ENV: "production", VERCEL_ENV: "production" }, "localhost:3200")).toBe(
      false,
    );
    expect(e2eDataOn({ NODE_ENV: "production", SPECTOR_ENV: "production" }, "localhost:3200")).toBe(
      false,
    );
  });

  it("is off for a request addressed anywhere but this computer", () => {
    expect(e2eDataOn({ NODE_ENV: "development" }, "spector.example.com")).toBe(false);
    expect(e2eDataOn({ NODE_ENV: "development" }, null)).toBe(false);
  });
});

describe("POST /api/docs/e2e", () => {
  it("is a 404 when the hosted database is asked for", async () => {
    vi.stubEnv("SPECTOR_DATABASE_URL", "postgres://u:p@db.example/postgres");
    const res = await POST(request(row));
    expect(res.status).toBe(404);
    expect(await res.text()).toBe("");
  });

  it("is a 404 on a production server", async () => {
    vi.stubEnv("SPECTOR_DATABASE_URL", "");
    vi.stubEnv("NODE_ENV", "production");
    const res = await POST(request(row));
    expect(res.status).toBe(404);
    expect(await res.text()).toBe("");
  });

  it("is a 404 on Vercel, preview included", async () => {
    vi.stubEnv("SPECTOR_DATABASE_URL", "");
    vi.stubEnv("VERCEL", "1");
    expect((await POST(request(row))).status).toBe(404);
  });

  it("is a 404 for a request addressed to another host, even in local mode", async () => {
    vi.stubEnv("SPECTOR_DATABASE_URL", "");
    expect((await POST(request(row, "spector.example.com"))).status).toBe(404);
  });

  it("in local mode, for this computer, refuses what it doesn't know (400) before it touches a database", async () => {
    vi.stubEnv("SPECTOR_DATABASE_URL", "");
    expect((await POST(request({ op: "drop everything" }))).status).toBe(400);
    expect((await POST(request({ op: "row", id: "not-a-uuid" }))).status).toBe(400);
  });
});

describe("e2eOp", () => {
  it("has no op that runs SQL it is given", () => {
    expect(e2eOp.safeParse({ op: "sql", text: "select 1" }).success).toBe(false);
    expect(e2eOp.safeParse(row).success).toBe(true);
  });
});
