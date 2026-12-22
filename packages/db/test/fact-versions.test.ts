import { beforeAll, describe, expect, it } from "vitest";
import { addFact, classifyFact, correctFact, listFacts, listFactVersions, SEED, setFactRetired, type Actor, type FactRow, type SpectorDb } from "../src";
import { createTestDb, createTestDbBefore, ON_REAL_POSTGRES, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * Track D, slice 4: a fact is a line of versions. A correction appends one and keeps every earlier one; of two
 * people correcting the same version, one wins and the other gets a conflict; a fact is retired, never deleted;
 * verifying needs an attorney and a real source; and the baseline for facts that came before invents nothing.
 */
const { dana, sam, priya } = SEED.people;
const danaM = { userId: dana, firmId: SEED.firmId }; // owner
const samM = { userId: sam, firmId: SEED.firmId }; // attorney
const priyaM = { userId: priya, firmId: SEED.firmId }; // paralegal, walled off from Ridgeway
const ridgeway = SEED.matters.ridgewayAcquisition;
const contract = SEED.matters.contractDispute;

let pg: TestPg;
let db: SpectorDb;

const fact = async (matter: string, label: string, as: Actor = danaM, opts: { retired?: boolean } = { retired: true }): Promise<FactRow> =>
  (await listFacts(db, as, matter, opts)).find((f) => f.label === label)!;
const versions = async (factId: string, matter: string = contract) => (await listFactVersions(db, danaM, matter)).filter((v) => v.factId === factId);

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  expect(await addFact(db, danaM, contract, { kind: "key_date", label: "First visit", value: "March 12, 2026", classification: "client_reported" })).toBe("ok");
  expect(await addFact(db, danaM, contract, { kind: "other", label: "ER note", value: "Lumbar strain", sourceQuote: "Lumbar strain after a rear-end collision." })).toBe("ok");
  expect(await addFact(db, danaM, contract, { kind: "other", label: "From a chat", value: "The claim is timely", source: { kind: "chat", ref: "/chats/x", title: "A chat" } })).toBe("ok");
  expect(await addFact(db, danaM, ridgeway, { kind: "party", label: "Seller", value: "Ridgeway Holdings LLC" })).toBe("ok");
}, 120_000);

describe("a new fact", () => {
  it("gets its first version with the fact, by the person who added it, and is never verified", async () => {
    const f = await fact(contract, "First visit");
    expect(f).toMatchObject({ classification: "client_reported", retiredAt: null, updatedAt: null });
    expect(await versions(f.id)).toEqual([
      expect.objectContaining({ id: f.versionId, seq: 1, cause: "created", value: "March 12, 2026", classification: "client_reported", reason: null, retired: false }),
    ]);
    expect((await versions(f.id))[0]!.byName).not.toBe("");
    expect((await fact(contract, "ER note")).classification).toBe("unresolved");
    await expect(addFact(db, danaM, contract, { kind: "other", label: "Sneaky", value: "x", classification: "verified" as never })).rejects.toThrow();
  });
});

