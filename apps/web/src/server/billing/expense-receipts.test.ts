// @vitest-environment node
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/** An expense saved with its receipt through /api/billing/expenses (M5, Slice 2a), as the form sends it. */

let db: LocalDb;
let member: MemberRow | null = null;
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/member")>()),
  currentMember: async () => member,
  requireMember: async () => {
    if (!member) throw new Error("redirect:/sign-in");
    return member;
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
const { POST } = await import("@/app/api/billing/expenses/route");
const { readReceipt } = await import("./receipts");

const { dana } = SEED.people;
let dir: string;
let owner: MemberRow;

const input = { matterId: SEED.matters.contractDispute, incurredOn: "2026-12-10", expenseType: "court_reporter", description: "Deposition transcript", quantity: 1, unitCents: 41000, billable: true };
const scan = (bytes: number, type = "application/pdf") => new File([new Uint8Array(bytes).fill(65)], "Transcript.pdf", { type });
async function send(fields: Record<string, string>, receipt?: File, headers: Record<string, string> = { "Sec-Fetch-Site": "same-origin" }) {
  const body = new FormData();
  for (const [k, v] of Object.entries(fields)) body.set(k, v);
  if (receipt) body.set("receipt", receipt);
  const res = await POST(new Request("http://localhost:3000/api/billing/expenses", { method: "POST", body, headers }));
  return { status: res.status, ...((await res.json()) as { ok: boolean; id?: string; version?: number; message?: string }) };
}
const pathOf = async (id: string) => (await db.asServer((q) => q.query<{ path: string | null }>("select receipt_path as path from public.expenses where id = $1", [id]))).rows[0]?.path ?? null;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-receipts-"));
  vi.stubEnv("SPECTOR_DATA_DIR", dir);
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  owner = (await memberOf(db, dana, SEED.firmId))!;
  member = owner;
}, 180_000);

afterAll(async () => {
  await db?.close();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

describe("an expense with its receipt", () => {
  it("is recorded with a scan bigger than a server action takes, and the receipt can be replaced on its own", async () => {
    const saved = await send({ input: JSON.stringify(input) }, scan(3_500_000));
    expect(saved).toMatchObject({ status: 200, ok: true });
    const first = await pathOf(saved.id!);
    expect((await readReceipt(first!))?.length).toBe(3_500_000);

    const again = await send({ id: saved.id!, version: String(saved.version) }, scan(20));
    expect(again).toMatchObject({ status: 200, ok: true, id: saved.id });
    expect((await readReceipt((await pathOf(saved.id!))!))?.length).toBe(20);
  });

  it("refuses what isn't a receipt, a form that isn't one, another site, and nobody signed in", async () => {
    const fields = { input: JSON.stringify(input) };
    expect(await send(fields, scan(10, "text/plain"))).toMatchObject({ status: 200, ok: false, message: expect.stringContaining("A receipt is a PDF up to 4 MB") });
    expect(await send(fields, scan(4_000_001))).toMatchObject({ status: 200, ok: false, message: expect.stringContaining("up to 4 MB") });
    expect(await send(fields, scan(10), { "Sec-Fetch-Site": "same-origin", "Content-Length": "9000000" })).toMatchObject({ status: 413, ok: false });
    expect(await send({ input: "{" }, scan(10))).toMatchObject({ status: 400, ok: false });
    expect(await send({ input: JSON.stringify({ ...input, quantity: 0 }) }, scan(10))).toMatchObject({ status: 200, ok: false });
    expect(await send(fields, scan(10), { "Sec-Fetch-Site": "cross-site" })).toMatchObject({ status: 403, ok: false });
    member = null;
    expect(await send(fields, scan(10))).toMatchObject({ status: 404, ok: false });
    member = owner;
  });
});
