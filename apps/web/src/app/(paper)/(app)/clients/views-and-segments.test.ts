import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseClientQuery } from "@spector/core";
import { openLocalDb, seedLocalFirm, SEED, type SpectorDb } from "@spector/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Saved views, tabs, segments and bulk work, as the index's actions run them: against a local Postgres
 * on disk with the seeded firm (Marrow & Lisle LLP, two clients), signed in as Dana, its owner.
 */

let db: SpectorDb | null = null;

vi.mock("next/cache", () => ({ refresh: () => {} }));
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/server/viewer", () => ({
  administers: (role: string) => role === "owner" || role === "admin",
  getViewer: async () => ({ id: SEED.people.dana, role: "owner", firm: { id: SEED.firmId, name: "Marrow & Lisle LLP", timezone: "America/New_York" } }),
}));
// The /api/crm routes turn a visitor away first (C1's refuseVisitor); here someone is signed in.
vi.mock("@/lib/member", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/member")>()),
  currentMember: async () => ({ userId: SEED.people.dana, firmId: SEED.firmId, role: "owner" }),
}));

const segments = await import("./segment-actions");
const views = await import("./view-actions");
const bulk = await import("./bulk-actions");
const { listClients } = await import("@/server/crm/clients");
const { listSegments } = await import("@/server/crm/segments");
const { POST: exportPost } = await import("@/app/api/crm/export/route");

const MIGRATIONS = fileURLToPath(new URL("../../../../../../../supabase/migrations/", import.meta.url));
const { bellhaven, ridgeway } = SEED.clients;
let dir: string;

const q = <T,>(sql: string, params: unknown[] = []) => db!.asServer((x) => x.query<T>(sql, params)).then((r) => r.rows);
const names = async (address: string) => (await listClients(parseClientQuery(new URLSearchParams(address)))).rows.map((r) => r.name);
const inSegment = (id: string) => `more=${encodeURIComponent(JSON.stringify([["segment", "in", id]]))}`;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-views-"));
  db = await openLocalDb(join(dir, "db"), MIGRATIONS);
  await seedLocalFirm(db);
}, 60_000);

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("segments", () => {
  it("a new segment from the bulk bar holds the selected clients, and Undo takes them out and deletes it", async () => {
    const made = await segments.addToSegment({ object: "client", segment: { name: "Spring outreach" }, target: { ids: [bellhaven, ridgeway] } });
    expect(made).toMatchObject({ ok: true, segment: { name: "Spring outreach", created: true }, already: 0 });
    if (!made.ok) throw new Error(made.message);
    expect([...made.added].sort()).toEqual([bellhaven, ridgeway].sort());
    expect(await names(inSegment(made.segment.id))).toEqual(["Bellhaven Marine Supply Inc.", "Ridgeway Holdings LLC"]);
    expect((await listSegments()).map((s) => [s.name, s.kind, s.members, s.canManage])).toEqual([["Spring outreach", "fixed", 2, true]]);

    // Adding one that's in already adds nothing.
    await expect(segments.addToSegment({ object: "client", segment: { id: made.segment.id }, target: { ids: [ridgeway] } })).resolves.toMatchObject({
      ok: true,
      added: [],
      already: 1,
    });
    await expect(segments.undoSegmentChange({ segment: made.segment.id, ids: made.added, added: true, created: true })).resolves.toEqual({ ok: true });
    expect(await listSegments()).toEqual([]);
  });

  it("a segment from filters keeps only its filters, and holds what they find now", async () => {
    const params = `q=zzz&status=client&${new URLSearchParams({ more: JSON.stringify([["name", "contains", "ridge"]]) })}`;
    const made = await segments.createFilterSegment({ object: "client", name: "Ridgeway only", params });
    if (!made.ok) throw new Error(made.message);
    expect(await q<{ params: string }>("select params from public.segments where id = $1", [made.id])).toEqual([
      { params: `more=${encodeURIComponent('[["name","contains","ridge"]]')}` },
    ]);
    expect(await names(inSegment(made.id))).toEqual(["Ridgeway Holdings LLC"]);
    expect(await names(`more=${encodeURIComponent(JSON.stringify([["segment", "not_in", made.id]]))}`)).toEqual(["Bellhaven Marine Supply Inc."]);
    // One from filters can't go inside another.
    await expect(
      segments.createFilterSegment({ object: "client", name: "Nested", params: inSegment(made.id) }),
    ).resolves.toEqual({ ok: false, message: "A segment from filters can't include another segment from filters. Add its filters instead." });
    await expect(segments.setSegmentDeleted({ id: made.id, deleted: true })).resolves.toEqual({ ok: true });
  });
});

