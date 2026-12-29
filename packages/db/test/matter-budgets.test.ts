import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { listActivity, SEED, type SpectorDb } from "../src";
import { createTestDb, createUser, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * M5, Slice 5c: a matter's fee budget. Dana owns the firm, Sam leads the contract dispute, Priya is a paralegal, and Bea
 * does the billing and is on neither matter's team. The lease is open to its team only.
 */
const { dana, sam, priya } = SEED.people;
const bea = "5eed0000-0000-4000-8000-0000000b5cc1";
const vic = "5eed0000-0000-4000-8000-0000000b5cc2";
const firmId = SEED.firmId;
const dispute = SEED.matters.contractDispute;
const lease = SEED.matters.leaseRenewal;

let pg: TestPg;
let db: SpectorDb;
const run = <T>(who: string, sql: string, params: unknown[] = []) => db.asMember(who, (q) => q.query<T>(sql, params));
const codeOf = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (err) {
    return (err as { code?: string }).code ?? String(err);
  }
};
let keys = 0;
type Line = { kind: string; quantity?: number; rate_cents: number; description?: string; minutes?: number; time_entry_id?: string };
const draft = async (lines: Line[], header: object = {}, matter: string = dispute) => {
  const d = (await run<{ id: string; version: number }>(dana, "select id::text, version from public.invoice_create_draft($1)", [matter])).rows[0]!;
  await run(dana, "select public.invoice_save_draft($1, $2, $3::jsonb, $4::jsonb)", [d.id, d.version, JSON.stringify({ terms: "net_30", ...header }), JSON.stringify(lines.map((l) => ({ description: "Work", ...l })))]);
  return d.id;
};
const finalize = (id: string) =>
  run(dana, "select public.invoice_finalize($1, $2, (select version from public.invoices where id = $1))", [id, `00000000-0000-4000-8000-${String(7100 + ++keys).padStart(12, "0")}`]);
const credit = (invoice: string, lines: { cents: number; line?: string }[]) =>
  run(dana, "select public.credit_note_issue($1, $2, $3::jsonb)", [
    invoice,
    `00000000-0000-4000-8000-${String(7100 + ++keys).padStart(12, "0")}`,
    JSON.stringify({ reason: "courtesy", lines: lines.map((l) => ({ invoice_line_id: l.line ?? null, description: "Given back", amount_cents: l.cents })) }),
  ]);
const fee = (cents: number): Line => ({ kind: "flat_fee", quantity: 1, rate_cents: cents });
const entry = async (who: string, minutes: number, matter: string = dispute, billable = "billable") =>
  (
    await run<{ id: string }>(who, "select (public.time_entry_save(null, null, $1::jsonb)).id::text as id", [
      JSON.stringify({ matter_id: matter, work_date: "2026-12-01", minutes, narrative: "Work on the matter", billable }),
    ])
  ).rows[0]!.id;
const budget = async (who: string, matter: string = dispute) =>
  (await run<{ budget: number | null; used: number; can: boolean }>(who, "select budget_cents::float8 as budget, used_cents::float8 as used, can_set as can from public.matter_budget($1)", [matter])).rows[0];
const used = async () => (await budget(dana))!.used;
const set = (who: string, cents: number | null, was: number | null, matter: string = dispute) => run(who, "select public.matter_budget_set($1, $2, $3)", [matter, cents, was]);
const told = async () =>
  (await pg.query<{ who: string; detail: string; read: boolean }>("select user_id::text as who, detail, read_at is not null as read from public.notifications where kind = 'budget' order by created_at, user_id")).rows.map((n) => [
    n.who,
    n.detail,
    n.read,
  ]);

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  for (const [id, role] of [[bea, "billing"], [vic, "attorney"]] as const) {
    await createUser(pg, id, `${role}-5c@example.com`);
    await pg.query(`insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, '${role}')`, [firmId, id]);
  }
  await pg.query("update public.billing_settings set approval_required = false, time_increment_minutes = 6 where workspace_id = $1", [firmId]);
  await pg.query("update public.matters set lead_id = $2, fee_terms = 'hourly' where id = $1", [dispute, sam]);
  // Sam alone leads it.
  await pg.query("update public.matter_team set role = 'lead' where matter_id = $1 and user_id = $2", [dispute, sam]);
  await pg.query("update public.matter_team set role = 'member' where matter_id = $1 and user_id <> $2 and role = 'lead'", [dispute, sam]);
  // $300 an hour, whoever works.
  for (const who of [sam, priya]) await run(dana, "select public.billing_set_rate($1, $2, null, null, 30000, '2026-01-01')", [firmId, who]);
});
beforeEach(async () => {
  await pg.exec("set session_replication_role = replica; delete from public.invoice_lines; delete from public.invoice_events; delete from public.invoice_recipients; delete from public.invoices; delete from public.time_entries; delete from public.matter_billing; delete from public.notifications where kind = 'budget'; set session_replication_role = origin");
});

