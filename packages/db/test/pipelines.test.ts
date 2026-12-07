import type { PGlite, Transaction } from "@electric-sql/pglite";
import { CONFLICTS_STATUSES, ENGAGEMENT_STATUSES, FEE_TERMS, REQUIRABLE_PROPERTIES } from "@specter/core";
import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, createTestDbBefore, createUser } from "./harness";

/*
 * M1 Clients and matters, slice 3: each matter's place in the firm's intake pipeline and, once it's
 * open, in its practice area's work pipeline. Hale & Ortiz LLP is synthetic; every name is invented.
 */
const RACHEL = "00000000-0000-4000-8000-0000000000c1"; // owner
const MARCUS = "00000000-0000-4000-8000-0000000000c2"; // admin
const PRIYA = "00000000-0000-4000-8000-0000000000c3"; // attorney
const OUTSIDER = "00000000-0000-4000-8000-0000000000cf"; // owner of another firm

const INTAKE = [
  { name: "New lead", kind: "active", stalled: 1, required: [] },
  { name: "Consultation", kind: "active", stalled: 7, required: [] },
  { name: "Conflicts", kind: "active", stalled: 3, required: [] },
  { name: "Engagement", kind: "active", stalled: 7, required: ["fee_terms"] },
  { name: "Open", kind: "open", stalled: null, required: ["practice_area", "fee_terms", "lead_id"] },
  { name: "Closed", kind: "closed", stalled: null, required: [] },
];
const WORK: Record<string, string[]> = {
  Commercial: ["Drafting", "Negotiating", "Signing"],
  Corporate: ["Term sheet", "Diligence", "Drafting", "Negotiating", "Signing", "Closing"],
  Employment: ["Investigation", "Agency charge", "Drafting", "Negotiating", "Mediation"],
  Family: ["Drafting", "Filing", "Discovery", "Negotiating", "Mediation", "Hearing", "Finalization"],
  "Intellectual property": ["Clearance search", "Drafting", "Filed", "Office action", "Negotiating", "Registered"],
  Litigation: ["Pleadings", "Discovery", "Motion practice", "Settlement talks", "Trial prep"],
  "Real estate": ["Contract", "Due diligence", "Filing", "Negotiating", "Signing", "Closing"],
  "Trusts & estates": ["Drafting", "Signing", "Funding", "Petition filed", "Administration", "Distribution"],
};

let db: PGlite;
let firm: string;
let otherFirm: string;
let acme: string;

async function one<T>(sql: string, params: unknown[] = [], on: PGlite | Transaction = db): Promise<T> {
  const r = await on.query<T>(sql, params);
  return r.rows[0]!;
}
const id = async (sql: string, params: unknown[], on: PGlite | Transaction = db) => (await one<{ id: string }>(sql, params, on)).id;

const stageId = (ws: string, pipeline: string, name: string) =>
  id(
    `select s.id from public.pipeline_stages s join public.pipelines p on p.id = s.pipeline_id
     where p.workspace_id = $1 and p.name = $2 and s.name = $3`,
    [ws, pipeline, name],
  );
const pipelineId = (ws: string, name: string) => id("select id from public.pipelines where workspace_id = $1 and name = $2", [ws, name]);

let numbered = 0;
/** A matter the server adds for one test, so tests don't share what they change. */
const newMatter = (fields: Record<string, unknown> = {}) => {
  numbered += 1;
  const row: Record<string, unknown> = {
    workspace_id: firm,
    client_id: acme,
    number: `2026-${String(numbered).padStart(4, "0")}`,
    name: `Matter ${numbered}`,
    lead_id: RACHEL,
    created_by: RACHEL,
    ...fields,
  };
  const keys = Object.keys(row);
  return id(`insert into public.matters (${keys.join(", ")}) values (${keys.map((_, i) => `$${i + 1}`).join(", ")}) returning id`, Object.values(row));
};

interface Placement {
  status: string;
  intake: string;
  work: string | null;
  opened_on: string | null;
  closed_on: string | null;
  /** Whether the matter entered its stage in this transaction. */
  intake_reset: boolean;
  work_reset: boolean | null;
}
const placement = (on: PGlite | Transaction, matter: string) =>
  one<Placement>(
    `select m.status, i.name as intake, w.name as work, m.opened_on::text as opened_on, m.closed_on::text as closed_on,
            m.intake_entered_at = now() as intake_reset, m.work_entered_at = now() as work_reset
     from public.matters m
     join public.pipeline_stages i on i.id = m.intake_stage_id
     left join public.pipeline_stages w on w.id = m.work_stage_id
     where m.id = $1`,
    [matter],
    on,
  );

