import { beforeAll, describe, expect, it } from "vitest";
import {
  addFact,
  claimRecordProcessing,
  classifyFact,
  correctFact,
  correctRecordPageText,
  fileRecord,
  finishRecordProcessing,
  listActivity,
  listFacts,
  listFactVersions,
  recordPageText,
  removeRecord,
  SEED,
  setFactRetired,
  setFactSource,
  writeRecordPages,
  type Actor,
  type FactPassage,
  type FactRow,
  type SpectorDb,
} from "../src";
import { asAnon, asUser, createTestDb, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * Track D: a source for a fact somebody typed in. It's a passage of the matter's own records, checked against the page,
 * and a version of the fact like any other change. A fact can't claim a record any other way.
 */
const { dana, sam, priya } = SEED.people;
const danaM = { userId: dana, firmId: SEED.firmId }; // owner
const samM = { userId: sam, firmId: SEED.firmId }; // attorney
const priyaM = { userId: priya, firmId: SEED.firmId }; // paralegal, walled off from Ridgeway
const contract = SEED.matters.contractDispute;
const ridgeway = SEED.matters.ridgewayAcquisition;

const TEXT = "The dock was inspected in April. The inspector closed the dock on May 2.";
const WORDS = "The inspector closed the dock on May 2.";

let pg: TestPg;
let db: SpectorDb;
let n = 0;

async function record(matter: string, pages: Parameters<typeof writeRecordPages>[2] = [{ pageNo: 1, text: TEXT, textSource: "layer", quality: "ok" }]) {
  n += 1;
  const r = await fileRecord(db, danaM, matter, { name: `Inspection ${n}.pdf`, sha256: (0xfac7 + n).toString(16).padStart(64, "0"), bytes: 100 });
  if (r.outcome !== "filed") throw new Error(r.outcome);
  await claimRecordProcessing(db, r.id);
  await writeRecordPages(db, r.id, pages);
  await finishRecordProcessing(db, r.id);
  return { id: r.id, name: `Inspection ${n}.pdf`, page: async (no = 1) => (await recordPageText(db, danaM, r.id, no))! };
}
const passage = (pageId: string, words = WORDS, text = TEXT): FactPassage => ({ pageId, start: text.indexOf(words), end: text.indexOf(words) + words.length, quote: words });
async function typed(label: string, matter: string = contract, input: Partial<Parameters<typeof addFact>[3]> = {}): Promise<FactRow> {
  expect(await addFact(db, danaM, matter, { kind: "key_date", label, value: "May 2, 2026", ...input })).toBe("ok");
  return fact(label, matter);
}
const fact = async (label: string, matter: string = contract, as: Actor = danaM) => (await listFacts(db, as, matter, { retired: true })).find((f) => f.label === label)!;
const versions = async (id: string, matter: string = contract) => (await listFactVersions(db, danaM, matter)).filter((v) => v.factId === id);
const link = (f: FactRow, p: FactPassage | null, as: Actor = danaM) => setFactSource(db, as, f.id, { expectedVersion: f.versionId, passage: p });
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string }) => e.code);

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
}, 120_000);

