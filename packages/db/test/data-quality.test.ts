import { beforeAll, describe, expect, it } from "vitest";
import { allowSeveralFirms, asUser, createTestDb, createUser, type TestPg, type TestTx } from "./harness";

/*
 * M1 Clients and matters, Task 33c: the data quality list's dismissals. A suggestion someone in the firm
 * dismissed stays out of the list for everyone while the value stays the same. Members who can see the record
 * read, add and remove dismissals; nobody adds one in someone else's name, or for a record behind a wall
 * they're outside, or for another firm's record. Hale & Ortiz LLP is synthetic.
 *
 * Falcon Aerospace's only matter is walled, led by Priya; Dev is off the wall. Olu is in another firm. Sam is
 * also a member of that firm, to show a record is filed only under its own firm.
 */
const RACHEL = "00000000-0000-4000-8000-0000000009d1"; // owner
const SAM = "00000000-0000-4000-8000-0000000009d2"; // attorney
const PRIYA = "00000000-0000-4000-8000-0000000009d3"; // attorney, on the wall
const DEV = "00000000-0000-4000-8000-0000000009d4"; // attorney, off the wall
const OLU = "00000000-0000-4000-8000-0000000009d5"; // another firm's owner

let db: TestPg;
let firm: string;
let other: string;
let acme: string;
let falcon: string;
let lena: string;
let brightCo: string;

async function one<T>(sql: string, params: unknown[] = [], on: TestPg | TestTx = db): Promise<T> {
  return (await on.query<T>(sql, params)).rows[0]!;
}
const id = async (sql: string, params: unknown[], on: TestPg | TestTx = db) => (await one<{ id: string }>(sql, params, on)).id;

/** Runs a write that should be refused, in a savepoint so the test's transaction carries on, and returns its code. */
async function refused(tx: TestTx, write: () => Promise<unknown>): Promise<string | undefined> {
  await tx.query("savepoint refused");
  try {
    await write();
  } catch (err) {
    await tx.query("rollback to savepoint refused");
    return (err as { code?: string }).code;
  }
  await tx.query("release savepoint refused");
  throw new Error("The write went through");
}

const dismiss = (tx: TestTx, object: string, record: string, issue: string, value: unknown, ws = firm) =>
  tx.query("insert into public.data_quality_dismissals (workspace_id, object, record_id, issue, value) values ($1, $2, $3, $4, $5::jsonb)", [
    ws,
    object,
    record,
    issue,
    JSON.stringify(value),
  ]);
const dismissed = async (tx: TestTx) =>
  (await tx.query<{ record_id: string; issue: string; value: unknown }>("select record_id, issue, value from public.data_quality_dismissals order by issue")).rows;

beforeAll(async () => {
  db = await createTestDb();
  await allowSeveralFirms(db);
  await createUser(db, RACHEL, "rachel.lee@haleortiz.example");
  await createUser(db, SAM, "sam.okafor@haleortiz.example");
  await createUser(db, PRIYA, "priya.shah@haleortiz.example");
  await createUser(db, DEV, "dev.patel@haleortiz.example");
  await createUser(db, OLU, "olu.ade@brightline.example");
  firm = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id", [RACHEL]);
  await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney'), ($1, $3, 'attorney'), ($1, $4, 'attorney')", [
    firm,
    SAM,
    PRIYA,
    DEV,
  ]);
  other = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Brightline Legal', $1) returning id", [OLU]);
  await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney')", [other, SAM]);
  acme = await id("insert into public.clients (workspace_id, kind, name, status, email, created_by) values ($1, 'organization', 'Acme Supply Co', 'client', 'Legal@Acme.example', $2) returning id", [
    firm,
    RACHEL,
  ]);
  lena = await id("insert into public.people (workspace_id, first_name, last_name, client_id, created_by) values ($1, 'LENA', 'Marsh', $2, $3) returning id", [firm, acme, RACHEL]);
  falcon = await id("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', 'falcon aerospace', 'client', $2) returning id", [firm, RACHEL]);
  await db.query("insert into public.matters (workspace_id, client_id, name, access, practice_area, created_by) values ($1, $2, 'Falcon acquisition', 'walled', 'Corporate', $3)", [
    firm,
    falcon,
    PRIYA,
  ]);
  brightCo = await id("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', 'Bright Co', 'lead', $2) returning id", [other, OLU]);
}, 60_000);