describe("saved views and tabs", () => {
  it("a view is saved, kept as a tab, changed and deleted", async () => {
    const saved = await views.saveView({ object: "client", name: "Ridgeway leads", visibility: "private", params: "status=lead" });
    if (!saved.ok) throw new Error(saved.reason);
    expect(saved.view).toMatchObject({ name: "Ridgeway leads", visibility: "private", mine: true, manage: true, params: "status=lead" });
    await expect(views.saveView({ object: "client", name: "Ridgeway leads", visibility: "firm", params: "" })).resolves.toEqual({ ok: false, reason: "taken" });

    // Kept twice: the second keeping replaces the first.
    await expect(views.setTabs("client", ["all", "leads"])).resolves.toEqual({ ok: true });
    await expect(views.setTabs("client", ["all", saved.view.id, "leads", "LEADS", "nope"])).resolves.toEqual({ ok: true });
    expect(await q("select tabs from public.view_tabs where user_id = $1 and object = 'client'", [SEED.people.dana])).toEqual([
      { tabs: ["all", saved.view.id, "leads"] },
    ]);

    await expect(views.updateView({ id: saved.view.id, visibility: "firm" })).resolves.toMatchObject({ ok: true, view: { visibility: "firm" } });
    await expect(views.deleteView(saved.view.id)).resolves.toMatchObject({ ok: true, view: { name: "Ridgeway leads" } });
    await expect(views.deleteView(saved.view.id)).resolves.toEqual({ ok: false, reason: "forbidden" });
  });
});

describe("bulk work", () => {
  it("assigns every client the address matches, and Undo puts back what each held", async () => {
    const changed = await bulk.bulkUpdate({ object: "client", target: { params: "", expected: 2 }, property: "responsible_id", value: SEED.people.sam });
    if (!changed.ok) throw new Error(changed.message);
    expect([changed.changed, changed.unchanged, changed.skipped]).toEqual([2, 0, 0]);
    expect((await listClients(parseClientQuery(new URLSearchParams()))).rows.map((r) => r.responsibleName)).toEqual(["Sam Reyes", "Sam Reyes"]);
    await expect(bulk.bulkRevert({ object: "client", property: "responsible_id", value: SEED.people.sam, undo: changed.undo })).resolves.toEqual({
      ok: true,
      count: 2,
      skipped: 0,
      kept: 0,
    });
    expect((await listClients(parseClientQuery(new URLSearchParams()))).rows.map((r) => r.responsibleId)).toEqual([null, null]);
  });

  it("deletes nothing when the list changed since it was selected, and keeps a client that has had a matter", async () => {
    await expect(bulk.bulkDelete({ object: "client", target: { params: "", expected: 3 } })).resolves.toEqual({
      ok: false,
      message: "The list changed since you selected it: 2 match now. Select them again.",
    });
    await expect(bulk.bulkDelete({ object: "client", target: { params: "q=ridgeway", expected: 1 } })).resolves.toEqual({
      ok: true,
      deleted: { ids: [], clients: [] },
      refused: [{ id: ridgeway, name: "Ridgeway Holdings LLC", reason: "has_matters" }],
    });
  });
});

