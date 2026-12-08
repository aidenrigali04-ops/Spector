import { bodyText, type DocJSON } from "@spector/core/docs";
import { beforeAll, describe, expect, it } from "vitest";
import { SEED } from "../src";
import { asUser, createTestDb, seedTestFirm, testSpectorDb, type TestPg } from "./harness";
import { seedLocalFirm } from "../src/seed";

/*
 * The local firm's documents (seed.ts, seedLocalDocs): a few on Bellhaven and one on the walled Ridgeway
 * acquisition, so Docs opens with something in it and the wall shows locally. Dana sees every one; Priya,
 * walled off Ridgeway, sees all but that one; Sam isn't on the Bellhaven lease renewal's team.
 */
const { dana, sam, priya } = SEED.people;
const TITLE = {
  demand: "Demand letter to Coastline Freight",
  memo: "Research memo: notice and cure",
  lease: "Lease amendment: Pier 4 warehouse",
  engagement: "Engagement letter",
  diligence: "Due diligence request list",
  hold: "Litigation hold notice",
};

let pg: TestPg;

interface Row {
  title: string;
  matter_id: string | null;
  client_id: string;
  owner_id: string;
  updated_by: string;
  created_at: Date;
  updated_at: Date;
  revision: number;
  deleted_at: Date | null;
  body_text: string;
  content: DocJSON;
}

const firmDocs = async () =>
  (
    await pg.query<Row>(
      `select title, matter_id, client_id, owner_id, updated_by, created_at, updated_at, revision, deleted_at, body_text, content
       from public.documents where workspace_id = $1 order by updated_at desc`,
      [SEED.firmId],
    )
  ).rows;

/** The titles a member reads, newest change first. */
const seenBy = (who: string) =>
  asUser(pg, who, async (tx) =>
    (
      await tx.query<{ title: string }>(
        "select title from public.document_index where workspace_id = $1 order by updated_at desc",
        [SEED.firmId],
      )
    ).rows.map((r) => r.title),
  );

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
}, 60_000);

describe("the local firm's documents", () => {
  it("are six, last changed at different times so the recents fill several groups", async () => {
    const docs = await firmDocs();
    expect(docs.map((d) => d.title)).toEqual([
      TITLE.demand,
      TITLE.diligence,
      TITLE.memo,
      TITLE.lease,
      TITLE.engagement,
      TITLE.hold,
    ]);
    const hoursAgo = docs.map((d) => Math.round((Date.now() - d.updated_at.getTime()) / 3_600_000));
    expect(hoursAgo).toEqual([2, 5, 26, 75, 24 * 12, 24 * 45]);
    for (const d of docs) {
      expect(d.created_at.getTime()).toBeLessThan(d.updated_at.getTime());
      expect(d.revision).toBe(0);
      expect(d.deleted_at).toBeNull();
    }
  });

  it("keep who owns and last changed each, and are filed on the seeded clients and matters", async () => {
    const byTitle = new Map((await firmDocs()).map((d) => [d.title, d]));
    expect(byTitle.get(TITLE.demand)).toMatchObject({
      client_id: SEED.clients.bellhaven,
      matter_id: SEED.matters.contractDispute,
      owner_id: dana,
      updated_by: sam,
    });
    expect(byTitle.get(TITLE.lease)).toMatchObject({
      matter_id: SEED.matters.leaseRenewal,
      owner_id: priya,
    });
    expect(byTitle.get(TITLE.engagement)).toMatchObject({
      client_id: SEED.clients.bellhaven,
      matter_id: null,
    });
    expect(byTitle.get(TITLE.diligence)).toMatchObject({
      client_id: SEED.clients.ridgeway,
      matter_id: SEED.matters.ridgewayAcquisition,
      owner_id: sam,
      updated_by: dana,
    });
  });

  it("have the text the editor would save for them: a heading, then paragraphs", async () => {
    for (const d of await firmDocs()) {
      expect(d.body_text).toBe(bodyText(d.content));
      expect(d.content.content?.[0]).toMatchObject({ type: "heading", attrs: { level: 1 } });
      expect(d.body_text.split("\n")[0]).toBe(d.title);
    }
  });

  it("are behind the walls: Priya never sees the Ridgeway one, Sam not the lease renewal's", async () => {
    expect(await seenBy(dana)).toEqual([
      TITLE.demand,
      TITLE.diligence,
      TITLE.memo,
      TITLE.lease,
      TITLE.engagement,
      TITLE.hold,
    ]);
    expect(await seenBy(priya)).toEqual([
      TITLE.demand,
      TITLE.memo,
      TITLE.lease,
      TITLE.engagement,
      TITLE.hold,
    ]);
    expect(await seenBy(sam)).toEqual([
      TITLE.demand,
      TITLE.diligence,
      TITLE.memo,
      TITLE.engagement,
      TITLE.hold,
    ]);
  });

  it("are added once: seeding again keeps what people changed", async () => {
    await pg.query("update public.documents set title = 'Demand letter (sent)' where title = $1", [
      TITLE.demand,
    ]);
    await seedLocalFirm(testSpectorDb(pg));
    const titles = (await firmDocs()).map((d) => d.title);
    expect(titles).toHaveLength(6);
    expect(titles).toContain("Demand letter (sent)");
    expect(titles).not.toContain(TITLE.demand);
  }, 60_000);
  it("never stop the database from opening: a removed member or a deleted first document just skips rows", async () => {
    await pg.query("delete from public.documents where workspace_id = $1", [SEED.firmId]);
    await pg.query("delete from public.matter_team where user_id = $1", [priya]);
    await pg.query(
      "delete from public.workspace_members where workspace_id = $1 and user_id = $2",
      [SEED.firmId, priya],
    );
    await expect(seedLocalFirm(testSpectorDb(pg))).resolves.toBeUndefined();
    const titles = (await firmDocs()).map((d) => d.title);
    expect(titles).toHaveLength(5);
    expect(titles).not.toContain(TITLE.lease);
    // Again, with the first document gone and the rest there: their ids are skipped, not an error.
    await pg.query("delete from public.documents where title = $1", [TITLE.demand]);
    await expect(seedLocalFirm(testSpectorDb(pg))).resolves.toBeUndefined();
    expect(await firmDocs()).toHaveLength(5);
  }, 60_000);
});