describe("correcting a fact", () => {
  it("appends a version, keeps the earlier one, and moves the fact to it", async () => {
    const before = await fact(contract, "First visit");
    expect(await correctFact(db, samM, before.id, { expectedVersion: before.versionId, kind: "key_date", label: "First visit", value: "March 5, 2026", reason: "The intake form says March 5" })).toBe("saved");
    const after = await fact(contract, "First visit");
    expect(after).toMatchObject({ value: "March 5, 2026", classification: "client_reported" });
    expect(after.versionId).not.toBe(before.versionId);
    expect(after.updatedAt).not.toBeNull();
    const all = await versions(before.id);
    expect(all.map((v) => [v.seq, v.cause, v.value, v.reason])).toEqual([
      [1, "created", "March 12, 2026", null],
      [2, "corrected", "March 5, 2026", "The intake form says March 5"],
    ]);
    // The earlier version still names who made it: an old export can say who said March 12.
    expect(all[0]!.id).toBe(before.versionId);
    expect(all[0]!.byName).not.toBe(all[1]!.byName);
  });

  it("of two people correcting the same version, one wins and the other gets a conflict", async () => {
    const f = await fact(contract, "First visit");
    const mine = (who: Actor, value: string) => correctFact(db, who, f.id, { expectedVersion: f.versionId, kind: f.kind, label: f.label, value, reason: "Typo" });
    const [a, b] = await Promise.all([mine(danaM, "March 6, 2026"), mine(samM, "March 7, 2026")]);
    expect([a, b].sort()).toEqual(["conflict", "saved"]);
    const after = await fact(contract, "First visit");
    expect(after.value).toBe(a === "saved" ? "March 6, 2026" : "March 7, 2026");
    expect(await versions(f.id)).toHaveLength(3);
  });

  it("refuses no change, no reason, a bad value and a stale version", async () => {
    const f = await fact(contract, "First visit");
    const base = { expectedVersion: f.versionId, kind: f.kind, label: f.label, value: f.value, reason: "x" };
    expect(await correctFact(db, danaM, f.id, base)).toBe("invalid");
    expect(await correctFact(db, danaM, f.id, { ...base, value: "New", reason: "  " })).toBe("invalid");
    expect(await correctFact(db, danaM, f.id, { ...base, value: "" })).toBe("invalid");
    expect(await correctFact(db, danaM, f.id, { ...base, value: "New", expectedVersion: (await versions(f.id))[0]!.id })).toBe("conflict");
  });

  it("a member can't change or delete a fact or its versions any other way", async () => {
    const f = await fact(contract, "First visit");
    await expect(db.asMember(dana, (q) => q.query("update public.matter_facts set value = 'x' where id = $1", [f.id]))).rejects.toThrow();
    await expect(db.asMember(dana, (q) => q.query("delete from public.matter_facts where id = $1", [f.id]))).rejects.toThrow();
    await expect(db.asMember(dana, (q) => q.query("update public.fact_versions set value = 'x' where fact_id = $1", [f.id]))).rejects.toThrow();
    await expect(db.asMember(dana, (q) => q.query("delete from public.fact_versions where fact_id = $1", [f.id]))).rejects.toThrow();
    await expect(
      db.asMember(dana, (q) => q.query("select private.append_fact_version(f, f.kind, f.label, 'forged', 'verified', 'classified', 'x', false) from public.matter_facts f where f.id = $1", [f.id])),
    ).rejects.toThrow(/only the database calls this/);
    // Not even the server rewrites a version.
    await expect(pg.query("update public.fact_versions set value = 'x' where fact_id = $1", [f.id])).rejects.toThrow(/never changes/);
  });
});

describe("what kind of statement a fact is", () => {
  it("verifying needs an attorney's decision and a source that isn't a chat", async () => {
    const note = await fact(contract, "ER note");
    const ask = (who: Actor, f: FactRow) => classifyFact(db, who, f.id, { expectedVersion: f.versionId, classification: "verified", reason: "Checked against the ER note" });
    expect(await ask(priyaM, note)).toBe("needs_attorney");
    expect(await ask(samM, await fact(contract, "First visit"))).toBe("needs_source");
    // A note copied from chat keeps its origin: relabelling never promotes it.
    expect(await ask(samM, await fact(contract, "From a chat"))).toBe("needs_source");
    expect(await ask(samM, note)).toBe("saved");
    const after = await fact(contract, "ER note");
    expect(after.classification).toBe("verified");
    expect((await versions(note.id)).at(-1)).toMatchObject({ seq: 2, cause: "classified", classification: "verified", value: "Lumbar strain" });
  });

  it("anyone on the matter may mark a fact client-reported or an interpretation", async () => {
    const f = await fact(contract, "From a chat");
    expect(await classifyFact(db, priyaM, f.id, { expectedVersion: f.versionId, classification: "attorney_interpretation", reason: "Sam's reading of the statute" })).toBe("saved");
    expect(await classifyFact(db, priyaM, f.id, { expectedVersion: f.versionId, classification: "client_reported", reason: "x" })).toBe("conflict");
  });

  it("correcting a verified fact's value drops the verification and the source that backed the old value", async () => {
    const f = await fact(contract, "ER note");
    expect(await correctFact(db, priyaM, f.id, { expectedVersion: f.versionId, kind: f.kind, label: f.label, value: "Cervical strain", reason: "Misread" })).toBe("saved");
    expect(await fact(contract, "ER note")).toMatchObject({ value: "Cervical strain", classification: "unresolved", sourceQuote: null });
    // Relabelling a fact that isn't verified keeps its basis and its source.
    const g = await fact(contract, "From a chat");
    expect(await correctFact(db, danaM, g.id, { expectedVersion: g.versionId, kind: g.kind, label: "Timeliness", value: g.value, reason: "Clearer label" })).toBe("saved");
    expect(await fact(contract, "Timeliness")).toMatchObject({ classification: "attorney_interpretation", source: { kind: "chat" } });
  });
});

