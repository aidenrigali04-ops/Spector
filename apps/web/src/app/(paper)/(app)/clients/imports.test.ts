import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { readImportFile, type ImportFile } from "@spector/core";
import { openLocalDb, seedLocalFirm, SEED, type SpectorDb } from "@spector/db";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Import and Import history (Task 32) against a local Postgres on disk with the seeded firm (Marrow & Lisle LLP):
 * the blueprint's done-when, a 200-row CSV with two of the firm's clients, then Undo; Update the matching record;
 * who may import, read history and undo; and the route that takes the file.
 */

let db: SpectorDb | null = null;
const { dana, sam, priya } = SEED.people;
const ROLES: Record<string, string> = { [dana]: "owner", [sam]: "attorney", [priya]: "paralegal" };
let signedIn: string = dana;

vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/server/viewer", () => ({
  administers: (role: string) => role === "owner" || role === "admin",
  getViewer: async () => ({ id: signedIn, role: ROLES[signedIn], firm: { id: SEED.firmId, name: "Marrow & Lisle LLP", timezone: "America/New_York" } }),
}));
vi.mock("@/lib/member", () => ({
  currentMember: async () => ({ userId: signedIn, firmId: SEED.firmId, firmName: "Marrow & Lisle LLP", name: "", email: "", role: ROLES[signedIn] }),
}));

const { importFile, importHistory, importRun } = await import("@/server/crm/imports");
const { loadImportSetup, undoImport } = await import("./import-actions");
const { restoreRecord } = await import("./record-actions");
const { POST } = await import("@/app/api/crm/imports/route");

const MIGRATIONS = fileURLToPath(new URL("../../../../../../../supabase/migrations/", import.meta.url));
let dir: string;
const q = <T,>(sql: string, params: unknown[] = []) => db!.asServer((x) => x.query<T>(sql, params)).then((r) => r.rows);
const member = () => ({ userId: signedIn, firmId: SEED.firmId });

async function file(name: string, csv: string): Promise<ImportFile> {
  const read = await readImportFile(name, new TextEncoder().encode(csv));
  if (!read.ok) throw new Error(read.message);
  return read.file;
}
const request = (f: ImportFile, mapping: Record<string, string | null>, extra: Record<string, unknown> = {}) => ({
  object: "client",
  fileName: "clients.csv",
  onMatch: "skip",
  mapping,
  headers: f.headers,
  rows: f.rows,
  dry: false,
  ...extra,
});
const clientCount = async () => Number((await q<{ n: string }>("select count(*) as n from public.clients where workspace_id = $1 and deleted_at is null", [SEED.firmId]))[0]!.n);

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-imports-"));
  db = await openLocalDb(join(dir, "db"), MIGRATIONS);
  await seedLocalFirm(db);
  await q("insert into public.property_definitions (workspace_id, object, key, label, type, options) values ($1, 'client', 'tier', 'Tier', 'choice', $2)", [
    SEED.firmId,
    JSON.stringify([
      { value: "gold", label: "Gold" },
      { value: "silver", label: "Silver" },
    ]),
  ]);
}, 60_000);

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

beforeEach(() => {
  signedIn = dana;
});