describe("data quality dismissals", () => {
  it("a member dismisses a suggestion in their own name, the firm reads it, and anyone who can see the record takes it back", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      await dismiss(tx, "client", acme, "format:email", "Legal@Acme.example");
      await dismiss(tx, "person", lena, "roles", []);
      const by = await one<{ dismissed_by: string }>("select dismissed_by from public.data_quality_dismissals where issue = 'roles'", [], tx);
      await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [RACHEL]);
      const seen = await dismissed(tx);
      await tx.query("delete from public.data_quality_dismissals where record_id = $1", [lena]);
      return { by, seen, left: await dismissed(tx) };
    });
    expect(got.by.dismissed_by).toBe(SAM);
    expect(got.seen).toEqual([
      { record_id: acme, issue: "format:email", value: "Legal@Acme.example" },
      { record_id: lena, issue: "roles", value: [] },
    ]);
    expect(got.left).toEqual([{ record_id: acme, issue: "format:email", value: "Legal@Acme.example" }]);
  });

  it("refuses a dismissal in someone else's name, a second one for the same issue, an issue it doesn't know, and any edit", async () => {
    const codes = await asUser(db, SAM, async (tx) => {
      const forged = await refused(tx, () =>
        tx.query("insert into public.data_quality_dismissals (workspace_id, object, record_id, issue, value, dismissed_by) values ($1, 'client', $2, 'stale', '\"x\"', $3)", [firm, acme, RACHEL]),
      );
      await dismiss(tx, "client", acme, "stale", "2026-01-05T00:00:00Z");
      const twice = await refused(tx, () => dismiss(tx, "client", acme, "stale", "2026-02-05T00:00:00Z"));
      const unknown = await refused(tx, () => dismiss(tx, "client", acme, "tidy", null));
      // HubSpot's is by a property's name, Spector's own or one of the firm's, and nothing else.
      for (const issue of ["hubspot:phone", "hubspot:properties.nps_2"]) await dismiss(tx, "client", acme, issue, "x");
      const notNames = [];
      for (const issue of ["hubspot:", "hubspot:Phone", "hubspot:the phone", "hubspot:a.b", `hubspot:${"a".repeat(41)}`]) notNames.push(await refused(tx, () => dismiss(tx, "client", acme, issue, "x")));
      const edited = await refused(tx, () => tx.query("update public.data_quality_dismissals set value = '\"y\"' where record_id = $1", [acme]));
      return { forged, twice, unknown, notNames, edited };
    });
    expect(codes).toEqual({ forged: "42501", twice: "23505", unknown: "23514", notNames: Array(5).fill("23514"), edited: "42501" });
  });

  it("keeps a walled record's dismissals from those outside the wall", async () => {
    // Priya dismisses; Dev reads and writes in the same transaction (asUser rolls back at the end).
    const got = await asUser(db, PRIYA, async (tx) => {
      await dismiss(tx, "client", falcon, "format:name", "falcon aerospace");
      await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [DEV]);
      return { seen: await dismissed(tx), write: await refused(tx, () => dismiss(tx, "client", falcon, "stale", "2026-01-05T00:00:00Z")) };
    });
    expect(got).toEqual({ seen: [], write: "42501" });
  });

  it("keeps each firm's dismissals to itself, and files a record only under its own firm", async () => {
    const got = await asUser(db, OLU, async (tx) => ({
      write: await refused(tx, () => dismiss(tx, "client", acme, "format:email", "Legal@Acme.example")),
    }));
    expect(got.write).toBe("42501");
    const sam = await asUser(db, SAM, async (tx) => ({
      // Sam is in both firms; Brightline's client isn't Hale & Ortiz's to dismiss.
      crossed: await refused(tx, () => dismiss(tx, "client", brightCo, "stale", "2026-01-05T00:00:00Z", firm)),
      own: await dismiss(tx, "client", brightCo, "stale", "2026-01-05T00:00:00Z", other).then(async () => (await dismissed(tx)).filter((d) => d.record_id === brightCo).length),
    }));
    expect(sam).toEqual({ crossed: "42501", own: 1 });
  });
});
