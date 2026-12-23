import { beforeAll, describe, expect, it } from "vitest";
import type { Queryable } from "../src/types";
import { createTestDb, createUser, testSpectorDb, type TestPg } from "./harness";

/*
 * Case theory and intake assumptions (O: Firm operations, slice 7): versions an attorney publishes with a reason, a
 * review list that never touches a task or deadline, restoring as a new version, and assumptions whose original
 * stands beside their current state. Hale & Ortiz LLP is synthetic.
 */
const RACHEL = "00000000-0000-4000-8000-0000000007e1"; // owner, the only one on the walled matter
const PRIYA = "00000000-0000-4000-8000-0000000007e2"; // paralegal
const SAM = "00000000-0000-4000-8000-0000000007e3"; // attorney

let db: TestPg;
let firm: string;
let acme: string;
let openMatter: string;
let walledMatter: string;

async function one<T>(sql: string, params: unknown[] = [], on: Queryable = db): Promise<T> {
  const r = await on.query<T>(sql, params);
  return r.rows[0]!;
}
const asUser = <T>(user: string, fn: (tx: Queryable) => Promise<T>) => testSpectorDb(db).asMember(user, fn);
const fn = <T>(user: string, sql: string, params: unknown[]) =>
  asUser(user, (tx) => one<{ r: T }>(`select ${sql} as r`, params, tx)).then((x) => x.r);
async function refused(p: Promise<unknown>): Promise<Error & { code?: string; hint?: string }> {
  return p.then(
    () => {
      throw new Error("expected a refusal");
    },
    (e: Error & { code?: string; hint?: string }) => e,
  );
}

type Issue = { title: string; priority: "high" | "medium" | "low" };
const publish = (who: string, matter: string, issues: Issue[], base: number, reason = "First read of the file") =>
  fn<{ id: string; version: number; review_items: number }>(who, "public.publish_case_theory($1, $2::jsonb, $3::jsonb, $4::jsonb, $5, $6)", [
    matter,
    JSON.stringify(issues),
    JSON.stringify(["The supplier got the notice on 3 March"]),
    JSON.stringify([{ label: "Notice letter", note: "Signed for by the warehouse" }]),
    reason,
    base,
  ]);
const review = (version: string) =>
  db
    .query<{ source: string; label: string; verdict: string | null; task_id: string | null; event_id: string | null }>(
      "select source, label, verdict, task_id, event_id from public.theory_review_items where version_id = $1 order by source, label",
      [version],
    )
    .then((r) => r.rows);

beforeAll(async () => {
  db = await createTestDb();
  await createUser(db, RACHEL, "rachel.lee@haleortiz.example");
  await createUser(db, PRIYA, "priya.shah@haleortiz.example");
  await createUser(db, SAM, "sam.ortiz@haleortiz.example");
  firm = (
    await one<{ id: string }>("insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id", [
      RACHEL,
    ])
  ).id;
  await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'paralegal'), ($1, $3, 'attorney')", [
    firm,
    PRIYA,
    SAM,
  ]);
  acme = (
    await one<{ id: string }>(
      "insert into public.clients (workspace_id, kind, name, created_by) values ($1, 'organization', 'Acme Corp', $2) returning id",
      [firm, RACHEL],
    )
  ).id;
  const matter = async (number: string, name: string, access: string) =>
    (
      await one<{ id: string }>(
        "insert into public.matters (workspace_id, client_id, number, name, access, lead_id, created_by) values ($1, $2, $3, $4, $5, $6, $6) returning id",
        [firm, acme, number, name, access, RACHEL],
      )
    ).id;
  openMatter = await matter("4001.001", "Acme supply dispute", "open");
  walledMatter = await matter("4001.002", "Acme board inquiry", "walled");
}, 60_000);