describe("linking a typed-in fact to a passage", () => {
  it("keeps the passage's words, its file and its place, as a new version", async () => {
    const r = await record(contract);
    const before = await typed("Dock closed");
    expect(await link(before, passage((await r.page()).id), samM)).toBe("saved");
    const after = await fact("Dock closed");
    const start = TEXT.indexOf(WORDS);
    const source = { kind: "record", ref: `/matters/${contract}/records/${r.id}?p=1&s=${start}-${start + WORDS.length}&r=1#passage`, title: r.name };
    expect(after).toMatchObject({ value: "May 2, 2026", classification: "unresolved", sourceQuote: WORDS, source });
    expect(after.updatedAt).not.toBeNull();
    expect((await versions(before.id)).map((v) => [v.seq, v.cause, v.reason, v.source])).toEqual([
      [1, "created", null, null],
      [2, "sourced", null, source],
    ]);
    // On the matter's trail by its label: neither the passage nor the file's name.
    const line = (await listActivity(db, danaM, contract)).find((a) => a.action === "fact.sourced")!;
    expect(line.detail).toMatchObject({ label: "Dock closed" });
    expect(JSON.stringify(line.detail)).not.toMatch(/inspector|Inspection/);
  });

  it("lets an attorney mark it verified, which a typed-in fact can't be", async () => {
    const r = await record(contract);
    await typed("Dock shut");
    const verify = async (as: Actor) => classifyFact(db, as, (await fact("Dock shut")).id, { expectedVersion: (await fact("Dock shut")).versionId, classification: "verified", reason: "Read the report" });
    expect(await verify(samM)).toBe("needs_source");
    expect(await link(await fact("Dock shut"), passage((await r.page()).id), priyaM)).toBe("saved");
    expect(await verify(priyaM)).toBe("needs_attorney");
    expect(await verify(samM)).toBe("saved");
    expect(await fact("Dock shut")).toMatchObject({ classification: "verified", source: { title: r.name } });
  });

  it("another passage takes its place, or it's taken off, and a verified fact is then unresolved", async () => {
    const [first, second] = [await record(contract), await record(contract)];
    let f = await typed("Dock closing");
    const verified = async () => {
      expect(await classifyFact(db, samM, f.id, { expectedVersion: (await fact("Dock closing")).versionId, classification: "verified", reason: "Checked" })).toBe("saved");
      f = await fact("Dock closing");
    };
    expect(await link(f, passage((await first.page()).id))).toBe("saved");
    await verified();
    // The same passage again changes nothing, and the fact stays verified.
    expect(await link(f, passage((await first.page()).id))).toBe("invalid");
    // The same words in another record are another source: the fact counts as changed.
    const was = f.updatedAt;
    expect(await link(f, passage((await second.page()).id))).toBe("saved");
    f = await fact("Dock closing");
    expect(f).toMatchObject({ classification: "unresolved", source: { title: second.name } });
    expect(Date.parse(f.updatedAt!)).toBeGreaterThan(Date.parse(was!));
    await verified();
    expect(await link(f, null)).toBe("saved");
    f = await fact("Dock closing");
    expect(f).toMatchObject({ value: "May 2, 2026", classification: "unresolved", sourceQuote: null, source: null });
    expect(await link(f, null)).toBe("invalid");
    expect((await versions(f.id)).map((v) => v.cause)).toEqual(["created", "sourced", "classified", "sourced", "classified", "unsourced"]);
  });

  it("goes when the value is corrected, and can be linked again", async () => {
    const r = await record(contract);
    const p = passage((await r.page()).id);
    await typed("Dock reopened");
    expect(await link(await fact("Dock reopened"), p)).toBe("saved");
    let f = await fact("Dock reopened");
    // A new label keeps it; a new value doesn't.
    expect(await correctFact(db, danaM, f.id, { expectedVersion: f.versionId, kind: f.kind, label: "Dock closed again", value: f.value, reason: "Clearer" })).toBe("saved");
    f = await fact("Dock closed again");
    expect(f.source?.title).toBe(r.name);
    expect(await correctFact(db, danaM, f.id, { expectedVersion: f.versionId, kind: f.kind, label: f.label, value: "May 3, 2026", reason: "Typo" })).toBe("saved");
    f = await fact("Dock closed again");
    expect(f).toMatchObject({ source: null, sourceQuote: null });
    expect(await link(f, p)).toBe("saved");
  });
});

