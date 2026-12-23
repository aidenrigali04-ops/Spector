import type { ProposalItem } from "@spector/core";
import { beforeAll, describe, expect, it } from "vitest";
import { createWorkflowRun, decideWorkflowProposal, editWorkflowProposal, getWorkflowRun, SEED, type SpectorDb } from "../src";
import { createTestDb, createUser, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * F track, slice 2: review once, commit once. Dana owns the firm, Sam is an attorney, Priya a paralegal who is on
 * the lease renewal and kept off the walled Ridgeway acquisition. Another firm has its own member.
 */
const { dana, sam, priya } = SEED.people;
const firmId = SEED.firmId;
const bellhaven = SEED.clients.bellhaven;
const dispute = SEED.matters.contractDispute;
const lease = SEED.matters.leaseRenewal;
const ridgeway = SEED.matters.ridgewayAcquisition;
const outsider = "5eed0000-0000-4000-8000-00000000077e";
const otherFirm = "5eed0000-0000-4000-8000-0000000f1272";

let pg: TestPg;
let db: SpectorDb;
let n = 0;
const key = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
const as = (userId: string) => ({ userId, firmId });
const task = (title: string, over: Partial<ProposalItem> = {}): ProposalItem => ({ kind: "task.create", payload: { title, assigneeId: dana }, ...over }) as ProposalItem;
const note = (body: string, marked?: "offer" | "medical" | "strategy"): ProposalItem => ({ kind: "note.create", payload: marked ? { body, marked } : { body } });
const start = async (who: string, scope: { matterId?: string; clientId?: string }, items: ProposalItem[]) => {
  const made = await createWorkflowRun(db, as(who), { ...scope, title: "After the call with the supplier", items });
  if (made.status !== "ok") throw new Error(made.status);
  const run = (await getWorkflowRun(db, as(who), made.id))!;
  return { run, ids: run.proposals.map((p) => p.id) };
};
const decide = (who: string, id: string, revision: number, decision: "approve" | "skip" = "approve", requestId = key()) =>
  decideWorkflowProposal(db, as(who), id, { revision, requestId, decision });
const count = async (sql: string, params: unknown[] = []) => Number((await pg.query<{ n: number }>(`select count(*)::int as n from ${sql}`, params)).rows[0]!.n);
const codeOf = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (err) {
    return (err as { code?: string }).code ?? String(err);
  }
};

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  await createUser(pg, outsider, "outsider@example.com");
  await pg.query("insert into public.workspaces (id, name, kind, created_by) values ($1, 'Other firm', 'org', $2)", [otherFirm, outsider]);
  await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'owner') on conflict do nothing", [otherFirm, outsider]);
});

describe("a run", () => {
  it("is read back in order, with what is proposed, who it is for and what may approve it", async () => {
    const { run } = await start(dana, { matterId: dispute }, [task("Request the delivery log", { requiredRole: "attorney" }), note("The supplier will answer by Friday.")]);
    expect(run).toMatchObject({ title: "After the call with the supplier", clientId: bellhaven, matterId: dispute, matterName: "Bellhaven contract dispute" });
    expect(run.proposals.map((p) => [p.kind, p.status, p.revision, p.requiredRole, p.canApprove])).toEqual([
      ["task.create", "pending", 1, "attorney", true],
      ["note.create", "pending", 1, "member", true],
    ]);
    expect(run.proposals[0]!.payload).toEqual({ title: "Request the delivery log", assigneeId: dana });
    expect(run.proposals[0]!.ownerName).toBeTruthy();
    expect(run.proposals[0]!.firstProposed).toBeNull();
    // Priya can see the dispute; she is not an attorney.
    const hers = (await getWorkflowRun(db, as(priya), run.id))!;
    expect(hers.proposals.map((p) => p.canApprove)).toEqual([false, true]);
  });

  it("refuses a proposal it can't read, and a marked note with no matter", async () => {
    const bad = (items: unknown) => createWorkflowRun(db, as(dana), { matterId: dispute, title: "x", items: items as ProposalItem[] });
    expect((await bad([{ kind: "task.create", payload: { title: "", assigneeId: dana } }])).status).toBe("invalid");
    expect((await bad([{ kind: "task.create", payload: { title: "t", assigneeId: dana, workspace_id: otherFirm } }])).status).toBe("invalid");
    expect((await bad([{ kind: "event.create", payload: {} }])).status).toBe("invalid");
    expect((await bad([])).status).toBe("invalid");
    expect((await createWorkflowRun(db, as(dana), { clientId: bellhaven, title: "x", items: [note("An offer", "offer")] })).status).toBe("invalid");
    expect(await count("public.workflow_runs where title = 'x'")).toBe(0);
  });
});

