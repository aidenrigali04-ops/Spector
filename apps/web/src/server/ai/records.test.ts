import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { confirmClientInstruction, logOfferEvent, openLocalDb, openNegotiation, recordCounselNote, SEED, seedLocalFirm, type LocalDb } from "@spector/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { firmRecords, RECORDS_MAX, type FirmRecords, type RecordsAsk } from "./records";

/**
 * The firm's records an AI feature reads, against a local Postgres with the real migrations and the seeded firm. Dana owns
 * it; Priya is a paralegal who can't see billing, and is walled off Ridgeway.
 */

let db: LocalDb;
let dir: string;
const { dana, priya, sam } = SEED.people;
const { bellhaven, ridgeway } = SEED.clients;
const { contractDispute, leaseRenewal, ridgewayAcquisition } = SEED.matters;
const read = (who: string, ask: Partial<RecordsAsk> = {}) => firmRecords(db, { userId: who, firmId: SEED.firmId }, { scopes: [{ matterId: contractDispute }], words: "What do they owe us?", ...ask });
const kinds = (got: FirmRecords) => new Set(got.records.map((r) => r.kind));
const one = (got: FirmRecords, title: string) => got.records.find((r) => r.title.startsWith(title));
const all = (got: FirmRecords) => JSON.stringify(got);
const server = (sql: string, params: unknown[] = []) => db.asServer((q) => q.query<{ id: string }>(sql, params));

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-ai-records-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
}, 180_000);
afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("what's read for a document filed to a matter", () => {
  it("is what the firm has on it and its client, each with what it is, whose, and where it opens", async () => {
    const got = await read(dana);
    expect(got.notRead).toEqual([]);
    expect(got.clientIds).toEqual([bellhaven]);
    expect(got.today).toMatch(/^\w+day, \w+ \d{1,2}, \d{4}$/);
    expect([...kinds(got)]).toEqual(expect.arrayContaining(["matter", "client", "contacts", "agreement", "invoice", "unbilled", "event", "document"]));
    expect(one(got, "Engagement letter")).toMatchObject({ kind: "agreement", of: "Matter 2026-0001 Bellhaven contract dispute", href: expect.stringMatching(/^\/agreements\//) });
    expect(one(got, "Engagement letter")!.text).toContain("currently $450 per hour");
    expect(one(got, "People at Bellhaven")!.text).toContain("Marcus Hale, General counsel, marcus.hale@example.com");
    expect(one(got, "Demand letter to Coastline")!.text).toContain("within 14 days of this letter");
    for (const r of got.records) expect(r.href).toMatch(/^\/(agreements|calendar|clients|docs|invoices|matters|meetings)(\/|$)/);
  });

  it("says what is owed on an invoice only while it's owed", async () => {
    const got = await read(dana);
    const invoice = (status: string) => got.records.find((r) => r.kind === "invoice" && r.text.startsWith(`Status: ${status}`))!.text;
    expect(invoice("open")).toMatch(/Still owed: \$[\d,.]+\./);
    expect(invoice("void")).toContain("nothing is owed on it");
    expect(invoice("void")).not.toContain("Still owed");
    expect(invoice("draft")).not.toContain("Still owed");
  });

  it("leaves out the document that's open, and the client's other matters", async () => {
    const open = one(await read(dana), "Demand letter to Coastline")!.href.split("/").at(-1)!;
    const got = await read(dana, { except: open });
    expect(one(got, "Demand letter to Coastline")).toBeUndefined();
    expect(got.records.every((r) => !r.of.includes("2026-0002"))).toBe(true);
  });

  it("fits what one prompt can take, and says when something was left out", async () => {
    const many = [leaseRenewal, SEED.firmId, dana];
    await server("insert into public.matter_facts (matter_id, workspace_id, kind, label, value, approved_by) select $1, $2, 'other', 'Long fact ' || n, repeat('x', 480), $3 from generate_series(1, 40) n", many);
    await server("insert into public.activities (matter_id, workspace_id, client_id, kind, body, created_by) select $1, $2, (select client_id from public.matters where id = $1), 'note', 'Long note ' || n || repeat(' y', 400), $3 from generate_series(1, 25) n", many);
    const got = await read(dana, { scopes: [{ matterId: leaseRenewal }] });
    expect(got.records.reduce((n, r) => n + r.text.length, 0)).toBeLessThan(RECORDS_MAX);
    expect(got.notRead).toContain("There was more on file than Spector could read at once. Name what you need for a closer look.");
    await server("delete from public.matter_facts where matter_id = $1", [leaseRenewal]);
    await server("delete from public.activities where body like 'Long note %'");
  });
});

describe("what's read for something filed to a client and no matter", () => {
  it("is the client's own records and its open matters'", async () => {
    const got = await read(dana, { scopes: [{ clientId: bellhaven }] });
    expect(got.records[0]).toMatchObject({ kind: "client", title: "Bellhaven Marine Supply Inc." });
    expect(new Set(got.records.map((r) => r.of))).toEqual(new Set(["Client Bellhaven Marine Supply Inc.", expect.stringContaining("2026-0001"), expect.stringContaining("2026-0002")]));
  });
});

describe("who may read what", () => {
  it("gives someone who can't see billing no invoice and no unbilled work, and doesn't say so", async () => {
    const got = await read(priya);
    expect(kinds(got).has("agreement")).toBe(true);
    expect(kinds(got).has("invoice")).toBe(false);
    expect(kinds(got).has("unbilled")).toBe(false);
    expect(got.notRead).toEqual([]);
  });

  it("reads a client named in the question, and is silent about one behind a wall, as about one that isn't there", async () => {
    const words = "How does this compare with Ridgeway's agreement?";
    const got = await read(dana, { words });
    expect(got.clientIds.sort()).toEqual([bellhaven, ridgeway].sort());
    const walled = await read(priya, { words });
    const nobody = await read(priya, { words: words.replace("Ridgeway", "Nobody") });
    expect(all(walled)).not.toMatch(/ridgeway/i);
    expect(walled).toEqual(nobody);
    // The scope itself, asked for by its id.
    expect(await read(priya, { scopes: [{ clientId: ridgeway }], words: "Hello" })).toMatchObject({ records: [], notRead: [], clientIds: [] });
  });

  it("never reads a client who said no to AI use, and says whose records weren't read", async () => {
    await server("update public.clients set ai_consent = false where id = $1", [ridgeway]);
    const got = await read(dana, { words: "How does this compare with Ridgeway's agreement?" });
    expect(got.clientIds).toEqual([bellhaven]);
    expect(got.notRead).toEqual([expect.stringMatching(/^Ridgeway.* declined AI use, so Spector didn't read their records\.$/)]);
    expect(got.records.some((r) => /ridgeway/i.test(r.of))).toBe(false);
    await server("update public.clients set ai_consent = null where id = $1", [ridgeway]);
  });
});

describe("names in the words", () => {
  it("are a client by how its name starts, a contact, or a matter by its number, and not a word a document capitalizes", async () => {
    const from = async (words: string) => (await read(dana, { scopes: [], words })).clientIds;
    expect(await from("Does Bellhaven owe us anything?")).toEqual([bellhaven]);
    expect(await from("What did Marcus Hale sign?")).toEqual([bellhaven]);
    expect(await from("What is due on 2026-0001?")).toEqual([bellhaven]);
    expect(await from("What does the Lease say about Tenant's Rent, and who is Marcus?")).toEqual([]);
  });

  it("are those of the questions before it too: a follow-up names nobody", async () => {
    const words = "And when is it due?";
    expect((await read(dana, { words })).clientIds).toEqual([bellhaven]);
    const got = await read(dana, { words, earlier: ["What does Ridgeway owe us?", "Is any of it late?"] });
    expect(got.clientIds.sort()).toEqual([bellhaven, ridgeway].sort());
    expect(await read(priya, { words, earlier: ["What does Ridgeway owe us?"] })).toEqual(await read(priya, { words }));
  });

  it("that two clients share are asked about", async () => {
    await server("insert into public.clients (workspace_id, name, kind, created_by) values ($1, 'Bellhaven Holdings', 'organization', $2)", [SEED.firmId, dana]);
    const got = await read(dana, { words: "What does Bellhaven owe?" });
    expect(got.notRead).toEqual(["More than one client or matter is called “Bellhaven”. Say which one to read its records."]);
    // Asked about once, not with every question after it.
    expect((await read(dana, { words: "And when is it due?", earlier: ["What does Bellhaven owe?"] })).notRead).toEqual([]);
    expect((await read(dana, { words: "What does Bellhaven Holdings owe?" })).clientIds).toHaveLength(2);
    await server("delete from public.clients where name = 'Bellhaven Holdings'");
  });
});

describe("documents they brought in", () => {
  const make = async (client: string, matter: string | null, title: string, text: string) =>
    (
      await server("insert into public.documents (workspace_id, client_id, matter_id, title, content, body_text, owner_id, created_by) values ($1, $2, $3, $4, '{\"type\":\"doc\"}', $5, $6, $6) returning id::text as id", [
        SEED.firmId, client, matter, title, text, dana,
      ])
    ).rows[0]!.id;

  it("are read first, whoever's they are, and nothing else of that client is for it", async () => {
    const id = await make(ridgeway, ridgewayAcquisition, "Ridgeway term sheet", "The price is $2,400,000.");
    const got = await read(dana, { documents: [id] });
    expect(got.records[0]).toMatchObject({ kind: "document", title: "Ridgeway term sheet", href: `/docs/${id}`, text: expect.stringContaining("The price is $2,400,000.") });
    expect(got.records[0]!.of).toMatch(/^Matter .*Ridgeway/);
    expect(got.records.filter((r) => /ridgeway/i.test(r.of))).toHaveLength(1);
    expect(got.clientIds.sort()).toEqual([bellhaven, ridgeway].sort());
    // One that's filed here is read once.
    const own = await make(bellhaven, contractDispute, "Our outline", "Points for the reply.");
    expect((await read(dana, { documents: [own] })).records.filter((r) => r.title === "Our outline")).toHaveLength(1);
  });

  it("aren't, behind a wall, in the trash or of a client who declined AI use", async () => {
    const id = await make(ridgeway, ridgewayAcquisition, "Ridgeway side letter", "Do not circulate.");
    const walled = await read(priya, { documents: [id] });
    const missing = await read(priya, { documents: ["0badc0de-0000-4000-8000-000000000000"] });
    expect(walled).toEqual(missing);
    expect(walled.notRead).toEqual(["A document you brought in isn't available any more, so it wasn't read."]);
    await server("update public.clients set ai_consent = false where id = $1", [ridgeway]);
    const declined = await read(dana, { scopes: [], words: "Hello", documents: [id] });
    expect(declined).toMatchObject({ records: [], clientIds: [], notRead: [expect.stringMatching(/^Ridgeway.* declined AI use/)] });
    await server("update public.clients set ai_consent = null where id = $1", [ridgeway]);
    await server("update public.documents set deleted_at = now() where id = $1", [id]);
    expect((await read(dana, { documents: [id] })).notRead).toEqual(missing.notRead);
  });
});

describe("what is never read", () => {
  it("is a client's instruction or counsel's note on an offer: only what went across the table", async () => {
    const actor = { userId: sam, firmId: SEED.firmId };
    const opened = await openNegotiation(db, actor, contractDispute, { title: "Settlement with Coastline", counterparty: "Coastline Freight Co." });
    if (opened.outcome !== "ok") throw new Error(opened.outcome);
    const revision = await logOfferEvent(db, actor, opened.id, { kind: "offer", madeBy: "theirs", amountCents: 4_000_000, source: "Letter", note: "They sounded nervous" });
    expect(revision.outcome).toBe("ok");
    expect((await recordCounselNote(db, actor, opened.id, { kind: "assessment", againstRevision: 1, body: "Worth twice that" })).outcome).toBe("ok");
    expect((await confirmClientInstruction(db, actor, opened.id, { answersRevision: 1, instruction: "counter", detail: "Would take sixty thousand", counterCents: 6_000_000, givenAt: new Date(Date.now() - 1000).toISOString(), channel: "phone", speaker: "Marcus Hale" })).outcome).toBe("ok");
    const got = await read(dana);
    expect(one(got, "Settlement with Coastline")).toMatchObject({ kind: "offer", text: expect.stringMatching(/^With: Coastline Freight Co\.\n.*offer by the other side, \$40,000/) });
    for (const secret of ["nervous", "twice that", "sixty thousand", "60,000"]) expect(all(got)).not.toContain(secret);
  });

  it("is a private meeting note, the asker's own included", async () => {
    const { rows } = (await server(
      `insert into public.meeting_sessions (workspace_id, title, client_id, matter_id, starts_at, ends_at, time_zone, organizer_id, created_by)
       values ($1, 'Strategy call', $2, $3, now() - interval '1 day', now() - interval '23 hours', 'America/New_York', $4, $4) returning id`,
      [SEED.firmId, bellhaven, contractDispute, dana],
    )) as { rows: { id: string }[] };
    const note = (body: string, visibility: string, by: string) =>
      server("insert into public.meeting_notes (session_id, workspace_id, author_id, body, visibility) values ($1, $2, $3, $4, $5)", [rows[0]!.id, SEED.firmId, by, body, visibility]);
    await note("Marcus can travel in March.", "matter", sam);
    await note("I doubt the logs.", "private", dana);
    const got = await read(dana);
    expect(one(got, "Strategy call")).toMatchObject({ kind: "meeting", href: `/meetings/${rows[0]!.id}`, text: expect.stringContaining("Marcus can travel in March.") });
    expect(all(got)).not.toContain("doubt the logs");
  });
});

describe("a read that fails", () => {
  it("is named, and the rest still answer", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = new Proxy(db, {
      get: (target, name) =>
        name === "asMember"
          ? (user: string, fn: (q: unknown) => Promise<unknown>) =>
              target.asMember(user, (q) => fn({ query: (sql: string, params: unknown[]) => (sql.includes("public.agreements a") ? Promise.reject(new Error("down")) : q.query(sql, params)) }))
          : Reflect.get(target, name),
    });
    const got = await firmRecords(broken, { userId: dana, firmId: SEED.firmId }, { scopes: [{ matterId: contractDispute }], words: "What did we agree?" });
    expect(got.notRead).toEqual(["Agreements couldn't be read right now."]);
    expect(kinds(got).has("agreement")).toBe(false);
    expect(kinds(got).has("invoice")).toBe(true);
    vi.restoreAllMocks();
  });
});