describe("a verified fact whose name or type is corrected", () => {
  it("is unresolved again: the attorney verified it as it read then", async () => {
    expect(await addFact(db, samM, contract, { kind: "party", label: "Plaintiff", value: "Acme Corp.", sourceQuote: "Acme Corp., plaintiff" })).toBe("ok");
    const f = await fact(contract, "Plaintiff");
    expect(await classifyFact(db, samM, f.id, { expectedVersion: f.versionId, classification: "verified", reason: "Read from the caption" })).toBe("saved");
    const v = await fact(contract, "Plaintiff");
    expect(await correctFact(db, priyaM, v.id, { expectedVersion: v.versionId, kind: v.kind, label: "Defendant", value: v.value, reason: "Wrong side" })).toBe("saved");
    expect(await fact(contract, "Defendant")).toMatchObject({ classification: "unresolved", value: "Acme Corp.", sourceQuote: "Acme Corp., plaintiff" });
  });
});

describe.skipIf(ON_REAL_POSTGRES)("the migration on a database that already has facts", () => {
  it("applies, and gives each fact one baseline version", async () => {
    const { db: old, applyRest } = await createTestDbBefore("20261224004600_fact_versions.sql");
    await seedTestFirm(old);
    await old.query("alter table public.matter_facts disable trigger user");
    await old.query(
      "insert into public.matter_facts (matter_id, workspace_id, kind, label, value, approved_by) values ($1, $3, 'court', 'Court', 'N.D. Cal.', $2), ($1, $3, 'party', 'Buyer', 'Acme', $2)",
      [ridgeway, dana, SEED.firmId],
    );
    await old.query("alter table public.matter_facts enable trigger user");
    await applyRest();
    const rows = await old.query<{ label: string; cause: string; actor: string | null; classification: string }>(
      `select f.label, v.cause, v.actor_id::text as actor, f.classification
       from public.matter_facts f join public.fact_versions v on v.id = f.current_version_id order by f.label`,
    );
    expect(rows.rows).toEqual([
      { label: "Buyer", cause: "baseline", actor: null, classification: "unresolved" },
      { label: "Court", cause: "baseline", actor: null, classification: "unresolved" },
    ]);
    await old.close();
  }, 180_000);
});

describe("retiring a fact", () => {
  it("takes it off the fact sheet, keeps it and its versions, and can bring it back", async () => {
    const f = await fact(contract, "Timeliness");
    expect(await setFactRetired(db, danaM, f.id, { expectedVersion: f.versionId, retired: true, reason: "Not relevant any more" })).toBe("saved");
    expect((await listFacts(db, danaM, contract)).map((x) => x.label)).not.toContain("Timeliness");
    const gone = await fact(contract, "Timeliness");
    expect(gone.retiredAt).not.toBeNull();
    expect((await versions(f.id)).at(-1)).toMatchObject({ cause: "retired", retired: true, reason: "Not relevant any more" });
    // A retired fact isn't corrected or relabelled.
    expect(await correctFact(db, danaM, f.id, { expectedVersion: gone.versionId, kind: f.kind, label: f.label, value: "x", reason: "x" })).toBe("invalid");
    expect(await setFactRetired(db, danaM, f.id, { expectedVersion: gone.versionId, retired: false, reason: "Needed after all" })).toBe("saved");
    expect((await listFacts(db, danaM, contract)).map((x) => x.label)).toContain("Timeliness");
  });

  it("leaves an audit line for a decision, a retirement and a return, with the fact's label only", async () => {
    const rows = await pg.query<{ action: string }>("select action from public.audit_events where matter_id = $1 and action like 'fact.%' order by id", [contract]);
    expect(rows.rows.map((r) => r.action)).toEqual(["fact.classified", "fact.classified", "fact.classified", "fact.retired", "fact.restored"]);
  });
});

