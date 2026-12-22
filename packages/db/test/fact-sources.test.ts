import { beforeAll, describe, expect, it } from "vitest";
import {
  addFact,
  buildChatContext,
  createConversation,
  listActivity,
  listFacts,
  SEED,
  correctFact,
  type SpectorDb,
} from "../src";
import { asUser, createTestDb, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * "Add to client context": a fact added from a selection keeps the exact text, where it came from, who added
 * it and when. It follows the matter's wall like any fact, and its activity line names the source kind.
 */
const { dana, priya } = SEED.people;
const firmId = SEED.firmId;
const danaM = { userId: dana, firmId };
const priyaM = { userId: priya, firmId };
const ridgeway = SEED.matters.ridgewayAcquisition;
const dispute = SEED.matters.contractDispute;

const PASSAGE = "Bowers was not correct when it was decided, and it is not correct today.";
const SOURCE = {
  kind: "case" as const,
  ref: "https://www.courtlistener.com/opinion/130160/lawrence-v-texas/",
  title: "Lawrence v. Texas",
};

let pg: TestPg;
let db: SpectorDb;

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
}, 120_000);

describe("facts added from a selection", () => {
  it("keep the exact text, the source, who added it and when, and the trail names the source", async () => {
    const add = {
      kind: "other" as const,
      label: `From ${SOURCE.title}`,
      value: PASSAGE,
      sourceQuote: PASSAGE,
      source: SOURCE,
    };
    expect(await addFact(db, danaM, dispute, add)).toBe("ok");
    const fact = (await listFacts(db, danaM, dispute)).find((f) => f.value === PASSAGE)!;
    expect(fact).toMatchObject({
      value: PASSAGE,
      sourceQuote: PASSAGE,
      source: SOURCE,
      approvedById: dana,
    });
    expect(Date.parse(fact.createdAt)).not.toBeNaN();
    const line = (await listActivity(db, danaM, dispute)).find(
      (a) => a.action === "matter_fact_added" && a.detail.label === add.label,
    );
    expect(line?.detail).toEqual({ label: add.label, source: "case" });
  });

  it("reach the matter chat's context", async () => {
    const conv = await createConversation(db, danaM, { matterId: dispute });
    const id = "id" in conv ? conv.id : "";
    const ctx = await buildChatContext(db, danaM, id, []);
    expect(ctx?.facts).toContainEqual(
      expect.objectContaining({ label: `From ${SOURCE.title}`, value: PASSAGE }),
    );
  });

  it("can't be added to a walled matter", async () => {
    const r = await addFact(db, priyaM, ridgeway, {
      kind: "other",
      label: "From x",
      value: "y",
      source: { kind: "chat", ref: "/chat/1", title: "x" },
    });
    expect(r).toBe("not_allowed");
  });

  it("carry all three source fields or none", async () => {
    const r = await asUser(pg, dana, (tx) =>
      tx
        .query(
          "insert into public.matter_facts (matter_id, kind, label, value, source_kind) values ($1, 'other', 'x', 'y', 'chat')",
          [dispute],
        )
        .then(
          () => "inserted",
          (e: { code?: string }) => e.code,
        ),
    );
    expect(r).toBe("23514");
  });

  it("refuse an unknown source kind", async () => {
    const r = await asUser(pg, dana, (tx) =>
      tx
        .query(
          "insert into public.matter_facts (matter_id, kind, label, value, source_kind, source_ref, source_title) values ($1, 'other', 'x', 'y', 'email', 'r', 't')",
          [dispute],
        )
        .then(
          () => "inserted",
          (e: { code?: string }) => e.code,
        ),
    );
    expect(r).toBe("23514");
  });
});

describe("a fact's provenance", () => {
  const QUOTE = "it is not correct today";
  let id: string;

  beforeAll(async () => {
    const add = {
      kind: "other" as const,
      label: "From Lawrence (provenance)",
      value: QUOTE,
      sourceQuote: QUOTE,
      source: SOURCE,
    };
    expect(await addFact(db, danaM, dispute, add)).toBe("ok");
    id = (await listFacts(db, danaM, dispute)).find((f) => f.label === add.label)!.id;
  });

  const tryUpdate = (set: string, params: unknown[] = []) =>
    asUser(pg, dana, (tx) =>
      tx.query(`update public.matter_facts set ${set} where id = $1`, [id, ...params]).then(
        () => "updated",
        (e: { code?: string }) => e.code,
      ),
    );

  it("can't be rewritten after insert: not the source, not the quote", async () => {
    expect(await tryUpdate("source_ref = 'https://example.com/forged'")).toBe("42501");
    expect(await tryUpdate("source_title = 'Roe v. Wade'")).toBe("42501");
    expect(await tryUpdate("source_kind = 'chat'")).toBe("42501");
    expect(await tryUpdate("source_quote = 'words never said'")).toBe("42501");
    expect(await tryUpdate("source_quote = null")).toBe("42501");
    expect(await tryUpdate("source_kind = null, source_ref = null, source_title = null")).toBe("42501");
    expect((await listFacts(db, danaM, dispute)).find((f) => f.id === id)).toMatchObject({
      sourceQuote: QUOTE,
      source: SOURCE,
    });
  });

  it("may be cleared, only to nothing, when the value itself is edited, and that edit is on the trail", async () => {
    expect(await tryUpdate("value = 'edited', source_quote = 'edited'")).toBe("42501");
    expect(
      await correctFact(db, danaM, id, {
        expectedVersion: (await listFacts(db, danaM, dispute)).find((f) => f.id === id)!.versionId,
        kind: "other",
        label: "From Lawrence (provenance)",
        value: "edited",
        reason: "Paraphrased",
      }),
    ).toBe("saved");
    expect((await listFacts(db, danaM, dispute)).find((f) => f.id === id)).toMatchObject({
      value: "edited",
      sourceQuote: null,
      source: null,
    });
    const changed = (await listActivity(db, danaM, dispute)).filter(
      (a) => a.action === "matter_fact_changed",
    );
    expect(changed.some((a) => a.detail.label === "From Lawrence (provenance)")).toBe(true);
  });
});
