import { CONFLICTS_STATUSES, ENGAGEMENT_STATUSES, FEE_TERMS, REQUIRABLE_PROPERTIES } from "@spector/core";
import { beforeAll, describe, expect, it } from "vitest";
import { allowSeveralFirms, asUser, type TestPg, type TestTx, createTestDb, createTestDbBefore, createUser, ON_REAL_POSTGRES } from "./harness";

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

let db: TestPg;
let firm: string;
let otherFirm: string;
let acme: string;

async function one<T>(sql: string, params: unknown[] = [], on: TestPg | TestTx = db): Promise<T> {
  const r = await on.query<T>(sql, params);
  return r.rows[0]!;
}
const id = async (sql: string, params: unknown[], on: TestPg | TestTx = db) => (await one<{ id: string }>(sql, params, on)).id;

const stageId = (ws: string, pipeline: string, name: string) =>
  id(
    `select s.id from public.pipeline_stages s join public.pipelines p on p.id = s.pipeline_id
     where p.workspace_id = $1 and p.name = $2 and s.name = $3`,
    [ws, pipeline, name],
  );
const pipelineId = (ws: string, name: string) => id("select id from public.pipelines where workspace_id = $1 and name = $2", [ws, name]);

/** What a matter needs before it may open: its conflicts cleared after a search, and its engagement signed. */
/** An open matter closes through its checklist, and opens again with a reason: this says so, as public.close_matter does. */
const DECLARE_CLOSING = "select set_config('spector.closing_matter', $1, true)";
const READY = { conflicts_status: "cleared", conflicts_checked_at: "2026-12-01T15:00:00Z", engagement_status: "signed" };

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
const placement = (on: TestPg | TestTx, matter: string) =>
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
const firmToday = async (on: TestPg | TestTx) => (await one<{ d: string }>("select (now() at time zone 'America/New_York')::date::text as d", [], on)).d;

/** Runs a write that should be refused, in a savepoint so the test's transaction carries on, and returns the error. */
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