describe("what a matter's fees come to", () => {
  it("counts issued invoices, drafts and unbilled time, and no expenses", async () => {
    expect(await budget(dana)).toEqual({ budget: null, used: 0, can: true });
    await entry(priya, 60);
    await entry(priya, 60, dispute, "no_charge");
    await entry(priya, 60, dispute, "non_billable");
    expect(await used()).toBe(300_00);
    await draft([fee(200_00), { kind: "expense", quantity: 1, rate_cents: 999_00 }]);
    expect(await used()).toBe(500_00);
    await finalize(await draft([fee(100_00)]));
    expect(await used()).toBe(600_00);
  });

  it("counts time once as it goes on a draft, is issued and is voided", async () => {
    const id = await entry(priya, 60);
    const inv = await draft([{ kind: "time", minutes: 60, rate_cents: 300_00, time_entry_id: id }]);
    expect(await used()).toBe(300_00);
    await finalize(inv);
    expect(await used()).toBe(300_00);
    await run(dana, "select public.invoice_void($1, 'Sent by mistake')", [inv]);
    expect(await used()).toBe(300_00);
  });

  it("takes a discount and a credit note off, each fee's part of it", async () => {
    // Three quarters of it is fees, so three quarters of the 20% off is too.
    const inv = await draft([fee(300_00), { kind: "expense", quantity: 1, rate_cents: 100_00 }], { discount: { kind: "percent", value: 2000 } });
    expect(await used()).toBe(240_00);
    await finalize(inv);
    await credit(inv, [{ cents: 80_00 }]);
    expect(await used()).toBe(180_00);
  });

  it("takes a credit for one line off that line alone", async () => {
    const inv = await draft([fee(900_00), { kind: "expense", quantity: 1, rate_cents: 900_00 }]);
    await finalize(inv);
    const line = async (kind: string) => (await pg.query<{ id: string }>("select id::text as id from public.invoice_lines where invoice_id = $1 and kind = $2::public.invoice_line_kind", [inv, kind])).rows[0]!.id;
    await credit(inv, [{ cents: 900_00, line: await line("expense") }]);
    expect(await used()).toBe(900_00);
    await credit(inv, [{ cents: 300_00, line: await line("flat_fee") }]);
    expect(await used()).toBe(600_00);
  });

  it("leaves out time that isn't billed by the hour", async () => {
    await entry(priya, 60);
    await pg.query("update public.matters set fee_terms = 'flat_fee' where id = $1", [dispute]);
    await draft([fee(150_00)]);
    expect(await used()).toBe(150_00);
    await pg.query("update public.matters set fee_terms = 'hourly' where id = $1", [dispute]);
    expect(await used()).toBe(450_00);
  });

  it("agrees with a billing run about unbilled time", async () => {
    await entry(priya, 65);
    await entry(sam, 20);
    const run_ = (await run<{ cents: number }>(dana, "select sum(amount_cents)::float8 as cents from private.run_work($1, '2026-12-31', $2) where kind = 'time'", [firmId, dispute])).rows[0]!.cents;
    expect(await used()).toBe(run_);
  });
});

