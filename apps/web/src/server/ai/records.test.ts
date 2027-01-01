import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { confirmClientInstruction, logOfferEvent, openLocalDb, openNegotiation, recordCounselNote, SEED, seedLocalFirm, type LocalDb } from "@spector/db";
import { CHECKED_RECORDS } from "@spector/core/docs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { firmRecords, RECORDS_MAX, type FirmRecords, type RecordsAsk } from "./records";

/** Matters are numbered by the year they are opened in. */
const YEAR = new Date().getUTCFullYear();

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
const MORE = "There was more on file than Spector could read at once. It read what's closest to your words.";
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

describe("what a document is checked against", () => {
  const checked = (ask: Partial<RecordsAsk> = {}) => read(dana, { words: "", bearOn: "hourly rate 450 retainer", kinds: CHECKED_RECORDS, ...ask });

  it("is the kinds of record asked for and no others, with nothing said of the ones left out", async () => {
    const got = await checked();
    const read = [...kinds(got)];
    expect(read).toEqual(expect.arrayContaining(["matter", "client", "contacts", "agreement", "invoice", "event"]));
    expect(read.filter((kind) => !CHECKED_RECORDS.includes(kind))).toEqual([]);
    expect(got.notRead.join(" ")).not.toMatch(/note|meeting|document/i);
    expect(kinds(await checked({ kinds: ["unbilled"] }))).toEqual(new Set(["unbilled"]));
  });

  it("is what's so now: no draft, nothing void or expired, and what to know of the rest", async () => {
    const seen = async (ask: Partial<RecordsAsk> = {}) => (await checked(ask)).records;
    const add = (title: string, status: string) =>
      server(
        `insert into public.agreements (workspace_id, client_id, matter_id, title, status, body_text, owner_id, created_by, sent_at, voided_at)
         values ($1, $2, $3, $4, $5, 'The hourly rate is $450.', $6, $6, case when $5 <> 'draft' then now() end, case when $5 = 'voided' then now() end) returning id`,
        [SEED.firmId, bellhaven, contractDispute, title, status, dana],
      );
    for (const status of ["draft", "voided", "expired", "declined"]) await add(`Now ${status}`, status);
    await add("Now sent", "sent");
    try {
      const records = await seen();
      expect(records.filter((r) => r.title.startsWith("Now")).map((r) => [r.title, r.mark])).toEqual([["Now sent", "Not signed by everyone yet"]]);
      expect(records.find((r) => r.title.startsWith("Engagement letter"))).not.toHaveProperty("mark");
      expect(records.filter((r) => r.kind === "invoice").every((r) => !/^Status: (?:draft|void)/.test(r.text))).toBe(true);
      // A question about the matter is still answered from all of them.
      const all = (await read(dana)).records;
      expect(Object.fromEntries(all.filter((r) => r.title.startsWith("Now")).map((r) => [r.title, r.mark]))).toEqual({
        "Now draft": "Draft",
        "Now voided": "Voided",
        "Now expired": "Expired",
        "Now declined": "Declined",
        "Now sent": "Not signed by everyone yet",
      });
    } finally {
      await server("delete from public.agreements where title like 'Now %'");
    }
  });

  it("reads the calendar two months back and a year ahead, and says when an agreement was read in part", async () => {
    const days = [-10, 30, 90, 300];
    for (const n of days)
      await server(
        `insert into public.events (workspace_id, title, client_id, matter_id, organizer_id, created_by, starts_at, ends_at, time_zone)
         values ($1, $2, $3, $4, $5, $5, now() + make_interval(days => $6), now() + make_interval(days => $6, hours => 1), 'America/New_York') returning id`,
        [SEED.firmId, `Hearing ${n} days on`, bellhaven, contractDispute, dana, n],
      );
    await server(
      `insert into public.agreements (workspace_id, client_id, matter_id, title, status, body_text, owner_id, created_by, sent_at) values ($1, $2, $3, 'Long lease', 'sent', $4, $5, $5, now()) returning id`,
      [SEED.firmId, bellhaven, contractDispute, Array.from({ length: 300 }, (_, i) => `Section ${i}. The parties shall keep records of the work in part ${i}.`).join("\n"), dana],
    );
    try {
      const got = await checked({ kinds: ["event", "agreement"] });
      expect(got.records.filter((r) => r.title.startsWith("Hearing ")).map((r) => r.title).toSorted()).toEqual(days.map((n) => `Hearing ${n} days on`).toSorted());
      expect(got.notRead).toEqual([expect.stringMatching(/^Only the parts of .*“Long lease”.* closest to the document were read/)]);
      const asked = await read(dana, { kinds: ["event"] });
      expect(asked.records.filter((r) => r.title.startsWith("Hearing ")).map((r) => r.title)).toEqual(["Hearing 30 days on"]);
    } finally {
      await server("delete from public.events where title like 'Hearing %'");
      await server("delete from public.agreements where title = 'Long lease'");
    }
  });

  it("looks up nobody the document's figures come with", async () => {
    const got = await checked({ bearOn: `Ridgeway ${YEAR}-0003 pays 450` });
    expect(all(got)).not.toMatch(/ridgeway/i);
  });
});

