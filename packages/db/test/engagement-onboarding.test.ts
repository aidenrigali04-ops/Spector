import { markupToDoc } from "@spector/core/agreements";
import { beforeAll, describe, expect, it } from "vitest";
import type { Queryable } from "../src/types";
import { allowSeveralFirms, createTestDb, createTestDbBefore, createUser, testSpectorDb, type TestPg } from "./harness";

/*
 * Open the file after an engagement is signed (Agreements, slice 27). The first move to completed opens one
 * onboarding per sending of the engagement and matter, from the firm's checklist (by practice area and engagement
 * type), linking a task the matter already has under the same key rather than copying it. Conflict clearance and
 * everyone on the matter are required: the intake owner confirms each, then the move to Open, by the stage's own
 * rules. Declined, expired or voided takes a follow-up path. Replaying the signed event creates nothing new. Hale &
 * Ortiz LLP is synthetic.
 */
const RACHEL = "00000000-0000-4000-8000-0000000000d1"; // owner
const PRIYA = "00000000-0000-4000-8000-0000000000d2"; // paralegal, off the walled matter
const SAM = "00000000-0000-4000-8000-0000000000d3"; // attorney
const OMAR = "00000000-0000-4000-8000-0000000000d4"; // attorney, the intake owner
const LEA = "00000000-0000-4000-8000-0000000000d5"; // attorney, who leaves the firm

let db: TestPg;
let firm: string;
let acme: string;
let bluefin: string;
let engagementTemplate: string;
let feesTemplate: string;

async function one<T>(sql: string, params: unknown[] = [], on: Queryable = db): Promise<T> {
  const r = await on.query<T>(sql, params);
  return r.rows[0]!;
}
const id = async (sql: string, params: unknown[], on: Queryable = db) => (await one<{ id: string }>(sql, params, on)).id;
const count = async (sql: string, params: unknown[] = [], on: Queryable = db) => (await one<{ n: number }>(sql, params, on)).n;
const asUser = <T>(user: string, fn: (tx: Queryable) => Promise<T>) => testSpectorDb(db).asMember(user, fn);

async function refused(p: Promise<unknown>): Promise<Error & { code?: string; hint?: string }> {
  return p.then(
    () => {
      throw new Error("expected a refusal");
    },
    (e: Error & { code?: string; hint?: string }) => e,
  );
}

const BODY = "# Engagement\n\nFor {{Client.Name}}.\n\n[[signature:client]] [[date:client]]";

