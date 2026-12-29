import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * What the pre-bill check reads (M5, Slice 6), as the person asking. Against a local Postgres with the real migrations
 * and the demo firm: Dana owns it, Sam leads the dispute and can't open Bellhaven's lease, and Priya is a paralegal.
 * The rules themselves are tested in core/billing/prebill.test.ts.
 */
let db: LocalDb;
let member: MemberRow | null = null;
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/member")>()),
  currentMember: async () => member,
  requireMember: async () => {
    if (!member) throw new Error("redirect:/sign-in");
    return member;
  },
}));
const { checkDraft } = await import("@/app/(paper)/(app)/invoices/actions");
const { issueCreditNote } = await import("@/app/(paper)/(app)/invoices/correction-actions");

const firmId = SEED.firmId;
const { dana, sam } = SEED.people;
const { contractDispute, leaseRenewal } = SEED.matters;
let dir: string;
let people: Record<"dana" | "sam" | "priya", MemberRow>;
const as = (who: keyof typeof people) => {
  member = people[who];
};

const server = async <T>(sql: string, params: unknown[] = []) => (await db.asServer((q) => q.query<T>(sql, params))).rows;
const asDana = async <T>(sql: string, params: unknown[] = []) => (await db.asMember(dana, (q) => q.query<T>(sql, params))).rows;

type Line = Record<string, unknown>;
/** A day nothing in the demo firm uses, so only this test's work is on it. */
const DAY = "2026-11-17";
/** At Dana's rate on that day, so a test's line has only the fault it's about. */
let rate = 0;
let pieces = 0;
const work = (over: Line = {}): Line => ({ kind: "time", entry_date: DAY, timekeeper_id: dana, description: `Prepared outline ${++pieces}`, minutes: 60, rate_cents: rate, ...over });

async function draft(lines: Line[], matter: string = leaseRenewal): Promise<string> {
  const d = (await asDana<{ id: string; version: number }>("select id::text as id, version from public.invoice_create_draft($1)", [matter]))[0]!;
  await save(d.id, lines);
  return d.id;
}
const save = (id: string, lines: Line[]) =>
  asDana("select public.invoice_save_draft($1, (select version from public.invoices where id = $1), $2::jsonb, $3::jsonb)", [id, JSON.stringify({ terms: "net_30", recipients: [] }), JSON.stringify(lines)]);
const finalize = async (id: string) => {
  await asDana("select public.invoice_finalize($1, $2, (select version from public.invoices where id = $1))", [id, crypto.randomUUID()]);
  return (await asDana<{ number: string }>("select number from public.invoices where id = $1", [id]))[0]!.number;
};
const findings = async (id: string) => {
  const read = await checkDraft(id);
  if (!read.ok) throw new Error(read.message);
  return read.findings;
};
/** What it says about the draft's lines, leaving out whether an agreement is on file. */
const said = async (id: string) => (await findings(id)).filter((f) => f.kind !== "agreement").map((f) => f.text);

