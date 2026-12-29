import { createHash } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { SEED, type SpectorDb } from "../src";
import { createTestDb, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * Acceptance (M5, Slice 7): a paralegal sees their own time and expenses and nothing else of billing, through any table,
 * view or function. The lists are read from the database, so a table or a function added later fails here until it
 * has an answer. Priya is a paralegal on the lease and records work on the contract dispute; Dana owns the firm.
 */
const { dana, priya } = SEED.people;
const firmId = SEED.firmId;
const { contractDispute: dispute, leaseRenewal: lease } = SEED.matters;

let pg: TestPg;
let db: SpectorDb;
/** What Dana has that a function could be asked about, by the name its argument has. */
let ids: Record<string, string>;

const run = <T>(who: string, sql: string, params: unknown[] = []) => db.asMember(who, (q) => q.query<T>(sql, params));
const one = async <T>(who: string, sql: string, params: unknown[] = []) => (await run<T>(who, sql, params)).rows[0]!;
const server = async <T>(sql: string, params: unknown[] = []) => (await db.asServer((q) => q.query<T>(sql, params))).rows[0]!;
let keys = 0;
const key = () => `00000000-0000-4000-8000-${String(77_000 + ++keys).padStart(12, "0")}`;
const tokenFor = (id: string) => `tok-${id}-${"p".repeat(20)}`;

/** An open invoice on the dispute, with its payment link. */
async function open(cents: number): Promise<string> {
  const d = await one<{ id: string; version: number }>(dana, "select id::text, version from public.invoice_create_draft($1)", [dispute]);
  const saved = await one<{ version: number }>(dana, "select version from public.invoice_save_draft($1, $2, $3::jsonb, $4::jsonb)", [
    d.id,
    d.version,
    JSON.stringify({ terms: "net_30", recipients: [{ kind: "to", name: "Pat Client", email: "pat@client.example" }] }),
    JSON.stringify([{ kind: "flat_fee", quantity: 1, rate_cents: cents, description: "Agreed fee" }]),
  ]);
  await run(dana, "select public.invoice_finalize($1, $2, $3)", [d.id, key(), saved.version]);
  await run(dana, "select public.invoice_pay_link_register($1, $2)", [d.id, createHash("sha256").update(tokenFor(d.id)).digest()]);
  return d.id;
}

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);

  // Paid by card, then disputed.
  const disputed = await open(100_000);
  const card = await server<{ id: string; provider_id: string }>("select id::text, provider_id from public.payment_start($1, 'card', $2)", [tokenFor(disputed), key()]);
  await server("select public.payment_apply_event('evt_paralegal_1', 'payment_intent.succeeded', $1, '{\"last4\": \"0259\"}'::jsonb)", [card.provider_id]);
  await server("select public.dispute_apply_event('evt_paralegal_2', 'charge.dispute.created', 'dp_paralegal', $1::jsonb)", [JSON.stringify({ payment_intent: card.provider_id, reason: "fraudulent" })]);
  await pg.query(
    `insert into public.payment_dispute_files (workspace_id, dispute_id, position, path, name, content_type, size_bytes)
     select workspace_id, id, 1, workspace_id || '/' || id || '/letter.pdf', 'letter.pdf', 'application/pdf', 1000 from public.payment_disputes where workspace_id = $1`,
    [firmId],
  );
  // Paid by check, then credited: some of it refunded, some kept as the client's credit, which the next invoice uses.
  const credited = await open(100_000);
  const check = await one<{ id: string }>(dana, "select id::text from public.payment_record($1, $2, $3::jsonb)", [credited, key(), JSON.stringify({ method: "check", amount_cents: 100_000 })]);
  const note = await one<{ id: string }>(dana, "select id::text from public.credit_note_issue($1, $2, $3::jsonb)", [
    credited,
    key(),
    JSON.stringify({
      reason: "billing_error",
      lines: [{ description: "Too much", amount_cents: 30_000 }],
      refunds: [{ payment_id: check.id, amount_cents: 10_000 }],
      keeps: [{ payment_id: check.id, amount_cents: 20_000 }],
    }),
  ]);
  await open(5_000);
  const owed = await open(80_000);
  await run(dana, "select public.invoice_send($1, null)", [owed]);
  await run(dana, "select public.tax_rate_save($1, null, 'State', 'New York', 88750, false)", [firmId]);
  const today = (await pg.query<{ day: string }>("select private.billing_today($1)::text as day", [firmId])).rows[0]!.day;
  const billingRun = await one<{ id: string }>(dana, "select public.billing_run_create($1, $2, $4, $3::uuid[])::text as id", [firmId, key(), [lease], today]);
  // Logged after the run, so the run has work left.
  await run(dana, "select public.time_entry_save(null, null, $1::jsonb)", [JSON.stringify({ matter_id: lease, work_date: today, minutes: 30, narrative: "Read the landlord's reply", rate_cents: 650_00 })]);
  await run(dana, "select public.timer_start($1, 'Call with the client')", [dispute]);
  const agreement = (await pg.query<{ id: string }>("select id::text from public.agreements where workspace_id = $1 and matter_id is not null limit 1", [firmId])).rows[0]!.id;
  await pg.query("insert into public.agreement_retainers (agreement_id, workspace_id, amount_cents, due_in_days, set_by) values ($1, $2, 250000, 14, $3)", [agreement, firmId, dana]);

  const billed = (await pg.query<{ id: string }>("select id::text from public.invoices where billing_run_id = $1", [billingRun.id])).rows[0]!.id;
  const first = async (sql: string) => (await pg.query<{ id: string }>(sql, [firmId])).rows[0]!.id;
  ids = {
    p_workspace: firmId,
    p_matter: dispute,
    p_invoice: owed,
    a_draft: billed,
    p_payment: check.id,
    p_credit_note: note.id,
    p_agreement: agreement,
    p_run: billingRun.id,
    p_client: await first("select client_id::text as id from public.matters where workspace_id = $1 and name ilike '%contract dispute%'"),
    p_dispute: await first("select id::text from public.payment_disputes where workspace_id = $1"),
    p_refund: await first("select id::text from public.refunds where workspace_id = $1"),
    p_rate: await first(`select id::text from public.billing_rates where workspace_id = $1 and timekeeper_id = '${dana}'`),
    a_line: await first(`select id::text from public.invoice_lines where workspace_id = $1 and invoice_id = '${billed}'`),
    an_item: await first("select id::text from public.billing_items where workspace_id = $1"),
    a_tax_rate: await first("select id::text from public.tax_rates where workspace_id = $1"),
    an_email: await first("select o.id::text from public.email_outbox o join public.invoices i on i.id = o.invoice_id where i.workspace_id = $1"),
    p_credit: await first("select id::text from public.client_credits where workspace_id = $1"),
    p_retainer: await first("select id::text from public.retainer_requests where workspace_id = $1"),
    p_entry: await first(`select id::text from public.time_entries where workspace_id = $1 and timekeeper_id = '${dana}'`),
    p_expense: await first(`select id::text from public.expenses where workspace_id = $1 and spent_by <> '${priya}'`),
    p_timekeeper: dana,
  };
}, 120_000);

