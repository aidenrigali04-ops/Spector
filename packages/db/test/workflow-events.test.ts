import type { ProposalItem } from "@spector/core";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  askWorkflowJob,
  checkpointWorkflowJob,
  claimWorkflowJob,
  createWorkflowRun,
  decideWorkflowProposal,
  emitWorkflowEvent,
  failWorkflowJob,
  finishWorkflowJob,
  getWorkflowRun,
  listRecoveryJobs,
  retryWorkflowJob,
  SEED,
  setWorkflowConsumer,
  stopWorkflowClaims,
  type SpectorDb,
} from "../src";
import { asUser, createTestDb, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * F track, slice 3: durable events and resume. A stub consumer listens for an agreement's status. Dana owns the
 * firm, Sam is an attorney, Priya a paralegal on the lease renewal's team.
 */
const { dana, sam, priya } = SEED.people;
const firmId = SEED.firmId;
const bellhaven = SEED.clients.bellhaven;
const dispute = SEED.matters.contractDispute;
const lease = SEED.matters.leaseRenewal;
const as = (userId: string) => ({ userId, firmId });

let pg: TestPg;
let db: SpectorDb;
let n = 0;
let stub = "";
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
const rows = async <T>(sql: string, params: unknown[] = []) => (await pg.query<T>(sql, params)).rows;
const job = async (id: string) => (await rows<Record<string, unknown>>("select * from public.workflow_jobs where id = $1", [id]))[0]!;
const jobsOf = (consumer: string) => rows<{ id: string; status: string; reason: string | null }>("select id, status, reason from public.workflow_jobs where consumer = $1 order by created_at, id", [consumer]);
const codeOf = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (err) {
    return (err as { code?: string }).code ?? String(err);
  }
};
/** An agreement on the dispute, in the state given. */
const agreement = async (status: string) => {
  const src = (await rows<{ id: string }>("select id from public.agreements where workspace_id = $1 order by id limit 1", [firmId]))[0]!.id;
  return { id: src, status: (await rows<{ status: string }>("update public.agreements set status = $2 where id = $1 returning status", [src, status]))[0]!.status };
};
const report = (subjectId: string, state: string, revision: string, over: Partial<Parameters<typeof emitWorkflowEvent>[1]> = {}) =>
  emitWorkflowEvent(db, { firmId, topic: "agreement.status", subjectKind: "agreement", subjectId, clientId: bellhaven, matterId: dispute, state, revision, actorId: dana, cause: "test", ...over });
/** A note nothing can read the state of (an unknown kind), so only the event order decides. */
const ping = (over: Partial<Parameters<typeof emitWorkflowEvent>[1]> = {}) =>
  emitWorkflowEvent(db, { firmId, topic: "stub.ping", subjectKind: "stub", subjectId: uuid(), clientId: bellhaven, matterId: dispute, state: "on", revision: "1", actorId: dana, cause: "test", ...over });

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
});

beforeEach(async () => {
  stub = `stub-${++n}`;
  await stopWorkflowClaims(db, false);
  await setWorkflowConsumer(db, { name: stub, version: 1, label: "Follow-up after a signed agreement", topics: ["agreement.status", "stub.ping"], maxAttempts: 2 });
});

