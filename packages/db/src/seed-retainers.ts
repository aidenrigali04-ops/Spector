import { SEED } from "./seed-ids";
import type { SpectorDb } from "./types";

/*
 * Retainer requests for the local firm (Marrow & Lisle), through the real functions: the lease's, paid by check months
 * ago (the retainer its invoice was partly paid from, seed-invoices.ts), and the contract dispute's, asked for this week
 * and still waiting. Invented names and amounts.
 */

const FIRM = SEED.firmId;
const { dana: DANA, sam: SAM } = SEED.people;
const DAY_MS = 86_400_000;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export const SEED_RETAINERS = [
  {
    matter: SEED.matters.leaseRenewal,
    by: DANA,
    daysAgo: 88,
    amountCents: 500_000,
    note: null,
    to: { name: "Jordan Pike", email: "jordan.pike@example.com" },
    paid: { daysAfter: 5, method: "check", reference: "Check 4391" },
  },
  {
    matter: SEED.matters.contractDispute,
    by: SAM,
    daysAgo: 3,
    amountCents: 750_000,
    note: "To cover the work through the settlement conference.",
    to: { name: "Marcus Hale", email: "marcus.hale@example.com" },
    paid: null,
  },
] as const;

/** Adds the requests, once: skipped when the firm has any, or has lost one of the people or matters they are about. */
export async function seedLocalRetainers(db: SpectorDb, now: Date = new Date()): Promise<void> {
  const clock = await db.asServer(async (q) => {
    const have = await q.query("select 1 from public.retainer_requests where workspace_id = $1 limit 1", [FIRM]);
    const members = await q.query("select 1 from public.workspace_members where workspace_id = $1 and user_id = any($2::uuid[]) and role in ('owner', 'admin', 'attorney')", [FIRM, [DANA, SAM]]);
    const matters = await q.query("select 1 from public.matters where id = any($1::uuid[]) and deleted_at is null and status <> 'closed'", [SEED_RETAINERS.map((r) => r.matter)]);
    if (have.rows.length > 0 || members.rows.length !== 2 || matters.rows.length !== SEED_RETAINERS.length) return null;
    return (await q.query<{ s: string }>("select clock_offset_seconds::text as s from public.billing_settings where workspace_id = $1", [FIRM])).rows[0]?.s ?? null;
  });
  if (clock === null) return;
  const setClock = (at: number) =>
    db.asServer((q) => q.query("update public.billing_settings set clock_offset_seconds = extract(epoch from ($2::timestamptz - now()))::bigint where workspace_id = $1", [FIRM, new Date(at).toISOString()]));

  try {
    let n = 0;
    for (const r of SEED_RETAINERS) {
      n += 1;
      // Mid-afternoon in New York, so the firm's day is the same day in UTC.
      const at = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 19, 0, 0) - r.daysAgo * DAY_MS;
      await setClock(at);
      const key = (kind: number) => `5eed1b0${kind}-0000-4000-8000-${String(n).padStart(12, "0")}`;
      const fields = { amount_cents: r.amountCents, due_on: isoDay(at + 14 * DAY_MS), note: r.note, recipients: [r.to], email: false };
      const made = await db.asMember(r.by, (q) => q.query<{ id: string }>("select (public.retainer_ask($1, $2, $3::jsonb)).id::text as id", [r.matter, key(0), JSON.stringify(fields)]));
      if (!r.paid) continue;
      await setClock(at + r.paid.daysAfter * DAY_MS);
      await db.asMember(r.by, (q) =>
        q.query("select public.retainer_payment_record($1, $2, $3::jsonb)", [made.rows[0]!.id, key(1), JSON.stringify({ method: r.paid.method, amount_cents: r.amountCents, reference: r.paid.reference })]),
      );
    }
  } finally {
    // Whatever day this computer's billing clock was on.
    await db.asServer((q) => q.query("update public.billing_settings set clock_offset_seconds = $2::bigint where workspace_id = $1", [FIRM, clock]));
  }
}