describe("a 200-row CSV with two of the firm's clients", () => {
  const lines = ["Company,Email,Phone"];
  // Synthetic phones run 555-0100 to 555-0199, so only the first 99 rows have one: a shared phone is a duplicate.
  for (let i = 1; i <= 198; i++) lines.push(`Harborview Client ${i},legal${i}@harborview${i}.example,${i < 100 ? `555-01${String(i).padStart(2, "0")}` : ""}`);
  lines.push("bellhaven marine supply inc.,,");
  lines.push("RIDGEWAY HOLDINGS LLC,,");
  const csv = lines.join("\n");
  const mapping = { Company: "name", Email: "email", Phone: "phone" };
  let run = "";

  it("is checked by a dry run that leaves nothing behind", async () => {
    const before = await clientCount();
    const done = await importFile(request(await file("clients.csv", csv), mapping, { dry: true }), member());
    expect(done.ok && done.result.counts).toEqual({ created: 198, updated: 0, skipped: 2, refused: 0 });
    expect(done.ok && done.result.run).toBeNull();
    // Review names the client each duplicate matches, so Skip or Update is a choice about someone you can see.
    expect(done.ok && done.result.rows.filter((r) => r.outcome === "skipped").map((r) => [r.n, r.reason, r.record_name])).toEqual([
      [200, "duplicate", "Bellhaven Marine Supply Inc."],
      [201, "duplicate", "Ridgeway Holdings LLC"],
    ]);
    expect(done.ok && done.result.rows.find((r) => r.outcome === "created")?.record_name).toBeNull();
    expect(await clientCount()).toBe(before);
    expect(await importHistory()).toEqual([]);
  }, 120_000);

  it("creates 198, skips the 2, and shows the run in Import history", async () => {
    const before = await clientCount();
    const done = await importFile(request(await file("clients.csv", csv), mapping), member());
    if (!done.ok) throw new Error(done.message);
    expect(done.result.counts).toEqual({ created: 198, updated: 0, skipped: 2, refused: 0 });
    run = done.result.run!;
    expect(await clientCount()).toBe(before + 198);

    const [first] = await importHistory();
    expect(first).toMatchObject({ id: run, object: "client", fileName: "clients.csv", headers: ["Company", "Email", "Phone"], rowCount: 200, createdBy: "Dana Okafor", undoneAt: null });
    expect(first!.counts).toEqual({ created: 198, updated: 0, skipped: 2, refused: 0 });

    const opened = await importRun(run);
    expect(opened!.rows).toHaveLength(200);
    expect(opened!.rows[0]).toMatchObject({ n: 2, outcome: "created", recordName: "Harborview Client 1", cells: null });
    expect(opened!.rows.filter((r) => r.outcome === "skipped").map((r) => [r.n, r.reason, r.recordName, r.cells])).toEqual([
      [200, "duplicate", "Bellhaven Marine Supply Inc.", ["bellhaven marine supply inc.", "", ""]],
      [201, "duplicate", "Ridgeway Holdings LLC", ["RIDGEWAY HOLDINGS LLC", "", ""]],
    ]);
  }, 120_000);

  it("is remembered as Dana's mapping, the next import's first guess", async () => {
    const setup = await loadImportSetup("client");
    expect(setup.ok && setup.remembered).toEqual(mapping);
    expect(setup.ok && setup.defs.map((d) => d.key)).toEqual(["tier"]);
  });

  it("is undone once: what it made goes to Recently deleted", async () => {
    const before = await clientCount();
    signedIn = sam;
    // Another attorney doesn't see Dana's run, and can't undo it.
    expect(await undoImport(run)).toEqual({ ok: false, message: "Only whoever ran this import, or the firm's owners and admins, can undo it." });
    expect(await importHistory()).toEqual([]);
    signedIn = dana;
    expect(await undoImport(run)).toEqual({ ok: true, undone: { deleted: 198, kept: [], reverted: 0, unchanged: 0 } });
    expect(await clientCount()).toBe(before - 198);
    expect((await importRun(run))!.run.undoneBy).toBe("Dana Okafor");
    // Again, and it says what the first time took back: the answer to that may never have come.
    expect(await undoImport(run)).toEqual({ ok: false, message: "This import has already been undone.", undone: { deleted: 198, kept: [], reverted: 0, unchanged: 0 } });
  }, 120_000);

  it("comes in again after Undo, and one of the undone clients can't be restored beside its new self", async () => {
    const [undone] = await q<{ id: string }>("select id from public.clients where name = 'Harborview Client 1'");
    const again = await importFile(request(await file("clients.csv", csv), mapping), member());
    if (!again.ok) throw new Error(again.message);
    expect(again.result.counts).toEqual({ created: 198, updated: 0, skipped: 2, refused: 0 });
    expect(await restoreRecord({ object: "client", id: undone!.id })).toEqual({ ok: false, reason: "name_taken" });
    // As it was for the tests after this one.
    expect(await undoImport(again.result.run!)).toMatchObject({ ok: true, undone: { deleted: 198 } });
    expect(await restoreRecord({ object: "client", id: undone!.id })).toEqual({ ok: true });
    await q("update public.clients set deleted_at = now() where id = $1", [undone!.id]);
  }, 120_000);
});

