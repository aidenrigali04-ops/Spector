import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { bodyText, recentGroup, type RecentGroup } from "@spector/core/docs";
import { describe, expect, it } from "vitest";
import { generateDocs, HAND_MATTERS, STARTER_TEMPLATES, type SeedDoc } from "../seed/docs";
import { generateFirm, SEED_NOW, type SyntheticFirm } from "../seed/generate";
import { applyMigrations } from "../src/migrate";
import { MIGRATIONS_DIR } from "./harness";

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