/** The firm's today, in New York. */
const firmToday = async (on: PGlite | Transaction) => (await one<{ d: string }>("select (now() at time zone 'America/New_York')::date::text as d", [], on)).d;

/** Runs a write that should be refused, in a savepoint so the test's transaction carries on, and returns the error. */
async function refused(tx: Transaction, write: () => Promise<unknown>): Promise<{ code?: string; message: string }> {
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

beforeAll(async () => {
  db = await createTestDb();
  await createUser(db, RACHEL, "rachel.lee@haleortiz.example");
  await createUser(db, MARCUS, "marcus.ortiz@haleortiz.example");
  await createUser(db, PRIYA, "priya.shah@haleortiz.example");
  await createUser(db, OUTSIDER, "sam@otherfirm.example");

  firm = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id", [RACHEL]);
  await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'admin'), ($1, $3, 'attorney')", [
    firm,
    MARCUS,
    PRIYA,
  ]);
  otherFirm = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Other Firm PLLC', $1) returning id", [OUTSIDER]);
  acme = await id("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', 'Acme Corp', 'client', $2) returning id", [
    firm,
    RACHEL,
  ]);
}, 60_000);

describe("pipelines", () => {
  it("a new firm gets the intake pipeline and the eight work pipelines, in order", async () => {
    const r = await db.query<{
      kind: string;
      name: string;
      practice_area: string | null;
      stages: { name: string; kind: string; stalled: number | null; required: string[] }[];
    }>(
      `select p.kind, p.name, p.practice_area,
         (select json_agg(json_build_object('name', s.name, 'kind', s.kind, 'stalled', s.stalled_after_days, 'required', s.required)
                 order by s.position)
          from public.pipeline_stages s where s.pipeline_id = p.id) as stages
       from public.pipelines p where p.workspace_id = $1 order by p.position`,
      [firm],
    );
    expect(r.rows.map((p) => [p.kind, p.name, p.practice_area])).toEqual([
      ["intake", "Intake", null],
      ...Object.keys(WORK).map((area) => ["work", area, area]),
    ]);
    expect(r.rows[0]!.stages).toEqual(INTAKE);
    for (const p of r.rows.slice(1)) {
      expect(p.stages).toEqual(WORK[p.name]!.map((name) => ({ name, kind: "active", stalled: 30, required: [] })));
    }

    // Each person's own workspace holds no matters, so it gets no pipelines.
    const personal = await one<{ workspaces: number; pipelines: number }>(
      `select (select count(*)::int from public.workspaces where kind = 'personal') as workspaces,
              (select count(*)::int from public.pipelines p join public.workspaces w on w.id = p.workspace_id where w.kind = 'personal') as pipelines`,
    );
    expect(personal).toEqual({ workspaces: 4, pipelines: 0 });
  });

  it("the app's lists hold the database's values", async () => {
    const values = async (type: string) => (await db.query<{ v: string }>(`select unnest(enum_range(null::public.${type}))::text as v`)).rows.map((r) => r.v);
    expect(await values("fee_terms")).toEqual(FEE_TERMS.map((t) => t.value));
    expect(await values("conflicts_status")).toEqual(CONFLICTS_STATUSES.map((s) => s.value));
    expect(await values("engagement_status")).toEqual(ENGAGEMENT_STATUSES.map((s) => s.value));

    // Every property the app offers can be required, and nothing else.
    const consultation = await stageId(firm, "Intake", "Consultation");
    const got = await asUser(db, MARCUS, async (tx) => {
      const all = await tx.query<{ required: string[] }>("update public.pipeline_stages set required = $1 where id = $2 returning required", [
        REQUIRABLE_PROPERTIES.map((p) => p.value),
        consultation,
      ]);
      const status = await refused(tx, () => tx.query("update public.pipeline_stages set required = '{status}' where id = $1", [consultation]));
      return { all: all.rows[0]!.required, status: status.code };
    });
    expect(got).toEqual({ all: ["practice_area", "jurisdiction", "fee_terms", "lead_id", "originating_id"], status: "23514" });
  });

  it("members read pipelines; only an admin changes them; another firm sees none", async () => {
    const consultation = await stageId(firm, "Intake", "Consultation");
    const litigation = await pipelineId(firm, "Litigation");
    const appeal = "insert into public.pipeline_stages (workspace_id, pipeline_id, name, position) values ($1, $2, 'Appeal', 9)";

    const byMember = await asUser(db, PRIYA, async (tx) => {
      const counts = await one<{ pipelines: number; stages: number }>(
        "select (select count(*)::int from public.pipelines) as pipelines, (select count(*)::int from public.pipeline_stages) as stages",
        [],
        tx,
      );
      const changed = await tx.query("update public.pipeline_stages set stalled_after_days = 2 where id = $1 returning id", [consultation]);
      const added = await refused(tx, () => tx.query(appeal, [firm, litigation]));
      const removed = await tx.query("delete from public.pipeline_stages where id = $1 returning id", [consultation]);
      const renamed = await tx.query("update public.pipelines set name = 'Disputes' where id = $1 returning id", [litigation]);
      return { counts, changed: changed.rows.length, added: added.code, removed: removed.rows.length, renamed: renamed.rows.length };
    });
    expect(byMember).toEqual({ counts: { pipelines: 9, stages: 50 }, changed: 0, added: "42501", removed: 0, renamed: 0 });

    const byAdmin = await asUser(db, MARCUS, async (tx) => {
      const changed = await tx.query<{ stalled_after_days: number }>(
        "update public.pipeline_stages set stalled_after_days = 2 where id = $1 returning stalled_after_days",
        [consultation],
      );
      await tx.query(appeal, [firm, litigation]);
      await tx.query("set constraints all immediate");
      const renamed = await tx.query<{ name: string }>("update public.pipelines set name = 'Disputes' where id = $1 returning name", [litigation]);
      // What a pipeline holds and what a stage means stay as they were made.
      const area = await refused(tx, () => tx.query("update public.pipelines set practice_area = 'Tax' where id = $1", [litigation]));
      const kind = await refused(tx, () => tx.query("update public.pipeline_stages set kind = 'open' where id = $1", [consultation]));
      const newPipeline = await refused(tx, () =>
        tx.query("insert into public.pipelines (workspace_id, kind, practice_area, name, position) values ($1, 'work', 'Tax', 'Tax', 9)", [firm]),
      );
      return { changed: changed.rows, renamed: renamed.rows, area: area.code, kind: kind.code, newPipeline: newPipeline.code };
    });
    expect(byAdmin).toEqual({
      changed: [{ stalled_after_days: 2 }],
      renamed: [{ name: "Disputes" }],
      area: "42501",
      kind: "42501",
      newPipeline: "42501",
    });

    const byOutsider = await asUser(db, OUTSIDER, (tx) =>
      one<{ mine: number; theirs: number; stages: number }>(
        `select (select count(*)::int from public.pipelines where workspace_id = $1) as mine,
                (select count(*)::int from public.pipelines where workspace_id = $2) as theirs,
                (select count(*)::int from public.pipeline_stages where workspace_id = $2) as stages`,
        [otherFirm, firm],
        tx,
      ),
    );
    expect(byOutsider).toEqual({ mine: 9, theirs: 0, stages: 0 });
  });

  it("the intake pipeline ends with one Open stage and one Closed stage; a practice area's pipeline has neither", async () => {
    // A firm of Marcus's own, with no matters in its stages.
    const ws = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Ortiz Law PC', $1) returning id", [MARCUS]);
    const intake = await pipelineId(ws, "Intake");
    const corporate = await pipelineId(ws, "Corporate");
    const open = await stageId(ws, "Intake", "Open");
    const stage = "insert into public.pipeline_stages (workspace_id, pipeline_id, name, position, kind) values ($1, $2, $3, $4, $5)";

    const got = await asUser(db, MARCUS, async (tx) => {
      await tx.query("set constraints all immediate");
      // A new intake stage goes in before Open.
      await tx.query("update public.pipeline_stages set position = position + 1 where pipeline_id = $1 and kind <> 'active'", [intake]);
      await tx.query(stage, [ws, intake, "Referral check", 4, "active"]);
      const names = await tx.query<{ name: string }>("select name from public.pipeline_stages where pipeline_id = $1 order by position", [intake]);
      const afterClosed = await refused(tx, () =>
        tx.query("update public.pipeline_stages set position = 9 where pipeline_id = $1 and name = 'Referral check'", [intake]),
      );
      const noOpen = await refused(tx, () => tx.query("delete from public.pipeline_stages where id = $1", [open]));
      const secondClosed = await refused(tx, () => tx.query(stage, [ws, intake, "Declined", 9, "closed"]));
      const closedInWork = await refused(tx, () => tx.query(stage, [ws, corporate, "Done", 9, "closed"]));
      const sameName = await refused(tx, () => tx.query(stage, [ws, corporate, "DILIGENCE", 9, "active"]));
      const empty = await refused(tx, () => tx.query("delete from public.pipeline_stages where pipeline_id = $1", [corporate]));
      return {
        names: names.rows.map((s) => s.name),
        refused: [afterClosed.code, noOpen.code, secondClosed.code, closedInWork.code, sameName.code, empty.code],
      };
    });
    expect(got).toEqual({
      names: ["New lead", "Consultation", "Conflicts", "Engagement", "Referral check", "Open", "Closed"],
      refused: ["23514", "23514", "23505", "23514", "23505", "23514"],
    });
  });
});

