import { beforeAll, describe, expect, it } from "vitest";
import {
  addFact,
  buildChatContext,
  createConversation,
  correctFact,
  setFactRetired,
  listActivity,
  listFacts,
  SEED,
  type SpectorDb,
} from "../src";
import { asUser, createTestDb, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * C5: the matter fact sheet. A fact follows its matter's wall: Priya, walled off from Ridgeway, can't read,
 * add, change or delete a Ridgeway fact, and a walled matter answers exactly like a missing one. Anyone who
 * can read a matter keeps its fact sheet; every change leaves one line on the matter's trail.
 */
const { dana, sam, priya } = SEED.people;
const firmId = SEED.firmId;
const danaM = { userId: dana, firmId };
const samM = { userId: sam, firmId };
const priyaM = { userId: priya, firmId };
const ridgeway = SEED.matters.ridgewayAcquisition;
const dispute = SEED.matters.contractDispute;
const MISSING = "0badc0de-0000-4000-8000-000000000000";

let pg: TestPg;
let db: SpectorDb;
let ridgewayFact: string;
let disputeFact: string;

const idOf = (r: { id: string } | { error: string }): string => {
  if (!("id" in r)) throw new Error(r.error);
  return r.id;
};

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  expect(await addFact(db, danaM, ridgeway, { kind: "party", label: "Buyer", value: "Ridgeway Holdings LLC" })).toBe("ok");
  expect(
    await addFact(db, danaM, dispute, {
      kind: "key_date",
      label: "Contract signed",
      value: "3 March 2025",
      sourceQuote: "signed on 3 March 2025",
    }),
  ).toBe("ok");
  ridgewayFact = (await listFacts(db, danaM, ridgeway))[0]!.id;
  disputeFact = (await listFacts(db, danaM, dispute))[0]!.id;
}, 120_000);

describe("matter facts behind the wall", () => {
  it("Priya can't select, add, change or delete a Ridgeway fact, the same as for a missing matter", async () => {
    expect(await listFacts(db, priyaM, ridgeway)).toEqual([]);
    expect(await listFacts(db, priyaM, MISSING)).toEqual([]);
    expect(await addFact(db, priyaM, ridgeway, { kind: "other", label: "Note", value: "Priya was here" })).toBe("not_allowed");
    expect(await addFact(db, priyaM, MISSING, { kind: "other", label: "Note", value: "Priya was here" })).toBe("not_allowed");
    const buyer = (await listFacts(db, danaM, ridgeway)).find((f) => f.id === ridgewayFact)!;
    expect(await correctFact(db, priyaM, ridgewayFact, { expectedVersion: buyer.versionId, kind: "party", label: "Buyer", value: "Someone else", reason: "Wrong" })).toBe("not_allowed");
    expect(await setFactRetired(db, priyaM, ridgewayFact, { expectedVersion: buyer.versionId, retired: true, reason: "Wrong" })).toBe("not_allowed");
    expect(await setFactRetired(db, priyaM, MISSING, { expectedVersion: buyer.versionId, retired: true, reason: "Wrong" })).toBe("not_allowed");
    expect(await listFacts(db, danaM, ridgeway)).toMatchObject([{ id: ridgewayFact, label: "Buyer", value: "Ridgeway Holdings LLC" }]);
  });

  it("with row-level security, a walled matter's facts are zero rows and its id fails like a missing one", async () => {
    const rows = await asUser(pg, priya, (tx) => tx.query("select * from public.matter_facts where matter_id = $1", [ridgeway]));
    expect(rows.rows).toHaveLength(0);
    const tryInsert = (matterId: string) =>
      asUser(pg, priya, (tx) =>
        tx
          .query("insert into public.matter_facts (matter_id, kind, label, value) values ($1, 'other', 'x', 'y')", [matterId])
          .then(() => "inserted", (e: { code?: string; message?: string }) => `${e.code}: ${e.message}`),
      );
    const walled = await tryInsert(ridgeway);
    expect(walled).not.toBe("inserted");
    expect(walled).toBe(await tryInsert(MISSING));
  });

  it("only the signed-in person can be the approver", async () => {
    const r = await asUser(pg, sam, (tx) =>
      tx
        .query("insert into public.matter_facts (matter_id, kind, label, value, approved_by) values ($1, 'other', 'x', 'y', $2)", [dispute, dana])
        .then(() => "inserted", () => "refused"),
    );
    expect(r).toBe("refused");
  });

  it("a fact never moves to another matter, and keeps who approved it", async () => {
    const r = await asUser(pg, dana, (tx) =>
      tx.query("update public.matter_facts set matter_id = $2 where id = $1", [disputeFact, ridgeway]).then(() => "moved", () => "refused"),
    );
    expect(r).toBe("refused");
  });
});