describe("what isn't linked", () => {
  it("words that aren't at that place on the page now", async () => {
    const r = await record(contract);
    const page = await r.page();
    const f = await typed("Moved");
    const p = passage(page.id);
    expect(await link(f, { ...p, quote: "The inspector opened the dock on May 2." })).toBe("moved");
    expect(await link(f, { ...p, start: p.start - 1, end: p.end - 1 })).toBe("moved");
    expect(await link(f, { ...p, start: 5000, end: 5000 + WORDS.length })).toBe("moved");
    // Corrected while somebody was choosing.
    expect(await correctRecordPageText(db, danaM, { pageId: page.id, revision: 1, text: `Corrected. ${TEXT}`, reason: "A word was missed" })).toBe("saved");
    expect(await link(f, p)).toBe("moved");
    const now = `Corrected. ${TEXT}`;
    expect(await link(f, passage(page.id, WORDS, now))).toBe("saved");
    expect((await fact("Moved")).source!.ref).toMatch(/&r=2#passage$/);
  });

  it("is linked on a page with emoji, before the passage, in it and after it", async () => {
    const text = `Sam: \u{1F6A2} is in. Dana: \u{1F44D} ship it \u{1F6A2} on May 2. Sam: done \u{1F389}`;
    const page = await (await record(contract, [{ pageNo: 1, text, textSource: "layer", quality: "ok" }])).page();
    for (const [label, words] of [["Ahead", "Sam:"], ["Behind", "on May 2."], ["Inside", "ship it \u{1F6A2} on May 2"], ["Only", "\u{1F389}"]] as const) {
      const f = await typed(label);
      const p = passage(page.id, words, text);
      expect(await link(f, { ...p, start: p.start + 1, end: p.end + 1 })).toBe("moved");
      expect(await link(f, p)).toBe("saved");
      const { source, sourceQuote } = await fact(label);
      expect(sourceQuote).toBe(words);
      // The place in the link is the viewer's: these words are there as the browser counts.
      const [, start, end] = /[?&]s=(\d+)-(\d+)&/.exec(source!.ref!)!;
      expect(text.slice(Number(start), Number(end))).toBe(words);
    }
  });

  it("nothing, a blank, a span that isn't one, or more than a fact holds", async () => {
    const long = "word ".repeat(300);
    const r = await record(contract, [{ pageNo: 1, text: `${long}\n   \nend`, textSource: "layer", quality: "ok" }]);
    const id = (await r.page()).id;
    const f = await typed("Bad spans");
    const at = long.length;
    for (const p of [
      { pageId: id, start: 0, end: 0, quote: "" },
      { pageId: id, start: 4, end: 2, quote: "wo" },
      { pageId: id, start: -1, end: 3, quote: "wor" },
      { pageId: id, start: at, end: at + 4, quote: "\n   " },
      { pageId: id, start: 0, end: 1001, quote: long.slice(0, 1001) },
      { pageId: "not-a-page", start: 0, end: 4, quote: "word" },
    ])
      expect(await link(f, p)).toBe("invalid");
    expect(await link(f, { pageId: id, start: 0, end: 1000, quote: long.slice(0, 1000) })).toBe("saved");
  });

  it("a page of another matter, of a removed record, or with no text of its own", async () => {
    const [elsewhere, gone, pages] = [
      await record(ridgeway),
      await record(contract),
      await record(contract, [
        { pageNo: 1, text: TEXT, textSource: "layer", quality: "ok" },
        { pageNo: 2, text: TEXT, textSource: "layer", quality: "duplicate", qualityReason: "Repeats page 1", duplicateOfPage: 1 },
      ]),
    ];
    const f = await typed("No page");
    expect(await link(f, passage((await elsewhere.page()).id))).toBe("no_page");
    const page = await gone.page();
    expect(await removeRecord(db, danaM, gone.id)).toBe("ok");
    expect(await link(f, passage(page.id))).toBe("no_page");
    expect(await link(f, passage((await pages.page(2)).id))).toBe("no_page");
    expect(await link(f, passage(SEED.firmId))).toBe("no_page");
    expect(await versions(f.id)).toHaveLength(1);
  });

  it("a fact that came with its source, and one that's retired", async () => {
    const p = passage((await (await record(contract)).page()).id);
    const chat = await typed("From a chat", contract, { source: { kind: "chat", ref: "/chats/x", title: "A chat" } });
    const quoted = await typed("From a document", contract, { sourceQuote: "Closed on May 2" });
    for (const f of [chat, quoted]) {
      expect(await link(f, p)).toBe("has_source");
      expect(await link(f, null)).toBe("has_source");
    }
    const f = await typed("Gone");
    expect(await setFactRetired(db, danaM, f.id, { expectedVersion: f.versionId, retired: true, reason: "Duplicate" })).toBe("saved");
    expect(await link(await fact("Gone"), p)).toBe("invalid");
  });

  it("of two people linking at once, one wins and the other gets a conflict", async () => {
    const [a, b] = [await record(contract), await record(contract)];
    const f = await typed("Two at once");
    const said = await Promise.all([link(f, passage((await a.page()).id), danaM), link(f, passage((await b.page()).id), samM)]);
    expect(said.sort()).toEqual(["conflict", "saved"]);
    expect(await versions(f.id)).toHaveLength(2);
  });
});

describe("who can, and no other way", () => {
  it("a walled matter's fact answers like a missing one, and nobody signed out can ask", async () => {
    const r = await record(ridgeway);
    const f = await typed("Behind the wall", ridgeway);
    const p = passage((await r.page()).id);
    expect(await link(f, p, priyaM)).toBe("not_allowed");
    expect(await setFactSource(db, danaM, SEED.firmId, { expectedVersion: f.versionId, passage: p })).toBe("not_allowed");
    expect(await versions(f.id, ridgeway)).toHaveLength(1);
    expect(await link(f, p, samM)).toBe("saved");
    expect(await code(asAnon(pg, (tx) => tx.query("select public.fact_set_source($1, $2, null, null, null, null)", [f.id, f.versionId])))).toBe("42501");
  });

  it("somebody a matter is shared with to view can't link one", async () => {
    const team = (
      await pg.query<{ id: string }>("insert into public.matters (workspace_id, client_id, name, access, created_by) values ($1, $2, 'Kept to its team', 'team', $3) returning id", [
        SEED.firmId,
        SEED.clients.bellhaven,
        dana,
      ])
    ).rows[0]!.id;
    const r = await record(team);
    const f = await typed("Shared to view", team);
    expect(await fact("Shared to view", team, priyaM)).toBeUndefined();
    await pg.query(
      "insert into public.access_grants (workspace_id, grantee_id, matter_id, level, granted_by, ends_at) values ($1, $2, $3, 'viewer', $4, now() + interval '1 day')",
      [SEED.firmId, priya, team, dana],
    );
    expect(await fact("Shared to view", team, priyaM)).toBeDefined();
    await expect(link(f, passage((await r.page()).id), priyaM)).rejects.toMatchObject({ code: "42501", message: "You can view this matter, not change it." });
    expect(await versions(f.id, team)).toHaveLength(1);
  });

  it("a fact can't be added with a record as its source, and its source can't be written directly", async () => {
    const insert = (who: string) =>
      asUser(pg, who, (tx) =>
        tx.query(
          "insert into public.matter_facts (matter_id, kind, label, value, approved_by, source_kind, source_ref, source_title) values ($1, 'other', 'Forged', 'x', $2, 'record', '/matters/x', 'Report.pdf')",
          [contract, who],
        ),
      );
    expect(await code(insert(dana))).toBe("23514");
    const f = await typed("Direct");
    expect(await code(asUser(pg, dana, (tx) => tx.query("update public.matter_facts set source_kind = 'record', source_ref = 'r', source_title = 't' where id = $1", [f.id])))).toBe("42501");
    // Not even the database's owner, unless a version says it.
    expect(await code(pg.query("update public.matter_facts set source_kind = 'record', source_ref = 'r', source_title = 't' where id = $1", [f.id]))).toBe("23514");
    const v = await code(
      pg.transaction(async (tx) => {
        await tx.query(
          `insert into public.fact_versions (id, fact_id, workspace_id, matter_id, seq, prior_version_id, kind, label, value, classification, source_kind, source_ref, source_title, cause, actor_id)
           select '00000000-0000-4000-8000-00000000fac7', id, workspace_id, matter_id, 2, current_version_id, kind, label, value, classification, 'record', 'one', 't', 'sourced', $2 from public.matter_facts where id = $1`,
          [f.id, dana],
        );
        await tx.query("update public.matter_facts set source_kind = 'record', source_ref = 'another', source_title = 't', current_version_id = '00000000-0000-4000-8000-00000000fac7' where id = $1", [f.id]);
      }),
    );
    expect(v).toBe("23514");
    expect(await versions(f.id)).toHaveLength(1);
  });
});
