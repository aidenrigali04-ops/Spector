import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, createUser, type TestPg, type TestTx } from "./harness";

// O Firm operations, slice 7: a versioned case theory, private to the matter's attorneys and team, with a review list
// on each change that never cancels anything; and intake assumptions whose original stands beside their current
// state. Walls are tested as Priya, a paralegal who reads the open matter but isn't on its team.
const OWNER = "00000000-0000-4000-8000-0000000007a1";
const DANA = "00000000-0000-4000-8000-0000000007a2"; // attorney, leads the open matter
const KIM = "00000000-0000-4000-8000-0000000007a3"; // paralegal on the open matter's team
const PRIYA = "00000000-0000-4000-8000-0000000007a4"; // paralegal at the firm, on neither matter's team
const SAM = "00000000-0000-4000-8000-0000000007a5"; // attorney who leads the walled matter

let db: TestPg;
let firm: string;
let harbor: string; // open access
let walled: string;
let taskOpen: string;
let taskDone: string;
let deadline: string;

async function one<T>(sql: string, params: unknown[] = [], on: TestPg | TestTx = db): Promise<T> {
  return (await on.query<T>(sql, params)).rows[0]!;
}
const id = async (sql: string, params: unknown[], on: TestPg | TestTx = db) => (await one<{ id: string }>(sql, params, on)).id;

/** As a member, kept: the next test sees what it did. */
async function commitAs<T>(user: string, fn: (tx: TestTx) => Promise<T>): Promise<T> {
  let result!: T;
  await db.transaction(async (tx) => {
    await tx.exec("set local role authenticated");
    await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);
    result = await fn(tx);
  });
  return result;
}

async function refused(tx: TestTx, write: () => Promise<unknown>): Promise<{ code?: string; message: string }> {
  await tx.query("savepoint refused");
  try {
    await write();
  } catch (err) {
    await tx.query("rollback to savepoint refused");
    return err as { code?: string; message: string };
  }
  await tx.query("release savepoint refused");
  throw new Error("The write went through");
}

const theory = (issues: { key: string; title: string; priority: string; assumptions?: string[]; evidence?: string[] }[], summary = "") => ({
  summary,
  issues: issues.map((i) => ({ assumptions: [], evidence: [], ...i })),
});
const V1 = theory([{ key: "a", title: "Breach of the repair covenant", priority: "high", evidence: ["Letter of 3 March"] }], "Landlord failed to repair.");
const V2 = theory([
  { key: "a", title: "Breach of the repair covenant", priority: "medium", evidence: ["Letter of 3 March"] },
  { key: "b", title: "Rent abatement", priority: "high" },
]);

type Published = { published: boolean; reason?: string; version?: number; id?: string; latest?: number };
const publish = (tx: TestTx, content: unknown, why: string | null, base: number, matter = harbor) =>
  one<{ p: Published }>("select public.publish_case_theory($1, $2::jsonb, $3, $4) as p", [matter, JSON.stringify(content), why, base], tx).then((r) => r.p);

type TheoryView = {
  access: string;
  versions: { id: string; version: number; content: unknown; reason: string; restoredFrom: number | null }[];
  reviews: { id: string; kind: string; title: string; verdict: string | null; linked: boolean }[];
} | null;
const view = (tx: TestTx, matter = harbor) => one<{ v: TheoryView }>("select public.matter_case_theory($1) as v", [matter], tx).then((r) => r.v);

const workState = () =>
  db.query<{ id: string; t: string }>(
    `select id, to_jsonb(t)::text as t from public.tasks t where matter_id = $1
     union all select id, to_jsonb(e)::text from public.events e where matter_id = $1 order by 1`,
    [harbor],
  );

