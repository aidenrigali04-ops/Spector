import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { AgreementReport } from "@spector/core/agreements";
import { memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Agreements' reports (Agreements, slice 8), as the chat's agreement_report reads them: of what the seeded firm
 * sent in a period, how much was viewed, signed, declined or let expire, how long signing took, what the signed
 * ones are worth, and the same by owner and by template. Against a local Postgres with the real migrations.
 *
 * The seed sent five: an engagement letter signed a day after it went out ($5,000, Dana), an hourly fee agreement
 * the client has viewed (Dana), a conflict waiver not yet opened (Sam), a flat fee agreement declined (Dana) and a
 * contingency fee agreement sent 44 days ago that expired after the client viewed it (Sam).
 */

let db: LocalDb;
let member: MemberRow | null = null;
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/member")>();
  return {
    ...actual,
    currentMember: async () => member,
    requireMember: async () => {
      if (!member) throw new Error("redirect:/sign-in");
      return member;
    },
  };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const { runAgreementAction } = await import("./run");

let dir: string;
let dana: MemberRow;
let priya: MemberRow;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-agreement-reports-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  dana = (await memberOf(db, SEED.people.dana, SEED.firmId))!;
  priya = (await memberOf(db, SEED.people.priya, SEED.firmId))!;
}, 180_000);

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

afterEach(() => {
  member = null;
});

const report = async (period?: string, as: MemberRow = dana) => {
  member = as;
  const r = await runAgreementAction("agreement_report", period === undefined ? {} : { period });
  expect(r.ok).toBe(true);
  return (r as { data: AgreementReport }).data;
};