async function agreement(fees: unknown[] | null, { matter = leaseRenewal as string | null, status = "completed", title = "Engagement letter" } = {}): Promise<string> {
  // As agreement_send keeps it: the text beside its variables.
  const content = { content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Our fees are below." }] }, ...(fees ? [{ type: "agreementFeeTable", attrs: { rows: fees } }] : [])] }, variables: {} };
  const [made] = await server<{ id: string }>(
    `insert into public.agreements (workspace_id, client_id, matter_id, title, status, sent_at, sent_by, completed_at, sent_content, owner_id, created_by)
     values ($1, (select client_id from public.matters where id = $2), $3, $4, $5, now(), $6, case when $5 = 'completed' then now() end, $7::jsonb, $6, $6) returning id::text as id`,
    [firmId, leaseRenewal, matter, title, status, dana, JSON.stringify(content)],
  );
  return made!.id;
}
const hourly = (cents: number) => ({ service: "Attorney time", detail: null, charge: "hourly", cents, quantity: 1 });

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-prebill-"));
  vi.stubEnv("SPECTOR_DATA_DIR", dir);
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  const of = async (id: string) => (await memberOf(db, id, firmId))!;
  people = { dana: await of(dana), sam: await of(sam), priya: await of(SEED.people.priya) };
  rate = Number((await asDana<{ r: string }>("select private.rate_for($1, $2, $3, $4::date) as r", [firmId, dana, leaseRenewal, DAY]))[0]!.r);
}, 180_000);
afterAll(async () => {
  await db?.close();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => as("dana"));

describe("the pre-bill check on a draft", () => {
  it("finds work that is on another invoice, until that one is credited or void", async () => {
    const first = await draft([work({ description: "Drafted the option notice" })]);
    const second = await draft([work(), work({ description: "drafted the option notice." })]);
    expect(await said(second)).toEqual(["Line 2 looks billed already: the same entry is on another draft."]);
    const number = await finalize(first);
    expect((await findings(second)).find((f) => f.kind === "billed")).toEqual({
      kind: "billed",
      lines: [2],
      text: `Line 2 looks billed already: the same entry is on ${number}.`,
      opens: { type: "invoice", id: first, label: `Open ${number}` },
    });

    const [line] = await asDana<{ id: string }>("select id::text as id from public.invoice_lines where invoice_id = $1", [first]);
    const credit = (cents: number) => issueCreditNote(first, crypto.randomUUID(), { reason: "duplicate", note: "", lines: [{ invoiceLineId: line!.id, description: "Drafted the option notice", amountCents: cents }] });
    expect(await credit(rate - 100)).toMatchObject({ ok: true });
    expect(await said(second)).toHaveLength(1);
    expect(await credit(100)).toMatchObject({ ok: true });
    expect(await said(second)).toEqual([]);

    // The draft that revises an invoice bills the same work, and the one it replaces is void.
    const third = await draft([work({ description: "Drafted the renewal notice" })]);
    await finalize(third);
    const [revision] = await asDana<{ id: string }>("select id::text as id from public.invoice_revise($1, 'A line was wrong')", [third]);
    expect(await said(revision!.id)).toEqual([]);
  });

  it("compares each line with the rate on file for the day it was worked", async () => {
    const id = await draft([work(), work({ description: "Call with the landlord", rate_cents: rate + 5_000 })]);
    expect(await said(id)).toEqual([expect.stringMatching(/^Line 2 bills Dana Okafor at \$[\d,.]+ an hour\. The rate on file for Nov 17, 2026 is \$[\d,.]+\.$/)]);
  });

  it("reads the matter's calendar, on the day where the event is", async () => {
    const [event] = await asDana<{ id: string }>(
      `insert into public.events (workspace_id, kind, title, matter_id, client_id, starts_at, ends_at, time_zone)
       select $1, 'hearing', 'Motion to compel', m.id, m.client_id, '2026-11-18T03:30Z', '2026-11-18T04:30Z', 'America/New_York' from public.matters m where m.id = $2 returning id::text as id`,
      [firmId, leaseRenewal],
    );
    // Half past ten at night in New York is still the 17th there.
    const id = await draft([work({ description: "Attended the hearing" }), work({ description: "Attended the hearing", entry_date: "2026-11-18" })]);
    expect(await said(id)).toEqual([]);
    await asDana("update public.events set deleted_at = now(), deleted_by = $2 where id = $1", [event!.id, dana]);
    expect(await said(id)).toEqual(["Line 1 bills a hearing on Nov 17, 2026. The one on the calendar that day, “Motion to compel”, was deleted."]);
  });

  it("finds time logged from a meeting that was canceled", async () => {
    const [meeting] = await asDana<{ id: string }>(
      `insert into public.meeting_sessions (workspace_id, title, matter_id, client_id, starts_at, ends_at, time_zone)
       select $1, 'Lease call', m.id, m.client_id, '2026-11-17T15:00Z', '2026-11-17T16:00Z', 'America/New_York' from public.matters m where m.id = $2 returning id::text as id`,
      [firmId, leaseRenewal],
    );
    const [entry] = await asDana<{ id: string }>("select id::text as id from public.time_entry_save(null, null, $1::jsonb)", [
      JSON.stringify({ matter_id: leaseRenewal, work_date: DAY, minutes: 60, narrative: "Lease call", meeting_id: meeting!.id }),
    ]);
    const id = await draft([work({ description: "Lease call", time_entry_id: entry!.id })]);
    expect(await said(id)).toEqual([]);
    await server("update public.meeting_sessions set state = 'canceled' where id = $1", [meeting!.id]);
    expect(await said(id)).toEqual(["Line 1 was logged from a meeting that was canceled."]);
  });

  it("reads the fee table of what was signed, the matter's before the client's, and says when there is nothing to compare", async () => {
    // The demo firm has one out for signature on this matter already.
    await server("update public.agreements set deleted_at = now(), deleted_by = $2 where client_id = (select client_id from public.matters where id = $1) and deleted_at is null", [leaseRenewal, dana]);
    const id = await draft([work()]);
    const notes = async () => (await findings(id)).map((f) => [f.kind, f.text]);
    expect(await notes()).toEqual([["agreement", "No signed agreement is on file for this matter, so there are no agreed fees to compare with."]]);

    const out = await agreement([hourly(rate)], { status: "sent" });
    expect((await findings(id))[0]).toMatchObject({ kind: "agreement", text: "“Engagement letter” isn't signed by everyone yet, so there are no agreed fees to compare with.", opens: { type: "agreement", id: out } });

    const client = await agreement([hourly(rate - 1_000)], { matter: null, title: "Master terms" });
    expect(await findings(id)).toEqual([expect.objectContaining({ kind: "fees", lines: [1], opens: { type: "agreement", id: client, label: "Open “Master terms”" } })]);

    const signed = await agreement([hourly(rate)]);
    expect(await findings(id)).toEqual([]);
    await server("update public.agreements set deleted_at = now(), deleted_by = $2 where id = any ($1::uuid[])", [[out, client, signed], dana]);
    await agreement(null);
    expect(await notes()).toEqual([["agreement", "“Engagement letter” has no fee table, so its terms weren't compared. Read it before you finalize."]]);
  });

  it("says nothing of a matter the reader can't open, to a paralegal, or about an invoice that has gone out", async () => {
    const gone = { ok: false, message: "This invoice was deleted, or you no longer have access to it." };
    const id = await draft([work({ description: "Confidential lease advice" })]);
    as("sam");
    expect(await checkDraft(id)).toEqual(gone);
    as("priya");
    expect(await checkDraft(id)).toEqual(gone);
    as("dana");
    expect(await checkDraft("not-an-id")).toEqual(gone);
    await finalize(id);
    expect(await checkDraft(id)).toEqual(gone);

    // The same words on the lease don't show on the dispute's draft, to anyone.
    const other = await draft([work({ description: "Confidential lease advice", rate_cents: Number((await asDana<{ r: string }>("select private.rate_for($1, $2, $3, $4::date) as r", [firmId, dana, contractDispute, DAY]))[0]!.r) })], contractDispute);
    for (const who of ["dana", "sam"] as const) {
      as(who);
      expect(await said(other)).toEqual([]);
    }
  });

  it("finds work dated after the matter closed", async () => {
    const id = await draft([work(), work({ entry_date: "2026-11-18" })]);
    await server("update public.matters set status = 'closed', closed_on = $2 where id = $1", [leaseRenewal, DAY]);
    expect(await said(id)).toEqual(["Line 2 is dated after the matter closed on Nov 17, 2026."]);
  });
});
