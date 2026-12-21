import { beforeAll, describe, expect, it } from "vitest";
import {
  addDiscoveryItem,
  assignDiscoveryItem,
  createDiscoverySet,
  extendDiscovery,
  linkDiscoveryProduction,
  listDiscovery,
  raiseDiscoveryObjection,
  recordDiscoveryResponse,
  resolveDiscoveryObjection,
  reviewDiscoveryResponse,
  unlinkDiscoveryProduction,
  type DiscoveryWrite,
} from "../src/repo/discovery";
import type { SpectorDb } from "../src/types";
import { createTestDb, createUser, testSpectorDb, type TestPg } from "./harness";

/*
 * The discovery register's repo (O: firm operations, slice 4), as the members of a synthetic firm use it. Falcon is
 * walled: Priya (attorney) and Paul (paralegal) are on it; Dev (attorney) is not.
 */
const RACHEL = "00000000-0000-4000-8000-0000000007d1";
const PRIYA = "00000000-0000-4000-8000-0000000007d3";
const DEV = "00000000-0000-4000-8000-0000000007d4";
const PAUL = "00000000-0000-4000-8000-0000000007d5";

let pg: TestPg;
let db: SpectorDb;
let firm: string;
let falcon: string;
let record: string;
const as = (userId: string) => ({ userId, firmId: firm });

const ok = (w: DiscoveryWrite): string => {
  if (w.outcome !== "ok") throw new Error(`Expected ok, got ${JSON.stringify(w)}`);
  return w.id;
};
const id = async (sql: string, params: unknown[]) => (await pg.query<{ id: string }>(sql, params)).rows[0]!.id;

beforeAll(async () => {
  pg = await createTestDb();
  db = testSpectorDb(pg);
  for (const [u, e] of [
    [RACHEL, "rachel.lee@haleortiz.example"],
    [PRIYA, "priya.shah@haleortiz.example"],
    [DEV, "dev.patel@haleortiz.example"],
    [PAUL, "paul.okafor@haleortiz.example"],
  ])
    await createUser(pg, u!, e!);
  await pg.query("update public.profiles set display_name = 'Priya Shah' where id = $1", [PRIYA]);
  firm = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id", [RACHEL]);
  await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney'), ($1, $3, 'attorney'), ($1, $4, 'paralegal')", [
    firm,
    PRIYA,
    DEV,
    PAUL,
  ]);
  const client = await id("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', 'Falcon Aerospace', 'client', $2) returning id", [
    firm,
    RACHEL,
  ]);
  falcon = await id(
    "insert into public.matters (workspace_id, client_id, name, access, practice_area, created_by) values ($1, $2, 'Falcon v. Orbit Parts', 'walled', 'Litigation', $3) returning id",
    [firm, client, PRIYA],
  );
  await pg.query("insert into public.matter_team (matter_id, workspace_id, user_id, added_by) values ($1, $2, $3, $4)", [falcon, firm, PAUL, PRIYA]);
  record = await id(
    `insert into public.evidence_files (workspace_id, matter_id, name, sha256, bytes, content_type, storage_path, uploaded_by)
     values ($1, $2, 'Purchase orders 2025.pdf', $3, 1024, 'application/pdf', 'x', $4) returning id`,
    [firm, falcon, "c".repeat(64), PRIYA],
  );
}, 60_000);