describe("Agreements' reports", () => {
  it("counts what was sent and what became of it, with the time to sign and what the signed ones are worth", async () => {
    const all = await report("all");
    expect(all.since).toBeNull();
    expect(all.firm).toMatchObject({ sent: 5, viewed: 4, completed: 1, declined: 1, expired: 1, voided: 0, open: 2 });
    // Sent 11 days ago, the last signature 26 hours later.
    expect(all.firm.medianSeconds).toBe(26 * 3600);
    expect(all.firm.value).toEqual([{ currency: "USD", cents: 500000 }]);
  });

  it("goes back as far as the period: the default is 90 days, and 30 leaves out the one sent 44 days ago", async () => {
    const ninety = await report();
    expect(ninety.period).toBe("90d");
    expect(ninety.firm.sent).toBe(5);
    const thirty = await report("30d");
    expect(thirty.firm).toMatchObject({ sent: 4, viewed: 3, expired: 0, completed: 1 });
    expect(Date.now() - new Date(thirty.since!).getTime()).toBeGreaterThanOrEqual(30 * 86400_000 - 60_000);
  });

  it("starts this year on January 1 in the firm's time", async () => {
    const year = await report("year");
    const tz = await db.asMember(SEED.people.dana, async (q) =>
      (await q.query<{ timezone: string }>("select timezone from public.workspaces where id = $1", [SEED.firmId])).rows[0]!.timezone,
    );
    const at = new Date(year.since!);
    const local = new Intl.DateTimeFormat("en-US", { timeZone: tz, month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", hourCycle: "h23" }).format(at);
    expect(local).toBe("1/1, 00:00");
  });

  it("breaks it down by owner and by template", async () => {
    const all = await report("all");
    expect(all.byOwner.map((o) => [o.name, o.sent, o.completed, o.open])).toEqual([
      ["Dana Okafor", 3, 1, 1],
      ["Sam Reyes", 2, 0, 1],
    ]);
    expect(all.byOwner[0]!.value).toEqual([{ currency: "USD", cents: 500000 }]);
    expect(all.byOwner[1]!.value).toEqual([]);
    expect(all.byTemplate.map((t) => [t.name, t.sent, t.completed])).toEqual([
      ["Conflict waiver", 1, 0],
      ["Contingency fee agreement", 1, 0],
      ["Engagement letter", 1, 1],
      ["Flat fee agreement", 1, 0],
      ["Hourly fee agreement", 1, 0],
    ]);
  });

  it("leaves out what's behind a wall from the member", async () => {
    // Dana sends a conflict waiver on the Ridgeway acquisition, a matter Priya is walled off from.
    member = dana;
    const made = (await runAgreementAction("create_agreement", {
      template_id: "a9ee0000-0000-4000-8000-000000000006",
      client_id: SEED.clients.ridgeway,
      matter_id: SEED.matters.ridgewayAcquisition,
    })) as { ok: true; data: { agreement_id: string } };
    const id = made.data.agreement_id;
    const draft = (await runAgreementAction("get_agreement", { agreement_id: id })) as { data: { missing: string[] } };
    expect(await runAgreementAction("set_agreement_variables", { agreement_id: id, values: Object.fromEntries(draft.data.missing.map((k) => [k, "Filled in"])) })).toMatchObject({ ok: true });
    expect(await runAgreementAction("send_agreement", { agreement_id: id })).toMatchObject({ ok: true });

    const hers = await report("all", priya);
    const his = await report("all");
    // Nor does she see the flat fee agreement filed under Ridgeway itself: a client whose only matter is walled.
    expect(his.firm.sent).toBe(6);
    expect(hers.firm.sent).toBe(4);
    expect(hers.byTemplate.map((t) => t.name)).not.toContain("Flat fee agreement");
    const waivers = (r: AgreementReport) => r.byTemplate.find((t) => t.name === "Conflict waiver")?.sent;
    expect(waivers(his)).toBe(2);
    expect(waivers(hers)).toBe(1);
  });

  it("refuses a period it doesn't know", async () => {
    member = dana;
    expect(await runAgreementAction("agreement_report", { period: "week" })).toMatchObject({ ok: false, error: "invalid" });
  });
  // Last: it adds agreements the tests above don't count.
  it("puts agreements without a template on one line, last, and keeps each currency's value apart", async () => {
    const before = await report("all");
    // Two signed without a template (started blank, or from a template since deleted): one in euros, one in dollars.
    await db.asServer(async (q) => {
      for (const [id, currency, cents] of [
        ["5eed0000-0000-4000-8000-0000000e0001", "EUR", 120000],
        ["5eed0000-0000-4000-8000-0000000e0002", "USD", 30000],
      ] as const) {
        await q.query(
          `insert into public.agreements (id, workspace_id, client_id, title, status, content, body_text, variables, value_cents,
             currency, owner_id, created_by, updated_by, created_at, sent_at, sent_by, completed_at)
           values ($1, $2, $3, 'Side letter', 'completed', '{"type":"doc","content":[]}'::jsonb, '', '{}'::jsonb, $4, $5,
             $6, $6, $6, now() - interval '3 days', now() - interval '2 days', $6, now() - interval '1 day')`,
          [id, SEED.firmId, SEED.clients.bellhaven, cents, currency, SEED.people.dana],
        );
      }
    });
    const all = await report("all");
    expect(all.firm.sent).toBe(before.firm.sent + 2);
    expect(all.firm.completed).toBe(before.firm.completed + 2);
    const usd = (r: AgreementReport) => r.firm.value.find((v) => v.currency === "USD")?.cents ?? 0;
    expect(all.firm.value).toEqual([
      { currency: "EUR", cents: 120000 },
      { currency: "USD", cents: usd(before) + 30000 },
    ]);
    const none = all.byTemplate.at(-1)!;
    expect(none).toMatchObject({ id: null, name: "No template", sent: 2, completed: 2, medianSeconds: 86400 });
    expect(none.value).toEqual([
      { currency: "EUR", cents: 120000 },
      { currency: "USD", cents: 30000 },
    ]);
    expect(all.byTemplate.filter((t) => t.id === null)).toHaveLength(1);
    const danas = all.byOwner.find((o) => o.name === "Dana Okafor")!;
    expect(danas.value.map((v) => v.currency)).toEqual(["EUR", "USD"]);
  });
});
