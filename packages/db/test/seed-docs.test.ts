import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { bodyText, recentGroup, type RecentGroup } from "@spector/core/docs";
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { generateDocs, HAND_MATTERS, STARTER_TEMPLATES, type SeedDoc } from "../seed/docs";
import { generateFirm, SEED_NOW, type SyntheticFirm } from "../seed/generate";
import { seedFirms, type AccountMaker } from "../seed/seed";
import { seedDocs } from "../seed/seed-docs";
import { applyMigrations } from "../src/migrate";
import { asUser, createTestDb, MIGRATIONS_DIR, testSpectorDb, type TestPg } from "./harness";

/*
 * The firm's documents (M4 Docs): 36 of them on the firm's matters, with the Docs home's recents
 * groups all populated for Rachel at whatever moment the seed runs, and five starter templates.
 * The pure generator is seed/docs.ts. The starters' text also ships in the documents migration,
 * and the last test keeps the two the same.
 */
const firm: SyntheticFirm = generateFirm(20261206);
const mattersByNumber = new Map(firm.matters.map((m) => [m.number, m]));
const DAY = 86_400_000;

describe("the firm's documents", () => {
  const TZ = "America/New_York";
  const docs: SeedDoc[] = generateDocs(firm, SEED_NOW);
  const nowIso = SEED_NOW.toISOString();
  const words = (d: { content: SeedDoc["content"] }) =>
    bodyText(d.content).split(/\s+/).filter(Boolean).length;
  const GROUPS: RecentGroup[] = ["today", "yesterday", "week", "month", "earlier"];
  const matterClient = (number: string) =>
    mattersByNumber.get(number)?.client ?? HAND_MATTERS[number]?.client;

  it("is the same every time for the same moment", () => {
    expect(generateDocs(firm, SEED_NOW)).toEqual(docs);
  });

  it("has 36 documents with unique titles, two of them in the trash", () => {
    expect(docs).toHaveLength(36);
    expect(new Set(docs.map((d) => d.title)).size).toBe(36);
    const removed = docs.filter((d) => d.removedAt);
    expect(removed).toHaveLength(2);
    const days = removed
      .map((d) => Math.round((SEED_NOW.getTime() - Date.parse(d.removedAt!)) / DAY))
      .sort((a, b) => a - b);
    expect(days).toEqual([3, 29]);
    for (const d of removed) expect(d.removedBy, d.title).toBeTruthy();
  });

  it("files every document on a real matter of its own client, and none on Northgate Law", () => {
    for (const d of docs) {
      expect(matterClient(d.matter), d.title).toBe(d.client);
      expect(d.client, d.title).not.toMatch(/Northgate/);
    }
  });

  it("has the named documents on the matters that fit", () => {
    const get = (title: string) => docs.find((d) => d.title === title)!;
    expect(get("Vendor NDA v3, Northwind markup")).toMatchObject({
      matter: "1001.014",
      client: "Acme Corp",
      owner: "rachel",
    });
    expect(get("Opposition to MSJ, draft")).toMatchObject({ matter: "1030.003", owner: "priya" });
    expect(get("Lease counter, rev 2")).toMatchObject({ matter: "1001.009", owner: "marcus" });
    expect(get("Estate plan, signing set")).toMatchObject({ matter: "1059.001", owner: "priya" });
    expect(
      get("Vendor NDA v3, Northwind markup").updatedAt > get("Opposition to MSJ, draft").updatedAt,
    ).toBe(true);
  });

  it("gives Rachel every recents group, by when she opened a document and by when it last changed", () => {
    for (const at of [
      SEED_NOW,
      new Date("2026-03-09T05:20:00Z"),
      new Date("2027-01-02T23:50:00Z"),
    ]) {
      const set = generateDocs(firm, at).filter((d) => !d.removedAt);
      const opened = set.flatMap((d) =>
        d.state.filter((s) => s.member === "rachel" && s.lastOpenedAt).map((s) => s.lastOpenedAt!),
      );
      const changed = set.map((d) => d.updatedAt);
      for (const [what, times] of [
        ["opened", opened],
        ["changed", changed],
      ] as const) {
        const seen = new Set(times.map((t) => recentGroup(new Date(t), at, TZ)));
        expect([...seen].sort(), `${what} at ${at.toISOString()}`).toEqual([...GROUPS].sort());
      }
    }
  });

  it("has Rachel open most but not all of the firm's documents, and star exactly three", () => {
    const opened = docs.filter((d) => d.state.some((s) => s.member === "rachel" && s.lastOpenedAt));
    expect(opened.length).toBeGreaterThan(docs.length / 2);
    expect(opened.length).toBeLessThan(docs.length);
    expect(
      docs.filter((d) => d.state.some((s) => s.member === "rachel" && s.starred)),
    ).toHaveLength(3);
  });

  it("dates nothing after now, or a document's last change before it was made", () => {
    for (const d of docs) {
      expect(d.createdAt <= d.updatedAt && d.updatedAt <= nowIso, d.title).toBe(true);
      for (const s of d.state)
        if (s.lastOpenedAt)
          expect(s.lastOpenedAt <= nowIso && s.lastOpenedAt >= d.createdAt, d.title).toBe(true);
      if (d.removedAt)
        expect(d.removedAt >= d.updatedAt && d.removedAt <= nowIso, d.title).toBe(true);
    }
  });

  it("reads like legal work: 200 to 2,000 words, headings and numbered clauses, fictional contact details", () => {
    for (const d of docs) {
      const n = words(d);
      expect(n, d.title).toBeGreaterThanOrEqual(200);
      expect(n, d.title).toBeLessThanOrEqual(2000);
      const types = new Set((d.content.content ?? []).map((b) => b.type));
      expect(types.has("heading"), d.title).toBe(true);
      expect(types.has("orderedList"), d.title).toBe(true);
    }
    const all = [...docs, ...STARTER_TEMPLATES].map((d) => bodyText(d.content)).join("\n");
    expect(all).not.toMatch(/lorem|ipsum|TODO|undefined|\{[a-z]+\}/i);
    for (const email of all.match(/[\w.+-]+@[\w.-]+/g) ?? []) expect(email).toMatch(/\.example$/);
    for (const phone of all.match(/\(\d{3}\) \d{3}-\d{4}/g) ?? [])
      expect(phone).toMatch(/^\(\d{3}\) 555-01\d\d$/);
    expect(new Set(docs.map((d) => bodyText(d.content))).size).toBe(36);
  });

  it("has full text for the five starter templates", () => {
    expect(STARTER_TEMPLATES.map((t) => t.name)).toEqual([
      "Mutual NDA",
      "Engagement letter",
      "Demand letter",
      "Motion to dismiss",
      "Lease amendment",
    ]);
    for (const t of STARTER_TEMPLATES) {
      expect(words(t), t.name).toBeGreaterThanOrEqual(200);
      expect(words(t), t.name).toBeLessThanOrEqual(2000);
    }
    // A fixed id each, the same in the migration.
    const ids = STARTER_TEMPLATES.map((t) => t.id);
    expect(new Set(ids).size).toBe(5);
    for (const id of ids)
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it("matches the starters the documents migration inserted: ids, names, text and content", async () => {
    // Always on PGlite: a real Postgres has its migration rows truncated before each file runs.
    const pg = await PGlite.create({ extensions: { vector } });
    try {
      await applyMigrations(pg, MIGRATIONS_DIR);
      const rows = await pg.query<{
        id: string;
        name: string;
        content: unknown;
        body_text: string;
      }>(
        "select id, name, content, body_text from public.document_templates where source = 'spector' order by id",
      );
      // Each starter keeps its id, so a later migration that changes one names it by id.
      expect(rows.rows.map((r) => [r.id, r.name])).toEqual(
        STARTER_TEMPLATES.map((t) => [t.id, t.name]).sort(([a], [b]) => a!.localeCompare(b!)),
      );
      for (const row of rows.rows) {
        const starter = STARTER_TEMPLATES.find((t) => t.id === row.id)!;
        expect(row.content, row.name).toEqual(JSON.parse(JSON.stringify(starter.content)));
        expect(row.body_text, row.name).toBe(bodyText(starter.content));
      }
    } finally {
      await pg.close();
    }
  }, 60_000);
});

/** Accounts the way Supabase Auth makes them: a row in auth.users, which fires the profile trigger. */
function directAccounts(db: TestPg): AccountMaker {
  return async ({ email, name, title }) => {
    const found = await db.query<{ id: string }>("select id from auth.users where email = $1", [
      email,
    ]);
    if (found.rows[0]) return { id: found.rows[0].id, created: false };
    const id = randomUUID();
    await db.query(
      "insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, jsonb_build_object('display_name', $3::text, 'title', $4::text))",
      [id, email, name, title],
    );
    return { id, created: true };
  };
}

describe("seeding the documents into Hale & Ortiz", () => {
  let db: TestPg;
  let firmId: string;
  let people: Awaited<ReturnType<typeof seedFirms>>["people"];
  let added: Awaited<ReturnType<typeof seedDocs>>;
  const expected = generateDocs(firm, SEED_NOW);

  beforeAll(async () => {
    db = await createTestDb();
    const seeded = await seedFirms(testSpectorDb(db), directAccounts(db));
    firmId = seeded.firmId;
    people = seeded.people;
    added = await seedDocs(testSpectorDb(db), firmId, people);
  }, 120_000);

  const count = async (sql: string) =>
    Number((await db.query<{ n: number }>(sql, [firmId])).rows[0]!.n);

  it("adds all 36 documents, none skipped, and the people's stars and opens with them", async () => {
    expect(added.skipped).toEqual([]);
    expect(added.documents).toBe(36);
    expect(added.states).toBe(expected.reduce((n, d) => n + d.state.length, 0));
    expect(
      await count("select count(*)::int as n from public.documents where workspace_id = $1"),
    ).toBe(36);
    expect(
      await count(
        "select count(*)::int as n from public.documents where workspace_id = $1 and deleted_at is not null",
      ),
    ).toBe(2);
  });

  it("files each on its matter and that matter's client, owned and written by the person the story names", async () => {
    const rows = await db.query<{
      title: string;
      matter: string;
      client: string;
      owner_id: string;
      created_by: string;
      updated_by: string;
    }>(
      `select d.title, m.number as matter, c.name as client, d.owner_id, d.created_by, d.updated_by
       from public.documents d join public.matters m on m.id = d.matter_id join public.clients c on c.id = d.client_id
       where d.workspace_id = $1`,
      [firmId],
    );
    const byTitle = new Map(rows.rows.map((r) => [r.title, r]));
    expect(byTitle.size).toBe(36);
    for (const d of expected) {
      const r = byTitle.get(d.title)!;
      expect(r, d.title).toMatchObject({
        matter: d.matter,
        client: d.client,
        owner_id: people[d.owner],
        created_by: people[d.owner],
        updated_by: people[d.updatedBy],
      });
    }
    expect(byTitle.get("Vendor NDA v3, Northwind markup")).toMatchObject({
      matter: "1001.014",
      owner_id: people.rachel,
    });
  });

  it("writes the seed's own times and text, and Rachel's stars", async () => {
    const r = await db.query<{ created_at: Date; updated_at: Date; body_text: string }>(
      "select created_at, updated_at, body_text from public.documents where workspace_id = $1 and title = 'Opposition to MSJ, draft'",
      [firmId],
    );
    const d = expected.find((x) => x.title === "Opposition to MSJ, draft")!;
    expect(new Date(r.rows[0]!.created_at).toISOString()).toBe(new Date(d.createdAt).toISOString());
    expect(new Date(r.rows[0]!.updated_at).toISOString()).toBe(new Date(d.updatedAt).toISOString());
    expect(r.rows[0]!.body_text).toBe(bodyText(d.content));
    expect(
      await count(
        "select count(*)::int as n from public.document_user_state where workspace_id = $1 and starred",
      ),
    ).toBe(expected.reduce((n, x) => n + x.state.filter((s) => s.starred).length, 0));
  });

  it("adds nothing the second time", async () => {
    const again = await seedDocs(testSpectorDb(db), firmId, people);
    expect(again).toEqual({ documents: 0, states: 0, skipped: [] });
    expect(
      await count("select count(*)::int as n from public.documents where workspace_id = $1"),
    ).toBe(36);
  });

  it("skips a document whose matter the firm lacks, and says so", async () => {
    const stray: SeedDoc = {
      ...expected[0]!,
      title: "A document on a matter nobody has",
      matter: "9999.999",
    };
    const r = await seedDocs(testSpectorDb(db), firmId, people, [stray]);
    expect(r.documents).toBe(0);
    expect(r.skipped).toHaveLength(1);
    expect(r.skipped[0]).toMatch(/9999\.999/);
  });

  it("keeps walls: every seeded matter is open, and when one is walled a member off its team can't read its documents", async () => {
    // The seed's matters are all open to the firm, so none of its documents sits behind a wall as seeded.
    expect(
      await count(
        "select count(*)::int as n from public.matters where workspace_id = $1 and access <> 'open'",
      ),
    ).toBe(0);
    const doc = expected.find((d) => d.matter === "1030.003" && !d.removedAt)!;
    const readable = (who: string) =>
      asUser(
        db,
        who,
        async (tx) =>
          (
            await tx.query<{ id: string }>("select id from public.documents where title = $1", [
              doc.title,
            ])
          ).rows.length,
      );
    expect(await readable(people.sofia)).toBe(1);
    await db.query(
      "update public.matters set access = 'walled' where workspace_id = $1 and number = '1030.003'",
      [firmId],
    );
    try {
      const onTeam = await db.query<{ user_id: string }>(
        "select t.user_id from public.matter_team t join public.matters m on m.id = t.matter_id where m.workspace_id = $1 and m.number = '1030.003'",
        [firmId],
      );
      const team = new Set(onTeam.rows.map((t) => t.user_id));
      expect(team.size).toBeGreaterThan(0);
      expect(team.has(people.sofia)).toBe(false);
      expect(await readable(people.sofia)).toBe(0);
      expect(await readable([...team][0]!)).toBe(1);
    } finally {
      await db.query(
        "update public.matters set access = 'open' where workspace_id = $1 and number = '1030.003'",
        [firmId],
      );
    }
  });
});