describe("an event", () => {
  it("is one row however often the same change is reported, and one job per consumer", async () => {
    const a = await agreement("completed");
    const first = await report(a.id, "completed", "7");
    expect(first).toBeGreaterThan(0);
    expect(await report(a.id, "completed", "7")).toBeNull();
    expect((await jobsOf(stub)).map((j) => j.status)).toEqual(["queued"]);
    const e = (await rows<Record<string, unknown>>("select * from public.workflow_events where id = $1", [first]))[0]!;
    expect(e).toMatchObject({ topic: "agreement.status", subject_kind: "agreement", subject_id: a.id, state: "completed", revision: "7", actor_id: dana, cause: "test" });
    // Ids, states and revisions only: nothing in the row can hold a document's text.
    expect(Object.keys(e).sort()).toEqual(
      ["actor_id", "cause", "cause_id", "client_id", "dedupe_key", "id", "matter_id", "occurred_at", "previous_revision", "previous_state", "revision", "state", "subject_id", "subject_kind", "topic", "workspace_id"],
    );
    expect(await codeOf(report(a.id, "x".repeat(41), "8"))).toBe("23514");
  });

  it("is written with the change itself when a proposal is approved", async () => {
    await setWorkflowConsumer(db, { name: stub, version: 1, label: "Follow-up", topics: ["task.created"] });
    const items: ProposalItem[] = [{ kind: "task.create", payload: { title: "Chase the delivery log", assigneeId: dana } }];
    const made = await createWorkflowRun(db, as(dana), { matterId: dispute, title: "After the call", items });
    if (made.status !== "ok") throw new Error(made.status);
    const prop = (await getWorkflowRun(db, as(dana), made.id))!.proposals[0]!;
    const res = await decideWorkflowProposal(db, as(dana), prop.id, { revision: 1, requestId: uuid(), decision: "approve" });
    if (res.status !== "ok" || res.result.outcome !== "applied") throw new Error("not applied");
    const e = await rows<Record<string, unknown>>("select * from public.workflow_events where subject_id = $1", [res.result.receipt.resultId]);
    expect(e).toHaveLength(1);
    expect(e[0]).toMatchObject({ topic: "task.created", subject_kind: "task", state: "created", actor_id: dana, cause: "workflow_receipt", cause_id: res.result.receipt.id, matter_id: dispute });
    const claimed = (await claimWorkflowJob(db, stub, 1, "w1"))!;
    expect(claimed.event).toMatchObject({ topic: "task.created", subjectId: res.result.receipt.resultId, actorId: dana });
    expect(claimed.onBehalfOf).toBe(dana);
  });

  it("a new consumer version gets its own job for the same event", async () => {
    await setWorkflowConsumer(db, { name: stub, version: 2, label: "Follow-up", topics: ["stub.ping"] });
    await ping();
    expect((await claimWorkflowJob(db, stub, 1, "w1"))!.attempt).toBe(1);
    expect((await claimWorkflowJob(db, stub, 2, "w1"))!.attempt).toBe(1);
    expect(await claimWorkflowJob(db, stub, 2, "w2")).toBeNull();
  });
});

describe("superseded work", () => {
  it("signed twice, then an earlier status arriving late: exactly one run survives", async () => {
    const a = await agreement("completed");
    await report(a.id, "completed", "3", { previousState: "viewed", previousRevision: "2" });
    await report(a.id, "completed", "3", { previousState: "viewed", previousRevision: "2" });
    await report(a.id, "viewed", "2", { previousState: "sent", previousRevision: "1" });
    const ran: string[] = [];
    for (let j = await claimWorkflowJob(db, stub, 1, "w1"); j; j = await claimWorkflowJob(db, stub, 1, "w1")) {
      ran.push(j.event.state!);
      expect(await finishWorkflowJob(db, j.id, "w1", "done")).toBe(true);
    }
    expect(ran).toEqual(["completed"]);
    expect((await jobsOf(stub)).map((j) => [j.status, j.reason])).toEqual([
      ["done", null],
      ["skipped", "superseded"],
    ]);
  });

  it("a job whose record has since moved on is skipped and says why", async () => {
    const a = await agreement("sent");
    await report(a.id, "sent", "1");
    await agreement("viewed");
    expect(await claimWorkflowJob(db, stub, 1, "w1")).toBeNull();
    expect((await jobsOf(stub)).map((j) => [j.status, j.reason])).toEqual([["skipped", "superseded"]]);
  });

  it("where the state can't be read, the newest event about the record wins", async () => {
    const subjectId = uuid();
    await ping({ subjectId, state: "on", revision: "1" });
    await ping({ subjectId, state: "off", revision: "2" });
    const j = (await claimWorkflowJob(db, stub, 1, "w1"))!;
    expect(j.event.state).toBe("off");
    expect((await jobsOf(stub)).map((x) => x.status)).toEqual(["skipped", "running"]);
  });
});