// ───────────────────────────── tables and views ─────────────────────────────

/** Read through billing's own checks, or named after a part of it. */
const BILLING_TABLE = /can_see_billing|can_see_invoice|invoice|payment|retainer|credit|refund|expense|time_entr|timer|billing|tax_rate|work_items/;
/** The rows that are a paralegal's own. */
const HERS: Record<string, string> = {
  time_entries: "timekeeper_id",
  expenses: "spent_by",
  work_items: "person_id",
  timers: "user_id",
  billing_rates: "timekeeper_id",
};
/** Read by the whole firm, or cleared of billing somewhere else. */
const NOT_BILLING: Record<string, string> = {
  expense_types: "what an expense can be, for whoever records one: names, no prices",
  audit_events: "the log leaves out what its reader can't see: matter-budgets.test.ts",
  notifications: "each person's own",
  matter_closing_answers: "a closing matter's list, without its billing and its held money: closing.test.ts",
  workflow_receipts: "a proposal's, for whoever reads the proposal",
};

describe("every table and view", () => {
  it("has rows for the owner, and only a paralegal's own for a paralegal", async () => {
    const all = (
      await pg.query<{ name: string; reads: string }>(
        `select c.relname as name, coalesce(string_agg(p.qual, ' ') filter (where p.cmd in ('SELECT', 'ALL')), '') as reads
         from pg_class c left join pg_policies p on p.schemaname = 'public' and p.tablename = c.relname
         where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'm') group by 1 order by 1`,
      )
    ).rows.filter((t) => BILLING_TABLE.test(`${t.name} ${t.reads}`) && !(t.name in NOT_BILLING));
    expect(all.length).toBeGreaterThan(25);
    const count = async (who: string, table: string, where = "true", params: unknown[] = []) => {
      try {
        return (await one<{ n: number }>(who, `select count(*)::int as n from public.${table} where ${where}`, params)).n;
      } catch (err) {
        return (err as { code?: string }).code;
      }
    };
    const wrong: string[] = [];
    for (const { name } of all) {
      const owner = await count(dana, name);
      // Nobody signed in reads these: the numbers' counter, the links' hashes, the processor's own events.
      if (owner === "42501") {
        if ((await count(priya, name)) !== "42501") wrong.push(`${name}: a paralegal reads what the owner can't`);
        continue;
      }
      if (!owner) wrong.push(`${name}: the owner has no rows here, so nothing is proved. Make one above`);
      const own = HERS[name];
      const others = own ? await count(priya, name, `${own} is distinct from $1`, [priya]) : await count(priya, name, "workspace_id = $1", [firmId]).then(async (n) => (n === "42703" ? await count(priya, name) : n));
      if (others !== 0) wrong.push(`${name}: a paralegal reads ${others} that aren't theirs`);
    }
    expect(wrong).toEqual([]);
    expect(await count(priya, "time_entries")).toBeGreaterThan(0);
    expect(await count(priya, "expenses")).toBeGreaterThan(0);
  });
});

