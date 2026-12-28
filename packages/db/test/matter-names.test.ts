import { beforeAll, describe, expect, it } from "vitest";
import { listMatterNames, SEED, type SpectorDb } from "../src";
import { createTestDb, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/** Picking a matter by name or number (the connector's matter tool): only what the member can read. */
const { dana, priya } = SEED.people;
const as = (userId: string) => ({ userId, firmId: SEED.firmId });

let pg: TestPg;
let db: SpectorDb;

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
}, 180_000);

describe("listMatterNames", () => {
  it("lists the matters a member can read, with what tells two apart", async () => {
    const mine = await listMatterNames(db, as(dana));
    const dispute = mine.find((x) => x.id === SEED.matters.contractDispute);
    expect(dispute).toBeDefined();
    expect(dispute!.name.length).toBeGreaterThan(0);
    expect(dispute!.clientName.length).toBeGreaterThan(0);
    expect(Object.keys(dispute!).sort()).toEqual(["clientName", "id", "jurisdiction", "name", "number", "practiceArea", "status"]);
  });

  it("leaves out a matter walled against the member", async () => {
    expect((await listMatterNames(db, as(dana))).some((x) => x.id === SEED.matters.ridgewayAcquisition)).toBe(true);
    expect((await listMatterNames(db, as(priya))).some((x) => x.id === SEED.matters.ridgewayAcquisition)).toBe(false);
  });

  it("answers nothing for someone who is not in the firm, and keeps to the limit", async () => {
    expect(await listMatterNames(db, { userId: dana, firmId: "5eed0000-0000-4000-8000-0000000f1272" })).toEqual([]);
    expect(await listMatterNames(db, as(dana), 1)).toHaveLength(1);
  });
});