let matterNo = 0;
/** A matter ready to open but for its conflicts and engagement. Whoever makes it leads its team: Rachel, unless said. */
async function matter(opts: { client?: string; lead?: string | null; practice?: string; access?: string; fees?: string | null; by?: string } = {}) {
  matterNo += 1;
  return id(
    `insert into public.matters (workspace_id, client_id, number, name, access, lead_id, practice_area, fee_terms, created_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
    [firm, opts.client ?? acme, `3001.${String(matterNo).padStart(3, "0")}`, `Matter ${matterNo}`, opts.access ?? "open",
     opts.lead === undefined ? SAM : opts.lead, opts.practice ?? "Corporate", opts.fees === undefined ? "hourly" : opts.fees, opts.by ?? RACHEL],
  );
}

/** A sent agreement for Ada to sign, as Sam makes and sends it unless said. */
async function sent(opts: { matter?: string | null; client?: string; template?: string | null; title?: string; by?: string; sender?: string } = {}) {
  const by = opts.by ?? SAM;
  const ag = await asUser(by, async (tx) => {
    const ag = await id(
      `insert into public.agreements (workspace_id, client_id, matter_id, title, content, variables, signing_order, template_id)
       values ($1, $2, $3, $4, $5::jsonb, '{"Client.Name": "Acme Corp"}'::jsonb, false, $6) returning id`,
      [firm, opts.client ?? acme, opts.matter ?? null, opts.title ?? "Engagement letter", JSON.stringify(markupToDoc(BODY)),
       opts.template === undefined ? engagementTemplate : opts.template],
      tx,
    );
    await tx.query(
      `insert into public.agreement_recipients (agreement_id, workspace_id, name, email, role, role_key, signing_order)
       values ($1, $2, 'Ada Moss', 'ada@acme.example', 'signer', 'client', 1)`,
      [ag, firm],
    );
    return ag;
  });
  await asUser(opts.sender ?? by, (tx) => tx.query("select public.send_agreement($1)", [ag]));
  return ag;
}

async function adaToken(ag: string): Promise<string> {
  const m = await one<{ link_path: string }>(
    "select link_path from public.agreement_outbox where agreement_id = $1 and kind = 'request' order by created_at desc limit 1",
    [ag],
  );
  return m.link_path.replace("/sign/", "");
}

const complete = async (ag: string) =>
  db.query("select public.agreement_sign($1, $2::jsonb, true, '203.0.113.9', 'Test browser')", [
    await adaToken(ag),
    JSON.stringify({ "signature-client-1": { method: "typed", text: "Ada Moss" } }),
  ]);

const decline = async (ag: string) => db.query("select public.agreement_decline($1, 'Not this year', '203.0.113.9', 'Test browser')", [await adaToken(ag)]);

/** An agreement's onboardings, oldest first, each with who confirms it now. */
const onboardingOf = (ag: string) =>
  db.query<{ id: string; status: string; path: string; matter_id: string | null; checklist_version: number; owner: string }>(
    `select id, status, path, matter_id, checklist_version, private.onboarding_owner(id) as owner
     from public.matter_onboardings where agreement_id = $1 order by created_at`,
    [ag],
  );

/** Who's to be confirmed on an onboarding's matter now, the lead first: "Sam leads" or "Rachel", and whether they are. */
const NAMES: Record<string, string> = { [RACHEL]: "Rachel", [PRIYA]: "Priya", [SAM]: "Sam", [OMAR]: "Omar", [LEA]: "Lea" };
async function staffOf(onb: string, confirmed?: boolean): Promise<string[]> {
  const r = await db.query<{ user_id: string; lead: boolean; confirmed: boolean }>("select user_id, lead, confirmed from private.onboarding_staff($1)", [onb]);
  return r.rows
    .filter((s) => confirmed === undefined || s.confirmed === confirmed)
    .map((s) => `${NAMES[s.user_id]}${s.lead ? " leads" : ""}`)
    .sort();
}
const confirm = (by: string, onb: string, who: string) => asUser(by, (tx) => tx.query("select public.onboarding_confirm_staff($1, $2)", [onb, who]));
const activate = (by: string, onb: string) =>
  asUser(by, async (tx) => (await one<{ a: Record<string, unknown> }>("select public.onboarding_activate($1) as a", [onb], tx)).a);
/** Confirms everyone still to be, as the intake owner. */
async function confirmAll(onb: string, by = OMAR) {
  const r = await db.query<{ user_id: string }>("select user_id from private.onboarding_staff($1) where not confirmed", [onb]);
  for (const s of r.rows) await confirm(by, onb, s.user_id);
}
const reads = async (who: string, m: string) => (await asUser(who, (tx) => count("select count(*)::int as n from public.matters where id = $1", [m], tx))) === 1;
const joinTeam = (m: string, who: string) =>
  asUser(RACHEL, (tx) => tx.query("insert into public.matter_team (matter_id, workspace_id, user_id, role) values ($1, $2, $3, 'member')", [m, firm, who]));
const leaveTeam = (m: string, who: string) => asUser(RACHEL, (tx) => tx.query("delete from public.matter_team where matter_id = $1 and user_id = $2", [m, who]));
const setDeleted = (m: string, deleted: boolean) =>
  asUser(RACHEL, (tx) => tx.query(`update public.matters set deleted_at = ${deleted ? "now()" : "null"} where id = $1`, [m]));

const fileOn = (by: string, onb: string, m: string) => asUser(by, (tx) => tx.query("select public.onboarding_set_matter($1, $2)", [onb, m]));
/** Takes a letter off the matter it's on now, or the one they saw it on. */
const takeOff = async (by: string, onb: string, seenOn?: string) => {
  const on = seenOn ?? (await one<{ matter_id: string | null }>("select matter_id from public.matter_onboardings where id = $1", [onb])).matter_id;
  return asUser(by, (tx) => tx.query("select public.onboarding_unfile($1, $2)", [onb, on]));
};
const nameForIntake = (who: string | null) => db.query("update public.onboarding_settings set intake_owner_id = $2 where workspace_id = $1", [firm, who]);

const stepsOf = (onb: string) =>
  db.query<{ id: string; key: string; kind: string; user_id: string | null; task_id: string | null; linked: boolean; confirmed_at: string | null }>(
    "select id, key, kind, user_id, task_id, linked, confirmed_at from public.matter_onboarding_steps where onboarding_id = $1 order by position",
    [onb],
  );

const clearConflicts = (m: string) =>
  db.query("update public.matters set conflicts_checked_at = now(), conflicts_status = 'cleared' where id = $1", [m]);

beforeAll(async () => {
  db = await createTestDb();
  await allowSeveralFirms(db);
  await createUser(db, RACHEL, "rachel.lee@haleortiz.example");
  await createUser(db, PRIYA, "priya.shah@haleortiz.example");
  await createUser(db, SAM, "sam.ortiz@haleortiz.example");
  await createUser(db, OMAR, "omar.diaz@haleortiz.example");
  await createUser(db, LEA, "lea.brandt@haleortiz.example");
  firm = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id", [RACHEL]);
  await db.query(
    "insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'paralegal'), ($1, $3, 'attorney'), ($1, $4, 'attorney'), ($1, $5, 'attorney')",
    [firm, PRIYA, SAM, OMAR, LEA],
  );
  acme = await id("insert into public.clients (workspace_id, kind, name, created_by) values ($1, 'organization', 'Acme Corp', $2) returning id", [firm, RACHEL]);
  bluefin = await id("insert into public.clients (workspace_id, kind, name, created_by) values ($1, 'organization', 'Bluefin Ltd', $2) returning id", [firm, RACHEL]);
  engagementTemplate = await id("select id from public.agreement_templates where workspace_id is null and category = 'engagement' order by name limit 1", []);
  feesTemplate = await id("select id from public.agreement_templates where workspace_id is null and category <> 'engagement' order by name limit 1", []);
  await db.query("insert into public.onboarding_settings (workspace_id, intake_owner_id) values ($1, $2)", [firm, OMAR]);
}, 60_000);

describe("signing an engagement opens the file", () => {
  it("opens one checklist on the first move to completed, and a replay creates nothing new", async () => {
    const m = await matter();
    const ag = await sent({ matter: m });
    expect((await onboardingOf(ag)).rows).toEqual([]);
    await complete(ag);

    const [onb] = (await onboardingOf(ag)).rows;
    expect(onb).toMatchObject({ status: "open", path: "onboarding", matter_id: m, checklist_version: 0, owner: OMAR });
    expect((await stepsOf(onb!.id)).rows.map((s) => s.key)).toEqual(["conflicts", "open-file", "kickoff-call", "stage"]);
    expect(await staffOf(onb!.id)).toEqual(["Rachel", "Sam leads"]);
    const engagement = await one<{ engagement_status: string; status: string }>("select engagement_status, status from public.matters where id = $1", [m]);
    expect(engagement).toEqual({ engagement_status: "signed", status: "intake" });

    // Each dated task is its owner's: the intake owner opens the file, the lead holds the kickoff call.
    const tasks = await db.query<{ checklist_key: string; assignee_id: string; due: boolean }>(
      "select checklist_key, assignee_id, due_at is not null as due from public.tasks where matter_id = $1 order by checklist_key",
      [m],
    );
    expect(tasks.rows).toEqual([
      { checklist_key: "kickoff-call", assignee_id: SAM, due: true },
      { checklist_key: "open-file", assignee_id: OMAR, due: true },
    ]);

    const before = await count("select (select count(*) from public.matter_onboardings) + (select count(*) from public.matter_onboarding_steps) + (select count(*) from public.tasks) as n");
    await db.query("select private.agreement_onboard($1)", [ag]);
    await db.query("select private.agreement_onboard($1)", [ag]);
    const after = await count("select (select count(*) from public.matter_onboardings) + (select count(*) from public.matter_onboarding_steps) + (select count(*) from public.tasks) as n");
    expect(after).toBe(before);
  });

  it("links a task the matter already has under the same checklist key, rather than copying it", async () => {
    const m = await matter();
    const kickoff = await asUser(SAM, (tx) =>
      id(
        "insert into public.tasks (workspace_id, title, matter_id, checklist_key) values ($1, 'Call Ada about the kickoff', $2, 'kickoff-call') returning id",
        [firm, m],
        tx,
      ),
    );
    const ag = await sent({ matter: m });
    await complete(ag);
    const [onb] = (await onboardingOf(ag)).rows;
    const step = (await stepsOf(onb!.id)).rows.find((s) => s.key === "kickoff-call")!;
    expect(step).toMatchObject({ task_id: kickoff, linked: true });
    expect(await count("select count(*)::int as n from public.tasks where matter_id = $1 and checklist_key = 'kickoff-call'", [m])).toBe(1);
    expect(await count("select count(*)::int as n from public.matter_onboardings where matter_id = $1", [m])).toBe(1);
  });

  it("uses the firm's checklist for the practice area and engagement type, at the version it had", async () => {
    const items = [{ key: "engagement-filed", title: "File the engagement letter", owner: "sender", due_days: 2 }];
    const list = await asUser(RACHEL, (tx) =>
      id(
        "insert into public.onboarding_checklists (workspace_id, practice_area, template_id, items) values ($1, 'Litigation', $2, $3::jsonb) returning id",
        [firm, engagementTemplate, JSON.stringify(items)],
        tx,
      ),
    );
    await asUser(RACHEL, (tx) =>
      tx.query("update public.onboarding_checklists set items = $2::jsonb where id = $1", [
        list,
        JSON.stringify([...items, { key: "litigation-hold", title: "Send the litigation hold", owner: "lead", due_days: null }]),
      ]),
    );
    expect(await count("select version as n from public.onboarding_checklists where id = $1", [list])).toBe(2);

    const m = await matter({ practice: "litigation" });
    const ag = await sent({ matter: m });
    await complete(ag);
    const [onb] = (await onboardingOf(ag)).rows;
    expect(onb!.checklist_version).toBe(2);
    expect((await stepsOf(onb!.id)).rows.map((s) => s.key)).toEqual(["conflicts", "engagement-filed", "litigation-hold", "stage"]);
    const hold = await one<{ due_at: string | null }>("select due_at from public.tasks where matter_id = $1 and checklist_key = 'litigation-hold'", [m]);
    expect(hold.due_at).toBeNull();

    // Only the firm's owners and admins set checklists.
    const e = await refused(
      asUser(SAM, (tx) => tx.query("insert into public.onboarding_checklists (workspace_id, items) values ($1, $2::jsonb)", [firm, JSON.stringify(items)])),
    );
    expect(e.message).toMatch(/row-level security/);
  });

  it("needs conflict clearance and everyone on the matter confirmed by the intake owner before the matter opens", async () => {
    const m = await matter();
    const ag = await sent({ matter: m });
    await complete(ag);
    const [onb] = (await onboardingOf(ag)).rows;

    // Not the intake owner, and not an admin: refused.
    expect((await refused(confirm(PRIYA, onb!.id, SAM))).code).toBe("42501");
    expect((await refused(activate(OMAR, onb!.id))).hint).toBe("onboarding_conflicts");
    await clearConflicts(m);
    expect((await refused(activate(OMAR, onb!.id))).hint).toBe("onboarding_staff");
    await confirm(OMAR, onb!.id, RACHEL);
    expect((await refused(activate(OMAR, onb!.id))).hint).toBe("onboarding_staff");
    await confirm(OMAR, onb!.id, SAM);
    expect(await staffOf(onb!.id, false)).toEqual([]);

    expect(await activate(OMAR, onb!.id)).toEqual({ opened: true });
    expect(await one("select status from public.matters where id = $1", [m])).toEqual({ status: "open" });
    expect((await onboardingOf(ag)).rows[0]!.status).toBe("active");
    const confirmed = (await stepsOf(onb!.id)).rows.filter((s) => s.confirmed_at !== null).map((s) => s.key);
    expect(confirmed.sort()).toEqual([`staff-${RACHEL}`, `staff-lead-${SAM}`, "stage"].sort());
    // The matter's history says who opened it. A second press changes nothing.
    expect(await one("select changed_by from public.property_changes where record_id = $1 and property = 'intake_stage_id' order by changed_at desc limit 1", [m])).toEqual({ changed_by: OMAR });
    expect(await activate(OMAR, onb!.id)).toEqual({ opened: true });
  });

  it("opens by the stage's own rules: what it still needs is asked for, and nothing changes until it's there", async () => {
    const m = await matter({ fees: null });
    const ag = await sent({ matter: m });
    await complete(ag);
    const [onb] = (await onboardingOf(ag)).rows;
    await clearConflicts(m);
    await confirmAll(onb!.id);
    const at = await one<{ intake_stage_id: string }>("select intake_stage_id from public.matters where id = $1", [m]);
    const needs = { opened: false, missing: ["fee_terms"], stage: { name: "Open" }, expected: at.intake_stage_id };
    // Omar confirms it but doesn't manage the matter, so he isn't the one to fill it in; Rachel is.
    expect(await activate(OMAR, onb!.id)).toMatchObject({ ...needs, fillable: false });
    expect(await activate(RACHEL, onb!.id)).toMatchObject({ ...needs, fillable: true });
    expect(await one("select status, intake_stage_id from public.matters where id = $1", [m])).toEqual({ status: "intake", ...at });
    expect((await onboardingOf(ag)).rows[0]!.status).toBe("open");

    await db.query("update public.matters set fee_terms = 'hourly' where id = $1", [m]);
    expect(await activate(OMAR, onb!.id)).toEqual({ opened: true });
    expect(await one("select status from public.matters where id = $1", [m])).toEqual({ status: "open" });
  });

  it("keeps a cleared matter that's back on hold for a conflicts review from opening", async () => {
    const m = await matter();
    const ag = await sent({ matter: m });
    await complete(ag);
    const [onb] = (await onboardingOf(ag)).rows;
    await clearConflicts(m);
    await confirmAll(onb!.id);

    await db.query("update public.matters set conflicts_on_hold = true where id = $1", [m]);
    expect((await refused(activate(OMAR, onb!.id))).hint).toBe("onboarding_on_hold");
    expect(await one("select status from public.matters where id = $1", [m])).toEqual({ status: "intake" });

    await db.query("update public.matters set conflicts_on_hold = false where id = $1", [m]);
    await activate(OMAR, onb!.id);
    expect(await one("select status from public.matters where id = $1", [m])).toEqual({ status: "open" });
  });

  it("asks about who's on the matter now: not someone taken off a walled one, whom it never lets back in", async () => {
    const m = await matter({ access: "walled", lead: RACHEL });
    await joinTeam(m, SAM);
    await joinTeam(m, OMAR);
    const ag = await sent({ matter: m });
    await leaveTeam(m, SAM);
    await complete(ag);
    const [onb] = (await onboardingOf(ag)).rows;
    expect(onb!.owner).toBe(OMAR);
    expect(await staffOf(onb!.id)).toEqual(["Omar", "Rachel leads"]);
    expect((await refused(confirm(OMAR, onb!.id, SAM))).hint).toBe("onboarding_staff_left");

    // Sam takes over as lead from outside the wall. Omar, on the team, couldn't add him there, so he can't here.
    await db.query("update public.matters set lead_id = $2 where id = $1", [m, SAM]);
    expect(await staffOf(onb!.id)).toEqual(["Omar", "Rachel", "Sam leads"]);
    const e = await refused(confirm(OMAR, onb!.id, SAM));
    expect([e.code, e.hint]).toEqual(["42501", "onboarding_team"]);
    expect(await reads(SAM, m)).toBe(false);
    // Rachel, who manages the matter, could.
    await confirm(RACHEL, onb!.id, SAM);
    expect(await reads(SAM, m)).toBe(true);
    expect(await one("select role from public.matter_team where matter_id = $1 and user_id = $2", [m, SAM])).toEqual({ role: "lead" });
  });

  it("asks again about someone taken off the team and put back, and about whoever takes over as lead", async () => {
    const m = await matter();
    await joinTeam(m, PRIYA);
    const ag = await sent({ matter: m });
    await complete(ag);
    const [onb] = (await onboardingOf(ag)).rows;
    await confirmAll(onb!.id);
    expect(await staffOf(onb!.id, true)).toEqual(["Priya", "Rachel", "Sam leads"]);

    await leaveTeam(m, PRIYA);
    await joinTeam(m, PRIYA);
    await db.query("update public.matters set lead_id = $2 where id = $1", [m, RACHEL]);
    // Sam led it, so they're on its team, and still are.
    expect(await staffOf(onb!.id)).toEqual(["Priya", "Rachel leads", "Sam"]);
    expect(await staffOf(onb!.id, false)).toEqual(["Priya", "Rachel leads", "Sam"]);
  });

  it("is the lead's to confirm where the firm's intake owner can't see the matter, and its tasks are theirs", async () => {
    const m = await matter({ access: "walled", by: SAM });
    const ag = await sent({ matter: m });
    await complete(ag);
    const [onb] = (await onboardingOf(ag)).rows;
    expect(onb!.owner).toBe(SAM);
    const tasks = await db.query<{ assignee_id: string }>("select distinct assignee_id from public.tasks where matter_id = $1", [m]);
    expect(tasks.rows).toEqual([{ assignee_id: SAM }]);
    // The firm's intake owner and its owner are both outside the wall.
    for (const who of [OMAR, RACHEL]) expect((await refused(confirm(who, onb!.id, SAM))).hint).toBe("onboarding_not_found");
    await clearConflicts(m);
    await confirm(SAM, onb!.id, SAM);
    expect(await activate(SAM, onb!.id)).toEqual({ opened: true });
    expect(await asUser(OMAR, async (tx) => (await one<{ o: string | null }>("select private.onboarding_owner($1) as o", [onb!.id], tx)).o)).toBeNull();
  });

  it("puts an engagement with no matter in the intake queue until a person picks one of the client's matters", async () => {
    const ag = await sent({ matter: null });
    await complete(ag);
    const [onb] = (await onboardingOf(ag)).rows;
    expect(onb).toMatchObject({ status: "waiting", matter_id: null });
    expect((await stepsOf(onb!.id)).rows).toEqual([]);

    const theirs = await matter({ client: bluefin, lead: RACHEL });
    const e = await refused(asUser(OMAR, (tx) => tx.query("select public.onboarding_set_matter($1, $2)", [onb!.id, theirs])));
    expect(e.hint).toBe("onboarding_matter_not_client");

    const m = await matter();
    await asUser(OMAR, (tx) => tx.query("select public.onboarding_set_matter($1, $2)", [onb!.id, m]));
    expect((await onboardingOf(ag)).rows[0]).toMatchObject({ status: "open", matter_id: m });
    expect((await stepsOf(onb!.id)).rows.map((s) => s.kind)).toEqual(["conflicts", "task", "task", "stage"]);
    expect(await one("select engagement_status from public.matters where id = $1", [m])).toEqual({ engagement_status: "signed" });
  });

  it("files the engagement under the matter picked, sealed as it was, behind that matter's wall", async () => {
    const ag = await sent({ matter: null, client: bluefin });
    await complete(ag);
    const sealed = await one<{ content_hash: string }>("select content_hash from public.agreements where id = $1", [ag]);
    const [onb] = (await onboardingOf(ag)).rows;
    const seen = (user: string) => asUser(user, (tx) => count("select count(*)::int as n from public.agreements where id = $1", [ag], tx));
    expect(await seen(PRIYA)).toBe(1);

    const walled = await matter({ client: bluefin, lead: RACHEL, access: "walled" });
    // Only someone who can see the matter files anything there: to anyone else it isn't one of the client's.
    const e = await refused(asUser(OMAR, (tx) => tx.query("select public.onboarding_set_matter($1, $2)", [onb!.id, walled])));
    expect(e.hint).toBe("onboarding_matter_not_client");
    await asUser(RACHEL, (tx) => tx.query("select public.onboarding_set_matter($1, $2)", [onb!.id, walled]));

    expect(await one("select matter_id, status, content_hash from public.agreements where id = $1", [ag])).toEqual({ matter_id: walled, status: "completed", ...sealed });
    expect([await seen(RACHEL), await seen(PRIYA)]).toEqual([1, 0]);
    expect(await one("select matter_id, actor_id from public.audit_events where target_id = $1 and action = 'agreement.filed'", [ag])).toEqual({ matter_id: walled, actor_id: RACHEL });
  });

  it("is an attorney's, an admin's or an owner's to file, since it marks the matter's engagement signed", async () => {
    // Priya, a paralegal, wrote the letter and is named for intake. Sam sent it.
    await nameForIntake(PRIYA);
    const m = await matter();
    const ag = await sent({ matter: null, by: PRIYA, sender: SAM });
    await complete(ag);
    const [onb] = (await onboardingOf(ag)).rows;
    expect(onb!.owner).toBe(SAM);
    expect((await refused(fileOn(PRIYA, onb!.id, m))).hint).toBe("onboarding_not_attorney");
    const engagement = () => one("select engagement_status from public.matters where id = $1", [m]);
    expect(await engagement()).toEqual({ engagement_status: "not_sent" });

    await fileOn(SAM, onb!.id, m);
    expect(await engagement()).toEqual({ engagement_status: "signed" });
    // In his name, as when it's marked by hand. From here it's the intake owner's to confirm.
    expect(await one("select changed_by from public.property_changes where record_id = $1 and property = 'engagement_status'", [m])).toEqual({ changed_by: SAM });
    expect((await onboardingOf(ag)).rows[0]!.owner).toBe(PRIYA);
    await nameForIntake(OMAR);
  });

  it("is filed by whoever wrote it, where the intake owner can't see the matter it's for", async () => {
    const defence = await matter({ client: bluefin, lead: SAM, access: "walled", by: SAM });
    const ag = await sent({ matter: null, client: bluefin });
    await complete(ag);
    const [onb] = (await onboardingOf(ag)).rows;
    expect(onb!.owner).toBe(OMAR);
    // To them it isn't one of the client's matters, any more than another client's is.
    for (const who of [OMAR, RACHEL]) expect((await refused(fileOn(who, onb!.id, defence))).hint).toBe("onboarding_matter_not_client");
    await fileOn(SAM, onb!.id, defence);
    expect((await onboardingOf(ag)).rows[0]).toMatchObject({ status: "open", matter_id: defence, owner: SAM });
    expect(await count("select count(*)::int as n from public.tasks where matter_id = $1 and deleted_at is null", [defence])).toBe(2);
  });

  it("comes back off a matter it was filed on by mistake, to be filed on the right one", async () => {
    const [wrong, defence] = [await matter({ client: bluefin, lead: OMAR }), await matter({ client: bluefin, lead: SAM, access: "walled", by: SAM })];
    const ag = await sent({ matter: null, client: bluefin });
    await complete(ag);
    const [onb] = (await onboardingOf(ag)).rows;
    await fileOn(OMAR, onb!.id, wrong);
    await confirm(OMAR, onb!.id, OMAR);
    // One of its two tasks is done there before anyone notices.
    const made = (await stepsOf(onb!.id)).rows.filter((s) => s.kind === "task").map((s) => s.task_id!);
    await db.query("update public.tasks set completed_at = now() where id = $1", [made[0]]);

    expect((await refused(takeOff(PRIYA, onb!.id))).hint).toBe("onboarding_not_attorney");
    await takeOff(OMAR, onb!.id);
    expect((await onboardingOf(ag)).rows[0]).toMatchObject({ status: "waiting", matter_id: null, checklist_version: 0 });
    expect(await one("select matter_id, status from public.agreements where id = $1", [ag])).toEqual({ matter_id: null, status: "completed" });
    expect(await one("select engagement_status from public.matters where id = $1", [wrong])).toEqual({ engagement_status: "not_sent" });
    expect((await stepsOf(onb!.id)).rows).toEqual([]);
    // What was done there stays; what wasn't goes.
    const left = await db.query<{ id: string }>("select id from public.tasks where matter_id = $1 and deleted_at is null", [wrong]);
    expect(left.rows.map((t) => t.id)).toEqual([made[0]]);
    expect(await one("select matter_id, actor_id from public.audit_events where target_id = $1 and action = 'agreement.unfiled'", [ag])).toEqual({ matter_id: wrong, actor_id: OMAR });
    // Someone with the page still open tries too, now that it's off, and again once it's where it belongs.
    expect((await refused(takeOff(SAM, onb!.id, wrong))).hint).toBe("onboarding_matter_changed");

    await fileOn(SAM, onb!.id, defence);
    expect((await refused(takeOff(SAM, onb!.id, wrong))).hint).toBe("onboarding_matter_changed");
    expect((await onboardingOf(ag)).rows[0]).toMatchObject({ status: "open", matter_id: defence });
    expect((await stepsOf(onb!.id)).rows.map((s) => s.kind)).toEqual(["conflicts", "task", "task", "stage"]);
    // From behind the wall, only someone who can see it takes it off.
    expect((await refused(takeOff(OMAR, onb!.id))).hint).toBe("onboarding_not_found");
  });

  it("leaves a matter signed where the engagement was written for it, or another is signed on it", async () => {
    const written = await matter();
    const own = await sent({ matter: written });
    await complete(own);
    const [first] = (await onboardingOf(own)).rows;
    expect((await refused(takeOff(SAM, first!.id))).hint).toBe("onboarding_not_filed");

    // Filed beside it, and linked to its tasks: taken off, both the signature and the tasks are the first one's.
    const beside = await sent({ matter: null });
    await complete(beside);
    const [second] = (await onboardingOf(beside)).rows;
    await fileOn(OMAR, second!.id, written);
    await takeOff(OMAR, second!.id);
    expect(await one("select engagement_status from public.matters where id = $1", [written])).toEqual({ engagement_status: "signed" });
    expect(await count("select count(*)::int as n from public.tasks where matter_id = $1 and deleted_at is null", [written])).toBe(2);

    // Filed first, with another signed there since: its tasks are on the other's checklist too.
    const m = await matter();
    await fileOn(OMAR, second!.id, m);
    const later = await sent({ matter: m });
    await complete(later);
    await takeOff(OMAR, second!.id);
    expect(await one("select engagement_status from public.matters where id = $1", [m])).toEqual({ engagement_status: "signed" });
    expect(await count("select count(*)::int as n from public.tasks where matter_id = $1 and deleted_at is null", [m])).toBe(2);

  });

  it("never leaves a matter saying it has a signed engagement it doesn't have, opened on it or closed", async () => {
    const ag = await sent({ matter: null });
    await complete(ag);
    const [onb] = (await onboardingOf(ag)).rows;
    const state = (m: string) => one("select status, engagement_status from public.matters where id = $1", [m]);

    // Opened on it: the matter stays open, with nothing signed, and the letter can still be put right.
    const opened = await matter();
    await fileOn(OMAR, onb!.id, opened);
    await clearConflicts(opened);
    await confirmAll(onb!.id);
    expect(await activate(OMAR, onb!.id)).toEqual({ opened: true });
    await takeOff(OMAR, onb!.id);
    expect(await state(opened)).toEqual({ status: "open", engagement_status: "not_sent" });
    expect((await onboardingOf(ag)).rows[0]).toMatchObject({ status: "waiting", matter_id: null });

    // Turned down with the letter on it.
    const closed = await matter();
    await fileOn(OMAR, onb!.id, closed);
    await asUser(RACHEL, (tx) => tx.query("update public.matters set status = 'closed' where id = $1", [closed]));
    await takeOff(OMAR, onb!.id);
    expect(await state(closed)).toEqual({ status: "closed", engagement_status: "not_sent" });
  });

  it("puts a matter back as it was once every letter misfiled there is off it, in any order", async () => {
    const letters: string[] = [];
    for (const title of ["First letter", "Second letter", "Third letter"]) {
      const ag = await sent({ matter: null, title });
      await complete(ag);
      letters.push((await onboardingOf(ag)).rows[0]!.id);
    }
    const [first, second, third] = letters as [string, string, string];
    const open = (m: string) => count("select count(*)::int as n from public.tasks where matter_id = $1 and deleted_at is null", [m]);
    const orders: string[][] = [
      [first, second, third],
      [third, second, first],
      [second, first, third],
    ];
    for (const order of orders) {
      const m = await matter();
      await asUser(SAM, (tx) => tx.query("update public.matters set engagement_status = 'sent' where id = $1", [m]));
      for (const onb of letters) await fileOn(OMAR, onb, m);
      expect(await open(m)).toBe(2);
      for (const [i, onb] of order.entries()) {
        await takeOff(OMAR, onb);
        const last = i === order.length - 1;
        expect(await one("select engagement_status from public.matters where id = $1", [m])).toEqual({ engagement_status: last ? "sent" : "signed" });
        expect(await open(m)).toBe(last ? 0 : 2);
      }
    }

    // Off, filed there again while the other is still on it, then both off.
    const m = await matter();
    await fileOn(OMAR, first, m);
    await fileOn(OMAR, second, m);
    await takeOff(OMAR, first);
    await fileOn(OMAR, first, m);
    await takeOff(OMAR, second);
    expect([await one("select engagement_status from public.matters where id = $1", [m]), await open(m)]).toEqual([{ engagement_status: "signed" }, 2]);
    await takeOff(OMAR, first);
    expect([await one("select engagement_status from public.matters where id = $1", [m]), await open(m)]).toEqual([{ engagement_status: "not_sent" }, 0]);
  });

  it("takes only what it made there with it, and lets someone covering undo what they filed", async () => {
    const [m, other] = [await matter({ lead: RACHEL, access: "team", by: RACHEL }), await matter({ access: "walled", by: SAM })];
    // Sam covers Rachel's matter for a day, without its tasks.
    await asUser(RACHEL, (tx) => tx.query("select public.grant_cover($1, $2, array[$3]::uuid[], now() + interval '1 day', '{}'::text[])", [RACHEL, SAM, m]));
    const ag = await sent({ matter: null });
    await complete(ag);
    const [onb] = (await onboardingOf(ag)).rows;
    await fileOn(SAM, onb!.id, m);
    const [moved, stayed] = (await stepsOf(onb!.id)).rows.filter((s) => s.kind === "task").map((s) => s.task_id!);
    // One of its tasks is another matter's now.
    await db.query("update public.tasks set matter_id = $2 where id = $1", [moved, other]);
    await takeOff(SAM, onb!.id);
    const left = await db.query<{ id: string }>("select id from public.tasks where id = any ($1) and deleted_at is null", [[moved, stayed]]);
    expect(left.rows.map((t) => t.id)).toEqual([moved]);
    expect(await one("select engagement_status from public.matters where id = $1", [m])).toEqual({ engagement_status: "not_sent" });
    expect(await one("select actor_id from public.audit_events where target_id = $1 and action = 'agreement.unfiled'", [ag])).toEqual({ actor_id: SAM });
  });

  it("isn't filed once it's in the trash", async () => {
    const ag = await sent({ matter: null });
    await complete(ag);
    const [onb] = (await onboardingOf(ag)).rows;
    const m = await matter();
    await db.query("update public.agreements set deleted_at = now() where id = $1", [ag]);
    expect((await refused(fileOn(OMAR, onb!.id, m))).hint).toBe("onboarding_agreement_removed");
    expect(await one("select engagement_status from public.matters where id = $1", [m])).toEqual({ engagement_status: "not_sent" });
  });

  it("takes what kind of agreement it is only from the firm's own templates, or Spector's", async () => {
    const elsewhere = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Another firm', $1) returning id", [LEA]);
    const theirs = await id(
      `insert into public.agreement_templates (workspace_id, name, category, roles, body, content, source)
       select $1, 'Their letter', 'engagement', roles, body, $3::jsonb, 'firm' from public.agreement_templates where id = $2 returning id`,
      [elsewhere, engagementTemplate, JSON.stringify(markupToDoc(BODY))],
    );
    const ag = await sent({ matter: null, template: theirs });
    expect(await one("select category from public.agreements where id = $1", [ag])).toEqual({ category: null });
  });

  it("leaves an agreement that isn't an engagement alone", async () => {
    const m = await matter();
    const plain = await sent({ matter: m, template: null, title: "Side letter" });
    await complete(plain);
    const fees = await sent({ matter: m, template: feesTemplate, title: "Fee schedule" });
    await complete(fees);
    expect((await onboardingOf(plain)).rows).toEqual([]);
    expect((await onboardingOf(fees)).rows).toEqual([]);
    expect(await one("select engagement_status from public.matters where id = $1", [m])).toEqual({ engagement_status: "not_sent" });
  });

  it("follows up a declined engagement instead, muted notices or not", async () => {
    await db.query(
      "insert into public.notification_preferences (workspace_id, user_id, agreements) values ($1, $2, false) on conflict (workspace_id, user_id) do update set agreements = false",
      [firm, SAM],
    );
    const m = await matter();
    const ag = await sent({ matter: m });
    await decline(ag);
    const [onb] = (await onboardingOf(ag)).rows;
    expect(onb).toMatchObject({ path: "follow_up", status: "follow_up" });
    const task = await one<{ assignee_id: string; title: string }>(
      "select assignee_id, title from public.tasks where matter_id = $1 and checklist_key = 'engagement-follow-up'",
      [m],
    );
    expect(task).toEqual({ assignee_id: SAM, title: "Follow up: Engagement letter was declined" });
    expect(await count("select count(*)::int as n from public.tasks where matter_id = $1", [m])).toBe(1);
    await db.query("select private.agreement_onboard($1)", [ag]);
    expect(await count("select count(*)::int as n from public.tasks where matter_id = $1", [m])).toBe(1);
  });

  it("follows up each time the same letter is declined, and is done with it once it's sent again", async () => {
    const m = await matter();
    const ag = await sent({ matter: m });
    const followUps = async () =>
      (await db.query<{ done: boolean; completed_by: string | null }>(
        "select completed_at is not null as done, completed_by from public.tasks where matter_id = $1 and checklist_key = 'engagement-follow-up' order by created_at",
        [m],
      )).rows;
    const again = async () => {
      await asUser(SAM, (tx) => tx.query("select public.revert_agreement($1)", [ag]));
      await asUser(SAM, (tx) => tx.query("select public.send_agreement($1)", [ag]));
    };
    await decline(ag);
    expect(await followUps()).toEqual([{ done: false, completed_by: null }]);
    await again();
    expect(await followUps()).toEqual([{ done: true, completed_by: SAM }]);
    await decline(ag);
    expect(await followUps()).toEqual([{ done: true, completed_by: SAM }, { done: false, completed_by: null }]);
    // Signed in the end: nothing is left saying it was declined.
    await again();
    await complete(ag);
    expect((await followUps()).map((t) => t.done)).toEqual([true, true]);
    expect((await onboardingOf(ag)).rows.map((o) => o.path)).toEqual(["follow_up", "follow_up", "onboarding"]);
  });

  it("stays with a walled matter that was deleted meanwhile, and comes back with it", async () => {
    // Bluefin has a matter Priya can open, so she reads the client: what's on it alone would be hers to see.
    const delta = await id("insert into public.clients (workspace_id, kind, name, created_by) values ($1, 'organization', 'Delta Freight', $2) returning id", [firm, RACHEL]);
    await matter({ client: delta });
    const walled = await matter({ client: delta, access: "walled", lead: RACHEL });
    const [declined, signed] = [await sent({ by: RACHEL, client: delta, matter: walled }), await sent({ by: RACHEL, client: delta, matter: walled })];
    await setDeleted(walled, true);
    await decline(declined);
    await complete(signed);

    const seen = (user: string) =>
      asUser(user, (tx) =>
        count("select ((select count(*) from public.matter_onboardings where client_id = $1) + (select count(*) from public.tasks where client_id = $1))::int as n", [delta], tx),
      );
    expect(await seen(PRIYA)).toBe(0);
    expect(await count("select count(*)::int as n from public.tasks where client_id = $1 and matter_id is null", [delta])).toBe(0);
    const [onb] = (await onboardingOf(signed)).rows;
    expect(onb).toMatchObject({ status: "open", matter_id: walled });
    expect((await refused(activate(RACHEL, onb!.id))).hint).toBe("onboarding_matter_deleted");

    await setDeleted(walled, false);
    await clearConflicts(walled);
    await confirmAll(onb!.id, RACHEL);
    expect(await activate(RACHEL, onb!.id)).toEqual({ opened: true });
    expect(await seen(PRIYA)).toBe(0);
  });

  it("still knows an engagement when the firm has deleted its template by the time it's signed", async () => {
    const own = await asUser(RACHEL, (tx) =>
      id(
        `insert into public.agreement_templates (workspace_id, name, category, description, roles, body, content, source)
         select $1, 'Our engagement letter', category, '', roles, '', $3::jsonb, 'firm' from public.agreement_templates where id = $2 returning id`,
        [firm, engagementTemplate, JSON.stringify(markupToDoc(BODY))],
        tx,
      ),
    );
    const m = await matter();
    const ag = await sent({ matter: m, template: own });
    await asUser(RACHEL, (tx) => tx.query("delete from public.agreement_templates where id = $1", [own]));
    expect(await one("select template_id, category from public.agreements where id = $1", [ag])).toEqual({ template_id: null, category: "engagement" });
    await complete(ag);
    expect((await onboardingOf(ag)).rows[0]).toMatchObject({ status: "open", path: "onboarding" });
  });

  it("keeps the firm's steps for letters already out when their template is deleted, by someone who can't change them", async () => {
    const own = await asUser(RACHEL, (tx) =>
      id(
        `insert into public.agreement_templates (workspace_id, name, category, description, roles, body, content, source)
         select $1, 'Our litigation letter', category, '', roles, '', $3::jsonb, 'firm' from public.agreement_templates where id = $2 returning id`,
        [firm, engagementTemplate, JSON.stringify(markupToDoc(BODY))],
        tx,
      ),
    );
    const items = JSON.stringify([{ key: "appearance", title: "File the notice of appearance", owner: "lead", due_days: 3.0 }]).replace("3}", "3.0}");
    const list = await asUser(RACHEL, (tx) =>
      id("insert into public.onboarding_checklists (workspace_id, template_id, items) values ($1, $2, $3::jsonb) returning id", [firm, own, items], tx),
    );
    const ag = await sent({ matter: await matter(), template: own });
    await asUser(SAM, (tx) => tx.query("delete from public.agreement_templates where id = $1", [own]));
    expect(await one("select template_id, template_name, version from public.onboarding_checklists where id = $1", [list])).toEqual({
      template_id: own,
      template_name: "Our litigation letter",
      version: 1,
    });
    await complete(ag);
    const [onb] = (await onboardingOf(ag)).rows;
    expect(onb).toMatchObject({ status: "open", checklist_version: 1 });
    expect((await stepsOf(onb!.id)).rows.map((s) => s.key)).toEqual(["conflicts", "appearance", "stage"]);
    // An admin can still reword it, or delete it. A new one is only for a template that's there.
    await asUser(RACHEL, (tx) =>
      tx.query("update public.onboarding_checklists set template_id = $2, items = '[{\"key\": \"appearance\", \"title\": \"File it\", \"owner\": \"lead\"}]'::jsonb where id = $1", [list, own]),
    );
    expect(await one("select version from public.onboarding_checklists where id = $1", [list])).toEqual({ version: 2 });
    const e = await refused(
      asUser(RACHEL, (tx) => tx.query("insert into public.onboarding_checklists (workspace_id, practice_area, template_id, items) values ($1, 'Tax', $2, $3::jsonb)", [firm, own, items])),
    );
    expect(e.code).toBe("23503");
    await asUser(RACHEL, (tx) => tx.query("delete from public.onboarding_checklists where id = $1", [list]));
  });

  /** Rachel's engagement on a walled matter of Bluefin's, sent for Ada to sign. */
  async function sentBehindWall() {
    const walled = await matter({ client: bluefin, lead: RACHEL, access: "walled" });
    return asUser(RACHEL, async (tx) => {
      const ag = await id(
        `insert into public.agreements (workspace_id, client_id, matter_id, title, content, variables, signing_order, template_id)
         values ($1, $2, $3, 'Engagement letter', $4::jsonb, '{"Client.Name": "Bluefin Ltd"}'::jsonb, false, $5) returning id`,
        [firm, bluefin, walled, JSON.stringify(markupToDoc(BODY)), engagementTemplate],
        tx,
      );
      await tx.query(
        `insert into public.agreement_recipients (agreement_id, workspace_id, name, email, role, role_key, signing_order)
         values ($1, $2, 'Ada Moss', 'ada@bluefin.example', 'signer', 'client', 1)`,
        [ag, firm],
      );
      await tx.query("select public.send_agreement($1)", [ag]);
      return ag;
    });
  }

  it("goes to the kept client when two are merged, waiting or not, and stays behind their walls", async () => {
    const carver = (name: string) => id("insert into public.clients (workspace_id, kind, name, created_by) values ($1, 'organization', $2, $3) returning id", [firm, name, RACHEL]);
    const [kept, merged] = [await carver("Carver Holdings"), await carver("Carver Holdings, Inc.")];
    // Both are walled: whoever isn't on their matters can't read the clients themselves.
    await matter({ client: kept, lead: RACHEL, access: "walled" });
    const theirs = await matter({ client: merged, lead: RACHEL, access: "walled" });
    const letter = (on: string | null) =>
      asUser(RACHEL, async (tx) => {
        const ag = await id(
          `insert into public.agreements (workspace_id, client_id, matter_id, title, content, variables, signing_order, template_id)
           values ($1, $2, $3, 'Engagement letter', $4::jsonb, '{"Client.Name": "Carver"}'::jsonb, false, $5) returning id`,
          [firm, merged, on, JSON.stringify(markupToDoc(BODY)), engagementTemplate],
          tx,
        );
        await tx.query(
          `insert into public.agreement_recipients (agreement_id, workspace_id, name, email, role, role_key, signing_order)
           values ($1, $2, 'Ada Moss', 'ada@carver.example', 'signer', 'client', 1)`,
          [ag, firm],
        );
        await tx.query("select public.send_agreement($1)", [ag]);
        return ag;
      });
    const [waiting, onMatter] = [await letter(null), await letter(theirs)];
    await complete(waiting);
    await complete(onMatter);
    const seen = (user: string) =>
      asUser(user, (tx) =>
        count("select ((select count(*) from public.agreements where id = any($1)) + (select count(*) from public.matter_onboardings where agreement_id = any($1)))::int as n", [[waiting, onMatter]], tx),
      );
    expect([await seen(RACHEL), await seen(PRIYA)]).toEqual([4, 0]);

    await asUser(RACHEL, (tx) => tx.query("select public.merge_records('client', $1, $2, '{}')", [kept, merged]));
    expect([await seen(RACHEL), await seen(PRIYA)]).toEqual([4, 0]);
    const clients = await db.query<{ client_id: string }>(
      "select client_id from public.agreements where id = any($1) union all select client_id from public.matter_onboardings where agreement_id = any($1)",
      [[waiting, onMatter]],
    );
    expect(clients.rows.map((r) => r.client_id)).toEqual([kept, kept, kept, kept]);
  });

  it("keeps a declined engagement's follow-up behind the matter's wall too", async () => {
    const ag = await sentBehindWall();
    await decline(ag);
    const mine = await asUser(RACHEL, (tx) => count("select count(*)::int as n from public.matter_onboardings where agreement_id = $1", [ag], tx));
    const seen = await asUser(PRIYA, (tx) => count("select count(*)::int as n from public.matter_onboardings where agreement_id = $1", [ag], tx));
    expect([mine, seen]).toEqual([1, 0]);
  });

  it("is behind the matter's wall, and only the database opens one", async () => {
    const ag = await sentBehindWall();
    await complete(ag);
    const [onb] = (await onboardingOf(ag)).rows;
    expect(onb).toBeTruthy();
    const seen = await asUser(PRIYA, (tx) =>
      count(
        "select (select count(*) from public.matter_onboardings where agreement_id = $1) + (select count(*) from public.matter_onboarding_steps where onboarding_id = $2) as n",
        [ag, onb!.id],
        tx,
      ),
    );
    expect(Number(seen)).toBe(0);
    const e = await refused(asUser(PRIYA, (tx) => tx.query("select public.onboarding_activate($1)", [onb!.id])));
    expect(e.hint).toBe("onboarding_not_found");

    const member = await refused(asUser(SAM, (tx) => tx.query("select private.agreement_onboard($1)", [ag])));
    expect(member.code).toBe("42501");
    // Nor does anyone ask the database for a firm's checklist or its engagement categories, their own or another's.
    for (const ask of [`private.onboarding_checklist_for('${firm}', 'Corporate', null)`, "private.agreement_is_engagement(null::public.agreements)"])
      expect((await refused(asUser(SAM, (tx) => tx.query(`select ${ask}`)))).code, ask).toBe("42501");
    const write = await refused(asUser(SAM, (tx) => tx.query("update public.matter_onboardings set status = 'active' where id = $1", [onb!.id])));
    expect(write.message).toMatch(/permission denied/);
  });

  it("counts a share or a cover as seeing the matter, as the matter's own rule does", async () => {
    const m = await matter({ access: "team", lead: RACHEL });
    const ag = await sent({ matter: m, by: RACHEL });
    await complete(ag);
    const [onb] = (await onboardingOf(ag)).rows;
    expect(onb!.owner).toBe(RACHEL); // Omar, who's named, can't see it.
    await asUser(RACHEL, (tx) => tx.query("select public.share_matter($1, $2)", [m, OMAR]));
    await asUser(RACHEL, (tx) => tx.query("select public.grant_cover($1, $2, array[$3]::uuid[], now() + interval '1 day')", [RACHEL, PRIYA, m]));
    for (const who of [RACHEL, PRIYA, SAM, OMAR]) {
      const asked = await one<{ r: boolean }>("select private.agreement_member_reads_matter($1, $2) as r", [who, m]);
      expect(asked.r, NAMES[who]).toBe(await reads(who, m));
    }
    expect((await onboardingOf(ag)).rows[0]!.owner).toBe(OMAR);
    await confirm(OMAR, onb!.id, RACHEL);
  });

  it("never keeps anyone at the firm: whoever leaves has no step, and what was theirs to confirm passes on", async () => {
    await db.query("update public.onboarding_settings set intake_owner_id = $2 where workspace_id = $1", [firm, LEA]);
    // Lea is named for intake, made this matter, leads it and sent its letter; nobody else is on it.
    const hers = await matter({ by: LEA, lead: LEA });
    const ag = await sent({ matter: hers, by: LEA });
    const other = await sent({ matter: await matter() });
    await complete(ag);
    await complete(other);
    const [onb] = (await onboardingOf(ag)).rows;
    const [theirs] = (await onboardingOf(other)).rows;
    expect([onb!.owner, theirs!.owner]).toEqual([LEA, LEA]);
    await confirm(LEA, theirs!.id, SAM);

    await asUser(RACHEL, (tx) => tx.query("select public.remove_firm_member($1, $2)", [firm, LEA]));
    expect((await onboardingOf(ag)).rows[0]!.owner).toBe(RACHEL);
    expect((await onboardingOf(other)).rows[0]!.owner).toBe(SAM);
    expect(await staffOf(onb!.id)).toEqual([]);
    expect(await staffOf(theirs!.id, true)).toEqual(["Sam leads"]);
    await clearConflicts(hers);
    expect((await refused(activate(RACHEL, onb!.id))).hint).toBe("onboarding_no_staff");

    await db.query("update public.matters set lead_id = $2 where id = $1", [hers, SAM]);
    await confirm(RACHEL, onb!.id, SAM);
    expect(await activate(RACHEL, onb!.id)).toEqual({ opened: true });
    // Nobody who isn't at the firm can be named for intake.
    const e = await refused(asUser(RACHEL, (tx) => tx.query("update public.onboarding_settings set intake_owner_id = $2 where workspace_id = $1", [firm, SAM]).then(() =>
      tx.query("update public.onboarding_settings set intake_owner_id = $2 where workspace_id = $1", [firm, LEA]))));
    expect(e.code).toBe("23503");
  });
});

describe("agreements an earlier merge left behind", () => {
  it("go to the client that was kept, through later merges, and nothing else moves", async () => {
    const { db: old, applyRest } = await createTestDbBefore("20261224012460_engagement_onboarding.sql");
    const add = async (sql: string, params: unknown[]) => (await old.query<{ id: string }>(sql, params)).rows[0]!.id;
    await createUser(old, RACHEL, "rachel.lee@haleortiz.example");
    const ws = await add("insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id", [RACHEL]);
    const client = (name: string) => add("insert into public.clients (workspace_id, kind, name, created_by) values ($1, 'organization', $2, $3) returning id", [ws, name, RACHEL]);
    const agreement = (on: string, m: string | null = null) =>
      add("insert into public.agreements (workspace_id, client_id, matter_id, title, owner_id, created_by) values ($1, $2, $3, 'Letter', $4, $4) returning id", [ws, on, m, RACHEL]);
    const merge = (kept: string, merged: string) => testSpectorDb(old).asMember(RACHEL, (tx) => tx.query("select public.merge_records('client', $1, $2, '{}')", [kept, merged]));

    const [first, second, third, apart, gone] = [await client("Carver"), await client("Carver Holdings"), await client("Carver Holdings, Inc."), await client("Orchard"), await client("Kestrel")];
    const m = await add("insert into public.matters (workspace_id, client_id, number, name, lead_id, created_by) values ($1, $2, '1.1', 'Lease', $3, $3) returning id", [ws, first, RACHEL]);
    const [twice, onMatter, once, live, deleted] = [await agreement(first), await agreement(first, m), await agreement(second), await agreement(apart), await agreement(gone)];
    await merge(second, first);
    await merge(third, second);
    const remove = (c: string, deleted: boolean) => old.query(`update public.clients set deleted_at = ${deleted ? "now()" : "null"} where id = $1`, [c]);
    await remove(gone, true);
    // Merged by mistake and restored, then deleted on purpose: what's its own stays its own, from before the merge or since.
    const back = await client("Juniper");
    const before = await agreement(back);
    await merge(apart, back);
    await remove(back, false);
    const since = await agreement(back);
    await remove(back, true);

    await applyRest();
    const after = await old.query<{ id: string; client_id: string }>("select id, client_id from public.agreements", []);
    expect(Object.fromEntries(after.rows.map((a) => [a.id, a.client_id]))).toEqual({ [twice]: third, [onMatter]: third, [once]: third, [live]: apart, [deleted]: gone, [before]: back, [since]: back });
    await old.close();
  }, 120_000);
});