describe("what's read for a document filed to a matter", () => {
  it("is what the firm has on it and its client, each with what it is, whose, and where it opens", async () => {
    const got = await read(dana);
    expect(got.notRead).toEqual([]);
    expect(got.clientIds).toEqual([bellhaven]);
    expect(got.today).toMatch(/^\w+day, \w+ \d{1,2}, \d{4}$/);
    expect([...kinds(got)]).toEqual(expect.arrayContaining(["matter", "client", "contacts", "agreement", "invoice", "unbilled", "event", "document"]));
    expect(one(got, "Engagement letter")).toMatchObject({ kind: "agreement", of: `Matter ${YEAR}-0001 Bellhaven contract dispute`, href: expect.stringMatching(/^\/agreements\//) });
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
    expect(got.records.every((r) => !r.of.includes(`${YEAR}-0002`))).toBe(true);
  });

  it("fits what one prompt can take, and says when something was left out", async () => {
    const many = [leaseRenewal, SEED.firmId, dana];
    await server("insert into public.matter_facts (matter_id, workspace_id, kind, label, value, approved_by) select $1, $2, 'other', 'Long fact ' || n, repeat('x', 480), $3 from generate_series(1, 40) n", many);
    await server("insert into public.activities (matter_id, workspace_id, client_id, kind, body, created_by) select $1, $2, (select client_id from public.matters where id = $1), 'note', 'Long note ' || n || repeat(' y', 400), $3 from generate_series(1, 25) n", many);
    const got = await read(dana, { scopes: [{ matterId: leaseRenewal }] });
    expect(got.records.reduce((n, r) => n + r.text.length, 0)).toBeLessThan(RECORDS_MAX);
    expect(got.notRead).toContain(MORE);
    // What the words look for is what's kept.
    const last = await read(dana, { scopes: [{ matterId: leaseRenewal }], words: "What does the renewal letter propose?" });
    expect(kinds(last)).toEqual(expect.objectContaining(new Set(["matter", "client", "fact"])));
    await server("delete from public.matter_facts where matter_id = $1", [leaseRenewal]);
    await server("delete from public.activities where body like 'Long note %'");
  });
});

describe("what a record says", () => {
  const paragraph = (...content: unknown[]) => ({ type: "doc", content: [{ type: "paragraph", content }] });
  const document = (title: string, content: unknown, text: string) =>
    server("insert into public.documents (workspace_id, client_id, matter_id, title, content, body_text, owner_id, created_by, updated_by) values ($1, $2, $3, $4, $5::jsonb, $6, $7, $7, $7)", [
      SEED.firmId, bellhaven, contractDispute, title, JSON.stringify(content), text, dana,
    ]);

  it("is a document as it stands, without the words someone only suggested", async () => {
    const mark = (type: string) => [{ type, attrs: { id: 1 } }];
    await document(
      "Standstill terms",
      paragraph({ type: "text", text: "Coastline pays " }, { type: "text", text: "$48,000", marks: mark("deletion") }, { type: "text", text: "$30,000", marks: mark("insertion") }, { type: "text", text: " in March." }),
      "Coastline pays $48,000$30,000 in March.",
    );
    const text = one(await read(dana), "Standstill terms")!.text;
    expect(text).toContain("Coastline pays $48,000 in March.");
    expect(text).not.toContain("30,000");
    expect(text).toContain("Suggested changes: some are open, and aren't in this text.");
    expect(one(await read(dana), "Demand letter to Coastline")!.text).not.toContain("Suggested changes");
    await server("delete from public.documents where title = 'Standstill terms'");
  });

  it("is a file's page with how it was read, when it wasn't read well", async () => {
    const [file] = (
      await server(
        `insert into public.evidence_files (matter_id, name, sha256, bytes, content_type, storage_path, uploaded_by, status)
         values ($1, 'Harbor log.pdf', encode(sha256('harbor log'::bytea), 'hex'), 1000, 'application/pdf', '', $2, 'ready') returning id`,
        [contractDispute, dana],
      )
    ).rows;
    for (const [no, quality] of [[1, "ok"], [2, "low_confidence"]] as const)
      await server(
        `insert into public.evidence_pages (file_id, workspace_id, matter_id, page_no, text, text_source, quality, quality_reason)
         select id, workspace_id, matter_id, $2, 'The harbor master logged the barge Osprey at berth ' || $2::int, 'ocr', $3, case when $3 = 'ok' then null else 'Handwriting' end from public.evidence_files where id = $1`,
        [file!.id, no, quality],
      );
    // One nobody could read, typed in since, as the database takes it.
    await db.asServer(async (q) => {
      const { rows: [page] } = await q.query<{ id: string }>(
        `insert into public.evidence_pages (file_id, workspace_id, matter_id, page_no, text, text_source, quality, quality_reason)
         select id, workspace_id, matter_id, 3, '', 'none', 'unreadable', 'Too faint' from public.evidence_files where id = $1 returning id`,
        [file!.id],
      );
      await q.query("select set_config('spector.page_typing', $1, true)", [page!.id]);
      await q.query("update public.evidence_pages set text = 'The harbor master logged the barge Osprey at berth 3', text_source = 'typed', quality = 'typed', text_revision = text_revision + 1 where id = $1", [page!.id]);
    });
    try {
      const got = await read(dana, { words: "When was the barge Osprey logged?" });
      expect(got.records.filter((r) => r.kind === "page").map((r) => [r.title, r.mark]).toSorted()).toEqual([
        ["Harbor log.pdf, page 1", undefined],
        ["Harbor log.pdf, page 2", "Needs review"],
        // Said once, in the title the model is given too.
        ["Harbor log.pdf, page 3, typed by a person", undefined],
      ]);
      // The viewer opens on that page.
      expect(one(got, "Harbor log.pdf, page 2")!.href).toBe(`/matters/${contractDispute}/records/${file!.id}?p=2`);
    } finally {
      await server("delete from public.evidence_pages where file_id = $1", [file!.id]);
      await server("delete from public.evidence_files where id = $1", [file!.id]);
    }
  });

  it("is said to be a first part, when it's too long to read whole", { timeout: 20_000 }, async () => {
    const text = "The parties agree. ".repeat(20_000);
    await document("Master services agreement", paragraph({ type: "text", text: "The parties agree." }), text);
    expect((await read(dana)).notRead).toEqual(["Very long documents were read only in their first part: “Master services agreement”."]);
    await server("delete from public.documents where title = 'Master services agreement'");
  });

  it("is what an invoice's credits took off, apart from what was paid", async () => {
    const ask = { scopes: [{ matterId: ridgewayAcquisition }] };
    const open = (got: FirmRecords) => got.records.find((r) => r.kind === "invoice" && r.text.includes("Still owed"))!;
    const before = open(await read(dana, ask));
    expect(before.text).not.toMatch(/credit/);
    const id = before.href.split("/").at(-1)!;
    // As the functions that issue a credit note and apply a credit do it: nothing else may change an issued invoice.
    const credits = (note: number, fromClient: number) =>
      db.asServer(async (q) => {
        await q.query("select set_config('spector.invoice_change', 'on', true)", []);
        await q.query("update public.invoices set credited_cents = $2::bigint, client_credit_cents = $3::bigint, amount_due_cents = amount_due_cents + credited_cents + client_credit_cents - $2::bigint - $3::bigint where id = $1", [id, note, fromClient]);
      });
    await credits(10_000, 25_000);
    const after = open(await read(dana, ask)).text;
    expect(after).toContain("Paid: $0.00. Paid from the client's credit: $250.00. Taken off by credit notes: $100.00. Still owed: ");
    await credits(0, 0);
  });

  it("is the latest facts, each with how sure the firm is of it", async () => {
    // The database gives each fact its own time and takes no other, and PGlite's clock ticks in milliseconds: the next one waits for a tick, or two could tie.
    for (let n = 1; n <= 42; n++) {
      await server("insert into public.matter_facts (matter_id, workspace_id, kind, label, value, classification, approved_by) values ($1, $2, 'other', $3, 'Yes', 'client_reported', $4)", [leaseRenewal, SEED.firmId, `Fact no. ${n}`, dana]);
      for (const saved = Date.now(); Date.now() === saved; ) await new Promise((r) => setTimeout(r, 1));
    }
    const got = await read(dana, { scopes: [{ matterId: leaseRenewal }] });
    const facts = got.records.filter((r) => r.kind === "fact");
    expect(facts).toHaveLength(40);
    expect(facts[0]!.text).toBe("Fact no. 42: Yes [Client-reported]");
    expect(one(got, "Fact no. 1")!.title).not.toBe("Fact no. 1");
    expect(got.notRead).toEqual(["The fact sheet: only the latest 40 were read."]);
    await server("delete from public.matter_facts where matter_id = $1", [leaseRenewal]);
  });

  it("is a repeating event's next dates, not its first, and nothing once it's over", async () => {
    const weekly = (title: string, recurrence: string, weeksAgo: number) =>
      server(
        `insert into public.events (workspace_id, title, client_id, matter_id, organizer_id, created_by, starts_at, ends_at, time_zone, recurrence)
         values ($1, $2, $3, $4, $5, $5, now() + interval '1 day' - $7 * interval '7 days', now() + interval '1 day 1 hour' - $7 * interval '7 days', 'UTC', $6)`,
        [SEED.firmId, title, bellhaven, contractDispute, dana, recurrence, weeksAgo],
      );
    await weekly("Weekly case call", "FREQ=WEEKLY", 20);
    await weekly("Expert calls", "FREQ=WEEKLY;COUNT=3", 20);
    const got = await read(dana);
    const on = (days: number) => new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", timeZone: "America/New_York" }).format(Date.now() + days * 86_400_000);
    const text = one(got, "Weekly case call")!.text;
    expect(text).toContain(`repeats, next also on ${on(8)}`);
    expect(text).not.toContain(on(1 - 140));
    expect(one(got, "Expert calls")).toBeUndefined();
    await server("delete from public.events where title in ('Weekly case call', 'Expert calls')");
  });

  it("isn't when someone on the team is busy with something else, once or every week", async () => {
    await server(
      `insert into public.events (workspace_id, title, organizer_id, created_by, starts_at, ends_at, time_zone, recurrence)
       select $1, 'Piano lesson', $2, $2, now() + interval '1 day', now() + interval '25 hours', 'UTC', rule from (values (null), ('FREQ=WEEKLY')) as r (rule)`,
      [SEED.firmId, sam],
    );
    const got = await read(dana);
    expect(got.records.filter((r) => r.kind === "event" && r.title === "Event")).toEqual([]);
    expect(all(got)).not.toContain("Piano lesson");
    await server("delete from public.events where title = 'Piano lesson'");
  });

  it("isn't a meeting that was canceled", async () => {
    await server(
      `insert into public.meeting_sessions (workspace_id, title, client_id, matter_id, starts_at, ends_at, time_zone, organizer_id, created_by)
       values ($1, 'Canceled call', $2, $3, now() + interval '1 day', now() + interval '25 hours', 'America/New_York', $4, $4)`,
      [SEED.firmId, bellhaven, contractDispute, dana],
    );
    expect(one(await read(dana), "Canceled call")).toBeDefined();
    await server("update public.meeting_sessions set state = 'canceled' where title = 'Canceled call'");
    expect(one(await read(dana), "Canceled call")).toBeUndefined();
    await server("delete from public.meeting_sessions where title = 'Canceled call'");
  });
});

describe("what's read for something filed to a client and no matter", () => {
  it("is the client's own records and its open matters'", async () => {
    const got = await read(dana, { scopes: [{ clientId: bellhaven }] });
    expect(got.records[0]).toMatchObject({ kind: "client", title: "Bellhaven Marine Supply Inc." });
    expect(new Set(got.records.map((r) => r.of))).toEqual(new Set(["Client Bellhaven Marine Supply Inc.", expect.stringContaining(`${YEAR}-0001`), expect.stringContaining(`${YEAR}-0002`)]));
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
    expect(await from(`What is due on ${YEAR}-0001?`)).toEqual([bellhaven]);
    expect(await from("What does the Lease say about Tenant's Rent, and who is Marcus?")).toEqual([]);
  });

  it("are looked up for nobody when only what it's filed to is asked for", async () => {
    const scopes = [{ matterId: contractDispute }];
    const words = `Ridgeway Holdings LLC closing call, ${YEAR}-0003`;
    expect((await read(dana, { scopes, words })).clientIds).toContain(ridgeway);
    const got = await read(dana, { scopes, words, only: true });
    expect(got.clientIds).toEqual([bellhaven]);
    expect(got.records.length).toBeGreaterThan(3);
    expect(all(got)).not.toMatch(/ridgeway/i);
  });

  it("bring the client's matters, and its invoices whichever matter they're on", async () => {
    const got = await read(dana, { words: "What does Ridgeway owe us?" });
    const theirs = got.records.filter((r) => /ridgeway/i.test(r.of));
    expect(theirs.map((r) => r.kind)).toEqual(expect.arrayContaining(["client", "matter", "event"]));
    expect(theirs.filter((r) => r.kind === "invoice").length).toBeGreaterThan(1);
  });

  it("are found inside a run of capitals, the longest first", async () => {
    const from = async (words: string) => (await read(dana, { scopes: [], words })).clientIds.sort();
    expect(await from("Compare Ridgeway to our form")).toEqual([ridgeway]);
    expect(await from("Has Ridgeway Holdings paid?")).toEqual([ridgeway]);
    expect(await from("Ask Marcus Hale About Ridgeway")).toEqual([bellhaven, ridgeway].sort());
    expect(await from("RIDGEWAY owes what?")).toEqual([ridgeway]);
  });

  it("that can't be looked up are said not to be, and the file itself is still read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = new Proxy(db, {
      get: (target, name) =>
        name === "asMember"
          ? (user: string, fn: (q: unknown) => Promise<unknown>) =>
              target.asMember(user, (q) => fn({ query: (sql: string, params: unknown[]) => (sql.includes("private.fold(asked)") ? Promise.reject(new Error("down")) : q.query(sql, params)) }))
          : Reflect.get(target, name),
    });
    const got = await firmRecords(broken, { userId: dana, firmId: SEED.firmId }, { scopes: [{ matterId: contractDispute }], words: "What does Ridgeway owe?" });
    expect(got.notRead).toEqual(["Spector couldn't look up other clients and matters right now, so only this one's records were read."]);
    expect(got.clientIds).toEqual([bellhaven]);
    expect(kinds(got).has("agreement")).toBe(true);
    vi.restoreAllMocks();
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

  it("are said to be read in part when they're long, and one that has none of the words is read from its start", async () => {
    const lines = (n: number, about: string) => Array.from({ length: n }, (_, i) => `${about} clause ${i} runs on for a while and says nothing else of note here.`);
    const long = await make(bellhaven, contractDispute, "Long lease", [...lines(200, "Rental"), "Interest accrues at nine percent."].join("\n"));
    const other = await make(bellhaven, contractDispute, "Unrelated memo", lines(200, "Parking").join("\n"));
    const got = await read(dana, { words: "What interest accrues?", documents: [long, other] });
    expect(one(got, "Long lease")!.text).toContain("Interest accrues at nine percent.");
    expect(one(got, "Unrelated memo")!.text).toContain("Parking clause 0 runs on");
    expect(got.notRead).toEqual(expect.arrayContaining([expect.stringMatching(/^Only the parts of “Long lease”, “Unrelated memo” that bear on your words were read/)]));
  });

  it("can be clients and matters, and one they can't open is said as one that's gone is", async () => {
    const got = await read(dana, { picks: [{ clientId: ridgeway }] });
    expect(got.records.some((r) => r.kind === "client" && /ridgeway/i.test(r.title))).toBe(true);
    const gone = await read(priya, { picks: [{ clientId: "0badc0de-0000-4000-8000-000000000000" }] });
    expect(gone.notRead).toEqual(["A client or matter you brought in isn't available any more, so it wasn't read."]);
    expect(await read(priya, { picks: [{ matterId: ridgewayAcquisition }] })).toEqual(gone);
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

describe("what's being followed up", () => {
  const asDana = (sql: string, params: unknown[] = []) => db.asMember(dana, (q) => q.query<{ id: string }>(sql, params)).then((r) => r.rows[0]!.id);
  const update = async (body: string, status: string, { matter = contractDispute as string | null, client = bellhaven as string } = {}) => {
    const id = await asDana("insert into public.client_updates (workspace_id, client_id, matter_id, channel, body, status) values ($1, $2, $3, 'email', $4, $5) returning id", [SEED.firmId, client, matter, body, status === "delivered" ? "sent" : status]);
    if (status === "delivered") await asDana("update public.client_updates set status = 'delivered' where id = $1 returning id", [id]);
    return id;
  };
  const promise = (words: string, matter: string | null, due = "2027-01-08", client: string = bellhaven) =>
    asDana("insert into public.client_promises (workspace_id, client_id, matter_id, words, due_on) values ($1, $2, $3, $4, $5) returning id", [SEED.firmId, client, matter, words, due]);
  const waiting = async (expected: string, matter: string, parts: string[]) => {
    const id = await asDana("insert into public.waiting_items (workspace_id, matter_id, expected_result, counterparty, review_on) values ($1, $2, $3, 'Harbor Freight Lines', '2027-01-05') returning id", [SEED.firmId, matter, expected]);
    for (const [i, label] of parts.entries()) await asDana("insert into public.waiting_item_parts (workspace_id, item_id, label, position) values ($1, $2, $3, $4) returning id", [SEED.firmId, id, label, i]);
    return id;
  };
  const receive = (item: string, label: string) => asDana("update public.waiting_item_parts set received_at = now(), received_by = $3 where item_id = $1 and label = $2 returning id", [item, label, dana]);
  const accept = (item: string, label: string) => asDana("update public.waiting_item_parts set review = 'accepted' where item_id = $1 and label = $2 returning id", [item, label]);
  const clear = () => server("delete from public.waiting_items").then(() => server("delete from public.client_promises")).then(() => server("delete from public.client_updates"));

  it("is what the firm waits for, promised and told the client, each saying where it stands and opening there", async () => {
    const item = await waiting("Shipping records", contractDispute, ["Bills of lading", "Invoice copies"]);
    await receive(item, "Bills of lading");
    await accept(item, "Bills of lading");
    await promise("Send the draft answer to Marcus", contractDispute);
    await promise("Call about the renewal", null);
    const told = await update("We filed the response.", "delivered");
    const got = await read(dana, { words: "What is still open?" });
    expect(one(got, "Shipping records")).toMatchObject({ kind: "waiting", of: `Matter ${YEAR}-0001 Bellhaven contract dispute`, href: `/matters/${contractDispute}#waiting-${item}`, at: expect.any(String) });
    expect(one(got, "Shipping records")!.text).toMatch(
      /^The firm is still waiting for this, and has part of it\. Waiting on: Harbor Freight Lines\. Followed up by: Dana Okafor\. To look at again on: January 5, 2027\.\nBills of lading: accepted \w+ \d+, \d{4}\nInvoice copies: not received$/,
    );
    expect(one(got, "Send the draft answer")).toMatchObject({ kind: "promise", href: `/matters/${contractDispute}#promises`, text: expect.stringContaining("The firm promised the client this. Due: January 8, 2027. Who has it: Dana Okafor. Status: not done yet.") });
    expect(one(got, "Call about the renewal")).toMatchObject({ of: "Client Bellhaven Marine Supply Inc.", href: "/clients/waiting?tab=promises" });
    expect(one(got, "Client update")).toMatchObject({ kind: "update", href: `/matters/${contractDispute}#update-${told}`, text: expect.stringMatching(/^Delivered to the client by email \w+ \d+, \d{4}\.\nWe filed the response\.$/) });
    await clear();
  });

  it("says in its own words that an update hasn't gone out, and not who held it", async () => {
    await update("We expect to settle.", "draft");
    await update("The judge ruled for us.", "held");
    const texts = (await read(dana)).records.filter((r) => r.kind === "update").map((r) => r.text);
    expect(texts.toSorted()).toEqual(["Draft, not sent. The client hasn't seen it.\nWe expect to settle.", "Held for review, not sent. The client hasn't seen it.\nThe judge ruled for us."]);
    await clear();
  });

  it("leaves out what was settled long ago, and keeps what was lately", async () => {
    const kept = await promise("Send the fee estimate", contractDispute);
    const old = await promise("Send the retainer letter", contractDispute);
    await asDana("update public.client_promises set status = 'kept' where id = any($1::uuid[]) returning id", [[kept, old]]);
    await server("alter table public.client_promises disable trigger user");
    await server("update public.client_promises set resolved_at = now() - interval '60 days' where id = $1", [old]);
    await server("alter table public.client_promises enable trigger user");
    const got = await read(dana);
    expect(one(got, "Send the fee estimate")!.text).toMatch(/Status: kept \w+ \d+, \d{4}\./);
    expect(one(got, "Send the retainer letter")).toBeUndefined();
    await clear();
  });

  it("isn't there for someone walled off, who isn't told, nor for a client who declined AI use", async () => {
    await waiting("Escrow statement", ridgewayAcquisition, ["Statement"]);
    await promise("Send Ridgeway the closing list", ridgewayAcquisition, "2027-01-08", ridgeway);
    await update("Ridgeway closes Friday.", "draft", { matter: ridgewayAcquisition, client: ridgeway });
    const theirs = { scopes: [{ matterId: ridgewayAcquisition }], words: "What is Ridgeway waiting for?" };
    const three = (got: FirmRecords) => got.records.filter((r) => ["waiting", "promise", "update"].includes(r.kind)).length;
    expect(three(await read(dana, theirs))).toBe(3);
    const walled = await read(priya, theirs);
    expect(walled.records).toEqual([]);
    expect(walled.notRead).toEqual([]);
    await server("update public.clients set ai_consent = false where id = $1", [ridgeway]);
    expect((await read(dana, theirs)).records).toEqual([]);
    await server("update public.clients set ai_consent = null where id = $1", [ridgeway]);
    await clear();
  });

  it("gives way to agreements, invoices and dates when the words aren't about it", async () => {
    for (let i = 0; i < 25; i++) await update(`Long letter ${i}. ${"Nothing to report on the file. ".repeat(40)}`, "draft");
    const got = await read(dana, { words: "What is the hourly rate?" });
    const plain = await clear().then(() => read(dana, { words: "What is the hourly rate?" }));
    expect(got.records.filter((r) => r.kind === "update").reduce((n, r) => n + r.text.length, 0)).toBeLessThan(6_000);
    expect(got.records.filter((r) => r.kind !== "update").map((r) => r.title)).toEqual(plain.records.map((r) => r.title));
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

  it("is a meeting's notes once someone in it said no to AI use, whoever says yes after, nor those of the meeting that's open", async () => {
    const { rows } = await db.asServer((q) =>
      q.query<{ id: string }>(
        `insert into public.meeting_sessions (workspace_id, title, client_id, matter_id, starts_at, ends_at, time_zone, organizer_id, created_by)
         values ($1, 'Damages call', $2, $3, now() - interval '1 day', now() - interval '23 hours', 'America/New_York', $4, $4) returning id`,
        [SEED.firmId, bellhaven, contractDispute, dana],
      ),
    );
    const id = rows[0]!.id;
    await db.asMember(dana, (q) => q.query("insert into public.meeting_notes (session_id, workspace_id, body, visibility) values ($1, $2, 'Lost profits run to June.', 'matter')", [id, SEED.firmId]));
    const guest = async (name: string) =>
      (await db.asMember(dana, (q) => q.query<{ id: string }>("insert into public.meeting_participants (session_id, workspace_id, guest_name) values ($1, $2, $3) returning id", [id, SEED.firmId, name]))).rows[0]!.id;
    const says = (who: string, decision: string, ago: string) =>
      db.asMember(dana, (q) => q.query("insert into public.meeting_consents (participant_id, workspace_id, purpose, decision, decided_at, notice_version) values ($1, $2, 'ai_use', $3, now() - $4::interval, '2026-12')", [who, SEED.firmId, decision, ago]));
    const call = async (ask: Partial<RecordsAsk> = {}) => {
      const got = await read(priya, ask);
      return { text: one(got, "Damages call")?.text, notRead: got.notRead.filter((n) => n.includes("Damages call")) };
    };
    try {
      expect((await call()).text).toContain("Lost profits run to June.");
      expect(await call({ except: id })).toEqual({ text: undefined, notRead: [] });
      const [marcus, lena] = [await guest("Marcus Hale"), await guest("Lena Marsh")];
      await says(marcus, "refused", "3 hours");
      await says(lena, "granted", "1 hour");
      const refused = await call();
      expect(refused.text).toMatch(/^Meeting, /);
      expect(refused.text).not.toContain("Lost profits");
      expect(refused.notRead).toEqual([expect.stringMatching(/^Notes weren't read where someone in the meeting said no to AI use: “Damages call”, /)]);
      expect(refused.notRead[0]).not.toContain("Marcus");
      // His own later yes is what stands; and one taken back is a no.
      await says(marcus, "granted", "30 minutes");
      expect((await call()).text).toContain("Lost profits");
      await says(lena, "withdrawn", "10 minutes");
      expect((await call()).text).not.toContain("Lost profits");
    } finally {
      await server("delete from public.meeting_sessions where id = $1", [id]).catch(() => server("update public.meeting_sessions set state = 'canceled' where id = $1", [id]));
    }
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

  it("is what's crossed out in a meeting's note, which its plain text still has", async () => {
    const { rows } = (await server(
      `insert into public.meeting_sessions (workspace_id, title, client_id, matter_id, starts_at, ends_at, time_zone, organizer_id, created_by)
       values ($1, 'Offer call', $2, $3, now() - interval '1 day', now() - interval '23 hours', 'America/New_York', $4, $4) returning id`,
      [SEED.firmId, bellhaven, contractDispute, dana],
    )) as { rows: { id: string }[] };
    const line = (...words: [string, boolean?][]) => ({ type: "paragraph", content: words.map(([text, struck]) => ({ type: "text", text, ...(struck ? { marks: [{ type: "strike" }] } : {}) })) });
    const doc = { type: "doc", content: [line(["Offer them "], ["$41,000", true], [" $46,000"]), line(["Ask for their fees", true]), line(["Answer by Tuesday"])] };
    await server("insert into public.meeting_notes (session_id, workspace_id, author_id, body, doc, visibility) values ($1, $2, $3, $4, $5::jsonb, 'matter')", [
      rows[0]!.id, SEED.firmId, dana, "Offer them $41,000 $46,000\nAsk for their fees\nAnswer by Tuesday", JSON.stringify(doc),
    ]);
    const got = await read(dana);
    expect(one(got, "Offer call")!.text).toContain("Offer them $46,000\nAnswer by Tuesday");
    expect(all(got)).not.toContain("$41,000");
    expect(all(got)).not.toContain("Ask for their fees");
  });
});

describe("what's read to write something the client will read", () => {
  const forThem = (ask: Partial<RecordsAsk> = {}) => read(dana, { clientReads: bellhaven, ...ask });

  it("is the client's own file, without what's the firm's: its notes, meetings, offers, documents and unbilled work", async () => {
    const [everything, got] = [await read(dana), await forThem()];
    // The seeded matter has these to leave out.
    expect([...kinds(everything)]).toEqual(expect.arrayContaining(["event", "document", "unbilled", "offer", "note", "task", "waiting"].filter((kind) => kinds(everything).has(kind as never))));
    expect(kinds(everything).size).toBeGreaterThan(kinds(got).size);
    expect([...kinds(got)].filter((kind) => !["client", "contacts", "matter", "fact", "agreement", "invoice"].includes(kind))).toEqual([]);
    expect([...kinds(got)]).toEqual(expect.arrayContaining(["client", "contacts", "matter", "agreement", "invoice"]));
    // Nothing is said to be missing: what's left out isn't something to go and look for.
    expect(got.notRead).toEqual([]);
  });

  it("has no agreement or invoice they haven't been given", async () => {
    const ask = { scopes: [{ clientId: bellhaven }], words: "What do we charge?" };
    const status = (got: FirmRecords, kind: string) => new Set(got.records.filter((r) => r.kind === kind).map((r) => /^Status: ([^.,]+)/.exec(r.text)?.[1]));
    const [everything, got] = [await read(dana, ask), await forThem(ask)];
    expect(status(everything, "agreement").has("draft")).toBe(true);
    expect(status(everything, "invoice").has("draft")).toBe(true);
    expect([...status(got, "agreement")].filter((s) => !["sent", "viewed", "completed"].includes(s!))).toEqual([]);
    expect([...status(got, "invoice")].some((s) => s === "draft" || s === "void")).toBe(false);
    expect(status(got, "agreement").size).toBeGreaterThan(0);
  });

  it("has no agreement sent only to someone else, or still waiting for its turn with them, and no invoice the firm wrote off", async () => {
    const agreement = async (title: string, to: { email: string; role_key: string | null; status: string }[]) => {
      const { rows } = await server("insert into public.agreements (workspace_id, client_id, title, content, body_text, status, sent_at, owner_id, created_by) values ($1, $2, $3, $4::jsonb, $3, 'draft', null, $5, $5) returning id", [SEED.firmId, bellhaven, title, JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: title }] }] }), dana]);
      for (const [i, r] of to.entries()) await server("insert into public.agreement_recipients (agreement_id, workspace_id, name, email, role, role_key, signing_order, status) values ($1, $2, 'Someone', $3, 'signer', $4, $5, $6)", [rows[0]!.id, SEED.firmId, r.email, r.role_key, i + 1, r.status]);
      await server("update public.agreements set status = 'sent', sent_at = now() where id = $1", [rows[0]!.id]);
    };
    await agreement("Expert retention terms", [{ email: "expert@example.com", role_key: "expert", status: "sent" }]);
    await agreement("Joint defense terms", [{ email: "counsel@example.com", role_key: "co_counsel", status: "sent" }, { email: "client@example.com", role_key: "client", status: "pending" }]);
    await agreement("Fee change terms", [{ email: "client@example.com", role_key: "client", status: "sent" }]);
    const ask = { scopes: [{ clientId: bellhaven }], words: "What do we charge?" };
    const titles = (got: FirmRecords) => got.records.filter((r) => r.kind === "agreement").map((r) => r.title);
    const mine = ["Expert retention terms", "Joint defense terms", "Fee change terms"];
    expect(titles(await read(dana, ask))).toEqual(expect.arrayContaining(mine));
    expect(titles(await forThem(ask)).filter((t) => mine.includes(t))).toEqual(["Fee change terms"]);

    const open = (got: FirmRecords) => got.records.filter((r) => r.kind === "invoice").map((r) => r.title);
    const off = (await server("select id, number from public.invoices where client_id = $1 and status = 'open' and number is not null order by id limit 1", [bellhaven])).rows as { id: string; number?: string }[];
    expect(open(await forThem(ask))).toContain(`Invoice ${off[0]!.number}`);
    await db.asMember(dana, (q) => q.query("select public.invoice_mark_uncollectible($1)", [off[0]!.id]));
    expect(all(await read(dana, ask))).toContain("written off");
    expect(open(await forThem(ask))).not.toContain(`Invoice ${off[0]!.number}`);
  });

  it("has the facts the client told the firm, and not its own view, its position or what's still open", async () => {
    const add = (kind: string, classification: string, value: string) =>
      server("insert into public.matter_facts (matter_id, workspace_id, kind, label, value, classification, source_quote, approved_by) values ($1, $2, $3, $4, $5, $6, 'as the call notes say', $7) returning id", [contractDispute, SEED.firmId, kind, `Told ${kind} ${classification}`, value, classification, dana]);
    const facts = { client_reported: "The dock floods in spring", attorney_interpretation: "They would settle for $90,000", unresolved: "Who signed the first lease" };
    for (const [classification, value] of Object.entries(facts)) await add("other", classification, value);
    await add("position", "client_reported", "Coastline breached first");
    const got = await forThem();
    const said = all(got);
    expect(said).toContain(`${facts.client_reported} [Client-reported]`);
    for (const left of [facts.attorney_interpretation, facts.unresolved, "as the call notes say", "Coastline breached first"]) expect(said).not.toContain(left);
    expect(all(await read(dana))).toContain(facts.attorney_interpretation);
  });

  it("is never another client's, named or brought in; the person is told so, apart from what's read", async () => {
    const theirs = (await server("insert into public.documents (workspace_id, client_id, matter_id, title, content, body_text, owner_id, created_by) values ($1, $2, $3, 'Ridgeway terms', $4::jsonb, 'They pay $900 an hour.', $5, $5) returning id", [
      SEED.firmId, ridgeway, ridgewayAcquisition, JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "They pay $900 an hour." }] }] }), dana,
    ])).rows[0]!.id;
    for (const ask of [{ words: "Use Ridgeway's rate" }, { picks: [{ clientId: ridgeway }] }, { picks: [{ matterId: ridgewayAcquisition }] }, { documents: [theirs] }]) {
      const got = await forThem(ask);
      expect(JSON.stringify(got.records)).not.toMatch(/ridgeway|\$900/i);
      expect(got.clientIds).toEqual([bellhaven]);
      expect(got.notRead).toEqual([expect.stringMatching(/^Ridgeway.* is another client, so their records weren't read for this\.$/)]);
    }
  });

  it("has a document of theirs that was brought in, and says that it was read", async () => {
    const demand = one(await read(dana), "Demand letter to Coastline")!;
    const got = await forThem({ documents: [demand.href.split("/").at(-1)!] });
    expect(got.records.filter((r) => r.kind === "document").map((r) => r.title)).toEqual([demand.title]);
    expect(got.notRead).toEqual([`“${demand.title}” was read because you brought it in. Check that nothing here comes from it that the client shouldn't see.`]);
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

// Last: a closed matter isn't opened again without its conflicts cleared.
describe("a client whose matter is closed", () => {
  it("still owes what it owes: its invoices are read, and the matter isn't", async () => {
    const ask = { words: "What does Ridgeway owe us?" };
    const theirs = (got: FirmRecords, kind: string) => got.records.filter((r) => r.kind === kind && /ridgeway/i.test(r.of)).map((r) => r.href);
    const before = await read(dana, ask);
    await server("update public.matters set status = 'closed' where id = $1", [ridgewayAcquisition]);
    const after = await read(dana, ask);
    expect(theirs(before, "matter")).toHaveLength(1);
    expect(theirs(after, "matter")).toEqual([]);
    expect(theirs(after, "invoice")).toEqual(theirs(before, "invoice"));
  });
});