describe("a lease", () => {
  it("a worker killed between its commit and its acknowledgement is resumed by another, from the checkpoint", async () => {
    await ping();
    const first = (await claimWorkflowJob(db, stub, 1, "w1", 30))!;
    expect(await checkpointWorkflowJob(db, first.id, "w1", { step: "saved", resultId: "r-1" })).toBe("ok");
    // While w1 holds the lease nobody else gets the job.
    expect(await claimWorkflowJob(db, stub, 1, "w2")).toBeNull();
    // w1 dies. Its lease runs out.
    await pg.query("update public.workflow_jobs set lease_until = now() - interval '1 second' where id = $1", [first.id]);
    const second = (await claimWorkflowJob(db, stub, 1, "w2"))!;
    expect(second).toMatchObject({ id: first.id, attempt: 2, checkpoint: { step: "saved", resultId: "r-1" } });
    // w1 comes back from the dead: everything it tries is refused, and w2's result stands.
    expect(await finishWorkflowJob(db, first.id, "w1", "done")).toBe(false);
    expect(await checkpointWorkflowJob(db, first.id, "w1", { step: "again" })).toBe("lost");
    expect(await failWorkflowJob(db, first.id, "w1", "boom")).toBe("lost");
    expect(await finishWorkflowJob(db, second.id, "w2", "done")).toBe(true);
    expect(await job(first.id)).toMatchObject({ status: "done", attempts: 2, checkpoint: { step: "saved", resultId: "r-1" }, lease_owner: null });
  });

  it("a job put down until a time is picked up when the time comes, with its checkpoint", async () => {
    await ping();
    const j = (await claimWorkflowJob(db, stub, 1, "w1"))!;
    expect(await checkpointWorkflowJob(db, j.id, "w1", { step: "sent" }, { waitSeconds: 3600 })).toBe("ok");
    expect(await job(j.id)).toMatchObject({ status: "waiting", waiting_for: "time", lease_owner: null });
    expect(await claimWorkflowJob(db, stub, 1, "w2")).toBeNull();
    await pg.query("update public.workflow_jobs set wait_until = now() - interval '1 second' where id = $1", [j.id]);
    expect(await claimWorkflowJob(db, stub, 1, "w2")).toMatchObject({ id: j.id, attempt: 1, checkpoint: { step: "sent" } });
  });

  it("coming back from a wait is the same try, and the time waited is not counted", async () => {
    await setWorkflowConsumer(db, { name: stub, version: 1, label: "Follow-up", topics: ["stub.ping"], maxAttempts: 1, maxElapsedSeconds: 60 });
    await ping();
    const j = (await claimWorkflowJob(db, stub, 1, "w1"))!;
    await checkpointWorkflowJob(db, j.id, "w1", { step: "sent" }, { waitSeconds: 0 });
    // It waited two days for an answer.
    await pg.query("update public.workflow_jobs set clock_from = clock_from - interval '2 days', updated_at = updated_at - interval '2 days' where id = $1", [j.id]);
    expect(await claimWorkflowJob(db, stub, 1, "w2")).toMatchObject({ id: j.id, attempt: 1, checkpoint: { step: "sent" } });
  });
});