describe("the discovery register's repo", () => {
  it("files a set, a request with subparts and responses, and reads it back item by item", async () => {
    const set = ok(
      await createDiscoverySet(db, as(PAUL), falcon, {
        direction: "received",
        kind: "interrogatories",
        title: "Orbit's first interrogatories",
        otherParty: "Orbit Parts Inc",
        servedOn: "2026-11-02",
        responseDueOn: "2020-12-02",
      }),
    );
    const request = ok(await addDiscoveryItem(db, as(PAUL), set, { number: 3, body: "Identify every supplier." }));
    const a = ok(await addDiscoveryItem(db, as(PAUL), set, { parentId: request, body: "Name each supplier." }));
    const b = ok(await addDiscoveryItem(db, as(PAUL), set, { parentId: request, body: "State each contract's dates." }));
    ok(await addDiscoveryItem(db, as(PAUL), set, { parentId: request, body: "Identify who approved each contract." }));
    expect(await addDiscoveryItem(db, as(PAUL), set, { number: 3, body: "Again." })).toEqual({ outcome: "conflict", reason: "duplicate" });

    ok(await extendDiscovery(db, as(PAUL), set, { itemId: a, dueOn: "2099-01-01", reason: "Agreed by letter" }));
    ok(await extendDiscovery(db, as(PAUL), set, { itemId: b, dueOn: "2099-01-01", reason: "Agreed by letter" }));
    const first = ok(await recordDiscoveryResponse(db, as(PAUL), a, { body: "Orbit Parts Inc." }));
    ok(await recordDiscoveryResponse(db, as(PAUL), a, { body: "Orbit Parts Inc and Delta Machining LLC.", servedOn: "2026-12-10" }));
    ok(await recordDiscoveryResponse(db, as(PAUL), b, { body: "March 2024 to March 2026." }));
    expect(await recordDiscoveryResponse(db, as(PAUL), request, { body: "See documents." })).toEqual({ outcome: "conflict", reason: "has_subparts" });
    // A paralegal can't review; an attorney can, of the version she read.
    expect(await reviewDiscoveryResponse(db, as(PAUL), first)).toEqual({ outcome: "attorney_only" });
    ok(await reviewDiscoveryResponse(db, as(PRIYA), first, { note: "Superseded below." }));

    const [read] = await listDiscovery(db, as(PRIYA), falcon);
    expect(read).toMatchObject({ title: "Orbit's first interrogatories", direction: "received", responseDueOn: "2020-12-02" });
    const req = read!.items[0]!;
    expect(req).toMatchObject({ label: "3", state: "partly_answered", late: true, subpartCount: 3, subpartsAnswered: 2 });
    expect(req.subparts.map((s) => [s.label, s.state, s.late])).toEqual([
      ["3(a)", "supplemented", false],
      ["3(b)", "answered", false],
      ["3(c)", "requested", true],
    ]);
    const sa = req.subparts[0]!;
    expect(sa.responses.map((r) => r.version)).toEqual([1, 2]);
    expect(sa.reviews).toEqual([expect.objectContaining({ version: 1, reviewedByName: "Priya Shah", note: "Superseded below." })]);
    expect(sa.extensions).toEqual([expect.objectContaining({ dueOn: "2099-01-01", priorDueOn: "2020-12-02", reason: "Agreed by letter" })]);

    // Nothing is disputed yet.
    expect([req, ...req.subparts].some((i) => i.state === "disputed")).toBe(false);
  });

  it("objections, assignments and productions, with the attorney's resolution", async () => {
    const set = ok(await createDiscoverySet(db, as(PRIYA), falcon, { direction: "served", kind: "production", title: "Our first requests" }));
    const item = ok(await addDiscoveryItem(db, as(PRIYA), set, { number: 1, body: "Produce all purchase orders." }));
    const objection = ok(await raiseDiscoveryObjection(db, as(PAUL), item, { ground: "Privilege", substantive: true }));
    expect(await resolveDiscoveryObjection(db, as(PAUL), objection, { outcome: "withdrawn" })).toEqual({ outcome: "attorney_only" });

    let [read] = await listDiscovery(db, as(PRIYA), falcon);
    expect(read!.items[0]!.state).toBe("disputed");

    ok(await resolveDiscoveryObjection(db, as(PRIYA), objection, { outcome: "resolved", note: "Agreed to a log" }));
    expect(await resolveDiscoveryObjection(db, as(PRIYA), objection, { outcome: "withdrawn" })).toEqual({ outcome: "conflict", reason: "already_resolved" });
    expect(await assignDiscoveryItem(db, as(PRIYA), item, DEV)).toEqual({ outcome: "conflict", reason: "cannot_open" });
    ok(await assignDiscoveryItem(db, as(PRIYA), item, PRIYA));
    const link = ok(await linkDiscoveryProduction(db, as(PAUL), item, { fileId: record, bates: "FAL000001-FAL000240" }));
    expect(await linkDiscoveryProduction(db, as(PAUL), item, { fileId: record })).toEqual({ outcome: "conflict", reason: "duplicate" });
    ok(await unlinkDiscoveryProduction(db, as(PAUL), link));
    expect(await unlinkDiscoveryProduction(db, as(PAUL), link)).toEqual({ outcome: "conflict", reason: "already_unlinked" });

    [read] = await listDiscovery(db, as(PRIYA), falcon);
    const got = read!.items[0]!;
    expect(got).toMatchObject({ state: "requested", assignedToName: "Priya Shah" });
    expect(got.objections[0]).toMatchObject({ outcome: "resolved", resolvedByName: "Priya Shah", resolvedAgainstVersion: null });
    expect(got.productions[0]).toMatchObject({ fileName: "Purchase orders 2025.pdf", bates: "FAL000001-FAL000240", unlinkedAt: expect.any(String) });
  });

  it("someone off the wall reads nothing and is refused as for a missing matter", async () => {
    const [set] = await listDiscovery(db, as(PRIYA), falcon);
    expect(await listDiscovery(db, as(DEV), falcon)).toEqual([]);
    expect(await createDiscoverySet(db, as(DEV), falcon, { direction: "received", kind: "other", title: "x" })).toEqual({ outcome: "not_allowed" });
    expect(await addDiscoveryItem(db, as(DEV), set!.id, { number: 9, body: "x" })).toEqual({ outcome: "not_allowed" });
    expect(await recordDiscoveryResponse(db, as(DEV), set!.items[0]!.id, { body: "x" })).toEqual({ outcome: "not_allowed" });
    expect(await assignDiscoveryItem(db, as(DEV), set!.items[0]!.id, DEV)).toEqual({ outcome: "not_allowed" });
    expect(await createDiscoverySet(db, as(PRIYA), falcon, { direction: "received", kind: "other", title: " " })).toEqual({ outcome: "invalid" });
  });
});