beforeAll(async () => {
  db = await createTestDb();
  for (const [user, email] of [
    [OWNER, "owner@theory.example"],
    [DANA, "dana@theory.example"],
    [KIM, "kim@theory.example"],
    [PRIYA, "priya@theory.example"],
    [SAM, "sam@theory.example"],
  ] as const) {
    await createUser(db, user, email);
  }
  firm = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Theory LLP', $1) returning id", [OWNER]);
  await db.query(
    "insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney'), ($1, $3, 'paralegal'), ($1, $4, 'paralegal'), ($1, $5, 'attorney')",
    [firm, DANA, KIM, PRIYA, SAM],
  );
  const client = await id("insert into public.clients (workspace_id, kind, name, created_by) values ($1, 'organization', 'Harbor Bakery', $2) returning id", [firm, OWNER]);
  harbor = await id(
    "insert into public.matters (workspace_id, client_id, name, access, status, created_by) values ($1, $2, 'Harbor lease', 'open', 'intake', $3) returning id",
    [firm, client, OWNER],
  );
  await db.query("insert into public.matter_team (matter_id, user_id, role, added_by) values ($1, $2, 'lead', $4), ($1, $3, 'member', $4) on conflict do nothing", [
    harbor,
    DANA,
    KIM,
    OWNER,
  ]);
  const quiet = await id("insert into public.clients (workspace_id, kind, name, created_by) values ($1, 'organization', 'Northwind Holdings', $2) returning id", [firm, OWNER]);
  walled = await id(
    "insert into public.matters (workspace_id, client_id, name, access, status, created_by) values ($1, $2, 'Quiet acquisition', 'walled', 'intake', $3) returning id",
    [firm, quiet, SAM],
  );
  await db.query("insert into public.matter_team (matter_id, user_id, role, added_by) values ($1, $2, 'lead', $2) on conflict do nothing", [walled, SAM]);

  taskOpen = await id(
    "insert into public.tasks (workspace_id, title, due_at, assignee_id, matter_id, created_by) values ($1, 'Inspect the premises', '2027-01-10T15:00:00Z', $2, $3, $2) returning id",
    [firm, KIM, harbor],
  );
  taskDone = await id(
    `insert into public.tasks (workspace_id, title, assignee_id, matter_id, created_by, completed_at, completed_by)
     values ($1, 'Send the notice letter', $2, $3, $2, '2026-12-01T15:00:00Z', $2) returning id`,
    [firm, DANA, harbor],
  );
  deadline = await id(
    `insert into public.events (workspace_id, kind, title, matter_id, all_day, start_date, end_date, time_zone, organizer_id, responsible_id, created_by)
     values ($1, 'deadline', 'Answer due', $2, true, '2027-01-20', '2027-01-21', 'America/New_York', $3, $3, $3) returning id`,
    [firm, harbor, DANA],
  );
});