describe("a matter's place", () => {
  it("a matter's status follows its intake stage", async () => {
    // In intake since November, its conflicts cleared and its engagement signed, so it may open.
    const matter = await newMatter({ intake_entered_at: "2026-11-02T15:00:00Z", conflicts_status: "cleared", engagement_status: "signed" });
    const engagement = await stageId(firm, "Intake", "Engagement");
    const open = await stageId(firm, "Intake", "Open");
    const closed = await stageId(firm, "Intake", "Closed");

    const steps = await asUser(db, RACHEL, async (tx) => {
      const move = async (to: string) => {
        await tx.query("update public.matters set intake_stage_id = $1 where id = $2", [to, matter]);
        return placement(tx, matter);
      };
      const before = await placement(tx, matter);
      const moves = {
        today: await firmToday(tx),
        before,
        engagement: await move(engagement),
        open: await move(open),
        closed: await move(closed),
        reopened: await move(open),
        back: await move(engagement),
      };
      // Each change of status is in the audit log, though only the stage was written.
      const audited = await tx.query<{ details: { from: string; to: string } }>(
        "select details from public.audit_events where action = 'matter.status_changed' and target_id = $1 order by id",
        [matter],
      );
      return { ...moves, audited: audited.rows.map((e) => `${e.details.from} → ${e.details.to}`) };
    });
    expect(steps.audited).toEqual(["intake → open", "open → closed", "closed → open", "open → intake"]);
    const today = steps.today;
    expect(steps.before).toMatchObject({ status: "intake", intake: "New lead", opened_on: null, closed_on: null, intake_reset: false });
    expect(steps.engagement).toMatchObject({ status: "intake", intake: "Engagement", opened_on: null, closed_on: null, intake_reset: true });
    expect(steps.open).toMatchObject({ status: "open", intake: "Open", opened_on: today, closed_on: null, intake_reset: true });
    expect(steps.closed).toMatchObject({ status: "closed", intake: "Closed", opened_on: today, closed_on: today, intake_reset: true });
    expect(steps.reopened).toMatchObject({ status: "open", intake: "Open", opened_on: today, closed_on: null });
    expect(steps.back).toMatchObject({ status: "intake", intake: "Engagement", opened_on: today, closed_on: null });

    // Reopening keeps the day it first opened.
    const filed = await newMatter({ status: "closed", opened_on: "2026-01-15", closed_on: "2026-03-01", conflicts_status: "cleared", engagement_status: "signed" });
    const reopened = await asUser(db, RACHEL, async (tx) => {
      await tx.query("update public.matters set intake_stage_id = $1 where id = $2", [open, filed]);
      return placement(tx, filed);
    });
    expect(reopened).toMatchObject({ status: "open", intake: "Open", opened_on: "2026-01-15", closed_on: null, intake_reset: true });

    // The database dates a member's move; no one dates one by hand.
    const redated = await asUser(db, RACHEL, (tx) =>
      refused(tx, () => tx.query("update public.matters set intake_entered_at = '2026-01-01T15:00:00Z' where id = $1", [matter])),
    );
    expect(redated.code).toBe("42501");
  });

  it("an older write of status alone puts the matter in the matching stage", async () => {
    const consultation = await stageId(firm, "Intake", "Consultation");
    const got = await asUser(db, RACHEL, async (tx) => {
      const matter = await id(
        "insert into public.matters (workspace_id, client_id, number, name, lead_id) values ($1, $2, '2026-0900', 'Lease review', $3) returning id",
        [firm, acme, RACHEL],
        tx,
      );
      const inserted = await placement(tx, matter);
      await tx.query("update public.matters set status = 'closed' where id = $1", [matter]);
      const closed = await placement(tx, matter);
      await tx.query("update public.matters set status = 'intake' where id = $1", [matter]);
      const reopened = await placement(tx, matter);
      // A write naming both follows the stage.
      await tx.query("update public.matters set status = 'closed', intake_stage_id = $2 where id = $1", [matter, consultation]);
      const both = await placement(tx, matter);
      const opened = await id(
        `insert into public.matters (workspace_id, client_id, number, name, lead_id, status, conflicts_status, engagement_status)
         values ($1, $2, '2026-0901', 'Supply agreement', $3, 'open', 'cleared', 'signed') returning id`,
        [firm, acme, RACHEL],
        tx,
      );
      return { today: await firmToday(tx), inserted, closed, reopened, both, opened: await placement(tx, opened) };
    });
    expect(got.inserted).toMatchObject({ status: "intake", intake: "New lead", opened_on: null, closed_on: null, intake_reset: true });
    expect(got.closed).toMatchObject({ status: "closed", intake: "Closed", closed_on: got.today });
    expect(got.reopened).toMatchObject({ status: "intake", intake: "New lead", closed_on: null });
    expect(got.both).toMatchObject({ status: "intake", intake: "Consultation", closed_on: null });
    expect(got.opened).toMatchObject({ status: "open", intake: "Open", opened_on: got.today, work: null });
  });

  it("an open matter's work stage follows its practice area", async () => {
    const matter = await newMatter({ practice_area: "Litigation", fee_terms: "hourly", conflicts_status: "cleared", engagement_status: "signed" });
    const open = await stageId(firm, "Intake", "Open");
    const closed = await stageId(firm, "Intake", "Closed");
    const discovery = await stageId(firm, "Litigation", "Discovery");
    const diligence = await stageId(firm, "Corporate", "Diligence");

    const got = await asUser(db, RACHEL, async (tx) => {
      const set = async (assignments: string, ...params: unknown[]) => {
        await tx.query(`update public.matters set ${assignments} where id = $1`, [matter, ...params]);
        return placement(tx, matter);
      };
      const workStage = (stage: string) => refused(tx, () => tx.query("update public.matters set work_stage_id = $2 where id = $1", [matter, stage]));
      return {
        inIntake: await placement(tx, matter),
        beforeOpening: (await workStage(discovery)).code,
        opened: await set("intake_stage_id = $2", open),
        moved: await set("work_stage_id = $2", discovery),
        anotherPipeline: (await workStage(diligence)).code,
        realEstate: await set("practice_area = $2", "Real estate"),
        folded: await set("practice_area = $2", "LITIGATION"),
        tax: await set("practice_area = $2", "Tax"),
        both: await set("practice_area = $2, work_stage_id = $3", "Corporate", diligence),
        closed: await set("intake_stage_id = $2", closed),
      };
    });
    expect(got.inIntake).toMatchObject({ status: "intake", work: null, work_reset: null });
    expect(got.beforeOpening).toBe("23514");
    expect(got.opened).toMatchObject({ status: "open", work: "Pleadings", work_reset: true });
    expect(got.moved).toMatchObject({ work: "Discovery", work_reset: true });
    expect(got.anotherPipeline).toBe("23514");
    expect(got.realEstate).toMatchObject({ work: "Contract" });
    expect(got.folded).toMatchObject({ work: "Pleadings" });
    expect(got.tax).toMatchObject({ status: "open", work: null, work_reset: null });
    expect(got.both).toMatchObject({ work: "Diligence" });
    expect(got.closed).toMatchObject({ status: "closed", work: null, work_reset: null });
  });
});