describe("the fact sheet on an open matter", () => {
  it("Sam edits a fact Dana added, and one matter_fact_changed line appears", async () => {
    const before = (await listActivity(db, samM, dispute)).filter((a) => a.action === "matter_fact_changed");
    expect(before).toHaveLength(0);
    const was = (await listFacts(db, samM, dispute)).find((f) => f.id === disputeFact)!;
    expect(await correctFact(db, samM, disputeFact, { expectedVersion: was.versionId, kind: "key_date", label: "Contract signed", value: "4 March 2025", reason: "Read from the signature page" })).toBe("saved");
    const [fact] = await listFacts(db, samM, dispute);
    expect(fact).toMatchObject({ value: "4 March 2025", approvedById: dana, updatedById: sam, updatedByName: "Sam Reyes" });
    const changed = (await listActivity(db, samM, dispute)).filter((a) => a.action === "matter_fact_changed");
    expect(changed).toHaveLength(1);
    expect(changed[0]).toMatchObject({ actorName: "Sam Reyes", detail: { label: "Contract signed" } });
  });

  it("adding and removing a fact each leave a line, and nobody behind the wall sees them", async () => {
    expect(await addFact(db, samM, dispute, { kind: "court", label: "Court", value: "S.D.N.Y." })).toBe("ok");
    const court = (await listFacts(db, samM, dispute)).find((f) => f.label === "Court")!;
    expect(court).toMatchObject({ kind: "court", approvedById: sam, approvedByName: "Sam Reyes", sourceQuote: null });
    expect(await setFactRetired(db, danaM, court.id, { expectedVersion: court.versionId, retired: true, reason: "Wrong court" })).toBe("saved");
    const actions = (await listActivity(db, danaM, dispute)).map((a) => [a.action, a.detail.label]);
    expect(actions).toContainEqual(["matter_fact_added", "Court"]);
    expect(actions).toContainEqual(["fact.retired", "Court"]);

    await addFact(db, danaM, ridgeway, { kind: "other", label: "Price", value: "41 million" });
    expect(await listActivity(db, priyaM, ridgeway)).toEqual([]);
  });

  it("a deleted matter takes its facts with it and leaves no removal lines", async () => {
    await pg.query("insert into public.matters (id, workspace_id, client_id, name, access, created_by) values ($1, $2, $3, 'Scratch', 'open', $4)", [
      "5c4a7c40-0000-4000-8000-000000000001",
      firmId,
      SEED.clients.bellhaven,
      dana,
    ]);
    const scratch = "5c4a7c40-0000-4000-8000-000000000001";
    expect(await addFact(db, danaM, scratch, { kind: "other", label: "Temp", value: "x" })).toBe("ok");
    await pg.query("delete from public.matters where id = $1", [scratch]);
    const r = await pg.query<{ n: number }>("select count(*)::int as n from public.audit_events where action = 'matter_fact_removed' and matter_id = $1", [scratch]);
    expect(r.rows[0]!.n).toBe(0);
    expect((await pg.query("select 1 from public.matter_facts where matter_id = $1", [scratch])).rows).toHaveLength(0);
  });
});

describe("the fact sheet in a matter chat", () => {
  it("fills the context's facts, and an approved jurisdiction fact becomes its jurisdiction", async () => {
    const chat = idOf(await createConversation(db, samM, { matterId: dispute }));
    let ctx = await buildChatContext(db, samM, chat, []);
    expect(ctx?.jurisdiction).toBeNull();
    expect(ctx?.facts).toContainEqual(expect.objectContaining({ id: disputeFact, label: "Contract signed", value: "4 March 2025" }));

    expect(await addFact(db, samM, dispute, { kind: "jurisdiction", label: "Governing law", value: "New York" })).toBe("ok");
    ctx = await buildChatContext(db, samM, chat, []);
    expect(ctx?.jurisdiction).toBe("New York");
    expect(ctx?.matterId).toBe(dispute);
  });

  it("an unfiled chat has no facts, and Priya's chats never carry Ridgeway's", async () => {
    const own = idOf(await createConversation(db, priyaM, { matterId: null }));
    const ctx = await buildChatContext(db, priyaM, own, []);
    expect(ctx).toMatchObject({ facts: [], jurisdiction: null, matterId: null });
    expect(JSON.stringify(ctx)).not.toMatch(/Ridgeway Holdings|41 million/);
  });
});