describe("one approval saves once", () => {
  it("two tabs clicking at once create one task", async () => {
    const { ids } = await start(dana, { matterId: dispute }, [task("Two tabs: draft the demand letter")]);
    const [a, b] = await Promise.all([decide(dana, ids[0]!, 1), decide(dana, ids[0]!, 1)]);
    if (a.status !== "ok" || b.status !== "ok" || a.result.outcome !== "applied" || b.result.outcome !== "applied") throw new Error("not applied");
    expect(a.result.receipt.resultId).toBe(b.result.receipt.resultId);
    expect([a.result.replay, b.result.replay].sort()).toEqual([false, true]);
    expect(await count("public.tasks where title = 'Two tabs: draft the demand letter'")).toBe(1);
    expect(await count("public.workflow_receipts where proposal_id = $1", [ids[0]])).toBe(1);
    expect(await count("public.workflow_outbox where proposal_id = $1", [ids[0]])).toBe(1);
    // A colleague approving it later gets the same receipt too.
    const c = await decide(sam, ids[0]!, 1);
    expect(c).toMatchObject({ status: "ok", result: { outcome: "applied", replay: true, receipt: { resultId: a.result.receipt.resultId } } });
  });

  it("a retry after a timeout returns the same task id", async () => {
    const { ids } = await start(dana, { matterId: dispute }, [task("Retry: calendar the reply date")]);
    const request = key();
    const first = await decide(dana, ids[0]!, 1, "approve", request);
    const again = await decide(dana, ids[0]!, 1, "approve", request);
    if (first.status !== "ok" || again.status !== "ok" || first.result.outcome !== "applied" || again.result.outcome !== "applied") throw new Error("not applied");
    expect(again.result.receipt).toEqual(first.result.receipt);
    expect(again.result.replay).toBe(true);
    expect(await count("public.tasks where title = 'Retry: calendar the reply date'")).toBe(1);
    const made = (await pg.query<{ matter_id: string; client_id: string | null; created_by: string; assignee_id: string }>("select matter_id::text, client_id::text, created_by::text, assignee_id::text from public.tasks where id = $1", [first.result.receipt.resultId])).rows[0]!;
    expect(made).toMatchObject({ matter_id: dispute, created_by: dana, assignee_id: dana });
  });

  it("a request id used for something else is refused", async () => {
    const { ids } = await start(dana, { matterId: dispute }, [task("Key: one"), task("Key: two")]);
    const request = key();
    expect((await decide(dana, ids[0]!, 1, "skip", request)).status).toBe("ok");
    expect((await decide(dana, ids[0]!, 1, "approve", request)).status).toBe("stale");
    expect((await decide(dana, ids[1]!, 1, "skip", request)).status).toBe("stale");
    expect(await count("public.tasks where title like 'Key: %'")).toBe(0);
  });

  it("writes the note, the audit line and the outbox row together, and no proposed text in the audit", async () => {
    const { ids } = await start(sam, { matterId: dispute }, [note("Audit: the supplier offered $40,000.", "offer")]);
    const done = await decide(sam, ids[0]!, 1);
    if (done.status !== "ok" || done.result.outcome !== "applied") throw new Error("not applied");
    const made = (await pg.query<{ body: string; marked: string; matter_id: string; kind: string; created_by: string }>("select body, marked, matter_id::text, kind::text, created_by::text from public.activities where id = $1", [done.result.receipt.resultId])).rows[0]!;
    expect(made).toEqual({ body: "Audit: the supplier offered $40,000.", marked: "offer", matter_id: dispute, kind: "note", created_by: sam });
    const audit = (await pg.query<{ action: string; detail: unknown; actor_id: string; matter_id: string }>("select action, detail, actor_id::text, matter_id::text from public.audit_events where action like 'workflow.%' and detail ->> 'run' = (select run_id::text from public.workflow_proposals where id = $1)", [ids[0]])).rows;
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ action: "workflow.approved", actor_id: sam, matter_id: dispute });
    expect(JSON.stringify(audit)).not.toContain("40,000");
    const out = (await pg.query<{ topic: string; payload: { resultId: string } }>("select topic, payload from public.workflow_outbox where proposal_id = $1", [ids[0]])).rows;
    expect(out).toEqual([{ topic: "note.created", payload: expect.objectContaining({ resultId: done.result.receipt.resultId, matterId: dispute }) }]);
  });
});