// ───────────────────────────── functions ─────────────────────────────

/** Asks about billing, or reads a table of it. */
const BILLING_SOURCE =
  "(can_see_billing|can_see_invoice|can_approve|public\\.(invoice|payment|refund|credit_note|client_credit|billing_|retainer|tax_rate|work_items|time_entr|expense|timers|matter_billing|agreement_retainers))";
/** What a paralegal may do with these is their own time and expenses, or isn't billing's to say. */
const ALLOWED: Record<string, string> = {
  timer_start: "their own timer",
  timer_note: "their own timer",
  timer_pause: "their own timer",
  timer_resume: "their own timer",
  timer_stop: "their own timer",
  timer_discard: "their own timer",
  record_export: "says that they exported their own time or expenses: billing-exports.test.ts",
  close_matter: "closing a matter, asked of whoever may: closing.test.ts",
  agreement_approval_state: "approving an agreement, not an invoice",
  agreement_approvers: "approving an agreement, not an invoice",
  decide_agreement_approval: "approving an agreement, not an invoice",
  request_agreement_approval: "approving an agreement, not an invoice",
  decide_release: "releasing a client update, not an invoice",
  hand_off_release: "releasing a client update, not an invoice",
  release_approvers: "releasing a client update, not an invoice",
  release_state: "releasing a client update, not an invoice",
  request_release_approval: "releasing a client update, not an invoice",
};
/** What an argument is when its name alone doesn't say. */
const ARGUMENT: Record<string, string> = {
  "billing_item_remove.p_id": "an_item",
  "billing_item_save.p_id": "an_item",
  "tax_rate_remove.p_id": "a_tax_rate",
  "tax_rate_save.p_id": "a_tax_rate",
  "email_outbox_finish.p_id": "an_email",
  "invoice_line_move.p_line": "a_line",
  "invoice_line_split.p_line": "a_line",
  "invoice_line_move.p_invoice": "a_draft",
  "invoice_line_split.p_invoice": "a_draft",
  "invoice_save_draft.p_invoice": "a_draft",
  "invoice_delete_draft.p_invoice": "a_draft",
  "invoice_approve.p_invoice": "a_draft",
  "invoice_return.p_invoice": "a_draft",
  "invoice_reprice.p_invoice": "a_draft",
  "invoice_request_approval.p_invoice": "a_draft",
  "invoice_finalize.p_invoice": "a_draft",
};