describe("Update the matching record", () => {
  it("fills the mapped values with history, and reads a choice by its label", async () => {
    const f = await file("update.csv", "Name,Industry,Tier\nBellhaven Marine Supply Inc.,Shipping,Gold\n");
    const done = await importFile(request(f, { Name: "name", Industry: "industry", Tier: "properties.tier" }, { onMatch: "update", fileName: "update.csv" }), member());
    expect(done.ok && done.result.rows.map((r) => [r.n, r.outcome, r.record_id])).toEqual([[2, "updated", SEED.clients.bellhaven]]);
    const [client] = await q<{ industry: string; tier: string }>("select industry, properties ->> 'tier' as tier from public.clients where id = $1", [SEED.clients.bellhaven]);
    expect(client).toEqual({ industry: "Shipping", tier: "gold" });
    const changes = await q<{ property: string; source: string }>(
      "select property, source from public.property_changes where record_id = $1 and source = 'import' order by property",
      [SEED.clients.bellhaven],
    );
    expect(changes).toEqual([
      { property: "industry", source: "import" },
      { property: "properties.tier", source: "import" },
    ]);
  }, 60_000);

  it("refuses a row whose cell isn't its property's type, naming the column", async () => {
    const f = await file("tiers.csv", "Name,Tier\nCobalt Labs,Platinum\nDelta Works,Silver\n");
    const done = await importFile(request(f, { Name: "name", Tier: "properties.tier" }, { dry: true }), member());
    expect(done.ok && done.result.rows.map((r) => [r.n, r.outcome, r.reason, r.column, r.detail])).toEqual([
      [2, "refused", "invalid", "Tier", "Choose Gold or Silver."],
      [3, "created", null, null, null],
    ]);
  }, 60_000);
});

describe("who imports", () => {
  it("refuses a paralegal, and a file whose mapping names no client", async () => {
    const f = await file("clients.csv", "Name\nEcho Partners\n");
    signedIn = priya;
    expect(await importFile(request(f, { Name: "name" }), member())).toEqual({
      ok: false,
      status: 403,
      message: "Only the firm's owners, admins and attorneys import clients and people.",
    });
    signedIn = dana;
    expect(await importFile(request(f, { Name: null }), member())).toEqual({ ok: false, status: 400, message: "Choose the column that holds each client's name." });
    expect(await importFile({ ...request(f, { Name: "name" }), rows: [{ n: 2, cells: ["a", "b"] }] }, member())).toMatchObject({ ok: false, status: 400 });
  }, 60_000);
});

describe("the route that takes the file", () => {
  const post = (body: unknown, headers: Record<string, string> = {}) =>
    POST(
      new NextRequest("http://localhost/api/crm/imports", {
        method: "POST",
        headers: { "content-type": "application/json", host: "localhost", ...headers },
        body: JSON.stringify(body),
      }),
    );

  it("runs a dry run sent from the app, and refuses another site, plain text and a body far too big", async () => {
    const f = await file("people.csv", "Name,Email\nLena Marsh,lena@acme.example\n");
    const body = { ...request(f, { Name: "full_name", Email: "email" }, { dry: true }), object: "person", fileName: "people.csv" };
    const ok = await post(body, { origin: "http://localhost" });
    expect(ok.status).toBe(200);
    expect((await ok.json()).result.counts).toEqual({ created: 1, updated: 0, skipped: 0, refused: 0 });
    expect((await post(body, { origin: "https://elsewhere.example" })).status).toBe(403);
    expect((await post(body, { "content-type": "text/plain" })).status).toBe(415);
    expect((await post(body, { "content-length": String(64 * 1024 * 1024) })).status).toBe(413);
  }, 60_000);
});
