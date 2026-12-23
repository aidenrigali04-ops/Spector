// @vitest-environment node
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * The scoped-reader routes (F track, slice 1) against a local Postgres with the real migrations and the seeded
 * firm. Dana owns the firm; Priya is a paralegal kept off the walled Ridgeway acquisition.
 */
let db: LocalDb;
let member: MemberRow | null = null;
vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", () => ({ currentMember: async () => member }));

const route = await import("@/app/api/workflows/read/route");
const pages = await import("@/app/api/workflows/read/pages/route");
const { workflowReadersOff, workflowReadersOn } = await import("./readers");

const { dana, priya } = SEED.people;
const dispute = SEED.matters.contractDispute;
const ridgeway = SEED.matters.ridgewayAcquisition;
let dir: string;
let people: Record<"dana" | "priya", MemberRow>;
const get = (query: string) => route.GET(new Request(`http://localhost/api/workflows/read?${query}`));
const getPages = (query: string) => pages.GET(new Request(`http://localhost/api/workflows/read/pages?${query}`));

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-readers-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  people = { dana: (await memberOf(db, dana, SEED.firmId))!, priya: (await memberOf(db, priya, SEED.firmId))! };
}, 180_000);
afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});
afterEach(() => {
  vi.unstubAllEnvs();
  member = null;
});
const on = () => vi.stubEnv("SPECTOR_WORKFLOW_READERS", "true");

describe("the switches", () => {
  it("is on only for the word true, and names only real readers as off", () => {
    expect(workflowReadersOn({})).toBe(false);
    expect(workflowReadersOn({ SPECTOR_WORKFLOW_READERS: "1" })).toBe(false);
    expect(workflowReadersOn({ SPECTOR_WORKFLOW_READERS: "true" })).toBe(true);
    expect(workflowReadersOff({ SPECTOR_WORKFLOW_READERS_OFF: " Calendar, nonsense ,docs" })).toEqual(["calendar", "docs"]);
    expect(workflowReadersOff({})).toEqual([]);
  });

  it("the routes expose reading only", () => {
    expect(Object.keys(route)).toEqual(["GET"]);
    expect(Object.keys(pages)).toEqual(["GET"]);
  });
});

describe("GET /api/workflows/read", () => {
  it("answers 404 while off, even to a signed-in member, and before saying 401", async () => {
    member = people.dana;
    expect((await get(`matter=${dispute}`)).status).toBe(404);
    member = null;
    expect((await get(`matter=${dispute}`)).status).toBe(404);
    expect((await getPages(`matter=${dispute}&record=${dispute}&from=1`)).status).toBe(404);
  });

  it("answers 401 signed out and 400 for a query it can't read", async () => {
    on();
    expect((await get(`matter=${dispute}`)).status).toBe(401);
    expect((await getPages(`matter=${dispute}&record=${dispute}&from=1`)).status).toBe(401);
    member = people.dana;
    for (const bad of ["", `matter=${dispute}&client=${SEED.clients.bellhaven}`, "matter=nope", `matter=${dispute}&readers=secrets`, `matter=${dispute}&limit=500`, `matter=${dispute}&cursor=abc`, `matter=${dispute}&readers=tasks&cursor=abc`, `matter=${dispute}&from=2031-02-30`])
      expect((await get(bad)).status, bad).toBe(400);
    expect((await getPages(`matter=${dispute}&record=${dispute}&from=1&to=9`)).status).toBe(400);
  });

  it("reads a matter for a member who can open it, and is never cached", async () => {
    on();
    member = people.dana;
    const res = await get(`matter=${dispute}&readers=client,matter,docs`);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = (await res.json()) as { status: string; scope: { matterId: string }; sections: Record<string, { status: string }>; gaps: unknown[] };
    expect(body.status).toBe("ok");
    expect(body.scope.matterId).toBe(dispute);
    expect(Object.keys(body.sections).sort()).toEqual(["client", "docs", "matter"]);
    expect(body.gaps).toEqual([]);
  });

  it("a walled matter and a missing one answer the same 404", async () => {
    on();
    member = people.priya;
    const walled = await get(`matter=${ridgeway}`);
    const missing = await get("matter=5eed0000-0000-4000-8000-00000000dead");
    expect(walled.status).toBe(404);
    expect(missing.status).toBe(404);
    expect(await walled.json()).toEqual(await missing.json());
    expect((await getPages(`matter=${ridgeway}&record=${dispute}&from=1`)).status).toBe(404);
  });

  it("with the calendar switched off, answers 200 and names the gap", async () => {
    on();
    vi.stubEnv("SPECTOR_WORKFLOW_READERS_OFF", "calendar");
    member = people.dana;
    const body = (await (await get(`matter=${dispute}&readers=calendar,docs`)).json()) as { status: string; gaps: unknown[]; sections: Record<string, { status: string }> };
    expect(body.status).toBe("partial");
    expect(body.gaps).toEqual([{ reader: "calendar", reason: "off" }]);
    expect(body.sections.calendar!.status).toBe("unavailable");
  });
});
