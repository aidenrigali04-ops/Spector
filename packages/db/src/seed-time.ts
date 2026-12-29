import type { SpectorDb } from "./types";

/*
 * Rates and unbilled work for the local firm (Marrow & Lisle), through the real functions: a default rate for each
 * timekeeper (the rates its invoices were billed at), Sam's higher rate on the Ridgeway acquisition, and time and
 * expenses from the last two weeks waiting to be billed, dated back from the day the seed runs. Invented work.
 */

const FIRM = "5eed0000-0000-4000-8000-00000000f177";
const DANA = "5eed0000-0000-4000-8000-00000000da7a";
const SAM = "5eed0000-0000-4000-8000-000000005a77";
const PRIYA = "5eed0000-0000-4000-8000-0000000097a1";
const CONTRACT_DISPUTE = "5eed0000-0000-4000-8000-00000000a771";
const LEASE_RENEWAL = "5eed0000-0000-4000-8000-00000000a772";
const RIDGEWAY_ACQUISITION = "5eed0000-0000-4000-8000-00000000a773";

interface SeedEntry {
  by: string;
  matter: string;
  daysAgo: number;
  minutes: number;
  narrative: string;
  billable?: "billable" | "no_charge" | "non_billable";
  /** UTBMS task and activity codes, as a firm that bills by LEDES file records them. */
  codes?: readonly [task: string, activity: string];
}
interface SeedExpense {
  by: string;
  matter: string;
  daysAgo: number;
  type: string;
  description: string;
  quantity: number;
  unitCents: number;
}

export const SEED_TIME = {
  rates: [
    { timekeeper: DANA, cents: 65000 },
    { timekeeper: SAM, cents: 47500 },
    { timekeeper: PRIYA, cents: 17500 },
    { timekeeper: SAM, cents: 52500, matter: RIDGEWAY_ACQUISITION },
  ],
  entries: [
    { by: SAM, matter: CONTRACT_DISPUTE, daysAgo: 9, minutes: 126, narrative: "Drafted opposition to the motion to compel", codes: ["L350", "A103"] },
    { by: SAM, matter: CONTRACT_DISPUTE, daysAgo: 8, minutes: 48, narrative: "Call with Morgan Hale on the shipping logs", codes: ["L110", "A106"] },
    { by: DANA, matter: CONTRACT_DISPUTE, daysAgo: 7, minutes: 36, narrative: "Reviewed and revised the opposition", codes: ["L350", "A104"] },
    { by: PRIYA, matter: CONTRACT_DISPUTE, daysAgo: 6, minutes: 90, narrative: "Indexed the produced shipping records", codes: ["L320", "A110"] },
    { by: SAM, matter: CONTRACT_DISPUTE, daysAgo: 3, minutes: 18, narrative: "Courtesy call to opposing counsel on scheduling", billable: "no_charge" },
    { by: SAM, matter: CONTRACT_DISPUTE, daysAgo: 2, minutes: 72, narrative: "Prepared the deposition outline for the warehouse manager" },
    { by: SAM, matter: CONTRACT_DISPUTE, daysAgo: 1, minutes: 30, narrative: "Internal training on the new e-discovery tool", billable: "non_billable" },
    { by: PRIYA, matter: LEASE_RENEWAL, daysAgo: 5, minutes: 54, narrative: "Compared the amendment against the 2021 lease" },
    { by: DANA, matter: LEASE_RENEWAL, daysAgo: 4, minutes: 42, narrative: "Marked up the landlord's amendment" },
    { by: SAM, matter: RIDGEWAY_ACQUISITION, daysAgo: 6, minutes: 150, narrative: "Reviewed the seller's disclosure schedules" },
    { by: SAM, matter: RIDGEWAY_ACQUISITION, daysAgo: 2, minutes: 60, narrative: "Call with the seller's counsel on indemnity caps" },
  ] satisfies SeedEntry[],
  /** The contract dispute's fee budget. */
  budgetCents: 27_500_00,
  expenses: [
    { by: SAM, matter: CONTRACT_DISPUTE, daysAgo: 8, type: "courier", description: "Courier: records to the court reporter", quantity: 1, unitCents: 4500 },
    { by: PRIYA, matter: CONTRACT_DISPUTE, daysAgo: 5, type: "filing_fee", description: "Motion filing fee", quantity: 1, unitCents: 6000 },
    { by: PRIYA, matter: LEASE_RENEWAL, daysAgo: 4, type: "copies", description: "Exhibit binders", quantity: 3, unitCents: 1250 },
  ] satisfies SeedExpense[],
};

const DAY_MS = 86_400_000;
const dayOf = (now: Date, daysAgo: number) => new Date(now.getTime() - daysAgo * DAY_MS).toISOString().slice(0, 10);

export async function seedLocalTime(db: SpectorDb, now: Date = new Date()): Promise<void> {
  const ready = await db.asServer(async (q) => {
    const have = await q.query(
      "select 1 from public.time_entries where workspace_id = $1 union all select 1 from public.billing_rates where workspace_id = $1 limit 1",
      [FIRM],
    );
    if (have.rows.length > 0) return false;
    const members = await q.query("select 1 from public.workspace_members where workspace_id = $1 and user_id = any($2::uuid[])", [FIRM, [DANA, SAM, PRIYA]]);
    const matters = await q.query("select 1 from public.matters where id = any($1::uuid[])", [[CONTRACT_DISPUTE, LEASE_RENEWAL, RIDGEWAY_ACQUISITION]]);
    return members.rows.length === 3 && matters.rows.length === 3;
  });
  if (!ready) return;

  // Rates from a year back, so every seeded entry and invoice falls inside them.
  const from = dayOf(now, 400);
  await db.asMember(DANA, async (q) => {
    for (const r of SEED_TIME.rates) {
      await q.query("select public.billing_set_rate($1, $2, null, $3, $4, $5)", [FIRM, r.timekeeper, "matter" in r ? r.matter : null, r.cents, from]);
    }
  });
  for (const e of SEED_TIME.entries) {
    await db.asMember(e.by, (q) =>
      q.query("select public.time_entry_save(null, null, $1::jsonb)", [
        JSON.stringify({ matter_id: e.matter, work_date: dayOf(now, e.daysAgo), minutes: e.minutes, narrative: e.narrative, billable: e.billable ?? "billable", task_code: e.codes?.[0], activity_code: e.codes?.[1] }),
      ]),
    );
  }
  for (const x of SEED_TIME.expenses) {
    await db.asMember(x.by, (q) =>
      q.query("select public.expense_save(null, null, $1::jsonb)", [
        JSON.stringify({ matter_id: x.matter, incurred_on: dayOf(now, x.daysAgo), expense_type: x.type, description: x.description, quantity: x.quantity, unit_cents: x.unitCents }),
      ]),
    );
  }
  // The dispute is a little past 80% of its fee budget, and Sam, who leads it, was told of that before today.
  await db.asServer((q) =>
    q.query("insert into public.matter_billing (matter_id, workspace_id, fee_budget_cents, fee_budget_told, updated_by) values ($1, $2, $3, 80, $4) on conflict (matter_id) do nothing", [
      CONTRACT_DISPUTE,
      FIRM,
      SEED_TIME.budgetCents,
      DANA,
    ]),
  );
}
