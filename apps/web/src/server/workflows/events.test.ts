// @vitest-environment node
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { ClaimedJob, JobStep } from "@spector/core";
import { decideWorkflowProposal, emitWorkflowEvent, getWorkflowRun, memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * The runner and the recovery routes (F track, slice 3) against a local Postgres with the real migrations and the
 * seeded firm. Dana owns the firm; Sam is an attorney.
 */
let db: LocalDb;
let member: MemberRow | null = null;
vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", () => ({ currentMember: async () => member }));

const recovery = await import("@/app/api/workflows/recovery/route");
const retry = await import("@/app/api/workflows/jobs/[id]/retry/route");
const e2e = await import("@/app/api/workflows/e2e/route");
const { runWorkflowJobs } = await import("./worker");
const { workflowEventsOn } = await import("./events");

const { dana, sam } = SEED.people;
const firmId = SEED.firmId;
let dir: string;
let people: Record<"dana" | "sam", MemberRow>;
let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
const ping = (topic: string) =>
  emitWorkflowEvent(db, { firmId, topic, subjectKind: "stub", subjectId: uuid(), clientId: SEED.clients.bellhaven, matterId: SEED.matters.contractDispute, state: "on", revision: "1", actorId: dana, cause: "test" });
const consumer = (name: string, handle: (job: ClaimedJob) => Promise<JobStep>, maxAttempts = 2) => ({ name, version: 1, label: `Stub ${name}`, topics: [`${name}.ping`], maxAttempts, handle });
const list = async () => ((await (await recovery.GET()).json()) as { jobs: { id: string; consumer: string; lastError: string | null }[] }).jobs;
const post = (id: string) => retry.POST(new Request("http://localhost/x", { method: "POST" }), { params: Promise.resolve({ id }) });

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-events-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  people = { dana: (await memberOf(db, dana, firmId))!, sam: (await memberOf(db, sam, firmId))! };
}, 180_000);
afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});
afterEach(() => {
  vi.unstubAllEnvs();
  member = null;
});

describe("the runner", () => {
  it("runs each job once, and a second worker finds nothing left", async () => {
    const seen: number[] = [];
    const c = consumer("once", async (job) => (seen.push(job.event.id), { do: "done" }));
    await runWorkflowJobs(db, c, { worker: "w1" }); // registers it
    await ping("once.ping");
    await ping("once.ping");
    expect(await runWorkflowJobs(db, c, { worker: "w1" })).toMatchObject({ claimed: 2, done: 2 });
    expect(await runWorkflowJobs(db, c, { worker: "w2" })).toMatchObject({ claimed: 0 });
    expect(new Set(seen).size).toBe(2);
  });

  it("asks a person and carries on only after they decide", async () => {
    const steps: string[] = [];
    const c = consumer("asker", async (job) => {
      if (job.runId) return (steps.push(`decided:${String(job.checkpoint.step)}`), { do: "done" });
      steps.push("ask");
      return { do: "ask", title: "The agreement was signed", items: [{ kind: "task.create", payload: { title: "File the signed copy", assigneeId: dana } }], checkpoint: { step: "asked" } };
    });
    await runWorkflowJobs(db, c, { worker: "w1" });
    await ping("asker.ping");
    expect(await runWorkflowJobs(db, c, { worker: "w1" })).toMatchObject({ claimed: 1, asked: 1 });
    expect(await runWorkflowJobs(db, c, { worker: "w1" })).toMatchObject({ claimed: 0 });
    const runId = (await db.asServer((q) => q.query<{ run_id: string }>("select run_id from public.workflow_jobs where consumer = 'asker'"))).rows[0]!.run_id;
    const proposal = (await getWorkflowRun(db, people.dana, runId))!.proposals[0]!;
    expect(proposal.status).toBe("pending");
    await decideWorkflowProposal(db, people.dana, proposal.id, { revision: 1, requestId: uuid(), decision: "skip" });
    expect(await runWorkflowJobs(db, c, { worker: "w2" })).toMatchObject({ claimed: 1, done: 1 });
    expect(steps).toEqual(["ask", "decided:asked"]);
  });

  it("records a failure by its kind, never its message, and stops at the limit", async () => {
    const c = consumer("flaky", async () => {
      throw new TypeError("the note said: privileged words");
    }, 1);
    await runWorkflowJobs(db, c, { worker: "w1" });
    await ping("flaky.ping");
    expect(await runWorkflowJobs(db, c, { worker: "w1" })).toMatchObject({ claimed: 1, failed: 1 });
    const row = (await db.asServer((q) => q.query<{ status: string; last_error: string }>("select status, last_error from public.workflow_jobs where consumer = 'flaky'"))).rows[0]!;
    expect(row).toEqual({ status: "exhausted", last_error: "TypeError" });
  });
});

describe("the recovery routes", () => {
  it("are 404 while the flag is off, 401 signed out, and 404 for anyone but an owner or admin", async () => {
    expect(workflowEventsOn({})).toBe(false);
    expect(workflowEventsOn({ SPECTOR_WORKFLOW_EVENTS: "1" })).toBe(false);
    member = people.dana;
    expect((await recovery.GET()).status).toBe(404);
    expect((await post(uuid())).status).toBe(404);
    vi.stubEnv("SPECTOR_WORKFLOW_EVENTS", "true");
    member = null;
    expect((await recovery.GET()).status).toBe(401);
    expect((await post(uuid())).status).toBe(401);
    member = people.sam;
    expect((await recovery.GET()).status).toBe(404);
  });

  it("list a stopped job for the owner, and Retry sends it back once", async () => {
    vi.stubEnv("SPECTOR_WORKFLOW_EVENTS", "true");
    member = people.dana;
    const stopped = (await list()).find((j) => j.consumer === "flaky")!;
    expect(stopped.lastError).toBe("TypeError");
    member = people.sam;
    expect((await post(stopped.id)).status).toBe(404);
    member = people.dana;
    const res = await post(stopped.id);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect((await post(stopped.id)).status).toBe(404);
    expect((await post("not-an-id")).status).toBe(404);
    expect((await list()).some((j) => j.id === stopped.id)).toBe(false);
  });

  it("the test-data route is a plain 404 outside Playwright's server", async () => {
    const res = await e2e.POST(new Request("http://localhost/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "stoppedJob", matter: "contractDispute" }) }));
    expect(res.status).toBe(404);
    expect(e2e.GET().status).toBe(404);
  });
});