describe("every action on all N checks the list is still what was selected", () => {
  const CHANGED = "The list changed since you selected it: 2 match now. Select them again.";

  it("assigning changes nothing when more or fewer match now", async () => {
    await expect(bulk.bulkUpdate({ object: "client", target: { params: "", expected: 3 }, property: "industry", value: "Shipping" })).resolves.toEqual({
      ok: false,
      message: CHANGED,
    });
    expect((await q<{ n: number }>("select count(*)::int as n from public.clients where industry = 'Shipping'"))[0]!.n).toBe(0);
  });

  it("adding to a segment adds nothing, and makes no segment, when more or fewer match now", async () => {
    await expect(segments.addToSegment({ object: "client", segment: { name: "Shipping clients" }, target: { params: "", expected: 1 } })).resolves.toEqual({
      ok: false,
      message: CHANGED,
    });
    expect((await listSegments()).map((s) => s.name)).not.toContain("Shipping clients");
  });

  it("taking out of a segment takes nothing out when more or fewer match now", async () => {
    const made = await segments.addToSegment({ object: "client", segment: { name: "Harbor list" }, target: { ids: [bellhaven, ridgeway] } });
    if (!made.ok) throw new Error(made.message);
    await expect(segments.removeFromSegment({ object: "client", segment: made.segment.id, target: { params: "", expected: 5 } })).resolves.toEqual({
      ok: false,
      message: CHANGED,
    });
    expect(await names(inSegment(made.segment.id))).toHaveLength(2);
  });
});

describe("Undo puts back only values the record could hold", () => {
  it("refuses an Undo whose old values don't pass the checks a change would", async () => {
    const tooLong = "x".repeat(81);
    await expect(
      bulk.bulkRevert({ object: "client", property: "industry", value: "Shipping", undo: [{ before: tooLong, ids: [bellhaven] }] }),
    ).resolves.toEqual({ ok: false, message: "That can't be undone." });
    await expect(
      bulk.bulkRevert({ object: "client", property: "status", value: "lead", undo: [{ before: "no such status", ids: [bellhaven] }] }),
    ).resolves.toEqual({ ok: false, message: "That can't be undone." });
    // An empty old value comes back, and text comes back as a change would save it: trimmed.
    await q("update public.clients set industry = 'Shipping' where id = any($1)", [[bellhaven, ridgeway]]);
    await expect(
      bulk.bulkRevert({ object: "client", property: "industry", value: "Shipping", undo: [{ before: null, ids: [bellhaven] }, { before: "  Marine  ", ids: [ridgeway] }] }),
    ).resolves.toEqual({ ok: true, count: 2, skipped: 0, kept: 0 });
    expect(await q("select industry from public.clients where id = any($1) order by name", [[bellhaven, ridgeway]])).toEqual([{ industry: null }, { industry: "Marine" }]);
  });
});

describe("the Segments page", () => {
  it("dates a segment by its own edits and the additions this reader can see", async () => {
    const made = await segments.createSegment({ object: "client", name: "Dated list" });
    if (!made.ok) throw new Error(made.message);
    const dated = async () => new Date((await listSegments()).find((s) => s.id === made.id)!.updatedAt).getTime();
    const created = await dated();
    await segments.addToSegment({ object: "client", segment: { id: made.id }, target: { ids: [bellhaven] } });
    const [added] = await q<{ at: string }>("select added_at::text as at from public.segment_members where segment_id = $1", [made.id]);
    expect(new Date(added!.at).getTime()).toBeGreaterThan(created);
    expect(await dated()).toBe(new Date(added!.at).getTime());
  });
});

describe("export", () => {
  const exported = async (object: string, params: string) => {
    const res = await exportPost(
      new Request("http://localhost/api/crm/export", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ object, params, format: "csv" }) }),
    );
    expect(res.status).toBe(200);
    const [line] = await q<{ detail: { view: string | null; count: number } }>(
      "select detail from public.audit_events where workspace_id = $1 and action like '%.exported' order by id desc limit 1",
      [SEED.firmId],
    );
    return line!.detail;
  };

  it("names the view in the audit line when the firm may see it, and never a private one", async () => {
    expect(await exported("client", "")).toMatchObject({ view: "All clients" });
    const mine = await views.saveView({ object: "client", name: "Clients to drop", visibility: "private", params: "" });
    const firm = await views.saveView({ object: "client", name: "Firm book", visibility: "firm", params: "" });
    if (!mine.ok || !firm.ok) throw new Error("Couldn't save the views");
    expect(await exported("client", `view=${mine.view.id}`)).toMatchObject({ view: null });
    expect(await exported("client", `view=${firm.view.id}`)).toMatchObject({ view: "Firm book" });
  });
});