describe("case theory", () => {
  it("publishes versions with reasons, lists what to review, and never touches a task or deadline", async () => {
    // Work in flight on the matter: two open tasks, one done, a coming deadline.
    await asUser(SAM, async (tx) => {
      await tx.query(
        `insert into public.tasks (workspace_id, title, matter_id, client_id, due_at, completed_at, completed_by)
         values ($1, 'Draft the notice-of-breach letter', $2, $3, now() + interval '2 days', null, null),
                ($1, 'Collect the delivery logs', $2, $3, now() + interval '5 days', null, null),
                ($1, 'Pull the contract', $2, $3, null, now() - interval '1 day', $4)`,
        [firm, openMatter, acme, SAM],
      );
      await tx.query(
        `insert into public.events (workspace_id, kind, title, client_id, matter_id, all_day, start_date, end_date, time_zone, responsible_id)
         values ($1, 'deadline', 'Answer due', $2, $3, true, current_date + 20, current_date + 21, 'America/New_York', $4)`,
        [firm, acme, openMatter, SAM],
      );
    });
    const before = await db.query("select id, title, assignee_id, completed_at, completed_by, deleted_at, due_at from public.tasks order by id");
    const deadlinesBefore = await db.query("select id, title, start_date, done_at, deleted_at from public.events order by id");

    // Staff can't write the theory; a lawyer must say why.
    expect(await refused(publish(PRIYA, openMatter, [{ title: "Breach of contract", priority: "high" }], 0))).toMatchObject({
      hint: "theory_not_lawyer",
    });
    expect(await refused(publish(SAM, openMatter, [{ title: "Breach of contract", priority: "high" }], 0, "  "))).toMatchObject({
      hint: "theory_reason",
    });
    const v1 = await publish(SAM, openMatter, [{ title: "Breach of contract", priority: "high" }], 0);
    expect(v1).toMatchObject({ version: 1, review_items: 0 });
    // Publishing over a version you didn't read is refused.
    expect(await refused(publish(SAM, openMatter, [{ title: "Fraud", priority: "low" }], 0))).toMatchObject({ hint: "theory_stale" });

    const v2 = await publish(
      SAM,
      openMatter,
      [
        { title: "Breach of warranty", priority: "high" },
        { title: "Lost profits", priority: "medium" },
      ],
      1,
      "The warranty clause controls",
    );
    expect(v2).toMatchObject({ version: 2, review_items: 6 });
    const items = await review(v2.id);
    expect(items.map((i) => [i.source, i.label, i.verdict])).toEqual([
      ["deadline", "Answer due", null],
      ["issue_added", "Breach of warranty", "newly_important"],
      ["issue_added", "Lost profits", "newly_important"],
      ["issue_removed", "Breach of contract", "reassess"],
      ["task", "Collect the delivery logs", null],
      ["task", "Draft the notice-of-breach letter", null],
    ]);

    // A lawyer marks each one, and proposes new work: still nothing changes in tasks or deadlines.
    const taskItem = await one<{ id: string }>("select id from public.theory_review_items where version_id = $1 and source = 'task' limit 1", [v2.id]);
    await fn(RACHEL, "public.mark_theory_review($1, 'reassess')", [taskItem.id]);
    expect(await refused(fn(PRIYA, "public.mark_theory_review($1, 'still_relevant')", [taskItem.id]))).toMatchObject({ hint: "theory_not_found" });
    await fn(SAM, "public.propose_theory_work($1, 'Get an expert on warranty damages')", [v2.id]);
    expect(await db.query("select id, title, assignee_id, completed_at, completed_by, deleted_at, due_at from public.tasks order by id")).toEqual(before);
    expect(await db.query("select id, title, start_date, done_at, deleted_at from public.events order by id")).toEqual(deadlinesBefore);

    // Restoring version 1 publishes it again as version 3, pointing back at it.
    const v3 = await fn<{ version: number; id: string }>(SAM, "public.restore_case_theory($1, 'Warranty theory failed at deposition', 2)", [v1.id]);
    expect(v3.version).toBe(3);
    const versions = await db.query<{ version: number; issues: Issue[]; restored_from: string | null; reason: string }>(
      "select version, issues, restored_from, reason from public.case_theory_versions where matter_id = $1 order by version",
      [openMatter],
    );
    expect(versions.rows.map((r) => [r.version, r.issues.map((i) => i.title), r.restored_from])).toEqual([
      [1, ["Breach of contract"], null],
      [2, ["Breach of warranty", "Lost profits"], null],
      [3, ["Breach of contract"], v1.id],
    ]);
    expect(await db.query("select count(*)::int as n from public.audit_events where action = 'case_theory.published'")).toMatchObject({
      rows: [{ n: 3 }],
    });
  });

  it("is private to the matter's lawyers, and walls still apply", async () => {
    await publish(RACHEL, walledMatter, [{ title: "Director's duties", priority: "high" }], 0);
    const seen = (who: string, matter: string) =>
      asUser(who, (tx) => tx.query("select version from public.case_theory_versions where matter_id = $1", [matter])).then((r) => r.rows.length);
    expect(await seen(SAM, openMatter)).toBe(3);
    // Priya can open the matter but not its theory, nor its review list.
    expect(await seen(PRIYA, openMatter)).toBe(0);
    expect(await asUser(PRIYA, (tx) => tx.query("select id from public.theory_review_items")).then((r) => r.rows)).toEqual([]);
    // Sam is a lawyer, but not on the walled matter.
    expect(await seen(SAM, walledMatter)).toBe(0);
    expect(await refused(publish(SAM, walledMatter, [], 1))).toMatchObject({ hint: "theory_not_found" });
    expect(await seen(RACHEL, walledMatter)).toBe(1);
    // Nobody writes the table directly.
    expect(
      await refused(asUser(RACHEL, (tx) => tx.query("update public.case_theory_versions set reason = 'x'"))),
    ).toMatchObject({ code: "42501" });
  });
});