describe("the wall", () => {
  it("a walled matter's fact answers like a missing one, and its versions aren't read", async () => {
    const f = await fact(ridgeway, "Seller");
    const missing = "00000000-0000-4000-8000-000000000000";
    for (const id of [f.id, missing]) {
      expect(await correctFact(db, priyaM, id, { expectedVersion: f.versionId, kind: "party", label: "Seller", value: "x", reason: "x" })).toBe("not_allowed");
      expect(await classifyFact(db, priyaM, id, { expectedVersion: f.versionId, classification: "client_reported", reason: "x" })).toBe("not_allowed");
      expect(await setFactRetired(db, priyaM, id, { expectedVersion: f.versionId, retired: true, reason: "x" })).toBe("not_allowed");
    }
    expect(await listFactVersions(db, priyaM, ridgeway)).toEqual([]);
    expect((await db.asMember(priya, (q) => q.query("select 1 from public.fact_versions where matter_id = $1", [ridgeway]))).rows).toEqual([]);
    expect(await listFactVersions(db, danaM, ridgeway)).toHaveLength(1);
  });
});

describe("the baseline for facts that came before versions", () => {
  it("runs twice with no duplicates, invents no approval, and leaves 'last changed' alone", async () => {
    // A fact as it was before this slice: no version at all.
    await pg.query("alter table public.matter_facts alter column current_version_id drop not null");
    await pg.query("alter table public.matter_facts disable trigger user");
    await pg.query(
      "insert into public.matter_facts (matter_id, workspace_id, kind, label, value, approved_by) values ($1, $3, 'court', 'Court', 'N.D. Cal.', $2), ($1, $3, 'party', 'Buyer', 'Acme', $2)",
      [ridgeway, dana, SEED.firmId],
    );
    await pg.query("alter table public.matter_facts enable trigger user");
    expect((await pg.query<{ matter_id: string }>("select matter_id from private.fact_version_gaps()")).rows.map((r) => r.matter_id)).toEqual([ridgeway]);

    // In batches of one, so it stops and starts.
    const run = async () => (await pg.query<{ n: number }>("select private.backfill_fact_versions(1) as n")).rows[0]!.n;
    expect([await run(), await run(), await run(), await run()]).toEqual([1, 1, 0, 0]);
    expect((await pg.query("select 1 from private.fact_version_gaps()")).rows).toEqual([]);

    const court = await fact(ridgeway, "Court");
    expect(court).toMatchObject({ classification: "unresolved", updatedAt: null });
    expect(await versions(court.id, ridgeway)).toEqual([
      expect.objectContaining({ id: court.versionId, seq: 1, cause: "baseline", classification: "unresolved", byName: null, value: "N.D. Cal." }),
    ]);
    const counts = await pg.query<{ facts: number; versions: number }>(
      "select (select count(*)::int from public.matter_facts where matter_id = $1) as facts, (select count(*)::int from public.fact_versions where matter_id = $1 and seq = 1) as versions",
      [ridgeway],
    );
    expect(counts.rows[0]).toEqual({ facts: 3, versions: 3 });
    await pg.query("alter table public.matter_facts alter column current_version_id set not null");
    // A member can't run it.
    await expect(db.asMember(dana, (q) => q.query("select private.backfill_fact_versions(1)"))).rejects.toThrow(/only the database calls this/);
    expect((await db.asMember(dana, (q) => q.query("select * from private.fact_version_gaps()"))).rows).toEqual([]);
  });
});