describe("access", () => {
  it("revoking access while a job waits cancels it", async () => {
    await ping({ clientId: SEED.clients.bellhaven, matterId: lease, actorId: priya });
    const j = (await claimWorkflowJob(db, stub, 1, "w1"))!;
    expect(j.onBehalfOf).toBe(priya);
    await checkpointWorkflowJob(db, j.id, "w1", { step: "waiting" }, { waitSeconds: 0 });
    // A firm-level job (no client) in her name too.
    await ping({ clientId: null, matterId: null, actorId: priya });
    // Priya is taken off the firm.
    const kept = await rows<{ role: string }>("delete from public.workspace_members where workspace_id = $1 and user_id = $2 returning role", [firmId, priya]);
    try {
      expect(await claimWorkflowJob(db, stub, 1, "w2")).toBeNull();
      expect(await job(j.id)).toMatchObject({ status: "cancelled", reason: "access_revoked", checkpoint: { step: "waiting" } });
      expect((await jobsOf(stub)).map((x) => [x.status, x.reason])).toEqual([["cancelled", "access_revoked"], ["cancelled", "access_revoked"]]);
    } finally {
      await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, $3)", [firmId, priya, kept[0]!.role]);
    }
  });

  it("a queued job for someone who can no longer see the matter is cancelled, not run", async () => {
    const ridgeway = SEED.matters.ridgewayAcquisition;
    await ping({ clientId: SEED.clients.ridgeway, matterId: ridgeway, actorId: sam });
    await pg.query("delete from public.matter_team where matter_id = $1 and user_id = $2", [ridgeway, sam]);
    try {
      expect(await claimWorkflowJob(db, stub, 1, "w1")).toBeNull();
      expect((await jobsOf(stub)).map((x) => [x.status, x.reason])).toEqual([["cancelled", "access_revoked"]]);
    } finally {
      await pg.query("insert into public.matter_team (matter_id, user_id, role, added_by) values ($1, $2, 'member', $3)", [ridgeway, sam, dana]);
    }
  });
});

describe("a decision", () => {
  it("a job asks a person and waits; only the person's own approval saves anything", async () => {
    await ping();
    const j = (await claimWorkflowJob(db, stub, 1, "w1"))!;
    const runId = (await askWorkflowJob(db, j.id, "w1", {
      title: "The agreement was signed",
      items: [{ kind: "task.create", payload: { title: "File the signed copy", assigneeId: dana } }],
      checkpoint: { step: "asked" },
    }))!;
    expect(await job(j.id)).toMatchObject({ status: "waiting", waiting_for: "decision", run_id: runId });
    const run = (await getWorkflowRun(db, as(dana), runId))!;
    expect(run.proposals.map((p) => p.status)).toEqual(["pending"]);
    expect((await rows<{ origin: string; created_by: string }>("select origin, created_by from public.workflow_runs where id = $1", [runId]))[0]).toEqual({ origin: "job", created_by: dana });
    // Undecided: nothing to pick up. And the server has no way to approve.
    expect(await claimWorkflowJob(db, stub, 1, "w2")).toBeNull();
    const byServer = await rows<{ r: unknown }>("select public.workflow_decide($1, 1, $2, 'approve') as r", [run.proposals[0]!.id, uuid()]);
    expect(byServer[0]!.r).toBeNull();
    expect((await getWorkflowRun(db, as(dana), runId))!.proposals[0]!.status).toBe("pending");
    expect(await codeOf(askWorkflowJob(db, j.id, "w1", { title: "x", items: [] }))).toBe("ok"); // lease given up: answers null
    // Dana approves; the job carries on from where it asked.
    const res = await decideWorkflowProposal(db, as(dana), run.proposals[0]!.id, { revision: 1, requestId: uuid(), decision: "approve" });
    expect(res.status === "ok" && res.result.outcome).toBe("applied");
    expect(await claimWorkflowJob(db, stub, 1, "w2")).toMatchObject({ id: j.id, runId, checkpoint: { step: "asked" } });
  });

  it("a member can't say a run came from a job, or call anything the server runs", async () => {
    const made = await createWorkflowRun(db, as(dana), { matterId: dispute, title: "Mine", items: [{ kind: "note.create", payload: { body: "A note." } }], origin: "job" as never });
    if (made.status !== "ok") throw new Error(made.status);
    expect((await rows<{ origin: string }>("select origin from public.workflow_runs where id = $1", [made.id]))[0]!.origin).toBe("person");
    await ping();
    const id = (await jobsOf(stub))[0]!.id;
    const calls = [
      ["select public.workflow_job_claim($1, 1, 'me', 60)", [stub]],
      ["select public.workflow_job_finish($1, 'me', 'done', null)", [id]],
      ["select public.workflow_job_checkpoint($1, 'me', '{}'::jsonb)", [id]],
      ["select public.workflow_job_fail($1, 'me', 'x')", [id]],
      ["select public.workflow_job_ask($1, 'me', 't', '[]'::jsonb)", [id]],
      ["select public.workflow_claims_stop(true)", []],
      ["select public.workflow_consumer_set('mine', 1, 'Mine', array['stub.ping'])", []],
      ["select public.workflow_event_emit($1, 'stub.ping', 'stub', $1, null, null, null, 'on', null, '1', null, 'test', null)", [firmId]],
      ["select private.workflow_emit($1, 'stub.ping', 'stub', $1, null, null, null, 'on', null, '1', null, 'test', null)", [firmId]],
      ["select private.workflow_run_insert($1, $2, $3, 't', '[]'::jsonb, 'job', $4)", [firmId, bellhaven, dispute, sam]],
      ["insert into public.workflow_events (workspace_id, topic, subject_kind, subject_id, cause, dedupe_key) values ($1, 'stub.ping', 'stub', $1, 'test', 'k')", [firmId]],
      ["update public.workflow_jobs set status = 'done' where id = $1", [id]],
      ["update public.workflow_settings set claims_stopped = true", []],
    ] as const;
    for (const [sql, params] of calls) {
      expect([sql, await codeOf(asUser(pg, dana, (tx) => tx.query(sql, [...params])))]).toEqual([sql, "42501"]);
    }
    for (const t of ["workflow_events", "workflow_consumers", "workflow_settings"]) {
      expect(await codeOf(asUser(pg, dana, (tx) => tx.query(`select * from public.${t}`)))).toBe("42501");
    }
    expect((await asUser(pg, dana, (tx) => tx.query(`select id, status from public.workflow_jobs`))).rows).toEqual([]);
    // A checkpoint is the server's, even for an owner looking at the recovery list.
    expect(await codeOf(asUser(pg, dana, (tx) => tx.query(`select checkpoint from public.workflow_jobs`)))).toBe("42501");
  });
});

