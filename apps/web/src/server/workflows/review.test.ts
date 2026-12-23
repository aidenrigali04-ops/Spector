// @vitest-environment node
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * The review routes (F track, slice 2) against a local Postgres with the real migrations and the seeded firm.
 * Dana owns the firm; Priya is a paralegal kept off the walled Ridgeway acquisition.
 */
let db: LocalDb;
let member: MemberRow | null = null;
vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", () => ({ currentMember: async () => member }));

const runs = await import("@/app/api/workflows/runs/route");
const run = await import("@/app/api/workflows/runs/[id]/route");
const proposal = await import("@/app/api/workflows/proposals/[id]/route");
const decisions = await import("@/app/api/workflows/proposals/[id]/decisions/route");
const { workflowReviewOn } = await import("./review");

const { dana, priya } = SEED.people;
const dispute = SEED.matters.contractDispute;
const ridgeway = SEED.matters.ridgewayAcquisition;
const MISSING = "5eed0000-0000-4000-8000-00000000dead";
let dir: string;
let people: Record<"dana" | "priya", MemberRow>;
let n = 0;
const key = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
const json = (method: string, body: unknown) => new Request("http://localhost/x", { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const create = (body: unknown) => runs.POST(json("POST", body));
const read = (id: string) => run.GET(new Request("http://localhost/x"), ctx(id));
const edit = (id: string, body: unknown) => proposal.PATCH(json("PATCH", body), ctx(id));
const decide = (id: string, body: unknown) => decisions.POST(json("POST", body), ctx(id));
const task = (title: string) => ({ kind: "task.create", payload: { title, assigneeId: dana } });
const started = async (title: string, matter: string = dispute) => {
  const res = await create({ matter, title: "After the call", items: [task(title)] });
  const { id } = (await res.json()) as { id: string };
  const body = (await (await read(id)).json()) as { run: { proposals: { id: string }[] } };
  return { runId: id, proposalId: body.run.proposals[0]!.id };
};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-review-"));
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
const on = (who: keyof typeof people | null = "dana") => {
  vi.stubEnv("SPECTOR_WORKFLOW_REVIEW", "true");
  member = who ? people[who] : null;
};

describe("the switch", () => {
  it("is on only for the word true", () => {
    expect(workflowReviewOn({})).toBe(false);
    expect(workflowReviewOn({ SPECTOR_WORKFLOW_REVIEW: "yes" })).toBe(false);
    expect(workflowReviewOn({ SPECTOR_WORKFLOW_REVIEW: "true" })).toBe(true);
  });

  it("every route answers 404 while off, before it says 401", async () => {
    member = people.dana;
    const all = async () => [
      (await create({ matter: dispute, title: "t", items: [task("t")] })).status,
      (await read(MISSING)).status,
      (await edit(MISSING, { revision: 1, payload: {} })).status,
      (await decide(MISSING, { revision: 1, requestId: key(), decision: "approve" })).status,
    ];
    expect(await all()).toEqual([404, 404, 404, 404]);
    member = null;
    expect(await all()).toEqual([404, 404, 404, 404]);
  });
});

describe("the routes", () => {
  it("answer 401 signed out", async () => {
    on(null);
    expect((await create({ matter: dispute, title: "t", items: [task("t")] })).status).toBe(401);
    expect((await read(MISSING)).status).toBe(401);
    expect((await edit(MISSING, { revision: 1, payload: {} })).status).toBe(401);
    expect((await decide(MISSING, { revision: 1, requestId: key(), decision: "approve" })).status).toBe(401);
  });

  it("answer 400 for what can't be read, and a decision takes nothing but the three fields", async () => {
    on();
    const { proposalId } = await started("400: a task");
    expect((await create({ title: "t", items: [task("t")] })).status).toBe(400);
    expect((await create({ matter: dispute, title: "t", items: [] })).status).toBe(400);
    expect((await create({ matter: dispute, title: "t", items: [{ kind: "task.create", payload: { title: "t", assigneeId: dana, workspace_id: MISSING } }] })).status).toBe(400);
    expect((await decide(proposalId, { revision: 1, requestId: "nope", decision: "approve" })).status).toBe(400);
    expect((await decide(proposalId, { revision: 1, requestId: key(), decision: "approve", payload: { title: "smuggled" } })).status).toBe(400);
    const bad = await edit(proposalId, { revision: 1, payload: { title: "", assigneeId: dana } });
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: string }).error).toBe("Give the task a title.");
  });

  it("create, read, edit and approve: the edit needs a new decision, and a retry returns the same task", async () => {
    on();
    const made = await create({ matter: dispute, title: "After the call", items: [task("Route: request the log")] });
    expect(made.status).toBe(201);
    expect(made.headers.get("cache-control")).toBe("no-store");
    const { id } = (await made.json()) as { id: string };
    const first = ((await (await read(id)).json()) as { run: { proposals: { id: string; revision: number; status: string }[] } }).run.proposals[0]!;
    expect(first).toMatchObject({ revision: 1, status: "pending" });

    const edited = await edit(first.id, { revision: 1, payload: { title: "Route: request the log and the manifest", assigneeId: dana } });
    expect(edited.status).toBe(200);
    expect(await edited.json()).toEqual({ revision: 2 });
    expect((await decide(first.id, { revision: 1, requestId: key(), decision: "approve" })).status).toBe(409);
    expect((await edit(first.id, { revision: 1, payload: { title: "late", assigneeId: dana } })).status).toBe(409);

    const request = key();
    const a = (await (await decide(first.id, { revision: 2, requestId: request, decision: "approve" })).json()) as { outcome: string; replay: boolean; receipt: { resultId: string } };
    const b = (await (await decide(first.id, { revision: 2, requestId: request, decision: "approve" })).json()) as typeof a;
    expect(a).toMatchObject({ outcome: "applied", replay: false });
    expect(b).toMatchObject({ outcome: "applied", replay: true, receipt: { resultId: a.receipt.resultId } });
    expect((await decide(first.id, { revision: 2, requestId: request, decision: "skip" })).status).toBe(409);
    const tasks = await db.asServer((q) => q.query<{ title: string }>("select title from public.tasks where title like 'Route: %'"));
    expect(tasks.rows).toEqual([{ title: "Route: request the log and the manifest" }]);
  });

  it("a walled run, a missing one and one this member was taken off answer the same 404", async () => {
    on();
    const { runId, proposalId } = await started("Walled: review the bid", ridgeway);
    on("priya");
    const walled = await decide(proposalId, { revision: 1, requestId: key(), decision: "approve" });
    const missing = await decide(MISSING, { revision: 1, requestId: key(), decision: "approve" });
    expect([walled.status, missing.status]).toEqual([404, 404]);
    expect(await walled.json()).toEqual(await missing.json());
    expect((await read(runId)).status).toBe(404);
    expect((await read("not-an-id")).status).toBe(404);
    expect((await edit(proposalId, { revision: 1, payload: { title: "x", assigneeId: dana } })).status).toBe(404);
    expect((await edit(proposalId, { revision: 1, payload: { nonsense: true } })).status).toBe(404);
    expect((await create({ matter: ridgeway, title: "t", items: [task("t")] })).status).toBe(404);
  });

  it("answers 403 when the proposal asks for an attorney", async () => {
    on();
    const res = await create({ matter: dispute, title: "After the call", items: [{ ...task("Role: send the demand"), requiredRole: "attorney" }] });
    const { id } = (await res.json()) as { id: string };
    const p = ((await (await read(id)).json()) as { run: { proposals: { id: string }[] } }).run.proposals[0]!;
    on("priya");
    expect((await decide(p.id, { revision: 1, requestId: key(), decision: "approve" })).status).toBe(403);
  });
});