describe("the backfill", () => {
  it("the backfill places every existing matter", async () => {
    const { db: old, applyRest } = await createTestDbBefore("20261207001000_pipelines.sql");
    await createUser(old, RACHEL, "rachel.lee@haleortiz.example");
    const ws = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id", [RACHEL], old);
    const client = await id(
      "insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', 'Acme Corp', 'client', $2) returning id",
      [ws, RACHEL],
      old,
    );
    const legacy = (number: string, f: { status: string; practice_area?: string; stage?: string; opened_on: string; closed_on?: string; created_at?: string }) =>
      id(
        `insert into public.matters (workspace_id, client_id, number, name, lead_id, created_by, status, practice_area, stage, opened_on, closed_on, created_at)
         values ($1, $2, $3, $3, $4, $4, $5, $6, $7, $8, $9, coalesce($10::timestamptz, now())) returning id`,
        [ws, client, number, RACHEL, f.status, f.practice_area ?? null, f.stage ?? null, f.opened_on, f.closed_on ?? null, f.created_at ?? null],
        old,
      );
    await legacy("A", { status: "intake", practice_area: "Litigation", opened_on: "2026-11-20", created_at: "2026-11-20T15:00:00Z" });
    const b = await legacy("B", { status: "open", practice_area: "Litigation", stage: "discovery", opened_on: "2026-02-02" });
    await legacy("C", { status: "open", practice_area: "Corporate", stage: "Waiting on client", opened_on: "2026-02-10" });
    await legacy("D", { status: "open", practice_area: "Tax", stage: "Drafting", opened_on: "2026-01-05" });
    await legacy("E", { status: "closed", practice_area: "Family", stage: "Mediation", opened_on: "2025-10-01", closed_on: "2026-01-20" });
    // B moved to Discovery on June 1.
    await old.query(
      `insert into public.property_changes (workspace_id, object, record_id, property, old_value, new_value, source, changed_at)
       values ($1, 'matter', $2, 'stage', '"Pleadings"', '"Discovery"', 'app', '2026-06-01T14:00:00Z')`,
      [ws, b],
    );

    await applyRest();

    const r = await old.query<{
      number: string;
      status: string;
      intake: string;
      work: string | null;
      conflicts_status: string;
      engagement_status: string;
      opened_on: string | null;
      closed_on: string | null;
      intake_entered_at: Date;
      work_entered_at: Date | null;
    }>(
      `select m.number, m.status, i.name as intake, w.name as work, m.conflicts_status, m.engagement_status,
              m.opened_on::text as opened_on, m.closed_on::text as closed_on, m.intake_entered_at, m.work_entered_at
       from public.matters m
       join public.pipeline_stages i on i.id = m.intake_stage_id and i.workspace_id = m.workspace_id
       left join public.pipeline_stages w on w.id = m.work_stage_id
       order by m.number`,
    );
    const rows = r.rows.map((m) => ({ ...m, intake_entered_at: m.intake_entered_at.toISOString(), work_entered_at: m.work_entered_at?.toISOString() ?? null }));
    const settled = { conflicts_status: "cleared", engagement_status: "signed" };
    expect(rows).toEqual([
      // Still in intake: a new lead since it was added, and never opened.
      { number: "A", status: "intake", intake: "New lead", work: null, conflicts_status: "not_started", engagement_status: "not_sent",
        opened_on: null, closed_on: null, intake_entered_at: "2026-11-20T15:00:00.000Z", work_entered_at: null },
      // Open: its old stage found by name, entered when it last changed.
      { number: "B", status: "open", intake: "Open", work: "Discovery", ...settled,
        opened_on: "2026-02-02", closed_on: null, intake_entered_at: "2026-02-02T05:00:00.000Z", work_entered_at: "2026-06-01T14:00:00.000Z" },
      // A stage the pipeline doesn't have starts at its first stage.
      { number: "C", status: "open", intake: "Open", work: "Term sheet", ...settled,
        opened_on: "2026-02-10", closed_on: null, intake_entered_at: "2026-02-10T05:00:00.000Z", work_entered_at: "2026-02-10T05:00:00.000Z" },
      // No pipeline for its practice area.
      { number: "D", status: "open", intake: "Open", work: null, ...settled,
        opened_on: "2026-01-05", closed_on: null, intake_entered_at: "2026-01-05T05:00:00.000Z", work_entered_at: null },
      { number: "E", status: "closed", intake: "Closed", work: null, ...settled,
        opened_on: "2025-10-01", closed_on: "2026-01-20", intake_entered_at: "2026-01-20T05:00:00.000Z", work_entered_at: null },
    ]);

    const pipelines = await one<{ n: number }>("select count(*)::int as n from public.pipelines where workspace_id = $1", [ws], old);
    expect(pipelines.n).toBe(9);
    await old.close();
  }, 60_000);
});
