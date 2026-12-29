import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { DraftInput } from "@/lib/billing";

/**
 * Task and activity codes on the server (M5, Slice 5d), against a local Postgres with the real migrations and the seeded
 * firm. Dana owns the firm, Sam is an attorney on the dispute, Priya is a paralegal. The rules themselves are in
 * packages/db/test/time-codes.test.ts.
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

const { saveTimeEntry } = await import("@/app/(paper)/(app)/invoices/time/actions");
const { createInvoiceDraft, saveInvoiceDraft } = await import("@/app/(paper)/(app)/invoices/actions");
const { readInvoiceOn } = await import("./invoice");
const { takesCodesOn, unbilledOn, workItemsOn } = await import("./time");
const { asViewer } = await import("@/server/sql");

const { dana, sam, priya } = SEED.people;
const { contractDispute: dispute, ridgewayAcquisition: ridgeway } = SEED.matters;
let dir: string;
let people: Record<"dana" | "sam" | "priya", MemberRow>;
const as = (who: keyof typeof people) => {
  member = people[who];
};
const day = "2026-11-03";
const entry = { matterId: dispute, workDate: day, minutes: 60, narrative: "Codes: prepared the witness", billable: "billable" as const };
const mine = async () => (await asViewer((q, v) => workItemsOn(q, v.firm.id, { from: day, to: day, person: v.id, kind: "time" }))).map((w) => [w.taskCode, w.activityCode]);

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-codes-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  people = { dana: (await memberOf(db, dana, SEED.firmId))!, sam: (await memberOf(db, sam, SEED.firmId))!, priya: (await memberOf(db, priya, SEED.firmId))! };
}, 240_000);
afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("task and activity codes", () => {
  it("are recorded with time, kept when they aren't named, and cleared by none", async () => {
    as("priya");
    const made = await saveTimeEntry(null, null, { ...entry, taskCode: "L410", activityCode: "A101" });
    if (!made.ok) throw new Error(made.message);
    expect(await mine()).toEqual([["L410", "A101"]]);
    const again = await saveTimeEntry(made.id, made.version, { ...entry, minutes: 90 });
    if (!again.ok) throw new Error(again.message);
    expect(await mine()).toEqual([["L410", "A101"]]);
    expect(await saveTimeEntry(made.id, again.version, { ...entry, taskCode: null })).toMatchObject({ ok: true });
    expect(await mine()).toEqual([[null, "A101"]]);
    // A phase, and an activity in the task's place, aren't tasks.
    for (const taskCode of ["L400", "A101", "whatever"]) expect(await saveTimeEntry(null, null, { ...entry, taskCode })).toMatchObject({ ok: false });
  });

  it("go onto a draft with the time, and the draft's line then has its own", async () => {
    as("sam");
    const made = await saveTimeEntry(null, null, { ...entry, taskCode: "L330", activityCode: "A109" });
    if (!made.ok) throw new Error(made.message);
    const draft = await createInvoiceDraft(dispute);
    if (!draft.ok) throw new Error(draft.message);
    const work = (await asViewer((q, v) => unbilledOn(q, v.firm.id, dispute))).find((w) => w.id === made.id)!;
    expect(work).toMatchObject({ taskCode: "L330", activityCode: "A109" });
    const line = { kind: "time" as const, entryDate: day, timekeeperId: sam, description: "Deposition", minutes: 60, quantity: null, rateCents: 47_500, timeEntryId: made.id };
    const read = async () => (await asViewer((q, v) => readInvoiceOn(q, v.firm.id, draft.id)))!;
    const save = async (codes: Partial<DraftInput["lines"][number]>) => {
      const { version } = await read();
      expect(await saveInvoiceDraft(draft.id, version, { terms: "net_30", memo: "", footer: "", discount: null, recipients: [], lines: [{ ...line, ...codes }] })).toMatchObject({ ok: true });
      return (await read()).lines.map((l) => [l.taskCode, l.activityCode]);
    };
    // A page from before codes were sent leaves the time's own.
    expect(await save({})).toEqual([["L330", "A109"]]);
    expect(await save({ taskCode: "L340", activityCode: null })).toEqual([["L340", null]]);
    expect(await save({ taskCode: null, activityCode: null })).toEqual([[null, null]]);
  });

  it("are asked for on a client's matters once one of them has a LEDES client code", async () => {
    as("sam");
    const asked = () => asViewer((q) => takesCodesOn(q, [dispute, ridgeway]));
    expect(await asked()).toEqual([]);
    await db.asServer((q) =>
      q.query("insert into public.matter_billing (matter_id, workspace_id, ledes_client_code, updated_by) values ($1, $2, 'BELL-01', $3) on conflict (matter_id) do update set ledes_client_code = excluded.ledes_client_code", [dispute, SEED.firmId, dana]),
    );
    expect(await asked()).toEqual([dispute]);
    const early = { query: async () => ({ rows: [{ on: false }] }) } as never;
    expect(await takesCodesOn(early, [dispute])).toEqual([]);
  });
});