describe("case theory", () => {
  it("is private to the matter's attorneys and team: Priya reads the matter but not its theory", async () => {
    await asUser(db, PRIYA, async (tx) => {
      expect((await tx.query("select id from public.matters where id = $1", [harbor])).rows).toHaveLength(1);
      expect(await one<{ a: string | null }>("select public.case_theory_access($1) as a", [harbor], tx)).toEqual({ a: null });
      expect(await view(tx)).toBeNull();
      expect(await publish(tx, V1, "first", 0)).toEqual({ published: false, reason: "missing" });
    });
    await asUser(db, KIM, async (tx) => {
      expect(await one<{ a: string | null }>("select public.case_theory_access($1) as a", [harbor], tx)).toEqual({ a: "read" });
      // On the team but not an attorney: reads, doesn't publish.
      expect(await publish(tx, V1, "first", 0)).toEqual({ published: false, reason: "missing" });
      const err = await refused(tx, () =>
        tx.query("insert into public.case_theory_versions (workspace_id, matter_id, version, content, reason, published_by) values ($1, $2, 1, $3, 'x', $4)", [
          firm,
          harbor,
          JSON.stringify(V1),
          KIM,
        ]),
      );
      expect(err.code).toBe("42501");
    });
  });

  it("an attorney publishes versions, each with a reason and on the version they edited", async () => {
    await commitAs(DANA, async (tx) => {
      expect(await publish(tx, V1, "  ", 0)).toEqual({ published: false, reason: "reason" });
      expect(await publish(tx, { summary: "", issues: [{ key: "a", title: "x", priority: "urgent", assumptions: [], evidence: [] }] }, "why", 0)).toEqual({
        published: false,
        reason: "invalid",
      });
      expect(await publish(tx, V1, "Opening theory", 0)).toMatchObject({ published: true, version: 1 });
      expect(await publish(tx, V1, "Same again", 1)).toMatchObject({ published: false, reason: "unchanged" });
    });
    // Two attorneys editing version 1: the second is told it's stale.
    const before = (await workState()).rows;
    await commitAs(DANA, async (tx) => {
      expect(await publish(tx, V2, "The landlord's photos came in", 1)).toMatchObject({ published: true, version: 2 });
    });
    await asUser(db, OWNER, async (tx) => {
      expect(await publish(tx, theory([{ key: "z", title: "Other", priority: "low" }]), "parallel edit", 1)).toEqual({ published: false, reason: "stale", latest: 2 });
    });
    // Done when: a theory change leaves every open task and deadline in place.
    expect((await workState()).rows).toEqual(before);
  });

  it("a change makes a review list of the open tasks and deadlines; marking it changes none of them", async () => {
    await commitAs(KIM, async (tx) => {
      const v = (await view(tx))!;
      expect(v.versions.map((x) => x.version)).toEqual([2, 1]);
      expect(v.reviews.map((r) => [r.kind, r.title, r.verdict])).toEqual([
        ["task", "Inspect the premises", null],
        ["deadline", "Answer due", null],
      ]);
      // The completed task isn't on it.
      expect(v.reviews.some((r) => r.title === "Send the notice letter")).toBe(false);
      const task = v.reviews[0]!;
      expect(await one("select public.decide_theory_review($1, 'cancel', null) as d", [task.id], tx)).toEqual({ d: { decided: false, reason: "invalid" } });
      expect(await one("select public.decide_theory_review($1, 'reassess', 'Inspection may not matter now') as d", [task.id], tx)).toEqual({ d: { decided: true } });
      expect(await one("select public.decide_theory_review($1, 'newly_important', null) as d", [v.reviews[1]!.id], tx)).toEqual({ d: { decided: true } });
      expect(await one("select public.propose_theory_work($1, 'Get a rent ledger', null) as p", [harbor], tx)).toMatchObject({ p: { proposed: true } });
      // The list is made by publishing, not by hand.
      const err = await refused(tx, () =>
        tx.query("insert into public.theory_reviews (workspace_id, matter_id, version_id, kind, task_id, title, created_by) values ($1, $2, $3, 'task', $4, 'x', $5)", [
          firm,
          harbor,
          v.versions[0]!.id,
          taskOpen,
          KIM,
        ]),
      );
      expect(err.code).toBe("42501");
    });
    const task = await one<{ completed_at: string | null; deleted_at: string | null; assignee_id: string }>(
      "select completed_at, deleted_at, assignee_id from public.tasks where id = $1",
      [taskOpen],
    );
    expect(task).toEqual({ completed_at: null, deleted_at: null, assignee_id: KIM });
    expect(await one("select done_at, deleted_at from public.events where id = $1", [deadline])).toEqual({ done_at: null, deleted_at: null });
    expect(await one("select completed_by from public.tasks where id = $1", [taskDone])).toEqual({ completed_by: DANA });
    const reviews = await db.query<{ verdict: string; decided_by: string }>(
      "select verdict, decided_by from public.theory_reviews where matter_id = $1 order by created_at, kind",
      [harbor],
    );
    expect(reviews.rows.every((r) => r.decided_by === KIM)).toBe(true);
  });

  it("restoring an old theory creates a new entry and keeps every version", async () => {
    await commitAs(DANA, async (tx) => {
      const v = (await view(tx))!;
      const first = v.versions.find((x) => x.version === 1)!;
      expect(await one("select public.restore_case_theory($1, 'Back to the opening theory', 1) as p", [first.id], tx)).toMatchObject({
        p: { published: false, reason: "stale", latest: 2 },
      });
      expect(await one("select public.restore_case_theory($1, '', 2) as p", [first.id], tx)).toMatchObject({ p: { published: false, reason: "reason" } });
      expect(await one("select public.restore_case_theory($1, 'Back to the opening theory', 2) as p", [first.id], tx)).toMatchObject({
        p: { published: true, version: 3 },
      });
      const after = (await view(tx))!;
      expect(after.versions.map((x) => [x.version, x.restoredFrom])).toEqual([
        [3, 1],
        [2, null],
        [1, null],
      ]);
      expect(after.versions[0]!.content).toEqual(V1);
      expect(after.versions[2]!.reason).toBe("Opening theory");
      // A fresh review list for version 3, with the same open work.
      expect(after.reviews.map((r) => [r.kind, r.verdict])).toEqual([
        ["task", null],
        ["deadline", null],
      ]);
      const edit = await refused(tx, () => tx.query("update public.case_theory_versions set reason = 'rewritten' where matter_id = $1", [harbor]));
      expect(edit.code).toBe("42501");
      const del = await refused(tx, () => tx.query("delete from public.case_theory_versions where matter_id = $1", [harbor]));
      expect(del.code).toBe("42501");
    });
    const audit = await db.query<{ action: string; summary: string; details: string }>(
      "select action, summary, detail::text as details from public.audit_events where matter_id = $1 and action like 'matter.theory%' order by at, action",
      [harbor],
    );
    expect(audit.rows.map((a) => a.action)).toEqual(["matter.theory_published", "matter.theory_published", "matter.theory_restored"]);
    // The audit log names the version, never the theory or the reason.
    const text = audit.rows.map((a) => a.summary + a.details).join("\n");
    expect(text).not.toMatch(/covenant|abatement|photos|opening theory/i);
  });

  it("a walled matter's theory shows to no one off its team", async () => {
    await commitAs(SAM, async (tx) => {
      expect(await publish(tx, theory([{ key: "q", title: "Secret plan", priority: "high" }]), "Sam's theory", 0, walled)).toMatchObject({ published: true });
    });
    for (const user of [PRIYA, DANA, OWNER]) {
      await asUser(db, user, async (tx) => {
        expect(await view(tx, walled)).toBeNull();
        expect((await tx.query("select id from public.case_theory_versions where matter_id = $1", [walled])).rows).toHaveLength(0);
        expect(await publish(tx, V1, "x", 1, walled)).toEqual({ published: false, reason: "missing" });
        const all = await tx.query<{ t: string }>("select to_jsonb(v)::text as t from public.case_theory_versions v");
        expect(all.rows.map((r) => r.t).join()).not.toContain("Secret plan");
      });
    }
  });
});