/** What a function takes when it reads its fields before it asks who is calling. */
const FIELDS: Record<string, string> = {
  credit_note_issue: JSON.stringify({ reason: "billing_error", lines: [{ description: "Too much", amount_cents: 100 }] }),
};

interface Fn {
  name: string;
  args: { name: string; type: string }[];
}

describe("every function", () => {
  it("refuses a paralegal, or answers with nothing", async () => {
    const fns = (
      await pg.query<Fn>(
        `select p.proname as name,
                coalesce((select jsonb_agg(jsonb_build_object('name', p.proargnames[i], 'type', format_type(p.proargtypes[i - 1], null)) order by i)
                          from generate_series(1, p.pronargs) i), '[]'::jsonb) as args
         from pg_proc p
         where p.pronamespace = 'public'::regnamespace and p.prorettype <> 'trigger'::regtype
           and has_function_privilege('authenticated', p.oid, 'execute') and p.prosrc ~ $1
         order by 1`,
        [BILLING_SOURCE],
      )
    ).rows;
    expect(fns.length).toBeGreaterThan(50);
    const wrong: string[] = [];
    for (const { name, args } of fns) {
      if (name in ALLOWED) continue;
      const params: unknown[] = [];
      for (const a of args) {
        const known = ARGUMENT[`${name}.${a.name}`] ?? a.name;
        if (a.type === "uuid" && known === "p_key") params.push(key());
        else if (a.type === "uuid" && ids[known]) params.push(ids[known]);
        else if (a.type === "uuid[]") params.push([dispute]);
        else if (a.type === "jsonb") params.push(FIELDS[name] ?? "{}");
        else if (a.type === "bytea") params.push(Buffer.alloc(32));
        else if (a.type === "boolean") params.push(false);
        else if (/^(integer|bigint|integer\[\])$/.test(a.type)) params.push(a.type.endsWith("[]") ? [1] : 1);
        else if (a.type === "date") params.push(new Date().toISOString().slice(0, 10));
        else if (a.type === "text") params.push("x");
        else if (a.type === "payment_method") params.push("card");
        else wrong.push(`${name}: what is ${a.name} (${a.type})? Say in ARGUMENT`);
      }
      if (params.length !== args.length) continue;
      try {
        const { rows } = await run<{ r: unknown }>(priya, `select to_jsonb(r) as r from public.${name}(${params.map((_, i) => `$${i + 1}`).join(", ")}) r`, params);
        const told = rows.map((x) => JSON.stringify(x.r)).filter((x) => x !== "null" && x !== "[]" && x !== '""');
        if (told.length) wrong.push(`${name}(${args.map((a) => a.name).join(", ")}): answered ${told.join(" ").slice(0, 160)}`);
        else {
          // "Nothing" proves something only where the owner is told something.
          const owner = (await run<{ r: unknown }>(dana, `select to_jsonb(r) as r from public.${name}(${params.map((_, i) => `$${i + 1}`).join(", ")}) r`, params)).rows;
          if (!owner.some((x) => x.r !== null && JSON.stringify(x.r) !== "[]")) wrong.push(`${name}: the owner is told nothing either, so nothing is proved`);
        }
      } catch (err) {
        const { code, message } = err as { code?: string; message?: string };
        if (!["23503", "42501", "SP403"].includes(code ?? "")) wrong.push(`${name}: ${code} ${message}`);
      }
    }
    expect(wrong).toEqual([]);
  });
});