describe("intake assumptions", () => {
  it("keeps the original beside the current, revisits at milestones, and decides nothing itself", async () => {
    const id = await fn<string>(PRIYA, "public.add_intake_assumption($1, $2, 'unknown', null, $3, $4, $5, current_date + 7)", [
      openMatter,
      "Insurance policy limit",
      "Intake call with the client",
      "Whether to settle within limits",
      PRIYA,
    ]);
    expect(await refused(fn(PRIYA, "public.update_intake_assumption($1, 'known', '  ')", [id]))).toMatchObject({ hint: "intake_value" });
    // Sam can't own one on the walled matter he can't open.
    expect(
      await refused(fn(RACHEL, "public.add_intake_assumption($1, 'Board minutes complete', 'investigable', null, null, null, $2)", [walledMatter, SAM])),
    ).toMatchObject({ hint: "intake_owner" });

    await fn(SAM, "public.revisit_intake_assumptions($1, 'Complaint filed')", [openMatter]);
    await fn(SAM, "public.update_intake_assumption($1, 'known', '$1,000,000 per occurrence', 'Declarations page', 'Whether to settle within limits', $2)", [
      id,
      SAM,
    ]);
    const history = await db.query<{ state: string; value: string | null; changed_by: string }>(
      "select state, value, changed_by from public.intake_assumption_revisions where assumption_id = $1 order by changed_at, id",
      [id],
    );
    expect(history.rows).toEqual([
      { state: "unknown", value: null, changed_by: PRIYA },
      { state: "known", value: "$1,000,000 per occurrence", changed_by: SAM },
    ]);
    const review = await fn<string>(SAM, "public.revisit_intake_assumptions($1, 'Mediation')", [openMatter]);
    const snap = await one<{ snapshot: { state: string; value: string; original: { state: string; value: string | null } }[] }>(
      "select snapshot from public.intake_reviews where id = $1",
      [review],
    );
    expect(snap.snapshot[0]).toMatchObject({ state: "known", value: "$1,000,000 per occurrence", original: { state: "unknown", value: null } });
    // An unknown never closes or changes the matter.
    expect(await one<{ status: string }>("select status::text as status from public.matters where id = $1", [openMatter])).not.toMatchObject({
      status: "closed",
    });

    // The walled matter's assumptions stay out of Priya's sight.
    await fn(RACHEL, "public.add_intake_assumption($1, 'Board minutes complete', 'investigable')", [walledMatter]);
    expect(
      await asUser(PRIYA, (tx) => tx.query("select question from public.intake_assumptions where matter_id = $1", [walledMatter])).then((r) => r.rows),
    ).toEqual([]);
    expect(await refused(fn(PRIYA, "public.revisit_intake_assumptions($1, 'Filed')", [walledMatter]))).toMatchObject({ hint: "intake_not_found" });
  });
});