describe("an edit", () => {
  it("makes a new revision, and the old one's decision no longer counts", async () => {
    const { run, ids } = await start(dana, { matterId: dispute }, [task("Edit: ask for the log")]);
    expect(await decide(dana, ids[0]!, 1, "skip")).toMatchObject({ status: "ok", result: { outcome: "skipped" } });
    const edited = await editWorkflowProposal(db, as(dana), ids[0]!, 1, { title: "Edit: ask for the log and the manifest", assigneeId: sam });
    expect(edited).toEqual({ status: "ok", revision: 2 });
    const now = (await getWorkflowRun(db, as(dana), run.id))!.proposals[0]!;
    expect(now).toMatchObject({ status: "pending", revision: 2, decidedBy: null, receipt: null });
    expect(now.firstProposed).toEqual({ title: "Edit: ask for the log", assigneeId: dana });
    // A decision on the revision that was read before the edit is refused, and one on the old content never applies.
    expect((await decide(dana, ids[0]!, 1)).status).toBe("stale");
    expect(await count("public.tasks where title like 'Edit: %'")).toBe(0);
    expect((await editWorkflowProposal(db, as(sam), ids[0]!, 1, { title: "Edit: late", assigneeId: sam })).status).toBe("stale");
    const done = await decide(dana, ids[0]!, 2);
    expect(done).toMatchObject({ status: "ok", result: { outcome: "applied", receipt: { revision: 2 } } });
    expect(await count("public.tasks where title = 'Edit: ask for the log and the manifest' and assignee_id = $1", [sam])).toBe(1);
    // Applied is closed.
    expect((await editWorkflowProposal(db, as(dana), ids[0]!, 2, { title: "Edit: again", assigneeId: sam })).status).toBe("stale");
    expect((await editWorkflowProposal(db, as(dana), ids[0]!, 2, { title: "", assigneeId: sam })).status).toBe("stale");
  });

  it("refuses a payload the kind can't carry", async () => {
    const { ids } = await start(dana, { matterId: dispute }, [task("Shape: a task")]);
    expect((await editWorkflowProposal(db, as(dana), ids[0]!, 1, { body: "a note instead" })).status).toBe("invalid");
    expect((await editWorkflowProposal(db, as(dana), ids[0]!, 1, { title: "t", assigneeId: "nobody" })).status).toBe("invalid");
  });
});

describe("what stops a save", () => {
  it("a source that changed since it was read: nothing is written, and the panel is told which", async () => {
    const taskId = (await pg.query<{ id: string }>("insert into public.tasks (workspace_id, title, assignee_id, matter_id, created_by) values ($1, 'Source: the original task', $2, $3, $2) returning id::text as id", [firmId, dana, dispute])).rows[0]!.id;
    const { ids } = await start(dana, { matterId: dispute }, [task("Source: follow up", { sources: [{ kind: "task", id: taskId, revision: "1" }] })]);
    await db.asMember(dana, (q) => q.query("update public.tasks set title = 'Source: the original task, changed', revision = revision + 1 where id = $1", [taskId]));
    const r = await decide(dana, ids[0]!, 1);
    expect(r).toEqual({ status: "ok", result: { outcome: "source_changed", sources: [{ kind: "task", id: taskId }] } });
    expect(await count("public.tasks where title = 'Source: follow up'")).toBe(0);
    expect(await count("public.workflow_decisions where proposal_id = $1", [ids[0]])).toBe(0);
  });

  it("a source the member can no longer read stops it the same way", async () => {
    const hidden = (await pg.query<{ id: string }>("insert into public.tasks (workspace_id, title, assignee_id, matter_id, created_by) values ($1, 'Hidden: on Ridgeway', $2, $3, $2) returning id::text as id", [firmId, dana, ridgeway])).rows[0]!.id;
    const { ids } = await start(priya, { matterId: dispute }, [task("Hidden: follow up", { sources: [{ kind: "task", id: hidden, revision: "1" }] })]);
    expect(await decide(priya, ids[0]!, 1)).toMatchObject({ status: "ok", result: { outcome: "source_changed" } });
  });

  it("a colleague who left: it fails with words, nothing is written, and an edit lets it through", async () => {
    const { run, ids } = await start(dana, { matterId: dispute }, [task("Failed: for someone gone", {})]);
    await pg.query("set session_replication_role = replica");
    await pg.query("update public.workflow_proposal_revisions set payload = jsonb_set(payload, '{assigneeId}', to_jsonb($2::text)) where proposal_id = $1", [ids[0], outsider]);
    await pg.query("set session_replication_role = origin");
    const r = await decide(dana, ids[0]!, 1);
    expect(r).toMatchObject({ status: "ok", result: { outcome: "failed" } });
    const failed = (await getWorkflowRun(db, as(dana), run.id))!.proposals[0]!;
    expect(failed.status).toBe("failed");
    expect(failed.failure).toMatch(/removed/);
    expect(await count("public.tasks where title = 'Failed: for someone gone'")).toBe(0);
    expect(await count("public.workflow_decisions where proposal_id = $1", [ids[0]])).toBe(0);
    expect((await editWorkflowProposal(db, as(dana), ids[0]!, 1, { title: "Failed: for someone gone", assigneeId: sam })).status).toBe("ok");
    expect(await decide(dana, ids[0]!, 2)).toMatchObject({ status: "ok", result: { outcome: "applied" } });
  });

  it("a proposal that asks for an attorney is neither approved nor skipped by a paralegal", async () => {
    const { ids } = await start(dana, { matterId: dispute }, [task("Role: send the demand", { requiredRole: "attorney" })]);
    expect((await decide(priya, ids[0]!, 1)).status).toBe("forbidden");
    expect((await decide(priya, ids[0]!, 1, "skip")).status).toBe("forbidden");
    expect(await count("public.tasks where title = 'Role: send the demand'")).toBe(0);
    expect(await decide(sam, ids[0]!, 1)).toMatchObject({ status: "ok", result: { outcome: "applied" } });
  });
});

