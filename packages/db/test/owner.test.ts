import { beforeAll, describe, expect, it } from "vitest";
import { addableRole, addMember, createFirm, dollars, normalEmail, spendLedgerOn, userIdFor } from "../scripts/owner-lib";
import { firmsOf } from "../src/repo/members";
import type { SpectorDb } from "../src/types";
import { createTestDb, createUser, testSpectorDb, type TestPg } from "./harness";

/** The owner's terminal commands (scripts/owner.ts): firms, members and the database spend ledger. */

const OWNER = "0a7e0000-0000-4000-8000-0000000000a1";
const NEWCOMER = "0a7e0000-0000-4000-8000-0000000000a2";

let pg: TestPg;
let db: SpectorDb;
const made: string[] = [];
/** Stands in for Supabase Auth's admin API: makes the account the way Auth does (one auth.users row). */
const create = async (email: string) => {
  await createUser(pg, NEWCOMER, email);
  made.push(email);
  return NEWCOMER;
};

beforeAll(async () => {
  pg = await createTestDb();
  db = testSpectorDb(pg);
  await createUser(pg, OWNER, "owner@example.com");
}, 60_000);

describe("firms and members", () => {
  let firmId: string;

  it("creates a firm with an existing account as its owner, and that person signs in to it", async () => {
    const { userId, created } = await userIdFor(db, normalEmail(" Owner@Example.com "), create);
    expect({ userId, created }).toEqual({ userId: OWNER, created: false });
    firmId = await createFirm(db, "Test & Co LLP", userId);
    expect(await firmsOf(db, OWNER)).toEqual([expect.objectContaining({ firmId, firmName: "Test & Co LLP", role: "owner" })]);
  });

  it("adds a member by email, making the account when there is none", async () => {
    const { userId, created } = await userIdFor(db, normalEmail("new@example.com"), create);
    expect({ userId, created, made }).toEqual({ userId: NEWCOMER, created: true, made: ["new@example.com"] });
    await addMember(db, firmId, userId, addableRole("Attorney"));
    expect(await firmsOf(db, NEWCOMER)).toEqual([expect.objectContaining({ firmId, role: "attorney" })]);
  });

  it("refuses a second add, an unknown firm, an owner role and a bad email", async () => {
    await expect(addMember(db, firmId, NEWCOMER, "staff")).rejects.toThrow("already in the firm");
    await expect(addMember(db, "00000000-0000-4000-8000-000000000000", NEWCOMER, "staff")).rejects.toThrow("No firm");
    expect(() => addableRole("owner")).toThrow(/admin, attorney, paralegal, staff/);
    expect(() => normalEmail("not an email")).toThrow("valid email");
    await expect(createFirm(db, "  ", OWNER)).rejects.toThrow("1 to 200");
  });

  it("a person with only a personal workspace belongs to no firm", async () => {
    const lone = "0a7e0000-0000-4000-8000-0000000000a3";
    await createUser(pg, lone, "lone@example.com");
    expect(await firmsOf(db, lone)).toEqual([]);
  });
});

describe("the database spend ledger", () => {
  it("is created only with the confirmation and a cap, then its cap changes only with the other confirmation", async () => {
    const ledger = spendLedgerOn(db, { SPECTOR_SPEND_CAP_USD: "50" });
    expect((await ledger.status()).initialized).toBe(false);
    await expect(ledger.reset({}, { capUsd: 10 })).rejects.toThrow("SPEND_RESET_CONFIRMED=yes");
    await ledger.reset({ SPEND_RESET_CONFIRMED: "yes" }, { capUsd: dollars("10") });
    expect(await ledger.status()).toMatchObject({ initialized: true, storedCapUsd: 10, capUsd: 10 });
    await expect(ledger.setCap(20, {})).rejects.toThrow("SPEND_CAP_CONFIRMED=yes");
    await ledger.setCap(20, { SPEND_CAP_CONFIRMED: "yes" });
    expect(await ledger.status()).toMatchObject({ storedCapUsd: 20, capUsd: 20 });
    expect(() => dollars("-1")).toThrow("positive");
  });
});