describe("limits and recovery", () => {
  const exhaust = async (over: Parameters<typeof ping>[0] = {}) => {
    await ping(over);
    const a = (await claimWorkflowJob(db, stub, 1, "w1"))!;
    expect(await failWorkflowJob(db, a.id, "w1", "upstream_timeout")).toBe("retry");
    expect(await claimWorkflowJob(db, stub, 1, "w1")).toBeNull(); // backing off
    await pg.query("update public.workflow_jobs set wait_until = now() where id = $1", [a.id]);
    const b = (await claimWorkflowJob(db, stub, 1, "w1"))!;
    expect(b.attempt).toBe(2);
    expect(await failWorkflowJob(db, b.id, "w1", "upstream_timeout")).toBe("exhausted");
    return a.id;
  };

  it("a job out of tries goes to the recovery list, which owners and admins see behind the wall", async () => {
    const id = await exhaust();
    const walled = await exhaust({ clientId: SEED.clients.ridgeway, matterId: SEED.matters.ridgewayAcquisition });
    const list = await listRecoveryJobs(db, as(dana));
    expect(list.filter((j) => j.consumer === stub).map((j) => j.id).sort()).toEqual([id, walled].sort());
    expect(list.find((j) => j.id === id)).toMatchObject({ consumer: stub, version: 1, label: "Follow-up after a signed agreement", topic: "stub.ping", reason: "attempts", lastError: "upstream_timeout", attempts: 2, matterName: "Bellhaven contract dispute" });
    // Sam is an attorney, not an owner or admin; Priya neither.
    expect(await listRecoveryJobs(db, as(sam))).toEqual([]);
    expect(await listRecoveryJobs(db, as(priya))).toEqual([]);
    expect(await retryWorkflowJob(db, as(sam), id)).toEqual({ status: "not_found" });
    expect(await retryWorkflowJob(db, as(dana), uuid())).toEqual({ status: "not_found" });
    // An admin kept off a walled matter doesn't see its job.
    await pg.query("update public.workspace_members set role = 'admin' where workspace_id = $1 and user_id = $2", [firmId, priya]);
    try {
      expect((await listRecoveryJobs(db, as(priya))).filter((j) => j.consumer === stub).map((j) => j.id)).toEqual([id]);
      expect(await retryWorkflowJob(db, as(priya), walled)).toEqual({ status: "not_found" });
    } finally {
      await pg.query("update public.workspace_members set role = 'member' where workspace_id = $1 and user_id = $2", [firmId, priya]);
    }
  });

  it("Retry sends it back with its checkpoint, once, and is written to the audit log", async () => {
    const id = await exhaust();
    await pg.query(`update public.workflow_jobs set checkpoint = '{"step":"half"}' where id = $1`, [id]);
    expect(await retryWorkflowJob(db, as(dana), id)).toEqual({ status: "ok" });
    expect(await retryWorkflowJob(db, as(dana), id)).toEqual({ status: "not_found" });
    expect(await job(id)).toMatchObject({ status: "queued", attempts: 0, reason: null, cost_cents: 0 });
    expect(await claimWorkflowJob(db, stub, 1, "w3")).toMatchObject({ id, attempt: 1, checkpoint: { step: "half" } });
    const audit = await rows<{ actor_id: string }>("select actor_id from public.audit_events where action = 'workflow.job_retried' and target_id = $1", [id]);
    expect(audit).toEqual([{ actor_id: dana }]);
  });

  it("time and money run out too", async () => {
    await setWorkflowConsumer(db, { name: stub, version: 1, label: "Follow-up", topics: ["stub.ping"], maxElapsedSeconds: 60, maxCostCents: 50 });
    await ping();
    const j = (await claimWorkflowJob(db, stub, 1, "w1"))!;
    expect(await checkpointWorkflowJob(db, j.id, "w1", { step: 1 }, { costCents: 30 })).toBe("ok");
    expect(await checkpointWorkflowJob(db, j.id, "w1", { step: 2 }, { costCents: 30 })).toBe("exhausted");
    expect(await job(j.id)).toMatchObject({ status: "exhausted", reason: "cost", cost_cents: 60, checkpoint: { step: 2 } });
    await ping();
    await pg.query("update public.workflow_jobs set clock_from = now() - interval '2 minutes' where consumer = $1 and status = 'queued'", [stub]);
    expect(await claimWorkflowJob(db, stub, 1, "w1")).toBeNull();
    expect((await jobsOf(stub)).map((x) => [x.status, x.reason])).toEqual([["exhausted", "cost"], ["exhausted", "elapsed"]]);
  });

  it("the kill switch stops new claims and loses nothing", async () => {
    await ping();
    const held = (await claimWorkflowJob(db, stub, 1, "w1"))!;
    await ping();
    const receipts = (await rows<{ n: number }>("select count(*)::int as n from public.workflow_receipts"))[0]!.n;
    await stopWorkflowClaims(db, true);
    expect(await claimWorkflowJob(db, stub, 1, "w2")).toBeNull();
    // Work already in hand finishes; events still arrive and queue.
    expect(await checkpointWorkflowJob(db, held.id, "w1", { step: "kept" })).toBe("ok");
    expect(await finishWorkflowJob(db, held.id, "w1", "done")).toBe(true);
    await ping();
    expect((await jobsOf(stub)).map((x) => x.status)).toEqual(["done", "queued", "queued"]);
    expect((await rows<{ n: number }>("select count(*)::int as n from public.workflow_receipts"))[0]!.n).toBe(receipts);
    await stopWorkflowClaims(db, false);
    expect(await claimWorkflowJob(db, stub, 1, "w2")).not.toBeNull();
  });

  it("a switched-off consumer gets no jobs and no claims", async () => {
    await setWorkflowConsumer(db, { name: stub, version: 1, label: "Follow-up", topics: ["stub.ping"], enabled: false });
    await ping();
    expect(await jobsOf(stub)).toEqual([]);
    expect(await claimWorkflowJob(db, stub, 1, "w1")).toBeNull();
  });
});
