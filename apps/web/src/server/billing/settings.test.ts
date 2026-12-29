import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { BillingSettings } from "@/lib/billing-settings";

/**
 * Settings, Invoicing on the server (M5, Slice 5d), against a local Postgres with the real migrations and the seeded
 * firm. Dana owns the firm; Sam is an attorney, who reads them; Priya is a paralegal and sees no billing. The rules
 * themselves are in packages/db/test/billing-settings.test.ts.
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

const { saveBillingSettings } = await import("@/app/(paper)/(app)/settings/invoicing/actions");
const { hasBillingSettings, readBillingSettingsOn } = await import("./settings");
const { asViewer } = await import("@/server/sql");

const { dana, sam, priya } = SEED.people;
let dir: string;
let people: Record<"dana" | "sam" | "priya", MemberRow>;
const as = (who: keyof typeof people) => {
  member = people[who];
};
const read = () => asViewer((q, v) => readBillingSettingsOn(q, v.firm.id));
const save = async (over: Partial<BillingSettings>, seen?: BillingSettings) => {
  const before = seen ?? (await read())!.settings;
  return saveBillingSettings({ settings: { ...before, ...over }, seen: before });
};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-billing-settings-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  people = { dana: (await memberOf(db, dana, SEED.firmId))!, sam: (await memberOf(db, sam, SEED.firmId))!, priya: (await memberOf(db, priya, SEED.firmId))! };
}, 240_000);
afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("the firm's invoicing settings", () => {
  it("are read by whoever sees billing, with the number the next invoice takes", async () => {
    as("dana");
    expect(await asViewer((q) => hasBillingSettings(q))).toBe(true);
    const seen = (await read())!;
    expect(seen.settings).toMatchObject({ numberPrefix: "ML", timeIncrementMinutes: 6, remindersOn: false });
    expect(seen.next.taken).toBe(true);
    as("sam");
    expect(await read()).toEqual(seen);
    as("priya");
    expect(await read()).toBeNull();
  });

  it("an owner saves them, and gets back what was kept", async () => {
    as("dana");
    const r = await save({ numberPrefix: "mlx", memo: " Thank you. ", trustPaymentInstructions: "Checks to the Client Trust Account.", taxId: "123456789" });
    expect(r).toMatchObject({ ok: true, settings: { numberPrefix: "MLX", memo: "Thank you.", trustPaymentInstructions: "Checks to the Client Trust Account.", taxId: "12-3456789" } });
    expect((await read())!.settings).toMatchObject({ numberPrefix: "MLX", memo: "Thank you." });
  });

  it("someone else's change, made while the page was open, stays", async () => {
    as("dana");
    const opened = (await read())!.settings;
    expect(await save({ footer: "Marrow & Lisle LLP" })).toMatchObject({ ok: true });
    expect(await save({ memo: "With thanks." }, opened)).toMatchObject({ ok: true, settings: { memo: "With thanks.", footer: "Marrow & Lisle LLP" } });
  });

  it("says which field is wrong, and saves none of them", async () => {
    as("dana");
    const before = (await read())!.settings;
    const r = await save({ numberPrefix: "", timeIncrementMinutes: 10, footer: "Changed" });
    expect(r).toMatchObject({ ok: false, errors: { numberPrefix: expect.any(String), timeIncrementMinutes: expect.any(String) } });
    expect(await save({ remindersOn: true, reminderOffsets: [] })).toMatchObject({ ok: false, errors: { reminderOffsets: expect.any(String) } });
    // An invoice took the first number long ago: a page that didn't know says so on the field.
    expect(await save({ startingNumber: 900 })).toMatchObject({ ok: false, errors: { startingNumber: expect.stringContaining("can't change") } });
    expect((await read())!.settings).toEqual(before);
  });

  it("an attorney and a paralegal are refused", async () => {
    as("dana");
    const seen = (await read())!.settings;
    for (const who of ["sam", "priya"] as const) {
      as(who);
      expect(await save({ memo: "Mine" }, seen)).toEqual({ ok: false, message: "Only owners and admins change invoicing settings." });
    }
    as("dana");
    expect((await read())!.settings).toEqual(seen);
  });
});