describe("who is refused, and learns nothing", () => {
  it("a member taken off the matter gets the same answer as for a proposal that isn't there", async () => {
    const { run, ids } = await start(priya, { matterId: lease }, [task("Revoked: read the renewal clause", { payload: { title: "Revoked: read the renewal clause", assigneeId: priya } } as Partial<ProposalItem>)]);
    await pg.query("delete from public.matter_team where matter_id = $1 and user_id = $2", [lease, priya]);
    try {
      const missing = "5eed0000-0000-4000-8000-00000000dead";
      expect(await getWorkflowRun(db, as(priya), run.id)).toBeNull();
      expect(await decide(priya, ids[0]!, 1)).toEqual(await decide(priya, missing, 1));
      expect(await decide(priya, ids[0]!, 1)).toEqual({ status: "not_found" });
      expect(await decide(priya, ids[0]!, 7)).toEqual({ status: "not_found" });
      expect(await editWorkflowProposal(db, as(priya), ids[0]!, 1, { title: "x", assigneeId: priya })).toEqual({ status: "not_found" });
      expect(await editWorkflowProposal(db, as(priya), ids[0]!, 1, { nonsense: true })).toEqual({ status: "not_found" });
      expect((await createWorkflowRun(db, as(priya), { matterId: lease, title: "x", items: [task("x")] })).status).toBe("not_found");
      expect(await count("public.tasks where title like 'Revoked: %'")).toBe(0);
      const seen = await db.asMember(priya, (q) => q.query("select 1 from public.workflow_proposals where id = $1 union all select 1 from public.workflow_proposal_revisions where proposal_id = $1", [ids[0]]));
      expect(seen.rows).toEqual([]);
    } finally {
      await pg.query("insert into public.matter_team (matter_id, workspace_id, user_id, role, added_by) values ($1, $2, $3, 'member', $4)", [lease, firmId, priya, dana]);
    }
  });

  it("a walled matter, another firm and a missing one are not found, alike", async () => {
    const { run, ids } = await start(dana, { matterId: ridgeway }, [task("Walled: review the bid")]);
    const nf = { status: "not_found" };
    expect(await getWorkflowRun(db, as(priya), run.id)).toBeNull();
    expect(await decide(priya, ids[0]!, 1)).toEqual(nf);
    expect(await createWorkflowRun(db, as(priya), { matterId: ridgeway, title: "x", items: [task("x")] })).toEqual(nf);
    expect(await getWorkflowRun(db, { userId: outsider, firmId: otherFirm }, run.id)).toBeNull();
    expect(await decideWorkflowProposal(db, { userId: outsider, firmId: otherFirm }, ids[0]!, { revision: 1, requestId: key(), decision: "approve" })).toEqual(nf);
    expect(await createWorkflowRun(db, { userId: outsider, firmId: otherFirm }, { matterId: dispute, title: "x", items: [task("x")] })).toEqual(nf);
    expect(await createWorkflowRun(db, as(dana), { matterId: "5eed0000-0000-4000-8000-00000000dead", title: "x", items: [task("x")] })).toEqual(nf);
    expect(await count("public.tasks where title = 'Walled: review the bid'")).toBe(0);
  });

  it("the functions themselves refuse, called directly: the wall is in the database, not the app", async () => {
    const { ids } = await start(dana, { matterId: ridgeway }, [task("Direct call: walled")]);
    const call = (who: string, sql: string, params: unknown[]) => db.asMember(who, async (q) => (await q.query<{ r: unknown }>(sql, params)).rows[0]!.r);
    for (const who of [priya, outsider]) {
      expect(await call(who, "select public.workflow_decide($1, 1, $2, 'approve') as r", [ids[0], key()])).toBeNull();
      expect(await call(who, "select public.workflow_decide($1, 1, $2, 'skip') as r", [ids[0], key()])).toBeNull();
      expect(await call(who, "select public.workflow_proposal_edit($1, 1, $2::jsonb) as r", [ids[0], JSON.stringify({ title: "mine", assigneeId: who })])).toBeNull();
      expect(await call(who, "select public.workflow_run_create(null, $1, 'x', $2::jsonb) as r", [ridgeway, JSON.stringify([task("x")])])).toBeNull();
      expect(await call(who, "select private.workflow_source_now($1, 'matter', $2) as r", [firmId, ridgeway])).toBeNull();
    }
    expect(await call(outsider, "select public.workflow_run_create($1, null, 'x', $2::jsonb) as r", [bellhaven, JSON.stringify([task("x")])])).toBeNull();
    expect(await count("public.tasks where title = 'Direct call: walled'")).toBe(0);
    expect(await count("public.workflow_proposals where id = $1 and revision = 1 and status = 'pending'", [ids[0]])).toBe(1);
    // A member can't label their own run a fixture.
    const mine = await call(dana, "select public.workflow_run_create(null, $1, 'Direct call: origin', $2::jsonb, 'fixture') as r", [dispute, JSON.stringify([task("x")])]);
    expect((await pg.query<{ origin: string }>("select origin from public.workflow_runs where id = $1", [mine])).rows[0]!.origin).toBe("person");
  });

  it("mentions are kept only for people in the firm, whatever case the id is written in", async () => {
    const { ids } = await start(dana, { matterId: dispute }, [{ kind: "note.create", payload: { body: "Mentions: ask Sam.", mentions: [sam.toUpperCase(), outsider] } }]);
    const done = await decide(dana, ids[0]!, 1);
    if (done.status !== "ok" || done.result.outcome !== "applied") throw new Error("not applied");
    const made = (await pg.query<{ mentions: string[] }>("select mentions::text[] as mentions from public.activities where id = $1", [done.result.receipt.resultId])).rows[0]!;
    expect(made.mentions).toEqual([sam]);
  });

  it("no member writes the tables themselves, or reads the outbox; a record is never changed", async () => {
    const { run, ids } = await start(dana, { matterId: dispute }, [task("Direct: a task")]);
    await decide(dana, ids[0]!, 1);
    const tryIt = (sql: string, params: unknown[] = []) => codeOf(db.asMember(dana, (q) => q.query(sql, params)));
    expect(await tryIt("insert into public.workflow_runs (workspace_id, client_id, title) values ($1, $2, 'mine')", [firmId, bellhaven])).toBe("42501");
    expect(await tryIt("update public.workflow_proposals set status = 'pending' where id = $1", [ids[0]])).toBe("42501");
    expect(await tryIt("insert into public.workflow_receipts (workspace_id, proposal_id, revision, decision_id, result_kind, result_id) values ($1, $2, 1, $2, 'task', $2)", [firmId, ids[0]])).toBe("42501");
    expect(await tryIt("delete from public.workflow_decisions where proposal_id = $1", [ids[0]])).toBe("42501");
    expect(await tryIt("select 1 from public.workflow_outbox")).toBe("42501");
    expect(await codeOf(pg.query("update public.workflow_receipts set result_id = gen_random_uuid() where proposal_id = $1", [ids[0]]))).toBe("23514");
    expect(await codeOf(pg.query("update public.workflow_proposal_revisions set payload = '{}'::jsonb where proposal_id = $1", [ids[0]]))).toBe("23514");
    expect(await codeOf(pg.query("delete from public.workflow_decisions where proposal_id = $1", [ids[0]]))).toBe("23514");
    // The run goes, and its records with it.
    await pg.query("delete from public.workflow_runs where id = $1", [run.id]);
    expect(await count("public.workflow_receipts where proposal_id = $1", [ids[0]])).toBe(0);
  });
});