describe("who sees and sets a budget", () => {
  it("is whoever sees billing on the matter", async () => {
    await set(bea, 1000_00, null);
    expect(await budget(sam)).toEqual({ budget: 1000_00, used: 0, can: true });
    expect(await budget(priya)).toBeUndefined();
    expect(await codeOf(set(priya, 5_00, 1000_00))).toBe("23503");
    // Sam isn't on the lease's team, and hears the same as for a matter that isn't there.
    expect(await budget(sam, lease)).toBeUndefined();
    expect(await codeOf(set(sam, 5_00, null, lease))).toBe("23503");
    expect(await codeOf(set(sam, 5_00, null, "00000000-0000-4000-8000-000000000000"))).toBe("23503");
    expect(await codeOf(run(sam, "update public.matter_billing set fee_budget_cents = 1"))).toBe("42501");
    expect(await codeOf(run(sam, "select private.matter_fees($1)", [lease]))).toBe("42501");
    expect(await codeOf(run(sam, "select private.tell_budget($1)", [dispute]))).toBe("42501");
  });

  it("refuses an old page and an empty budget, and logs each change on the matter", async () => {
    await set(dana, 1000_00, null);
    expect(await codeOf(set(bea, 900_00, null))).toBe("SP409");
    expect(await codeOf(set(bea, 0, 1000_00))).toBe("23514");
    const before = (await pg.query("select 1 from public.audit_events where action like 'billing.budget%'")).rows.length;
    await set(bea, 1000_00, 1000_00);
    await set(bea, 12_500_50, 1000_00);
    await set(bea, null, 12_500_50);
    const lines = (await pg.query<{ summary: string; matter: string; actor: string }>("select summary, matter_id::text as matter, actor_id::text as actor from public.audit_events where action like 'billing.budget%' order by id offset $1", [before])).rows;
    expect(lines).toEqual([
      { summary: "Set the fee budget to $12,500.50", matter: dispute, actor: bea },
      { summary: "Removed the fee budget", matter: dispute, actor: bea },
    ]);
  });

  it("shows billing lines in the audit log to whoever sees billing", async () => {
    const before = (await pg.query<{ id: string }>("select coalesce(max(id), 0)::text as id from public.audit_events")).rows[0]!.id;
    await set(dana, 1000_00, null);
    // A rate for the matter, one for its client and the firm's own, and a LEDES file.
    await run(dana, "select public.billing_set_rate($1, $2, null, $3, 41000, '2026-02-01')", [firmId, sam, dispute]);
    await run(dana, "select public.billing_set_rate($1, $2, (select client_id from public.matters where id = $3), null, 42000, '2026-02-01')", [firmId, sam, dispute]);
    await run(dana, "select public.billing_set_rate($1, $2, null, null, 43000, '2026-02-01')", [firmId, sam]);
    const inv = await draft([fee(100_00)]);
    await finalize(inv);
    await run(dana, "select public.invoice_ledes_export($1, 'BELL-01', '7731')", [inv]);

    const lines = async (who: string) =>
      (await run<{ action: string; scope: string }>(who, `select distinct action, case when matter_id is not null then 'matter' when client_id is not null then 'client' else 'firm' end as scope
         from public.audit_events where id > $1 and (action like 'billing.%' or action like 'invoice.%') order by 1, 2`, [before])).rows.map((l) => `${l.action} ${l.scope}`);
    const all = ["billing.budget_set matter", "billing.rate_set client", "billing.rate_set firm", "billing.rate_set matter", "invoice.created matter", "invoice.exported matter", "invoice.finalized matter"];
    expect(await lines(dana)).toEqual(all);
    // The firm's own lines are an admin's, or whoever did it, as before.
    expect(await lines(bea)).toEqual(all.filter((l) => !l.endsWith("firm")));
    expect(await lines(sam)).toEqual(all.filter((l) => !l.endsWith("firm")));
    expect(await lines(priya)).toEqual([]);

    // On the matter's own activity too, where the rest of its lines stay.
    const activity = async (userId: string) => (await listActivity(db, { userId, firmId } as Parameters<typeof listActivity>[1], dispute, 500)).map((a) => String(a.action));
    const billing = (a: string) => /^(billing|invoice|retainer)\./.test(a);
    const [hers, danas] = [await activity(priya), await activity(dana)];
    expect(danas.filter(billing)).toEqual(expect.arrayContaining(["billing.budget_set", "billing.rate_set", "invoice.finalized", "invoice.exported"]));
    expect(hers).toEqual(danas.filter((a) => !billing(a)));
    expect(hers.length).toBeGreaterThan(0);
  });

  it("keeps a matter's LEDES codes, and exporting keeps the budget", async () => {
    await set(dana, 1000_00, null);
    const inv = await draft([fee(100_00)]);
    await finalize(inv);
    await run(dana, "select public.invoice_ledes_export($1, 'BELL-01', '7731')", [inv]);
    await set(dana, 2000_00, 1000_00);
    expect((await run(dana, "select ledes_client_code as code, fee_budget_cents::int as budget from public.matter_billing where matter_id = $1", [dispute])).rows).toEqual([{ code: "BELL-01", budget: 2000_00 }]);
  });
});

