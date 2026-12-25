import { markupToDoc } from "@spector/core/agreements";
import { beforeAll, describe, expect, it } from "vitest";
import type { Queryable } from "../src/types";
import { createTestDb, createUser, testSpectorDb, type TestPg } from "./harness";

/*
 * Open the file after an engagement is signed (Agreements, slice 27). The first move to completed opens one
 * onboarding per engagement revision and matter, from the firm's checklist (by practice area and engagement type),
 * linking a task the matter already has under the same key rather than copying it. Conflict clearance and each staff
 * assignment are required, and the intake owner confirms each, then the move to Open. Declined, expired or voided
 * takes a follow-up path. Replaying the signed event creates nothing new. Hale & Ortiz LLP is synthetic.
 */
const RACHEL = "00000000-0000-4000-8000-0000000000d1"; // owner
const PRIYA = "00000000-0000-4000-8000-0000000000d2"; // paralegal, off the walled matter
const SAM = "00000000-0000-4000-8000-0000000000d3"; // attorney
const OMAR = "00000000-0000-4000-8000-0000000000d4"; // attorney, the intake owner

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
async function matter(opts: { client?: string; lead?: string | null; practice?: string; access?: string } = {}) {
  matterNo += 1;
  return id(
    `insert into public.matters (workspace_id, client_id, number, name, access, lead_id, practice_area, created_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
    [firm, opts.client ?? acme, `3001.${String(matterNo).padStart(3, "0")}`, `Matter ${matterNo}`, opts.access ?? "open",
     opts.lead === undefined ? SAM : opts.lead, opts.practice ?? "Corporate", RACHEL],
  );
}

/** A sent agreement for Ada to sign, as SAM sends it. */
async function sent(opts: { matter?: string | null; client?: string; template?: string | null; title?: string } = {}) {
  const ag = await asUser(SAM, async (tx) => {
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
  await asUser(SAM, (tx) => tx.query("select public.send_agreement($1)", [ag]));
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

const onboardingOf = (ag: string) =>
  db.query<{ id: string; status: string; path: string; matter_id: string | null; checklist_version: number; intake_owner_id: string }>(
    "select id, status, path, matter_id, checklist_version, intake_owner_id from public.matter_onboardings where agreement_id = $1",
    [ag],
  );

const stepsOf = (onb: string) =>
  db.query<{ id: string; key: string; kind: string; user_id: string | null; task_id: string | null; linked: boolean; confirmed_at: string | null }>(
    "select id, key, kind, user_id, task_id, linked, confirmed_at from public.matter_onboarding_steps where onboarding_id = $1 order by position",
    [onb],
  );

const clearConflicts = (m: string) =>
  db.query("update public.matters set conflicts_checked_at = now(), conflicts_status = 'cleared' where id = $1", [m]);

beforeAll(async () => {
  db = await createTestDb();
  await createUser(db, RACHEL, "rachel.lee@haleortiz.example");
  await createUser(db, PRIYA, "priya.shah@haleortiz.example");
  await createUser(db, SAM, "sam.ortiz@haleortiz.example");
  await createUser(db, OMAR, "omar.diaz@haleortiz.example");
  firm = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id", [RACHEL]);
  await db.query(
    "insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'paralegal'), ($1, $3, 'attorney'), ($1, $4, 'attorney')",
    [firm, PRIYA, SAM, OMAR],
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
    expect(onb).toMatchObject({ status: "open", path: "onboarding", matter_id: m, checklist_version: 0, intake_owner_id: OMAR });
    const steps = (await stepsOf(onb!.id)).rows;
    expect(steps.map((s) => s.key)).toEqual(["conflicts", `staff-${SAM}`, "open-file", "kickoff-call", "stage"]);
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
    expect((await stepsOf(onb!.id)).rows.map((s) => s.key)).toEqual(["conflicts", `staff-${SAM}`, "engagement-filed", "litigation-hold", "stage"]);
    const hold = await one<{ due_at: string | null }>("select due_at from public.tasks where matter_id = $1 and checklist_key = 'litigation-hold'", [m]);
    expect(hold.due_at).toBeNull();

    // Only the firm's owners and admins set checklists.
    const e = await refused(
      asUser(SAM, (tx) => tx.query("insert into public.onboarding_checklists (workspace_id, items) values ($1, $2::jsonb)", [firm, JSON.stringify(items)])),
    );
    expect(e.message).toMatch(/row-level security/);
  });

  it("needs conflict clearance and each staff assignment confirmed by the intake owner before the matter opens", async () => {
    const m = await matter({ lead: RACHEL });
    const ag = await sent({ matter: m });
    await complete(ag);
    const [onb] = (await onboardingOf(ag)).rows;
    const staff = (await stepsOf(onb!.id)).rows.filter((s) => s.kind === "staff");
    expect(staff.map((s) => s.user_id).sort()).toEqual([RACHEL, SAM].sort());

    // Not the intake owner, and not an admin: refused.
    const notOwner = await refused(asUser(PRIYA, (tx) => tx.query("select public.onboarding_confirm_staff($1)", [staff[0]!.id])));
    expect(notOwner.code).toBe("42501");

    let e = await refused(asUser(OMAR, (tx) => tx.query("select public.onboarding_activate($1)", [onb!.id])));
    expect(e.hint).toBe("onboarding_conflicts");

    await clearConflicts(m);
    e = await refused(asUser(OMAR, (tx) => tx.query("select public.onboarding_activate($1)", [onb!.id])));
    expect(e.hint).toBe("onboarding_staff");

    for (const s of staff) await asUser(OMAR, (tx) => tx.query("select public.onboarding_confirm_staff($1)", [s.id]));
    const team = await db.query<{ user_id: string; role: string }>("select user_id, role from public.matter_team where matter_id = $1 order by role", [m]);
    expect(team.rows).toEqual(expect.arrayContaining([{ user_id: RACHEL, role: "lead" }, { user_id: SAM, role: "member" }]));

    await asUser(OMAR, (tx) => tx.query("select public.onboarding_activate($1)", [onb!.id]));
    expect(await one("select status from public.matters where id = $1", [m])).toEqual({ status: "open" });
    expect((await onboardingOf(ag)).rows[0]!.status).toBe("active");
    const stage = (await stepsOf(onb!.id)).rows.find((s) => s.kind === "stage")!;
    expect(stage.confirmed_at).not.toBeNull();
  });

  it("keeps a cleared matter that's back on hold for a conflicts review from opening", async () => {
    const m = await matter();
    const ag = await sent({ matter: m });
    await complete(ag);
    const [onb] = (await onboardingOf(ag)).rows;
    await clearConflicts(m);
    for (const s of (await stepsOf(onb!.id)).rows.filter((s) => s.kind === "staff"))
      await asUser(OMAR, (tx) => tx.query("select public.onboarding_confirm_staff($1)", [s.id]));

    await db.query("update public.matters set conflicts_on_hold = true where id = $1", [m]);
    const e = await refused(asUser(OMAR, (tx) => tx.query("select public.onboarding_activate($1)", [onb!.id])));
    expect(e.hint).toBe("onboarding_on_hold");
    expect(await one("select status from public.matters where id = $1", [m])).toEqual({ status: "intake" });

    await db.query("update public.matters set conflicts_on_hold = false where id = $1", [m]);
    await asUser(OMAR, (tx) => tx.query("select public.onboarding_activate($1)", [onb!.id]));
    expect(await one("select status from public.matters where id = $1", [m])).toEqual({ status: "open" });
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
    expect((await stepsOf(onb!.id)).rows.map((s) => s.kind)).toEqual(["conflicts", "staff", "task", "task", "stage"]);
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
    await db.query("select public.agreement_decline($1, 'Not this year', '203.0.113.9', 'Test browser')", [await adaToken(ag)]);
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
    await db.query("select public.agreement_decline($1, 'Not this year', '203.0.113.9', 'Test browser')", [await adaToken(ag)]);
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
    const write = await refused(asUser(SAM, (tx) => tx.query("update public.matter_onboardings set status = 'active' where id = $1", [onb!.id])));
    expect(write.message).toMatch(/permission denied/);
  });
});