describe("intake assumptions", () => {
  type Item = { id: string; state: string; value: string | null; revision: number; original: { state: string; value: string | null } };
  const items = async (tx: TestTx, matter = harbor) =>
    (await one<{ a: { items: Item[]; revisits: { milestone: string; changed: number }[] } | null }>("select public.matter_intake_assumptions($1) as a", [matter], tx)).a;

  let limit: string;

  it("anyone who reads the matter keeps the checklist; a known item needs what's known", async () => {
    await commitAs(PRIYA, async (tx) => {
      expect(await one("select public.add_intake_assumption($1, $2::jsonb) as a", [harbor, JSON.stringify({ topic: "Policy", state: "known" })], tx)).toEqual({
        a: { added: false, reason: "known" },
      });
      expect(await one("select public.add_intake_assumption($1, $2::jsonb) as a", [harbor, JSON.stringify({ topic: "Policy", state: "maybe" })], tx)).toEqual({
        a: { added: false, reason: "invalid" },
      });
      const added = await one<{ a: { added: boolean; id: string } }>("select public.add_intake_assumption($1, $2::jsonb) as a", [
        harbor,
        JSON.stringify({ topic: "Insurance limit", state: "unknown", origin: "Intake call", affects: "Whether to sue the landlord's insurer", ownerId: KIM, followUp: "2027-01-05" }),
      ], tx);
      expect(added.a.added).toBe(true);
      limit = added.a.id;
      expect(await one("select public.add_intake_assumption($1, $2::jsonb) as a", [harbor, JSON.stringify({ topic: "Owner", ownerId: SAM.replace("7a5", "7ff") })], tx)).toEqual({
        a: { added: false, reason: "owner" },
      });
    });
  });

  it("done when: an unknown insurance limit, later known, shows both values", async () => {
    await commitAs(KIM, async (tx) => {
      expect(await one("select public.update_intake_assumption($1, $2::jsonb, 9) as s", [limit, JSON.stringify({ state: "known", value: "$1,000,000" })], tx)).toEqual({
        s: { saved: false, reason: "stale", revision: 1 },
      });
      expect(await one("select public.update_intake_assumption($1, $2::jsonb, 1) as s", [limit, JSON.stringify({ state: "known" })], tx)).toEqual({
        s: { saved: false, reason: "known" },
      });
      const done = await one<{ r: { revisited: boolean; changed: number } }>("select public.revisit_assumptions($1, 'Before filing', null, $2::jsonb) as r", [
        harbor,
        JSON.stringify([{ id: limit, seen: 1, item: { state: "known", value: "$1,000,000" } }]),
      ], tx);
      expect(done.r).toMatchObject({ revisited: true, changed: 1 });
    });
    await asUser(db, PRIYA, async (tx) => {
      const a = (await items(tx))!;
      expect(a.items[0]).toMatchObject({ state: "known", value: "$1,000,000", revision: 2, original: { state: "unknown", value: null } });
      expect(a.revisits).toEqual([expect.objectContaining({ milestone: "Before filing", changed: 1 })]);
      // Missing information never rejects the matter.
      expect(await one("select status::text as s from public.matters where id = $1", [harbor], tx)).toEqual({ s: "intake" });
    });
    const revisions = await db.query("select revision, state, value, revisit_id is not null as in_revisit, changed_by from public.intake_assumption_revisions where assumption_id = $1 order by revision", [limit]);
    expect(revisions.rows).toEqual([
      { revision: 1, state: "unknown", value: null, in_revisit: false, changed_by: PRIYA },
      { revision: 2, state: "known", value: "$1,000,000", in_revisit: true, changed_by: KIM },
    ]);
  });

  it("a revisit is all or nothing, and revisions can't be written by hand", async () => {
    await asUser(db, KIM, async (tx) => {
      const r = await one<{ r: { revisited: boolean; reason: string } }>("select public.revisit_assumptions($1, 'After discovery', null, $2::jsonb) as r", [
        harbor,
        JSON.stringify([{ id: limit, seen: 1, item: { value: "$2,000,000" } }]),
      ], tx);
      expect(r.r).toMatchObject({ revisited: false, reason: "stale" });
      expect((await items(tx))!.revisits).toHaveLength(1);
      const err = await refused(tx, () =>
        tx.query("update public.intake_assumption_revisions set value = 'forged' where assumption_id = $1", [limit]),
      );
      expect(err.code).toBe("42501");
    });
  });

  it("a walled matter's assumptions show to no one off its team", async () => {
    await commitAs(SAM, async (tx) => {
      expect(await one("select (public.add_intake_assumption($1, $2::jsonb) ->> 'added')::boolean as a", [walled, JSON.stringify({ topic: "Target's debt" })], tx)).toEqual({ a: true });
    });
    await asUser(db, PRIYA, async (tx) => {
      expect(await items(tx, walled)).toBeNull();
      expect(await one("select public.add_intake_assumption($1, $2::jsonb) as a", [walled, JSON.stringify({ topic: "x" })], tx)).toEqual({ a: { added: false, reason: "missing" } });
      const seen = await tx.query<{ t: string }>("select to_jsonb(a)::text as t from public.intake_assumptions a union all select to_jsonb(r)::text from public.intake_assumption_revisions r");
      expect(seen.rows.map((r) => r.t).join()).not.toContain("Target's debt");
    });
  });
});