describe("telling the lead", () => {
  it("tells them once at 80% and once at 100%, whoever's work it was", async () => {
    await set(dana, 1000_00, null);
    await entry(priya, 150); // $750
    expect(await told()).toEqual([]);
    await entry(priya, 12); // $810: Priya sees no billing, and the lead is told all the same.
    expect(await told()).toEqual([[sam, "80", false]]);
    await entry(sam, 6); // $840
    expect(await told()).toHaveLength(1);
    await draft([fee(160_00)]); // $1,000
    expect(await told()).toEqual([[sam, "80", true], [sam, "100", false]]);
    await entry(priya, 600);
    expect(await told()).toHaveLength(2);
  });

  it("goes straight to 100% when one piece of work passes both", async () => {
    await set(dana, 100_00, null);
    await entry(priya, 60);
    expect(await told()).toEqual([[sam, "100", false]]);
  });

  it("isn't misled while a draft takes unbilled time on", async () => {
    await set(dana, 1000_00, null);
    const id = await entry(priya, 120); // $600, which would be $1,200 if it were counted on both sides
    const inv = await draft([{ kind: "time", minutes: 120, rate_cents: 300_00, time_entry_id: id }]);
    await finalize(inv);
    await run(dana, "select public.invoice_void($1, 'Sent by mistake')", [inv]);
    expect(await told()).toEqual([]);
  });

  it("tells them when a written-down draft is deleted and its time counts in full again", async () => {
    await set(dana, 600_00, null);
    const id = await entry(priya, 60); // $300
    const inv = await draft([{ kind: "time", minutes: 60, rate_cents: 300_00, time_entry_id: id }], { discount: { kind: "percent", value: 5000 } });
    await entry(priya, 36); // $180: with $150 on the draft, 55%
    expect(await told()).toEqual([]);
    await run(dana, "select public.invoice_delete_draft($1)", [inv]);
    expect(await used()).toBe(480_00);
    expect(await told()).toEqual([[sam, "80", false]]);
  });

  it("tells them when an expense becomes a fee and the total stays the same", async () => {
    await set(dana, 1000_00, null);
    const inv = await draft([{ kind: "expense", quantity: 1, rate_cents: 900_00 }]);
    expect(await told()).toEqual([]);
    await run(dana, "select public.invoice_save_draft($1, (select version from public.invoices where id = $1), $2::jsonb, $3::jsonb)", [inv, JSON.stringify({ terms: "net_30" }), JSON.stringify([{ ...fee(900_00), description: "Work" }])]);
    expect(await told()).toEqual([[sam, "80", false]]);
  });

  it("tells a lead whose role is billing, and stops showing it to one who no longer sees billing", async () => {
    await pg.query("update public.workspace_members set role = 'billing' where workspace_id = $1 and user_id = $2", [firmId, sam]);
    await set(dana, 300_00, null);
    await entry(priya, 60);
    expect(await told()).toEqual([[sam, "100", false]]);
    const seen = async () => (await run(sam, "select 1 from public.notifications where kind = 'budget'")).rows.length;
    expect(await seen()).toBe(1);
    await pg.query("update public.workspace_members set role = 'paralegal' where workspace_id = $1 and user_id = $2", [firmId, sam]);
    expect(await seen()).toBe(0);
    await pg.query("update public.workspace_members set role = 'attorney' where workspace_id = $1 and user_id = $2", [firmId, sam]);
  });

  it("starts over with a new budget, and doesn't tell whoever set it", async () => {
    await entry(priya, 180); // $900
    await set(sam, 1000_00, null);
    expect(await told()).toEqual([]);
    await set(dana, 1100_00, 1000_00);
    expect(await told()).toEqual([[sam, "80", false]]);
    await set(dana, 5000_00, 1100_00);
    expect(await told()).toEqual([[sam, "80", true]]);
  });

  it("tells the owners when its lead has turned such notices off", async () => {
    await pg.query("insert into public.notification_preferences (workspace_id, user_id, assignments) values ($1, $2, false)", [firmId, sam]);
    await set(bea, 100_00, null);
    await entry(priya, 60);
    expect(await told()).toEqual([[dana, "100", false]]);
    await pg.query("delete from public.notification_preferences where user_id = $1", [sam]);
  });

  it("tells nobody who can't open the matter or doesn't see its billing", async () => {
    const leads = async (matter: string, who: string) => {
      await pg.exec(`set session_replication_role = replica; update public.matters set lead_id = '${who}', fee_terms = 'hourly' where id = '${matter}'; set session_replication_role = origin`);
    };
    const was = (await pg.query<{ lead: string }>("select lead_id::text as lead from public.matters where id = $1", [lease])).rows[0]!.lead;
    // Vic leads the lease on paper, but its team is closed to them.
    await leads(lease, vic);
    await set(dana, 100_00, null, lease);
    await draft([fee(100_00)], {}, lease);
    expect((await told()).map(([who]) => who)).not.toContain(vic);
    await leads(lease, was);
    // Priya leads the dispute, and paralegals see no billing.
    await pg.query("delete from public.notifications where kind = 'budget'");
    await leads(dispute, priya);
    await set(dana, 100_00, null);
    await entry(priya, 60);
    expect((await told()).map(([who]) => who)).toEqual([sam]);
    await leads(dispute, sam);
  });

  it("says nothing of a deleted matter", async () => {
    await set(dana, 100_00, null);
    await pg.exec(`set session_replication_role = replica; update public.matters set deleted_at = now() where id = '${dispute}'; set session_replication_role = origin`);
    await pg.query("select private.tell_budget($1)", [dispute]);
    expect(await codeOf(set(dana, 50_00, 100_00))).toBe("23503");
    expect(await told()).toEqual([]);
    await pg.exec(`set session_replication_role = replica; update public.matters set deleted_at = null where id = '${dispute}'; set session_replication_role = origin`);
  });
});