beforeAll(async () => {
  db = await createTestDb();
  await allowSeveralFirms(db);
  // These suites test firm-wide records, so their matters are open to the firm. Walls on the
  // new tables are tested in walls-crm.test.ts.
  await db.query("alter table public.matters alter column access set default 'open'");
  await createUser(db, RACHEL, "rachel.lee@haleortiz.example");
  await createUser(db, MARCUS, "marcus.ortiz@haleortiz.example");
  await createUser(db, PRIYA, "priya.shah@haleortiz.example");
  await createUser(db, OUTSIDER, "sam@otherfirm.example");
  await db.query("update public.profiles set display_name = 'Rachel Lee' where id = $1", [RACHEL]);
  await db.query("update public.profiles set display_name = 'Marcus Ortiz' where id = $1", [MARCUS]);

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
    const matter = await newMatter({ intake_entered_at: "2026-11-02T15:00:00Z", ...READY });
    const engagement = await stageId(firm, "Intake", "Engagement");
    const open = await stageId(firm, "Intake", "Open");
    const closed = await stageId(firm, "Intake", "Closed");

    const steps = await asUser(db, RACHEL, async (tx) => {
      await tx.query(DECLARE_CLOSING, [matter]);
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
        "select detail as details from public.audit_events where action = 'matter.status_changed' and target_id = $1 order by id",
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
    const filed = await newMatter({ status: "closed", opened_on: "2026-01-15", closed_on: "2026-03-01", ...READY });
    const reopened = await asUser(db, RACHEL, async (tx) => {
      await tx.query(DECLARE_CLOSING, [filed]);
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
      // No RETURNING: the new matter's read wall looks the row up, and the insert can't see itself yet.
      const matter = "00000000-0000-4000-8000-00000000e900";
      await tx.query(
        "insert into public.matters (id, workspace_id, client_id, number, name, lead_id) values ($1, $2, $3, '2026-0900', 'Lease review', $4)",
        [matter, firm, acme, RACHEL],
      );
      const inserted = await placement(tx, matter);
      await tx.query("update public.matters set status = 'closed' where id = $1", [matter]);
      const closed = await placement(tx, matter);
      await tx.query("update public.matters set status = 'intake' where id = $1", [matter]);
      const reopened = await placement(tx, matter);
      // A write naming both follows the stage.
      await tx.query("update public.matters set status = 'closed', intake_stage_id = $2 where id = $1", [matter, consultation]);
      const both = await placement(tx, matter);
      return { today: await firmToday(tx), inserted, closed, reopened, both };
    });
    // A member's matter can't be added open: it has no conflict search yet. The server's can, once ready.
    const opened = await placement(db, await newMatter({ name: "Supply agreement", status: "open", ...READY }));
    expect(got.inserted).toMatchObject({ status: "intake", intake: "New lead", opened_on: null, closed_on: null, intake_reset: true });
    expect(got.closed).toMatchObject({ status: "closed", intake: "Closed", closed_on: got.today });
    expect(got.reopened).toMatchObject({ status: "intake", intake: "New lead", closed_on: null });
    expect(got.both).toMatchObject({ status: "intake", intake: "Consultation", closed_on: null });
    expect(opened).toMatchObject({ status: "open", intake: "Open", opened_on: got.today, work: null });
  });

  it("an open matter's work stage follows its practice area", async () => {
    const matter = await newMatter({ practice_area: "Litigation", fee_terms: "hourly", ...READY });
    const open = await stageId(firm, "Intake", "Open");
    const closed = await stageId(firm, "Intake", "Closed");
    const discovery = await stageId(firm, "Litigation", "Discovery");
    const diligence = await stageId(firm, "Corporate", "Diligence");

    const got = await asUser(db, RACHEL, async (tx) => {
      await tx.query(DECLARE_CLOSING, [matter]);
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

/** The firm's intake stages by name. */
async function intakeStages(ws: string): Promise<(name: string) => string> {
  const rows = (
    await db.query<{ name: string; id: string }>(
      "select s.name, s.id from public.pipeline_stages s join public.pipelines p on p.id = s.pipeline_id where p.workspace_id = $1 and p.kind = 'intake'",
      [ws],
    )
  ).rows;
  return (name) => rows.find((s) => s.name === name)!.id;
}

const move = async (tx: TestTx, matter: string, to: string, expected: string | null) =>
  (await one<{ answer: Record<string, unknown> }>("select public.move_matter($1, $2, $3) as answer", [matter, to, expected], tx)).answer;

/** Acts as another person for the rest of the transaction. */
const actAs = (tx: TestTx, user: string) => tx.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);

describe("moving a matter", () => {
  it("move_matter moves within a pipeline and answers each refusal", async () => {
    const at = await intakeStages(firm);
    const pleadings = await stageId(firm, "Litigation", "Pleadings");
    const discovery = await stageId(firm, "Litigation", "Discovery");
    const diligence = await stageId(firm, "Corporate", "Diligence");
    // Everything it needs to open but its conflicts and its engagement.
    const matter = await newMatter({ practice_area: "Litigation", fee_terms: "hourly" });
    // Nothing yet but its name and lead.
    const bare = await newMatter();
    // Ready to open, but with no practice area or fee terms.
    const unfilled = await newMatter({ ...READY });
    const gone = await newMatter({ deleted_at: "2026-12-01T15:00:00Z" });

    const got = await asUser(db, RACHEL, async (tx) => {
      const moved = await move(tx, matter, at("Consultation"), at("New lead"));
      await actAs(tx, OUTSIDER);
      const anotherFirm = await move(tx, matter, at("Conflicts"), at("Consultation"));
      await actAs(tx, RACHEL);
      const deleted = await move(tx, gone, at("Consultation"), at("New lead"));
      const anotherPracticeArea = await move(tx, matter, diligence, null);
      const noSuchStage = await move(tx, matter, "00000000-0000-4000-8000-00000000dead", at("Consultation"));

      // Marcus moves it on while Rachel's board still shows it in Consultation.
      await actAs(tx, MARCUS);
      const byMarcus = await move(tx, matter, at("Conflicts"), at("Consultation"));
      await actAs(tx, RACHEL);
      const changed = await move(tx, matter, at("Engagement"), at("Consultation"));
      const now = (await one<{ now: string }>("select to_jsonb(now()) #>> '{}' as now", [], tx)).now;

      const required = await move(tx, bare, at("Engagement"), at("New lead"));
      const requiredMany = await move(tx, unfilled, at("Open"), at("New lead"));
      const notReady = await move(tx, matter, at("Open"), at("Conflicts"));
      const unreadyAndUnfilled = await move(tx, bare, at("Open"), at("New lead"));
      await tx.query("update public.matters set engagement_status = 'signed' where id = $1", [matter]);
      const notCleared = await move(tx, matter, at("Open"), at("Conflicts"));
      await tx.query("select public.check_matter_conflicts($1)", [matter]);
      await tx.query("update public.matters set conflicts_status = 'cleared' where id = $1", [matter]);
      const opened = await move(tx, matter, at("Open"), at("Conflicts"));
      const placed = await placement(tx, matter);
      const working = await move(tx, matter, discovery, pleadings);
      const again = await move(tx, matter, discovery, discovery);
      return {
        moved, anotherFirm, deleted, anotherPracticeArea, noSuchStage, byMarcus, changed, now, required, requiredMany,
        notReady, unreadyAndUnfilled, notCleared, opened, placed, working, again, worked: await placement(tx, matter),
      };
    });
    expect(got.moved).toEqual({ moved: true });
    expect(got.anotherFirm).toEqual({ moved: false, reason: "missing" });
    expect(got.deleted).toEqual({ moved: false, reason: "missing" });
    expect(got.anotherPracticeArea).toEqual({ moved: false, reason: "stale" });
    expect(got.noSuchStage).toEqual({ moved: false, reason: "stale" });
    expect(got.byMarcus).toEqual({ moved: true });
    expect(got.changed).toEqual({ moved: false, reason: "changed", stage: { id: at("Conflicts"), name: "Conflicts" }, by: "Marcus Ortiz", at: got.now });
    expect(got.required).toEqual({ moved: false, reason: "required", missing: ["fee_terms"] });
    expect(got.requiredMany).toEqual({ moved: false, reason: "required", missing: ["practice_area", "fee_terms"] });
    expect(got.notReady).toEqual({ moved: false, reason: "not_ready", blockers: ["conflicts", "engagement"] });
    // A matter that can't open yet is told so before it's asked for anything.
    expect(got.unreadyAndUnfilled).toEqual({ moved: false, reason: "not_ready", blockers: ["conflicts", "engagement"] });
    expect(got.notCleared).toEqual({ moved: false, reason: "not_ready", blockers: ["conflicts"] });
    expect(got.opened).toEqual({ moved: true });
    expect(got.placed).toMatchObject({ status: "open", intake: "Open", work: "Pleadings" });
    expect(got.working).toEqual({ moved: true });
    expect(got.again).toEqual({ moved: true });
    expect(got.worked).toMatchObject({ status: "open", intake: "Open", work: "Discovery" });
  });

  it("opening asks for what the first stage of the matter's practice area requires", async () => {
    const at = await intakeStages(firm);
    const pleadings = await stageId(firm, "Litigation", "Pleadings");
    // Ready to open, with all that Open asks for, but no jurisdiction.
    const matter = await newMatter({ practice_area: "Litigation", fee_terms: "hourly", ...READY });
    const got = await asUser(db, RACHEL, async (tx) => {
      await tx.query("update public.pipeline_stages set required = '{jurisdiction}' where id = $1", [pleadings]);
      const asked = await move(tx, matter, at("Open"), at("New lead"));
      await tx.query("update public.matters set jurisdiction = 'New York' where id = $1", [matter]);
      const opened = await move(tx, matter, at("Open"), at("New lead"));
      return { asked, opened, placed: await placement(tx, matter) };
    });
    expect(got.asked).toEqual({ moved: false, reason: "required", missing: ["jurisdiction"] });
    expect(got.opened).toEqual({ moved: true });
    expect(got.placed).toMatchObject({ status: "open", work: "Pleadings" });
  });

  it("a matter is audited once as added, whatever stage it starts in", async () => {
    const lead = await newMatter({ name: "Fence dispute" });
    const opened = await newMatter({ name: "Lease review", status: "open", ...READY });
    const audits = await db.query<{ target_id: string; action: string; summary: string }>(
      "select target_id, action, summary from public.audit_events where target_id = any($1::text[]) and action like 'matter%created' order by id",
      [[lead, opened]],
    );
    expect(audits.rows.map((a) => [a.target_id === lead ? "lead" : "opened", a.action, a.summary.replace(/ \(.*\)$/, "")])).toEqual([
      ["lead", "matter_created", "Added the matter Fence dispute"],
      ["opened", "matter_created", "Added the matter Lease review"],
    ]);
  });

  it("no path opens an unready matter", async () => {
    const matter = await newMatter({ practice_area: "Litigation", fee_terms: "hourly" });
    const open = await stageId(firm, "Intake", "Open");
    const newLead = await stageId(firm, "Intake", "New lead");
    const refusals = await asUser(db, RACHEL, async (tx) => {
      const status = await refused(tx, () => tx.query("update public.matters set status = 'open' where id = $1", [matter]));
      const stage = await refused(tx, () => tx.query("update public.matters set intake_stage_id = $2 where id = $1", [matter, open]));
      const inserted = await refused(tx, () =>
        tx.query(
          "insert into public.matters (workspace_id, client_id, number, name, lead_id, status) values ($1, $2, '2026-0950', 'Opened at once', $3, 'open')",
          [firm, acme, RACHEL],
        ),
      );
      const byStatus = await refused(tx, () => tx.query(`select public.update_property('matter', $1, 'status', '"intake"', '"open"')`, [matter]));
      const byStage = await refused(tx, () =>
        tx.query("select public.update_property('matter', $1, 'intake_stage_id', to_jsonb($2::text), to_jsonb($3::text))", [matter, newLead, open]),
      );
      return [status, stage, inserted, byStatus, byStage].map((e) => `${e.code}: ${e.message}`);
    });
    const unready = "23514: A matter opens only after its conflicts are cleared and its engagement is signed.";
    expect(refusals.slice(0, 3)).toEqual([unready, unready, unready]);
    expect(refusals.slice(3).map((r) => r.slice(0, 5))).toEqual(["22023", "22023"]);

    // Nor can the server open it.
    await expect(db.query("update public.matters set status = 'open' where id = $1", [matter])).rejects.toMatchObject({ code: "23514" });
  });
});

describe("a matter's conflicts", () => {
  type Hit = { kind: string; record_id: string; matter_id: string | null; role: string | null; sources: { as: string }[] };
  type Named = { kind: string; name: string; status: string | null; role: string | null; matter_number: string | null; query: string; as: string };

  it("a conflict search covers the client and the opposing parties, not the matter's own", async () => {
    const kestrel = await id(
      "insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', 'Kestrel Foods', 'client', $2) returning id",
      [firm, RACHEL],
    );
    const matter = await newMatter({ client_id: kestrel, name: "Supplier dispute" });
    const person = (first: string, last: string) =>
      id("insert into public.people (workspace_id, first_name, last_name, created_by) values ($1, $2, $3, $4) returning id", [firm, first, last, RACHEL]);
    const [wren, fenn] = [await person("Tobias", "Wren"), await person("Odile", "Fenn")];
    await db.query(
      `insert into public.matter_parties (workspace_id, matter_id, role, person_id, organization, created_by)
       values ($1, $2, 'adverse_party', $3, null, $5), ($1, $2, 'witness', $4, null, $5), ($1, $2, 'opposing_counsel', null, 'Larkspur Partners LLP', $5)`,
      [firm, matter, wren, fenn, RACHEL],
    );
    // A former client shares the adverse party's name. Another shares the witness's, and witnesses aren't searched.
    const formerWren = await id(
      "insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'person', 'Tobias Wren', 'former', $2) returning id",
      [firm, RACHEL],
    );
    await db.query("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'person', 'Odile Fenn', 'former', $2)", [firm, RACHEL]);
    const wrenParty = await id("select id from public.matter_parties where matter_id = $1 and person_id = $2", [matter, wren]);

    const got = await asUser(db, RACHEL, async (tx) => {
      const answer = (await one<{ a: { checked: boolean; hits: Hit[]; checked_at: string } }>("select public.check_matter_conflicts($1) as a", [matter], tx)).a;
      const kept = await one<{ conflicts_status: string; count: number; checked_at: string }>(
        "select conflicts_status, conflicts_hit_count as count, to_jsonb(conflicts_checked_at) #>> '{}' as checked_at from public.matters where id = $1",
        [matter],
        tx,
      );
      const evidence = (
        await tx.query("select kind, record_id, hit_matter_id, role, deleted, removed, source from public.conflict_evidence where matter_id = $1", [matter])
      ).rows;
      const audited = await tx.query<{ details: Record<string, unknown> }>(
        "select detail as details from public.audit_events where action = 'matter.conflicts_checked' and target_id = $1",
        [matter],
      );
      const review = (await one<{ r: { hits: Named[] } }>("select public.matter_conflict_review($1) as r", [matter], tx)).r;
      await actAs(tx, OUTSIDER);
      const outsider = (await one<{ a: unknown }>("select public.check_matter_conflicts($1) as a", [matter], tx)).a;
      return { answer, kept, evidence, audited: audited.rows, review, outsider };
    });
    // Kept as ids, each hit with the names that found it, and audited as a count; the review gives a reader the names.
    expect(got.answer.hits).toEqual([
      { kind: "client", record_id: formerWren, matter_id: null, role: null, deleted: false, removed: false, sources: [{ as: "adverse_party", party_id: wrenParty }] },
    ]);
    expect(got.review.hits).toEqual([
      expect.objectContaining({ kind: "client", name: "Tobias Wren", status: "former", role: null, matter_number: null, query: "Tobias Wren", as: "adverse_party" }),
    ]);
    expect(got.answer.checked).toBe(true);
    expect(got.kept).toEqual({ conflicts_status: "in_review", count: 1, checked_at: got.answer.checked_at });
    expect(got.evidence).toEqual([
      { kind: "client", record_id: formerWren, hit_matter_id: null, role: null, deleted: false, removed: false, source: { as: "adverse_party", party_id: wrenParty } },
    ]);
    expect(got.audited).toHaveLength(1);
    expect(got.audited[0]!.details).toMatchObject({ count: 1, checked_at: got.answer.checked_at });
    expect(got.audited[0]!.details).not.toHaveProperty("hits");
    expect(got.outsider).toEqual({ checked: false, reason: "missing" });
  });

  it("cleared needs a search; clearing is audited with how many it found", async () => {
    const matter = await newMatter({ name: "Harbor lease" });
    await db.query(
      "insert into public.matter_parties (workspace_id, matter_id, role, organization, created_by) values ($1, $2, 'adverse_party', 'Harrow Quill Ltd', $3)",
      [firm, matter, RACHEL],
    );
    await db.query("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'person', 'Quill Harrow', 'former', $2)", [firm, RACHEL]);

    const got = await asUser(db, RACHEL, async (tx) => {
      const direct = await refused(tx, () => tx.query("update public.matters set conflicts_status = 'cleared' where id = $1", [matter]));
      const forged = await refused(tx, () =>
        tx.query("update public.matters set conflicts_checked_at = now(), conflicts_hit_count = 0, conflicts_status = 'cleared' where id = $1", [matter]),
      );
      const byProperty = await refused(tx, () => tx.query(`select public.update_property('matter', $1, 'conflicts_status', '"not_started"', '"cleared"')`, [matter]));
      const checked = (await one<{ a: { hits: Hit[] } }>("select public.check_matter_conflicts($1) as a", [matter], tx)).a;
      const named = (await one<{ r: { hits: Named[] } }>("select public.matter_conflict_review($1) as r", [matter], tx)).r.hits;
      const saved = (await one<{ s: unknown }>(`select public.update_property('matter', $1, 'conflicts_status', '"in_review"', '"cleared"') as s`, [matter], tx)).s;
      const audit = await tx.query<{ summary: string; details: { count: number; checked_at: string } }>(
        "select summary, detail as details from public.audit_events where action = 'matter.conflicts_cleared' and target_id = $1",
        [matter],
      );
      return { direct: direct.code, forged: forged.code, byProperty: byProperty.code, hits: checked.hits, named, saved, audit: audit.rows };
    });
    expect(got).toMatchObject({ direct: "23514", forged: "42501", byProperty: "23514", saved: { saved: true, value: "cleared" } });
    expect(got.named.map((h) => [h.name, h.as])).toEqual([["Quill Harrow", "adverse_party"]]);
    expect(got.audit).toHaveLength(1);
    expect(got.audit[0]!.details).toEqual({ count: got.hits.length, checked_at: expect.any(String) });
    expect(got.audit[0]!.summary).toContain("Harbor lease");
  });
});

describe("the Matters index", () => {
  /** Noon in New York, so many days before the firm's today. */
  const daysAgo = async (n: number) =>
    (
      await one<{ at: string }>(
        "select ((((now() at time zone 'America/New_York')::date - $1::int) + time '12:00') at time zone 'America/New_York')::text as at",
        [n],
      )
    ).at;

  it("matter_index lists each live matter of the firm once, with its stage and whether it has stalled", async () => {
    const conflictsStage = await stageId(firm, "Intake", "Conflicts");

    const fresh = await newMatter({ name: "Fresh lead", intake_entered_at: await daysAgo(0) });
    const onLimit = await newMatter({ name: "On its limit", intake_entered_at: await daysAgo(1) });
    const pastLimit = await newMatter({ name: "Past its limit", intake_entered_at: await daysAgo(2) });
    const inConflicts = await newMatter({ name: "In conflicts", intake_stage_id: conflictsStage, intake_entered_at: await daysAgo(4) });
    const pleading = await newMatter({ name: "Pleading", status: "open", practice_area: "Litigation", ...READY, work_entered_at: await daysAgo(31) });
    const untracked = await newMatter({ name: "Tax advice", status: "open", practice_area: "Tax", ...READY, intake_entered_at: await daysAgo(400) });
    const done = await newMatter({ name: "Done", status: "closed", ...READY, opened_on: "2026-01-05", closed_on: "2026-03-02" });
    const deleted = await newMatter({ name: "Deleted" });
    await db.query("update public.matters set deleted_at = now(), deleted_by = $2 where id = $1", [deleted, RACHEL]);
    const elsewhereClient = await id(
      "insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', 'Elsewhere Inc', 'client', $2) returning id",
      [otherFirm, OUTSIDER],
    );
    const elsewhere = await newMatter({ workspace_id: otherFirm, client_id: elsewhereClient, lead_id: OUTSIDER, created_by: OUTSIDER, name: "Elsewhere" });

    // The next task is the soonest one still open; a done one doesn't count, nor does a dateless one before a dated one.
    const task = (matter: string, title: string, due: string | null, completed: string | null = null) =>
      db.query(
        "insert into public.tasks (workspace_id, title, due_at, assignee_id, matter_id, created_by, completed_at) values ($1, $2, $3, $4, $5, $4, $6)",
        [firm, title, due, RACHEL, matter, completed],
      );
    await task(fresh, "Already done", await daysAgo(3), await daysAgo(3));
    await task(fresh, "No date yet", null);
    await task(fresh, "Chase the retainer", await daysAgo(-7));
    await task(fresh, "Send the engagement letter", await daysAgo(-1));
    // Last activity: the latest live note, call or meeting, or completed task, on the matter itself.
    const activity = (matter: string, kind: string, at: string) =>
      db.query<{ id: string }>("insert into public.activities (workspace_id, kind, matter_id, occurred_at, title, created_by) values ($1, $2, $3, $4, 'Logged', $5) returning id", [
        firm,
        kind,
        matter,
        at,
        RACHEL,
      ]);
    await activity(inConflicts, "note", "2026-12-01T15:00:00Z");
    await activity(inConflicts, "call", "2026-12-03T15:00:00Z");
    const removed = await activity(inConflicts, "note", "2026-12-04T15:00:00Z");
    await db.query("update public.activities set deleted_at = now() where id = $1", [removed.rows[0]!.id]);

    const mine = [fresh, onLimit, pastLimit, inConflicts, pleading, untracked, done, deleted, elsewhere];
    type Row = {
      id: string;
      name: string;
      number: string;
      client_name: string;
      lead_name: string | null;
      status: string;
      intake_stage: string;
      work_stage: string | null;
      stage_name: string;
      stage_entered_at: Date;
      stalled: boolean;
      next_task_title: string | null;
      next_task_due: Date | null;
      last_activity_at: Date | null;
      search_text: string;
    };
    const read = (user: string) =>
      asUser(db, user, async (tx) => (await tx.query<Row>("select * from public.matter_index where id = any($1) order by number", [mine])).rows);

    const rows = await read(RACHEL);
    const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
    // Each live matter of the firm, once; not the deleted one, nor another firm's.
    expect(rows.map((r) => r.name)).toEqual(["Fresh lead", "On its limit", "Past its limit", "In conflicts", "Pleading", "Tax advice", "Done"]);

    const stages = rows.map((r) => [r.name, r.intake_stage, r.work_stage, r.stage_name, r.stalled]);
    expect(stages).toEqual([
      ["Fresh lead", "New lead", null, "New lead", false],
      // New lead stalls after 1 day: on the limit's day it hasn't yet, and the day after it has.
      ["On its limit", "New lead", null, "New lead", false],
      ["Past its limit", "New lead", null, "New lead", true],
      ["In conflicts", "Conflicts", null, "Conflicts", true],
      // An open matter shows its work stage, which stalls after 30 days.
      ["Pleading", "Open", "Pleadings", "Pleadings", true],
      // Open, with no pipeline for its practice area: Open never stalls.
      ["Tax advice", "Open", null, "Open", false],
      ["Done", "Closed", null, "Closed", false],
    ]);
    expect(byId[pleading]!.stage_entered_at.toISOString()).toBe(new Date(await daysAgo(31)).toISOString());
    expect(byId[inConflicts]!.stage_entered_at.toISOString()).toBe(new Date(await daysAgo(4)).toISOString());

    expect(byId[fresh]).toMatchObject({ client_name: "Acme Corp", lead_name: "Rachel Lee", status: "intake", next_task_title: "Send the engagement letter" });
    expect(byId[fresh]!.next_task_due!.toISOString()).toBe(new Date(await daysAgo(-1)).toISOString());
    expect(byId[onLimit]).toMatchObject({ next_task_title: null, next_task_due: null, last_activity_at: null });
    expect(byId[inConflicts]!.last_activity_at!.toISOString()).toBe("2026-12-03T15:00:00.000Z");
    // A search finds a matter by its number, its name or its client's, folded.
    expect(byId[pleading]!.search_text).toContain(byId[pleading]!.number);
    expect(byId[pleading]!.search_text).toContain("pleading");
    expect(byId[pleading]!.search_text).toContain("acme corp");

    // The other firm sees its own matter, and none of these.
    expect((await read(OUTSIDER)).map((r) => r.name)).toEqual(["Elsewhere"]);
  });

  it("matter_facets lists the practice areas and leads of the firm's live matters, once each", async () => {
    await newMatter({ name: "Led by Marcus", lead_id: MARCUS, practice_area: "Zoning appeals" });
    const gone = await newMatter({ name: "Deleted, led by Priya", lead_id: PRIYA, practice_area: "Maritime" });
    await db.query("update public.matters set deleted_at = now(), deleted_by = $2 where id = $1", [gone, RACHEL]);

    type Facets = { practice_areas: string[]; lead_ids: string[] };
    const facets = (user: string, ws: string) =>
      asUser(db, user, async (tx) => one<Facets>("select * from public.matter_facets($1)", [ws], tx));
    const seen = await facets(RACHEL, firm);
    expect(seen.practice_areas).toContain("Zoning appeals");
    expect(seen.practice_areas).not.toContain("Maritime");
    expect(seen.practice_areas).toEqual([...new Set(seen.practice_areas)].sort());
    expect(seen.lead_ids).toContain(MARCUS);
    expect(seen.lead_ids).toContain(RACHEL);
    expect(seen.lead_ids).not.toContain(PRIYA);
    // Another firm's member sees nothing of this firm's.
    expect(await facets(OUTSIDER, firm)).toEqual({ practice_areas: [], lead_ids: [] });
  });

  it("matter_index counts the names a matter's last conflict search found, for the board's cards", async () => {
    const searched = await newMatter({ name: "Searched, two hits", conflicts_status: "in_review", conflicts_checked_at: "2026-12-01T15:00:00Z" });
    await db.query(
      "update public.matters set conflicts_hit_count = 2 where id = $1",
      [searched],
    );
    const fresh = await newMatter({ name: "Never searched" });
    const counts = await asUser(db, RACHEL, async (tx) =>
      (await tx.query<{ id: string; n: number }>("select id, conflicts_hit_count::int as n from public.matter_index where id = any($1)", [[searched, fresh]])).rows,
    );
    expect(Object.fromEntries(counts.map((r) => [r.id, r.n]))).toEqual({ [searched]: 2, [fresh]: 0 });
  });

  it("client_index counts each client's live matters that have stalled, so Needs attention can show them", async () => {
    const waiting = await id(
      "insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', 'Waiting Room LLC', 'client', $2) returning id",
      [firm, RACHEL],
    );
    // A new lead stalls the day after its first.
    await newMatter({ client_id: waiting, name: "Two days a new lead", intake_entered_at: await daysAgo(2) });
    await newMatter({ client_id: waiting, name: "Five days a new lead", intake_entered_at: await daysAgo(5) });
    await newMatter({ client_id: waiting, name: "New today", intake_entered_at: await daysAgo(0) });
    await newMatter({ client_id: waiting, name: "Long done", status: "closed", ...READY, opened_on: "2026-01-05", closed_on: "2026-03-02" });
    const gone = await newMatter({ client_id: waiting, name: "Deleted, nine days a new lead", intake_entered_at: await daysAgo(9) });
    await db.query("update public.matters set deleted_at = now(), deleted_by = $2 where id = $1", [gone, RACHEL]);

    const stalled = (user: string, client: string) =>
      asUser(db, user, async (tx) => (await tx.query<{ n: number }>("select stalled_matters::int as n from public.client_index where id = $1", [client])).rows);
    expect(await stalled(RACHEL, waiting)).toEqual([{ n: 2 }]);
    // A client with nothing stalled counts none; another firm sees neither.
    const calm = await id(
      "insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', 'Calm Waters Inc', 'client', $2) returning id",
      [firm, RACHEL],
    );
    await newMatter({ client_id: calm, name: "Fresh", intake_entered_at: await daysAgo(0) });
    expect(await stalled(RACHEL, calm)).toEqual([{ n: 0 }]);
    expect(await stalled(OUTSIDER, waiting)).toEqual([]);
  });
});

describe("a matter's parties", () => {
  type Conflicts = { conflicts_status: string; conflicts_stale: boolean; checked_at: string | null; count: number };
  type Added = { added: boolean; id?: string; reason?: string };
  const conflictsOf = (on: TestPg | TestTx, matter: string) =>
    one<Conflicts>(
      "select conflicts_status, conflicts_stale, to_jsonb(conflicts_checked_at) #>> '{}' as checked_at, conflicts_hit_count as count from public.matters where id = $1",
      [matter],
      on,
    );
  const addParty = async (tx: TestTx, matter: string, role: string, who: { person?: string; client?: string; org?: string }) =>
    (
      await one<{ a: Added }>("select public.add_matter_party($1, $2::public.party_role, $3, $4, $5) as a", [
        matter,
        role,
        who.person ?? null,
        who.client ?? null,
        who.org ?? null,
      ], tx)
    ).a;
  const person = (first: string, last: string) =>
    id("insert into public.people (workspace_id, first_name, last_name, created_by) values ($1, $2, $3, $4) returning id", [firm, first, last, RACHEL]);
  const clear = (tx: TestTx, matter: string) => tx.query(`select public.update_property('matter', $1, 'conflicts_status', '"in_review"', '"cleared"')`, [matter]);

  it("adding an opposing party after clearance holds conflicts for the reviewer; a witness doesn't", async () => {
    const matter = await newMatter({ name: "Dockside lease", ...READY });
    // A search on record whose hits wait for review: Mark cleared mustn't skip a party added since.
    const reviewing = await newMatter({ name: "Harbor dredging", conflicts_status: "in_review", conflicts_checked_at: "2026-12-01T15:00:00Z" });
    // The server's writes (an import, the seed) are taken as they are.
    const imported = await newMatter({ name: "Pier rebuild", ...READY });
    await db.query("insert into public.matter_parties (workspace_id, matter_id, role, organization, created_by) values ($1, $2, 'adverse_party', 'Saltmarsh Dredging Co', $3)", [
      firm,
      imported,
      RACHEL,
    ]);
    const [moss, quint] = [await person("Albin", "Moss"), await person("Petra", "Quint")];

    const got = await asUser(db, RACHEL, async (tx) => {
      const before = await conflictsOf(tx, matter);
      const witness = await addParty(tx, matter, "witness", { person: moss });
      const afterWitness = await conflictsOf(tx, matter);
      const adverse = await addParty(tx, matter, "adverse_party", { org: "Pellucid Holdings" });
      const afterAdverse = await conflictsOf(tx, matter);
      const audit = await tx.query<{ summary: string; details: unknown }>(
        "select summary, detail as details from public.audit_events where action = 'matter.conflicts_held' and target_id = $1",
        [matter],
      );
      // Nobody can say the last search covers the new party.
      const forged = await refused(tx, () => tx.query("update public.matters set conflicts_stale = false where id = $1", [matter]));
      await tx.query("select public.check_matter_conflicts($1)", [matter]);
      const searched = await conflictsOf(tx, matter);
      const cleared = (await one<{ s: { saved: boolean } }>(`select public.update_property('matter', $1, 'conflicts_status', '"in_review"', '"cleared"') as s`, [matter], tx)).s;
      // A witness who becomes co-counsel is searched from then on, so clearing waits again.
      const changed = (await one<{ a: { changed: boolean } }>("select public.change_party_role($1, 'witness', 'co_counsel') as a", [witness.id], tx)).a;
      const afterRole = await conflictsOf(tx, matter);

      await addParty(tx, reviewing, "opposing_counsel", { person: quint });
      const reviewed = await conflictsOf(tx, reviewing);
      const skipping = await refused(tx, () => clear(tx, reviewing));
      return {
        before,
        witness,
        afterWitness,
        adverse,
        afterAdverse,
        audit: audit.rows,
        forged: forged.code,
        searched,
        cleared,
        changed,
        afterRole,
        reviewed,
        skipping: skipping.code,
      };
    });
    expect(got.before).toMatchObject({ conflicts_status: "cleared", conflicts_stale: false });
    expect(got.witness).toMatchObject({ added: true, id: expect.any(String) });
    expect(got.afterWitness).toEqual(got.before);
    expect(got.adverse).toMatchObject({ added: true });
    // Still cleared, held for the conflicts reviewer (conflict-rechecks.test.ts), and the next search is due; the
    // last one stays on record, its time and hits as they were.
    expect(got.afterAdverse).toEqual({ ...got.before, conflicts_status: "cleared", conflicts_stale: true });
    // No party's name: the line is read by everyone who reads the matter (walls-slice3 covers why).
    expect(got.audit).toEqual([
      {
        summary: expect.stringMatching(/^Held conflicts for Dockside lease \(.+\) for the conflicts reviewer: a party was added as adverse party after they were cleared$/),
        details: { party_id: got.adverse.id, role: "adverse_party", recheck_id: expect.any(String) },
      },
    ]);
    expect(got).toMatchObject({ forged: "42501", skipping: "23514" });
    expect(got.searched).toMatchObject({ conflicts_status: "in_review", conflicts_stale: false });
    expect(got.cleared.saved).toBe(true);
    expect(got.changed.changed).toBe(true);
    expect(got.afterRole).toMatchObject({ conflicts_status: "cleared", conflicts_stale: true });
    expect(got.reviewed).toMatchObject({ conflicts_status: "in_review", conflicts_stale: true });
    expect(await conflictsOf(db, imported)).toMatchObject({ conflicts_status: "cleared", conflicts_stale: false });
  });

  it("a removed party is dated by the database, stays in conflict searches marked removed, and comes back with Undo", async () => {
    const matter = await newMatter({ name: "Quarry dispute" });
    const party = await id(
      "insert into public.matter_parties (workspace_id, matter_id, role, organization, created_by) values ($1, $2, 'adverse_party', 'Quarry Hill Partners', $3) returning id",
      [firm, matter, RACHEL],
    );
    const brandt = await person("Lio", "Brandt");
    const witness = await id("insert into public.matter_parties (workspace_id, matter_id, role, person_id, created_by) values ($1, $2, 'witness', $3, $4) returning id", [
      firm,
      matter,
      brandt,
      RACHEL,
    ]);
    type Found = { matter_name: string | null; role: string | null; removed: boolean };
    const found = async (tx: TestTx) =>
      (await tx.query<Found>("select matter_name, role, removed from public.conflict_search('Quarry Hill', $1) where kind = 'organization'", [firm])).rows;
    const rolesOf = async (tx: TestTx) => (await one<{ roles: string[] | null }>("select party_roles as roles from public.person_index where id = $1", [brandt], tx)).roles;

    const got = await asUser(db, RACHEL, async (tx) => {
      // Remove asks for no date: the database dates it now, whatever the request says, and names who.
      const removed = await one<{ removed_by: string; dated_now: boolean }>(
        "update public.matter_parties set removed_at = '2020-01-01' where id = $1 returning removed_by, removed_at = now() as dated_now",
        [party],
        tx,
      );
      const backdate = await refused(tx, () => tx.query("update public.matter_parties set removed_at = '2020-01-01' where id = $1", [party]));
      const reattribute = await refused(tx, () => tx.query("update public.matter_parties set removed_by = $2 where id = $1", [party, MARCUS]));
      const hard = await refused(tx, () => tx.query("delete from public.matter_parties where id = $1", [party]));
      const whileRemoved = await found(tx);
      // The matter's own search covers who is on it now.
      await tx.query("select public.check_matter_conflicts($1)", [matter]);
      const asked = (
        await one<{ q: { as: string; client_id?: string; party_id?: string }[] }>(
          "select detail -> 'queries' as q from public.audit_events where action = 'matter.conflicts_checked' and target_id = $1",
          [matter],
          tx,
        )
      ).q;
      await tx.query("update public.matter_parties set removed_at = now() where id = $1", [witness]);
      const witnessRoles = await rolesOf(tx);

      // Undo takes the removal back.
      const undone = await one<{ removed_at: string | null; removed_by: string | null }>(
        "update public.matter_parties set removed_at = null where id = $1 returning removed_at, removed_by",
        [party],
        tx,
      );
      const afterUndo = await found(tx);
      // The same role twice is refused; added again after a removal, it's the same party back, one row.
      const twice = await addParty(tx, matter, "adverse_party", { org: "quarry hill partners" });
      await tx.query("update public.matter_parties set removed_at = now() where id = $1", [party]);
      const again = await addParty(tx, matter, "adverse_party", { org: "Quarry Hill Partners" });
      const rows = await tx.query<{ id: string; removed_at: string | null }>("select id, removed_at from public.matter_parties where matter_id = $1 and organization is not null", [
        matter,
      ]);
      // The same person in two roles is fine.
      const secondRole = await addParty(tx, matter, "expert", { person: brandt });
      return {
        removed,
        backdate: backdate.code,
        reattribute: reattribute.code,
        hard: hard.code,
        whileRemoved,
        asked,
        witnessRoles,
        undone,
        afterUndo,
        twice,
        again,
        rows: rows.rows,
        secondRole,
      };
    });
    expect(got.removed).toEqual({ removed_by: RACHEL, dated_now: true });
    expect(got).toMatchObject({ backdate: "42501", reattribute: "42501", hard: "42501" });
    expect(got.whileRemoved).toEqual([{ matter_name: "Quarry dispute", role: "adverse_party", removed: true }]);
    // The audit line names what was searched by id: the client, and no party while the only one is removed.
    expect(got.asked).toEqual([{ as: "client", client_id: acme }]);
    expect(got.witnessRoles ?? []).toEqual([]);
    expect(got.undone).toEqual({ removed_at: null, removed_by: null });
    expect(got.afterUndo).toEqual([{ matter_name: "Quarry dispute", role: "adverse_party", removed: false }]);
    expect(got.twice).toEqual({ added: false, reason: "taken" });
    expect(got.again).toEqual({ added: true, id: party });
    expect(got.rows).toEqual([{ id: party, removed_at: null }]);
    expect(got.secondRole).toMatchObject({ added: true });
  });

  it("a party's name, record and matter can't be changed in place", async () => {
    const matter = await newMatter({ name: "Lighthouse lease", ...READY });
    const other = await newMatter({ name: "Lighthouse repairs" });
    const [moss, quint] = [await person("Ilse", "Moss"), await person("Tomas", "Quint")];
    // The server's writes, so the matter stays cleared.
    const witness = await id("insert into public.matter_parties (workspace_id, matter_id, role, person_id, created_by) values ($1, $2, 'witness', $3, $4) returning id", [
      firm,
      matter,
      moss,
      RACHEL,
    ]);
    const adverse = await id(
      "insert into public.matter_parties (workspace_id, matter_id, role, organization, created_by) values ($1, $2, 'adverse_party', 'Seawall Partners', $3) returning id",
      [firm, matter, RACHEL],
    );
    const got = await asUser(db, RACHEL, async (tx) => {
      const swap = async (column: string, party: string, value: string) =>
        (await refused(tx, () => tx.query(`update public.matter_parties set ${column} = $2 where id = $1`, [party, value]))).code;
      return {
        // Someone else in a witness's place, or an opposing party renamed, would be a new name the last search never saw.
        person: await swap("person_id", witness, quint),
        organization: await swap("organization", adverse, "Breakwater Holdings"),
        matter: await swap("matter_id", adverse, other),
        // A party's note is still the member's to change.
        note: (await tx.query("update public.matter_parties set note = 'Harbor master' where id = $1 returning note", [witness])).rows,
      };
    });
    expect(got).toMatchObject({ person: "42501", organization: "42501", matter: "42501" });
    expect(got.note).toEqual([{ note: "Harbor master" }]);
  });

  it("a deleted matter's parties can't be added, changed, taken off or brought back", async () => {
    const matter = await newMatter({ name: "Saltworks lease" });
    const [kell, roan] = [await person("Mara", "Kell"), await person("Jory", "Roan")];
    const on = await id("insert into public.matter_parties (workspace_id, matter_id, role, person_id, created_by) values ($1, $2, 'witness', $3, $4) returning id", [
      firm,
      matter,
      kell,
      RACHEL,
    ]);
    const off = await id(
      "insert into public.matter_parties (workspace_id, matter_id, role, organization, created_by) values ($1, $2, 'adverse_party', 'Brine Co', $3) returning id",
      [firm, matter, RACHEL],
    );
    await db.query("update public.matter_parties set removed_at = now() where id = $1", [off]);
    await db.query("update public.matters set deleted_at = now(), deleted_by = $2 where id = $1", [matter, RACHEL]);

    const got = await asUser(db, RACHEL, async (tx) => ({
      added: await addParty(tx, matter, "witness", { person: roan }),
      inserted: (
        await refused(tx, () =>
          tx.query("insert into public.matter_parties (workspace_id, matter_id, role, person_id, created_by) values ($1, $2, 'expert', $3, $4)", [firm, matter, roan, RACHEL]),
        )
      ).code,
      changed: (await one<{ a: unknown }>("select public.change_party_role($1, 'witness', 'expert') as a", [on], tx)).a,
      takenOff: (await tx.query("update public.matter_parties set removed_at = now() where id = $1 returning id", [on])).rows,
      broughtBack: (await tx.query("update public.matter_parties set removed_at = null where id = $1 returning id", [off])).rows,
      // Whoever was on it is still a possible conflict.
      seen: (await tx.query("select id from public.matter_parties where matter_id = $1 order by role", [matter])).rows.length,
    }));
    expect(got.added).toEqual({ added: false, reason: "missing" });
    expect(got.inserted).toBe("42501");
    expect(got.changed).toEqual({ changed: false, reason: "missing" });
    expect(got.takenOff).toEqual([]);
    expect(got.broughtBack).toEqual([]);
    expect(got.seen).toBe(2);
  });

  it("a matter's creator and client can't be changed", async () => {
    const harbor = await id("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', 'Harbor Freight Lines', 'client', $2) returning id", [
      firm,
      RACHEL,
    ]);
    const matter = await newMatter({ name: "Freight contract", ...READY });
    const got = await asUser(db, RACHEL, async (tx) => ({
      creator: (await refused(tx, () => tx.query("update public.matters set created_by = $2 where id = $1", [matter, MARCUS]))).code,
      client: (await refused(tx, () => tx.query("update public.matters set client_id = $2 where id = $1", [matter, harbor]))).code,
    }));
    expect(got).toEqual({ creator: "23514", client: "23514" });
  });
});

describe("deleting a matter", () => {
  type Counts = { open_matters: number; intake_matters: number; matter_numbers: string };
  const countsOf = (on: TestPg | TestTx, client: string) =>
    one<Counts>("select open_matters::int as open_matters, intake_matters::int as intake_matters, matter_numbers from public.client_index where id = $1", [client], on);
  const listed = async (on: TestPg | TestTx, matter: string) =>
    (await one<{ n: number }>("select count(*)::int as n from public.matter_index where id = $1", [matter], on)).n;
  /** The intake board's Open column, as the board counts it. */
  const openColumn = async (on: TestPg | TestTx) =>
    (await one<{ n: number }>("select count(*)::int as n from public.matter_index where workspace_id = $1 and intake_stage = 'Open'", [firm], on)).n;
  const rolesOf = async (on: TestPg | TestTx, person: string) =>
    (await one<{ roles: string[] }>("select party_roles as roles from public.person_index where id = $1", [person], on)).roles;

  it("a deleted matter leaves the index, the board's counts, its client's counts and People's roles, and comes back on restore within 90 days", async () => {
    const kestrel = await id("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', 'Kestrel Works', 'client', $2) returning id", [
      firm,
      RACHEL,
    ]);
    await newMatter({ client_id: kestrel, name: "Kestrel lease review" });
    const open = await newMatter({ client_id: kestrel, name: "Kestrel supply dispute", status: "open", ...READY });
    const odile = await id("insert into public.people (workspace_id, first_name, last_name, created_by) values ($1, 'Odile', 'Brandt', $2) returning id", [firm, RACHEL]);
    await db.query("insert into public.matter_parties (workspace_id, matter_id, role, person_id, created_by) values ($1, $2, 'adverse_party', $3, $4)", [firm, open, odile, RACHEL]);
    const { number } = await one<{ number: string }>("select number from public.matters where id = $1", [open]);

    const got = await asUser(db, RACHEL, async (tx) => {
      const read = async () => ({ counts: await countsOf(tx, kestrel), listed: await listed(tx, open), board: await openColumn(tx), roles: await rolesOf(tx, odile) });
      const before = await read();
      await tx.query("update public.matters set deleted_at = now() where id = $1", [open]);
      const stamp = await one<{ deleted_by: string }>("select deleted_by from public.matters where id = $1", [open], tx);
      const after = await read();
      // Whoever was on the other side of it is still a possible conflict, marked as no longer on a live matter.
      const search = (
        await tx.query("select name, matter_number, removed from public.conflict_search('Odile Brandt', $1) where kind = 'person' and matter_id = $2", [firm, open])
      ).rows;
      const listedDeleted = (await tx.query("select object, name, deleted_by_name from public.deleted_records where id = $1", [open])).rows;
      await tx.query("update public.matters set deleted_at = null where id = $1", [open]);
      const restored = await read();
      const audit = (
        await tx.query("select action, summary from public.audit_events where target_id = $1 and action in ('matter.deleted', 'matter.restored') order by id", [open])
      ).rows;
      return { before, stamp, after, search, listedDeleted, restored, audit };
    });

    expect(got.before).toMatchObject({ counts: { open_matters: 1, intake_matters: 1 }, listed: 1, roles: ["adverse_party"] });
    expect(got.before.counts.matter_numbers).toContain(number);
    expect(got.stamp).toEqual({ deleted_by: RACHEL });
    expect(got.after).toMatchObject({ counts: { open_matters: 0, intake_matters: 1 }, listed: 0, board: got.before.board - 1, roles: [] });
    expect(got.after.counts.matter_numbers).not.toContain(number);
    expect(got.search).toEqual([{ name: "Odile Brandt", matter_number: number, removed: true }]);
    expect(got.listedDeleted).toEqual([{ object: "matter", name: `Kestrel supply dispute (${number})`, deleted_by_name: "Rachel Lee" }]);
    expect(got.restored).toEqual(got.before);
    expect(got.audit).toEqual([
      { action: "matter.deleted", summary: `Deleted the matter Kestrel supply dispute (${number})` },
      { action: "matter.restored", summary: `Restored the matter Kestrel supply dispute (${number})` },
    ]);
  });

  it("restore after 90 days is refused, and an open matter comes back open, whatever its conflicts became", async () => {
    const lapsed = await newMatter({ name: "Lapsed charter" });
    await db.query("update public.matters set deleted_at = now() - interval '91 days', deleted_by = $2 where id = $1", [lapsed, RACHEL]);
    const recent = await newMatter({ name: "Recent charter" });
    await db.query("update public.matters set deleted_at = now() - interval '89 days', deleted_by = $2 where id = $1", [recent, RACHEL]);
    const reopened = await newMatter({ name: "Reopened charter", status: "open", ...READY });

    const got = await asUser(db, RACHEL, async (tx) => {
      const lapsedRestore = await refused(tx, () => tx.query("update public.matters set deleted_at = null where id = $1", [lapsed]));
      const recentRestore = (await tx.query("update public.matters set deleted_at = null where id = $1 returning deleted_at, deleted_by", [recent])).rows;
      // An opposing party joins the open matter, which holds its conflicts for the reviewer; then it's deleted.
      await tx.query("select public.add_matter_party($1, 'adverse_party', null, null, 'Tidewater Shipping')", [reopened]);
      await tx.query("update public.matters set deleted_at = now() where id = $1", [reopened]);
      const back = (
        await tx.query("update public.matters set deleted_at = null where id = $1 returning status, conflicts_status, conflicts_stale, conflicts_on_hold", [reopened])
      ).rows;
      return { lapsed: lapsedRestore, recent: recentRestore, back };
    });
    expect(got.lapsed).toMatchObject({ code: "P0001", message: "restore_expired" });
    expect(got.recent).toEqual([{ deleted_at: null, deleted_by: null }]);
    expect(got.back).toEqual([{ status: "open", conflicts_status: "cleared", conflicts_stale: true, conflicts_on_hold: true }]);
  });
});

describe("editing stages", () => {
  it("a member can't write the stages' audit line themselves", async () => {
    const intake = await pipelineId(firm, "Intake");
    const lines = (tx: TestTx) =>
      one<{ n: number }>("select count(*)::int as n from public.audit_events where action = 'pipeline.stages_edited' and target_id = $1", [intake], tx);
    const got = await asUser(db, MARCUS, async (tx) => {
      const before = (await lines(tx)).n;
      // Handing over a summary and renaming the pipeline (an admin may) writes no line.
      await tx.query("select set_config('spector.stages_edited', '{\"added\": [\"Forged\"]}', true)");
      await tx.query("update public.pipelines set name = name where id = $1", [intake]);
      const renamed = (await lines(tx)).n;
      // Only the database sets when the pipeline was saved, and only it writes audit lines.
      const stamped = await refused(tx, () => tx.query("update public.pipelines set updated_at = now() where id = $1", [intake]));
      const direct = await refused(tx, () => tx.query("select private.audit($1, 'pipeline.stages_edited', 'Edited the stages of Intake')", [firm]));
      return { before, renamed, stamped: stamped.code, direct };
    });
    expect(got.renamed).toBe(got.before);
    expect(got.stamped).toBe("42501");
    expect(got.direct).toMatchObject({ code: "42501", message: "only the database calls this" });
  });

  interface Draft {
    id?: string;
    name: string;
    stalled_after_days: number | null;
    required: string[];
  }
  /** What the editor opens with: the pipeline as last saved, and its stages in order. */
  const editable = async (tx: TestTx, pipeline: string) => ({
    updated_at: (await one<{ at: string }>("select to_jsonb(updated_at) #>> '{}' as at from public.pipelines where id = $1", [pipeline], tx)).at,
    stages: (
      await tx.query<Draft & { id: string }>(
        "select id, name, stalled_after_days, required from public.pipeline_stages where pipeline_id = $1 order by position",
        [pipeline],
      )
    ).rows,
  });
  const save = async (tx: TestTx, pipeline: string, expected: string, stages: Draft[], moves: Record<string, string>) =>
    (
      await one<{ answer: Record<string, unknown> }>("select public.save_pipeline($1, $2, $3::jsonb, $4::jsonb) as answer", [
        pipeline,
        expected,
        JSON.stringify(stages),
        JSON.stringify(moves),
      ], tx)
    ).answer;
  const stagesOf = async (tx: TestTx, pipeline: string) =>
    (
      await tx.query<{ id: string; name: string; kind: string; stalled: number | null; required: string[] }>(
        "select id, name, kind::text as kind, stalled_after_days as stalled, required from public.pipeline_stages where pipeline_id = $1 order by position",
        [pipeline],
      )
    ).rows;

  it("only an admin saves a pipeline", async () => {
    const intake = await pipelineId(firm, "Intake");
    const at = await intakeStages(firm);
    const renamed = (stages: Draft[]) => stages.map((s) => (s.name === "Consultation" ? { ...s, name: "Intake call" } : s));

    const byAttorney = await asUser(db, PRIYA, async (tx) => {
      const opened = await editable(tx, intake);
      return { answer: await save(tx, intake, opened.updated_at, renamed(opened.stages), {}), names: (await stagesOf(tx, intake)).map((s) => s.name) };
    });
    expect(byAttorney).toEqual({ answer: { saved: false, reason: "forbidden" }, names: INTAKE.map((s) => s.name) });
    // Another firm's pipeline is no more theirs to edit than to read.
    const byOutsider = await asUser(db, OUTSIDER, (tx) => save(tx, intake, "2026-12-01T15:00:00Z", [], {}));
    expect(byOutsider).toEqual({ saved: false, reason: "forbidden" });

    const byAdmin = await asUser(db, MARCUS, async (tx) => {
      const opened = await editable(tx, intake);
      const s = (name: string) => opened.stages.find((x) => x.name === name)!;
      // Renamed, reordered, a stall limit taken off, a stage added, and Open asks for one more property.
      const answer = await save(
        tx,
        intake,
        opened.updated_at,
        [
          s("New lead"),
          s("Conflicts"),
          { ...s("Consultation"), name: "Intake call" },
          { ...s("Engagement"), stalled_after_days: null },
          { name: "Referral review", stalled_after_days: 5, required: ["jurisdiction"] },
          { ...s("Open"), required: ["lead_id", "jurisdiction", "practice_area", "fee_terms"] },
          s("Closed"),
        ],
        {},
      );
      const saved = await stagesOf(tx, intake);
      const audit = await one<{ action: string; summary: string; actor_label: string }>(
        "select action, summary, actor_label from public.audit_events where target_id = $1 order by id desc limit 1",
        [intake],
        tx,
      );

      // Two names traded in one save, with Open and Closed sent first: they stay last, and fixed.
      const reopened = await editable(tx, intake);
      const r = (name: string) => reopened.stages.find((x) => x.name === name)!;
      const traded = await save(
        tx,
        intake,
        reopened.updated_at,
        [
          { ...r("Open"), name: "Opened" },
          r("Closed"),
          { ...r("New lead"), name: "Conflicts" },
          { ...r("Conflicts"), name: "New lead" },
          r("Intake call"),
          r("Engagement"),
          r("Referral review"),
        ],
        {},
      );
      const after = (await stagesOf(tx, intake)).map((x) => x.name);
      // The intake pipeline keeps a stage before Open.
      const latest = await editable(tx, intake);
      const empty = await refused(tx, () => save(tx, intake, latest.updated_at, latest.stages.filter((x) => x.id === at("Open") || x.id === at("Closed")), {}));
      return { answer, saved, audit, traded, after, empty: empty.code };
    });
    expect(byAdmin.answer).toEqual({ saved: true });
    expect(byAdmin.saved).toEqual([
      { id: at("New lead"), name: "New lead", kind: "active", stalled: 1, required: [] },
      { id: at("Conflicts"), name: "Conflicts", kind: "active", stalled: 3, required: [] },
      // A renamed stage is the same stage: its matters stay in it.
      { id: at("Consultation"), name: "Intake call", kind: "active", stalled: 7, required: [] },
      { id: at("Engagement"), name: "Engagement", kind: "active", stalled: null, required: ["fee_terms"] },
      { id: expect.any(String), name: "Referral review", kind: "active", stalled: 5, required: ["jurisdiction"] },
      // Kept in the order the app lists properties.
      { id: at("Open"), name: "Open", kind: "open", stalled: null, required: ["practice_area", "jurisdiction", "fee_terms", "lead_id"] },
      { id: at("Closed"), name: "Closed", kind: "closed", stalled: null, required: [] },
    ]);
    expect(byAdmin.audit).toEqual({ action: "pipeline.stages_edited", summary: "Edited the stages of Intake", actor_label: "Marcus Ortiz" });
    expect(byAdmin.traded).toEqual({ saved: true });
    expect(byAdmin.after).toEqual(["Conflicts", "New lead", "Intake call", "Engagement", "Referral review", "Open", "Closed"]);
    expect(byAdmin.empty).toBe("23514");
  });

  it("removing a stage moves its matters, and refuses Open for unready ones", async () => {
    // A firm of its own, so no other test's matters are in its stages.
    const ws = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Weir & Lade LLP', $1) returning id", [RACHEL]);
    const client = await id(
      "insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', 'Brightwater Mills', 'client', $2) returning id",
      [ws, RACHEL],
    );
    const at = await intakeStages(ws);
    const intake = await pipelineId(ws, "Intake");
    const litigation = await pipelineId(ws, "Litigation");
    const pleadings = await stageId(ws, "Litigation", "Pleadings");
    const discovery = await stageId(ws, "Litigation", "Discovery");
    let n = 0;
    const add = (fields: Record<string, unknown>) => {
      n += 1;
      const row: Record<string, unknown> = { workspace_id: ws, client_id: client, number: `WL-${n}`, lead_id: RACHEL, created_by: RACHEL, ...fields };
      const keys = Object.keys(row);
      return id(`insert into public.matters (${keys.join(", ")}) values (${keys.map((_, i) => `$${i + 1}`).join(", ")}) returning id`, Object.values(row));
    };
    const filled = { practice_area: "Litigation", fee_terms: "hourly", ...READY };
    const ready = await add({ name: "Mill lease", intake_stage_id: at("Consultation"), ...filled });
    const unready = await add({ name: "Weir easement", intake_stage_id: at("Consultation") });
    const gone = await add({ name: "Sluice permit", intake_stage_id: at("Consultation"), deleted_at: "2026-12-01T15:00:00Z" });
    // Deleted, and the only matter in Engagement.
    const shelved = await add({ name: "Leat repair", intake_stage_id: at("Engagement"), deleted_at: "2026-12-01T15:00:00Z" });
    const working = await add({ name: "Dam dispute", status: "open", ...filled });
    await db.query("update public.matters set work_stage_id = $1 where id = $2", [discovery, working]);

    const got = await asUser(db, RACHEL, async (tx) => {
      const opened = await editable(tx, intake);
      const without = (name: string) => opened.stages.filter((s) => s.name !== name);
      const noDestination = await save(tx, intake, opened.updated_at, without("Consultation"), {});
      const toItself = await save(tx, intake, opened.updated_at, without("Consultation"), { [at("Consultation")]: at("Consultation") });
      const toAnotherPipeline = await save(tx, intake, opened.updated_at, without("Consultation"), { [at("Consultation")]: pleadings });
      const toOpen = await save(tx, intake, opened.updated_at, without("Consultation"), { [at("Consultation")]: at("Open") });
      const saved = await save(tx, intake, opened.updated_at, without("Consultation"), { [at("Consultation")]: at("Conflicts") });
      const placed = (
        await tx.query<{ name: string; stage: string; reset: boolean }>(
          `select m.name, s.name as stage, m.intake_entered_at = now() as reset
           from public.matters m join public.pipeline_stages s on s.id = m.intake_stage_id
           where m.id = any($1) order by m.name`,
          [[ready, unready, gone]],
        )
      ).rows;
      const names = (await stagesOf(tx, intake)).map((s) => s.name);

      // A stage that holds only a deleted matter needs nowhere: it goes to the first stage.
      const reopened = await editable(tx, intake);
      const shelvedSaved = await save(tx, intake, reopened.updated_at, reopened.stages.filter((s) => s.name !== "Engagement"), {});
      const shelvedIn = await placement(tx, shelved);

      // A practice area's stage moves its matters within the practice area's pipeline.
      const work = await editable(tx, litigation);
      const workSaved = await save(tx, litigation, work.updated_at, work.stages.filter((s) => s.name !== "Discovery"), { [discovery]: pleadings });
      return {
        noDestination,
        toItself,
        toAnotherPipeline,
        toOpen,
        saved,
        placed,
        names,
        shelvedSaved,
        shelvedIn,
        workSaved,
        worked: await placement(tx, working),
      };
    });
    const needs = { saved: false, reason: "needs_destination", stages: [{ id: at("Consultation"), name: "Consultation", matters: 2 }] };
    expect(got.noDestination).toEqual(needs);
    expect(got.toItself).toEqual(needs);
    expect(got.toAnotherPipeline).toEqual(needs);
    // The deleted matter isn't counted: no one sees it on the board.
    expect(got.toOpen).toEqual({ saved: false, reason: "not_ready", id: at("Consultation"), stage: "Consultation", matters: 1 });
    expect(got.saved).toEqual({ saved: true });
    expect(got.placed).toEqual([
      { name: "Mill lease", stage: "Conflicts", reset: true },
      { name: "Sluice permit", stage: "Conflicts", reset: true },
      { name: "Weir easement", stage: "Conflicts", reset: true },
    ]);
    expect(got.names).toEqual(["New lead", "Conflicts", "Engagement", "Open", "Closed"]);
    expect(got.shelvedSaved).toEqual({ saved: true });
    expect(got.shelvedIn).toMatchObject({ intake: "New lead", status: "intake" });
    expect(got.workSaved).toEqual({ saved: true });
    expect(got.worked).toMatchObject({ status: "open", intake: "Open", work: "Pleadings", work_reset: true });
  });

  it("a save over someone else's is refused", async () => {
    const intake = await pipelineId(firm, "Intake");
    const got = await asUser(db, MARCUS, async (tx) => {
      // Marcus and Rachel open the editor at the same time; Marcus saves first.
      const opened = await editable(tx, intake);
      const byMarcus = await save(
        tx,
        intake,
        opened.updated_at,
        opened.stages.map((s) => (s.name === "Consultation" ? { ...s, name: "Intake call" } : s)),
        {},
      );
      await actAs(tx, RACHEL);
      const byRachel = await save(
        tx,
        intake,
        opened.updated_at,
        opened.stages.map((s) => (s.name === "New lead" ? { ...s, stalled_after_days: 2 } : s)),
        {},
      );
      // A stage someone else removed is as stale as the save.
      const missing = await save(tx, intake, (await editable(tx, intake)).updated_at, [{ id: "00000000-0000-4000-8000-00000000dead", name: "Gone", stalled_after_days: null, required: [] }, ...opened.stages], {});
      const now = (await one<{ now: string }>("select to_jsonb(now()) #>> '{}' as now", [], tx)).now;
      return { byMarcus, byRachel, missing, now, stages: await stagesOf(tx, intake) };
    });
    expect(got.byMarcus).toEqual({ saved: true });
    expect(got.byRachel).toEqual({ saved: false, reason: "changed", by: "Marcus Ortiz", at: got.now });
    expect(got.missing).toEqual({ saved: false, reason: "changed", by: "Marcus Ortiz", at: got.now });
    expect(got.stages.map((s) => [s.name, s.stalled])).toEqual([
      ["New lead", 1],
      ["Intake call", 7],
      ["Conflicts", 3],
      ["Engagement", 7],
      ["Open", null],
      ["Closed", null],
    ]);
  });
});

describe.skipIf(ON_REAL_POSTGRES)("the backfill", () => {
  it("the backfill places every existing matter", async () => {
    const { db: old, applyRest } = await createTestDbBefore("20261209001400_pipelines.sql");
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
    // A matter the server put in someone's personal workspace: it gets pipelines too, so the run can't stop halfway.
    const personal = await one<{ id: string }>("select id from public.workspaces where created_by = $1 and kind = 'personal'", [RACHEL], old);
    const personalClient = await id(
      "insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'person', 'Pat Doe', 'client', $2) returning id",
      [personal.id, RACHEL],
      old,
    );
    await old.query("insert into public.matters (workspace_id, client_id, number, name, created_by, status) values ($1, $2, 'P', 'P', $3, 'intake')", [
      personal.id,
      personalClient,
      RACHEL,
    ]);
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
       where m.workspace_id = $1
       order by m.number`,
      [ws],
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

    // A stage no work stage took by name stays in the matter's history; one that was taken isn't repeated there.
    const kept = await old.query<{ number: string; old_value: string }>(
      `select m.number, pc.old_value #>> '{}' as old_value
       from public.property_changes pc join public.matters m on m.id = pc.record_id
       where pc.property = 'stage' and pc.source = 'system' order by m.number`,
    );
    expect(kept.rows).toEqual([
      { number: "C", old_value: "Waiting on client" },
      { number: "D", old_value: "Drafting" },
      { number: "E", old_value: "Mediation" },
    ]);
    const placed = await one<{ n: number }>("select count(*)::int as n from public.matters where workspace_id = $1 and intake_stage_id is not null", [personal.id], old);
    expect(placed.n).toBe(1);
    await old.close();
  }, 60_000);
});
