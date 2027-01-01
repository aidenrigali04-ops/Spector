import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, createUser, type TestPg, type TestTx } from "./harness";

/*
 * M1 Clients and matters, slice 5, task 30: import runs. A file's rows become clients or people as the person
 * importing could make them one at a time: under the same policies, checks and walls, each new client
 * conflict-checked, a duplicate skipped or updated as they chose, and a refused row refusing only itself. A dry
 * run is the run rolled back. Undo takes back what a run made and changed. Hale & Ortiz LLP is synthetic.
 *
 * Priya leads the walled Falcon matter; Falcon Aerospace's only matter is walled, so Dev (off the wall) can't
 * see the client. Pat is a paralegal. Olu is in another firm.
 */
const RACHEL = "00000000-0000-4000-8000-0000000008b1"; // owner
const SAM = "00000000-0000-4000-8000-0000000008b2"; // attorney
const PRIYA = "00000000-0000-4000-8000-0000000008b3"; // attorney, on the wall
const DEV = "00000000-0000-4000-8000-0000000008b4"; // attorney, off the wall
const PAT = "00000000-0000-4000-8000-0000000008b5"; // paralegal
const OLU = "00000000-0000-4000-8000-0000000008b6"; // another firm's owner

let db: TestPg;
let firm: string;
let acme: string;
let falcon: string;
let lena: string;

async function one<T>(sql: string, params: unknown[] = [], on: TestPg | TestTx = db): Promise<T> {
  return (await on.query<T>(sql, params)).rows[0]!;
}
const id = async (sql: string, params: unknown[], on: TestPg | TestTx = db) => (await one<{ id: string }>(sql, params, on)).id;
const actAs = (tx: TestTx, user: string) => tx.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);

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

interface Row {
  n: number;
  values?: Record<string, unknown>;
  refused?: { column: string; detail: string };
  cells?: string[];
}
interface Outcome {
  n: number;
  outcome: "created" | "updated" | "skipped" | "refused";
  record_id: string | null;
  reason: string | null;
  column: string | null;
  detail: string | null;
}
interface Answer {
  run: string | null;
  counts: { created: number; updated: number; skipped: number; refused: number };
  rows: Outcome[];
}
const importRows = async (
  tx: TestTx,
  rows: Row[],
  {
    object = "client",
    onMatch = "skip",
    dry = false,
    file = "clients.csv",
    ws = firm,
    headers = ["Name", "Domain"],
  }: { object?: string; onMatch?: string; dry?: boolean; file?: string; ws?: string; headers?: unknown } = {},
) =>
  (
    await one<{ answer: Answer }>(
      "select public.import_records($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, $8::jsonb) as answer",
      [object, ws, file, onMatch, JSON.stringify({ Name: "name" }), JSON.stringify(rows), dry, JSON.stringify(headers)],
      tx,
    )
  ).answer;
const outcomes = (a: Answer) => a.rows.map((r) => [r.n, r.outcome, r.reason]);
const clientNamed = (tx: TestTx, name: string) =>
  tx.query<{ id: string; created_by: string; status: string; properties: Record<string, unknown> }>(
    "select id, created_by, status::text, properties from public.clients where name = $1",
    [name],
  );

beforeAll(async () => {
  db = await createTestDb();
  await createUser(db, RACHEL, "rachel.lee@haleortiz.example");
  await createUser(db, SAM, "sam.okafor@haleortiz.example");
  await createUser(db, PRIYA, "priya.shah@haleortiz.example");
  await createUser(db, DEV, "dev.patel@haleortiz.example");
  await createUser(db, PAT, "pat.lowe@haleortiz.example");
  await createUser(db, OLU, "olu.ade@brightline.example");
  firm = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id", [RACHEL]);
  await db.query(
    "insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney'), ($1, $3, 'attorney'), ($1, $4, 'attorney'), ($1, $5, 'paralegal')",
    [firm, SAM, PRIYA, DEV, PAT],
  );
  await db.query("insert into public.workspaces (kind, name, created_by) values ('org', 'Brightline Legal', $1)", [OLU]);
  acme = await id(
    "insert into public.clients (workspace_id, kind, name, status, domain, email, phone, created_by) values ($1, 'organization', 'Acme Supply Co', 'client', 'acme.example', 'legal@acme.example', '555-0101', $2) returning id",
    [firm, RACHEL],
  );
  lena = await id(
    "insert into public.people (workspace_id, first_name, last_name, email, phone, client_id, created_by) values ($1, 'Lena', 'Marsh', 'lena@acme.example', '555-0102', $2, $3) returning id",
    [firm, acme, RACHEL],
  );
  falcon = await id("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', 'Falcon Aerospace', 'client', $2) returning id", [
    firm,
    RACHEL,
  ]);
  await db.query("insert into public.matters (workspace_id, client_id, name, access, practice_area, created_by) values ($1, $2, 'Falcon acquisition', 'walled', 'Corporate', $3)", [
    firm,
    falcon,
    PRIYA,
  ]);
  await db.query(
    "insert into public.property_definitions (workspace_id, object, key, label, type, options, group_name) values ($1, 'client', 'tier', 'Tier', 'choice', $2, 'Custom properties')",
    [firm, JSON.stringify([{ value: "gold", label: "Gold" }, { value: "silver", label: "Silver" }, { value: "bronze", label: "Bronze", archived: true }])],
  );
}, 60_000);

const MIXED: Row[] = [
  { n: 2, values: { name: "Brightwater Mills", domain: "brightwater.example", status: "client", "properties.tier": "gold" } },
  { n: 3, values: { name: "Acme Supply Company", domain: "acme.example" }, cells: ["Acme Supply Company", "acme.example"] },
  { n: 4, values: { name: "brightwater mills" }, cells: ["brightwater mills", ""] },
  { n: 5, values: { name: "Cobalt Labs", email: "not-an-email" }, cells: ["Cobalt Labs", "not-an-email"] },
  { n: 6, refused: { column: "Tier", detail: "“Gld” isn't a Tier option." }, cells: ["Delta Co", "Gld"] },
  { n: 7, values: { name: "Ember & Co", "properties.tier": "bronze" }, cells: ["Ember & Co", "Bronze"] },
];

describe("import runs", () => {
  it("a run creates, skips and refuses rows as told, keeps each row's outcome, and a refused row refuses only itself", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const answer = await importRows(tx, MIXED);
      const made = (await clientNamed(tx, "Brightwater Mills")).rows;
      const run = await one<Record<string, unknown>>(
        "select object, file_name, on_match, headers, row_count, created_count, updated_count, skipped_count, refused_count, created_by from public.import_runs where id = $1",
        [answer.run],
        tx,
      );
      const kept = (
        await tx.query<{ row_number: number; outcome: string; cells: string[] | null }>(
          "select row_number, outcome, cells from public.import_rows where run_id = $1 order by row_number",
          [answer.run],
        )
      ).rows;
      return { answer, made, run, kept, others: (await tx.query("select 1 from public.clients where name in ('Cobalt Labs', 'Delta Co', 'Ember & Co')")).rows };
    });
    expect(outcomes(got.answer)).toEqual([
      [2, "created", null],
      [3, "skipped", "duplicate"],
      [4, "skipped", "duplicate_in_file"],
      [5, "refused", "invalid"],
      [6, "refused", "invalid"],
      [7, "refused", "invalid"],
    ]);
    expect(got.answer.counts).toEqual({ created: 1, updated: 0, skipped: 2, refused: 3 });
    expect(got.answer.rows[0]!.record_id).toBe(got.made[0]!.id);
    expect(got.answer.rows[1]!.record_id).toBe(acme);
    expect(got.answer.rows[4]).toMatchObject({ column: "Tier", detail: "“Gld” isn't a Tier option." });
    expect(got.made).toEqual([expect.objectContaining({ created_by: SAM, status: "client", properties: { tier: "gold" } })]);
    expect(got.run).toEqual({
      object: "client",
      file_name: "clients.csv",
      on_match: "skip",
      // The file's columns in their order, to hand back the rows not imported as the file had them.
      headers: ["Name", "Domain"],
      row_count: 6,
      created_count: 1,
      updated_count: 0,
      skipped_count: 2,
      refused_count: 3,
      created_by: SAM,
    });
    // A row that wasn't imported keeps its cells, to fix and import again; a created one doesn't need them.
    expect(got.kept.map((r) => [r.row_number, r.outcome, r.cells?.[0] ?? null])).toEqual([
      [2, "created", null],
      [3, "skipped", "Acme Supply Company"],
      [4, "skipped", "brightwater mills"],
      [5, "refused", "Cobalt Labs"],
      [6, "refused", "Delta Co"],
      [7, "refused", "Ember & Co"],
    ]);
    expect(got.others).toEqual([]);
  });

  it("a dry run meets every check the run would, and leaves nothing behind", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const count = async (table: string) => (await one<{ n: number }>(`select count(*)::int as n from public.${table}`, [], tx)).n;
      const before = { clients: await count("clients"), runs: await count("import_runs"), rows: await count("import_rows"), changes: await count("property_changes") };
      const answer = await importRows(tx, MIXED, { dry: true });
      const auditAfter = (await tx.query("select 1 from public.audit_events where summary like '%Brightwater%'")).rows;
      const after = { clients: await count("clients"), runs: await count("import_runs"), rows: await count("import_rows"), changes: await count("property_changes") };
      return { answer, before, after, auditAfter };
    });
    expect(outcomes(got.answer)).toEqual([
      [2, "created", null],
      [3, "skipped", "duplicate"],
      [4, "skipped", "duplicate_in_file"],
      [5, "refused", "invalid"],
      [6, "refused", "invalid"],
      [7, "refused", "invalid"],
    ]);
    expect(got.answer.run).toBeNull();
    expect(got.answer.rows[0]!.record_id).toBeNull();
    expect(got.after).toEqual(got.before);
    expect(got.auditAfter).toEqual([]);
  });

  it("a client is a duplicate by domain, email, phone or name; a person by email, phone or name", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const clients = await importRows(
        tx,
        [
          { n: 2, values: { name: "Acme Holdings", domain: "acme.example" } },
          { n: 3, values: { name: "Acme Two", email: "LEGAL@acme.example" } },
          { n: 4, values: { name: "Acme Three", phone: "(555) 0101" } },
          { n: 5, values: { name: "ACME  Supply Co" } },
          { n: 6, values: { name: "Granite Works", phone: "101" } },
        ],
        { dry: true },
      );
      const people = await importRows(
        tx,
        [
          { n: 2, values: { first_name: "L.", last_name: "Marsh", email: "Lena@Acme.example" } },
          { n: 3, values: { first_name: "Lena", last_name: "M", phone: "555 0102" } },
          { n: 4, values: { first_name: "lena", last_name: "marsh" } },
          { n: 5, values: { first_name: "Omar", last_name: "Reyes", email: "omar@granite.example" } },
        ],
        { object: "person", dry: true, file: "people.csv" },
      );
      return { clients, people };
    });
    expect(got.clients.rows.map((r) => [r.n, r.outcome, r.record_id])).toEqual([
      [2, "skipped", acme],
      [3, "skipped", acme],
      [4, "skipped", acme],
      [5, "skipped", acme],
      // Three digits are no phone number to match on.
      [6, "created", null],
    ]);
    expect(got.people.rows.map((r) => [r.n, r.outcome, r.record_id])).toEqual([
      [2, "skipped", lena],
      [3, "skipped", lena],
      [4, "skipped", lena],
      [5, "created", null],
    ]);
  });

  it("two rows that match only each other are found once spaces, capitals and blanks are cleaned up", async () => {
    const got = await asUser(db, SAM, async (tx) => ({
      clients: await importRows(
        tx,
        [
          { n: 2, values: { name: "Birch Mill", email: " Ops@Birch.example " } },
          { n: 3, values: { name: "Oak Lumber", email: "ops@birch.example" } },
          { n: 4, values: { name: "Cedar Works", domain: "CEDAR.example" } },
          { n: 5, values: { name: "Pine Labs", domain: " cedar.example " } },
          { n: 6, values: { name: " Dune  Partners" } },
          { n: 7, values: { name: "dune partners ", kind: " " } },
          // A blank type is an organization: a shared phone and first word are enough.
          { n: 8, values: { name: "Elm Dental", kind: " ", phone: "(555) 0190" } },
          { n: 9, values: { name: "Elm Group", kind: "organization", phone: " 555-0190" } },
        ],
        { dry: true },
      ),
      people: await importRows(
        tx,
        [
          { n: 2, values: { first_name: " Ida ", last_name: "Ross" } },
          { n: 3, values: { first_name: "IDA", last_name: " ross " } },
          { n: 4, values: { first_name: "Vance", last_name: " " } },
          { n: 5, values: { first_name: "vance" } },
        ],
        { object: "person", dry: true, file: "people.csv" },
      ),
    }));
    const said = (r: typeof got.clients) => r.rows.map((x) => [x.n, x.outcome, x.detail]);
    expect(said(got.clients)).toEqual([
      [2, "created", null],
      [3, "skipped", "Repeats row 2"],
      [4, "created", null],
      [5, "skipped", "Repeats row 4"],
      [6, "created", null],
      [7, "skipped", "Repeats row 6"],
      [8, "created", null],
      [9, "skipped", "Repeats row 8"],
    ]);
    expect(said(got.people)).toEqual([
      [2, "created", null],
      [3, "skipped", "Repeats row 2"],
      [4, "created", null],
      [5, "skipped", "Repeats row 4"],
    ]);
  });

  it("people who share an office phone stay two people, in the file and with someone Spector has", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const run = (rows: Row[], onMatch: "skip" | "update") => importRows(tx, rows, { object: "person", file: "people.csv", onMatch });
      // Someone Spector has with a phone and no email: what a colleague's row would have filled in.
      const cy = await id("insert into public.people (workspace_id, first_name, last_name, phone, created_by) values ($1, 'Cy', 'Park', '555-0177', $2) returning id", [firm, SAM], tx);
      const office = (n: number, first: string, title: string) => ({ n, values: { first_name: first, last_name: "Reyes", email: `${first.toLowerCase()}@office.example`, phone: "(555) 0177", title } });
      const updated = await run([office(2, "Ann", "CEO"), office(3, "Bo", "CFO")], "update");
      const skipped = await run([office(2, "Dee", "Clerk"), office(3, "Eli", "Clerk")], "skip");
      const cyNow = await one<{ email: string | null; title: string | null }>("select email, title from public.people where id = $1", [cy], tx);
      const people = (await tx.query("select first_name, email, title from public.people where last_name = 'Reyes' and phone = '(555) 0177' order by 1")).rows;
      return { updated, skipped, cyNow, people };
    });
    expect(outcomes(got.updated)).toEqual([
      [2, "created", null],
      [3, "created", null],
    ]);
    expect(outcomes(got.skipped)).toEqual([
      [2, "created", null],
      [3, "created", null],
    ]);
    expect(got.cyNow).toEqual({ email: null, title: null });
    expect(got.people).toEqual([
      { first_name: "Ann", email: "ann@office.example", title: "CEO" },
      { first_name: "Bo", email: "bo@office.example", title: "CFO" },
      { first_name: "Dee", email: "dee@office.example", title: "Clerk" },
      { first_name: "Eli", email: "eli@office.example", title: "Clerk" },
    ]);
  });

  it("a phone is a match with a name that fits; an email is one by itself", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const people = await importRows(
        tx,
        [
          { n: 2, values: { first_name: "LENA", last_name: "Marsh-Hale", phone: "555 0102" } },
          { n: 3, values: { first_name: "Len", last_name: "Marsh", phone: "555 0102" } },
          { n: 4, values: { first_name: "Helena", last_name: "Marsh", email: "lena@acme.example", phone: "555 0188" } },
        ],
        { object: "person", dry: true, file: "people.csv" },
      );
      const clients = await importRows(
        tx,
        [
          { n: 2, values: { name: "Acme Freight", phone: "555-0101" } },
          { n: 3, values: { name: "Pier Nine Freight", phone: "555-0101" } },
          { n: 4, values: { name: "Pier Nine Holdings", phone: "555-0101" } },
          { n: 5, values: { name: "Quayside Freight", phone: "555-0101" } },
        ],
        { dry: true, onMatch: "update" },
      );
      return { people, clients };
    });
    expect(got.people.rows.map((r) => [r.n, r.outcome, r.record_id])).toEqual([
      [2, "skipped", lena],
      [3, "created", null],
      [4, "skipped", lena],
    ]);
    // Acme is matched, with nothing to change. The two Pier Nines are one; Quayside, in the same building, is its own.
    expect(got.clients.rows.map((r) => [r.n, r.outcome, r.reason])).toEqual([
      [2, "skipped", "unchanged"],
      [3, "created", null],
      [4, "skipped", "duplicate_in_file"],
      [5, "created", null],
    ]);
  });

  it("no one's details go to a colleague of the same first name, nor a company's to its neighbour", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const ann = await id("insert into public.people (workspace_id, first_name, last_name, email, phone, title, created_by) values ($1, 'Ann', 'Reyes', 'ann.reyes@office.example', '555-0177', 'CEO', $2) returning id", [firm, SAM], tx);
      // Its id chosen here: RETURNING would read the new client before Sam can see it.
      const smith = "00000000-0000-4000-8000-0000000008c1";
      await tx.query("insert into public.clients (id, workspace_id, kind, name, status, domain, phone, created_by) values ($1, $2, 'organization', 'The Smith Group', 'client', 'smith.example', '555-0178', $3)", [smith, firm, SAM]);
      const row = (n: number, last: string, email?: string) => ({ n, values: { first_name: "Ann", last_name: last, email, phone: "555-0177", title: "Clerk" } });
      const people = await importRows(tx, [row(2, "Park", "ann.park@office.example"), row(3, "Lowe"), row(4, "R.", "ann.r@office.example"), row(5, "Reyes", "ann@home.example"), row(6, "R")], {
        object: "person",
        file: "people.csv",
        onMatch: "update",
        dry: true,
      });
      const clients = await importRows(
        tx,
        [
          { n: 2, values: { name: "The Jones Group", domain: "jones.example", email: "hello@jones.example", phone: "555-0178" } },
          { n: 3, values: { name: "The Lowe Group", phone: "555-0178" } },
          { n: 4, values: { name: "Smith Group LLC", phone: "555-0178", industry: "Freight" } },
          // The row before it gave no website, but the client it is has one.
          { n: 5, values: { name: "Smith Freight", domain: "smithfreight.example", phone: "555-0178" } },
          { n: 6, values: { name: "John Adams", kind: "person", phone: "555-0179" } },
          { n: 7, values: { name: "John Cole", kind: "person", phone: "555-0179" } },
        ],
        { dry: true, onMatch: "update" },
      );
      return { ann, smith, people, clients };
    });
    expect(got.people.rows.map((r) => [r.n, r.outcome, r.reason, r.record_id])).toEqual([
      [2, "created", null, null],
      [3, "created", null, null],
      // An initial could be hers, and the email says it isn't.
      [4, "created", null, null],
      // Her full name and her phone: it's her, with a new email.
      [5, "updated", null, got.ann],
      // By now hers and row 4's: the initial fits both, so it's a repeat of the first.
      [6, "skipped", "duplicate_in_file", null],
    ]);
    expect(got.clients.rows.map((r) => [r.n, r.outcome, r.reason, r.record_id])).toEqual([
      [2, "created", null, null],
      [3, "created", null, null],
      [4, "updated", null, got.smith],
      [5, "created", null, null],
      [6, "created", null, null],
      [7, "created", null, null],
    ]);
  });

  it("two people of one name with their own emails are both added; a client who is a person is left as they are", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const omar = await id("insert into public.people (workspace_id, first_name, last_name, created_by) values ($1, 'Omar', 'Bell', $2) returning id", [firm, SAM], tx);
      const john = "00000000-0000-4000-8000-0000000008c2";
      await tx.query("insert into public.clients (id, workspace_id, kind, name, status, email, created_by) values ($1, $2, 'person', 'John Baker', 'client', 'john@home.example', $3)", [john, firm, SAM]);
      const row = (n: number, email?: string) => ({ n, values: { first_name: "Omar", last_name: "Bell", email } });
      const people = await importRows(tx, [row(2, "omar@one.example"), row(3, "omar@two.example"), row(4, "omar@three.example"), row(5), row(6, "OMAR@two.example")], { object: "person", file: "people.csv", onMatch: "update" });
      const client = await importRows(tx, [{ n: 2, values: { name: "John Baker", email: "baker@office.example", address: "1 Quay St" } }], { onMatch: "update" });
      const emails = (await tx.query<{ email: string }>("select email from public.people where last_name = 'Bell' order by 1")).rows.map((r) => r.email);
      return { omar, john, people, client, emails, johnNow: await one("select email, address from public.clients where id = $1", [john], tx) };
    });
    expect(got.people.rows.map((r) => [r.n, r.outcome, r.reason, r.detail])).toEqual([
      // Spector's Omar had no email, so the first is him; from then on, the others aren't.
      [2, "updated", null, null],
      [3, "created", null, null],
      [4, "created", null, null],
      [5, "skipped", "duplicate_in_file", "Repeats row 2"],
      [6, "skipped", "duplicate_in_file", "Repeats row 3"],
    ]);
    expect(got.people.rows[0]!.record_id).toBe(got.omar);
    expect(got.emails).toEqual(["omar@one.example", "omar@three.example", "omar@two.example"]);
    expect(got.client.rows.map((r) => [r.outcome, r.reason, r.record_id, r.detail])).toEqual([["skipped", "ambiguous", got.john, "Matches a client by name, but not their email or phone"]]);
    expect(got.johnNow).toEqual({ email: "john@home.example", address: null });
  });

  it("a website is an organization's: it doesn't join people to each other or to their company, nor tell them apart", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const add = async (kind: "person" | "organization", name: string, domain: string, email: string | null, phone: string | null = null) => {
        await tx.query("insert into public.clients (workspace_id, kind, name, status, domain, email, phone, created_by) values ($1, $2, $3, 'client', $4, $5, $6, $7)", [firm, kind, name, domain, email, phone, SAM]);
        return id("select id from public.clients where name = $1", [name], tx);
      };
      const ivy = await add("person", "Ivy Stone", "bigmill.example", "ivy@home.example");
      const mill = await add("organization", "Big Mill", "bigmill.example", null);
      const kai = await add("person", "Kai Moss", "kaimoss.example", null, "555-0191");
      const row = (n: number, kind: string, name: string, domain: string, more: Record<string, string> = {}) => ({ n, values: { kind, name, domain, ...more } });
      const file = [
        // Two at the same employer as Ivy, and the employer itself: Big Mill is only itself.
        row(2, "person", "Jon Vale", "bigmill.example", { email: "jon@home.example" }),
        row(3, "person", "Una Vale", "BIGMILL.example", { email: "una@home.example" }),
        row(4, "organization", "The Big Mill Company", "bigmill.example"),
        // Kai's own company, and someone at it on the same line.
        row(5, "organization", "Moss Works", "kaimoss.example"),
        row(6, "person", "Kai Lund", "kaimoss.example", { phone: "555-0191" }),
        // Kai again by phone and a name that fits, though his row gives another website.
        row(7, "person", "Kai M", "kai.example", { phone: "555-0191" }),
        // A person and a company on one line whose names begin alike.
        row(8, "person", "Rowan Pell", "rowan.example", { phone: "555-0192" }),
        row(9, "organization", "Rowan Street Dental", "rowan.example", { phone: "555-0192" }),
        // Two companies with one website are one.
        row(10, "organization", "Tidewater Freight", "tidewater.example", { email: "ops@tidewater.example" }),
        row(11, "organization", "Tidewater Logistics", "tidewater.example", { email: "hello@tidewater.example" }),
      ];
      const skipped = await importRows(tx, file, { dry: true });
      // Someone else called Ivy Stone, at the same place: hers stays as it is.
      const other = await importRows(tx, [row(2, "person", "Ivy Stone", "bigmill.example", { email: "stone@work.example", address: "1 Quay St" })], { onMatch: "update" });
      return { ivy, mill, kai, skipped, other, ivyNow: await one("select email, address from public.clients where id = $1", [ivy], tx) };
    });
    expect(got.skipped.rows.map((r) => [r.n, r.outcome, r.reason, r.record_id])).toEqual([
      [2, "created", null, null],
      [3, "created", null, null],
      [4, "skipped", "duplicate", got.mill],
      [5, "created", null, null],
      [6, "created", null, null],
      [7, "skipped", "duplicate", got.kai],
      [8, "created", null, null],
      [9, "created", null, null],
      [10, "created", null, null],
      [11, "skipped", "duplicate_in_file", null],
    ]);
    expect(got.other.rows.map((r) => [r.outcome, r.reason, r.record_id])).toEqual([["skipped", "ambiguous", got.ivy]]);
    expect(got.ivyNow).toEqual({ email: "ivy@home.example", address: null });
  });

  it("a person and their company on one phone are two clients, unless their names or emails are the same", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const add = async (kind: "person" | "organization", name: string, phone: string, email: string | null = null) => {
        await tx.query("insert into public.clients (workspace_id, kind, name, status, phone, email, created_by) values ($1, $2, $3, 'client', $4, $5, $6)", [firm, kind, name, phone, email, SAM]);
        return id("select id from public.clients where name = $1", [name], tx);
      };
      const dana = await add("person", "Dana Cole", "555-0181");
      const pell = await add("organization", "Rory Pell Design LLC", "555-0182", "studio@pell.example");
      const row = (n: number, name: string, phone: string, more: Record<string, string> = {}) => ({ n, values: { name, phone, ...more } });
      const run = await importRows(
        tx,
        [
          // Her company, with a type and without one.
          row(2, "Dana Cole Design LLC", "555-0181", { kind: "organization" }),
          row(3, "Dana Cole Studio", "555-0181"),
          // The company is there, and the person is new.
          row(4, "Rory Pell", "555-0182", { kind: "person" }),
          // Both new, in one file.
          row(5, "Imani Frost", "555-0183", { kind: "person" }),
          row(6, "Imani Frost Catering", "555-0183", { kind: "organization" }),
        ],
        { dry: true },
      );
      const same = await importRows(
        tx,
        [
          // The same name with no type, and the same email under another name.
          row(2, "Dana Cole", "555-0181"),
          row(3, "Rory P", "555-0182", { kind: "person", email: "STUDIO@pell.example" }),
          // Two people, and two companies, as before.
          row(4, "Dana C", "555-0181", { kind: "person" }),
          row(5, "Rory Pell Design", "555-0182", { kind: "organization" }),
        ],
        { dry: true },
      );
      // A row with no type whose name only fits hers is an organization, so it comes in: Suggested duplicates offers the two.
      const short = await importRows(tx, [row(2, "Dana C.", "555-0181")]);
      const pairs = (await tx.query<{ a: string; b: string; reasons: string[] }>("select record_a as a, record_b as b, reasons from public.duplicate_pairs('client', $1)", [firm])).rows;
      return { dana, pell, run, same, short: short.rows[0]!, pairs };
    });
    expect(got.run.rows.map((r) => [r.n, r.outcome, r.reason, r.record_id])).toEqual([
      [2, "created", null, null],
      // Her two companies share the phone and the first word, so they're one.
      [3, "skipped", "duplicate_in_file", null],
      [4, "created", null, null],
      [5, "created", null, null],
      [6, "created", null, null],
    ]);
    expect(got.same.rows.map((r) => [r.n, r.reason, r.record_id])).toEqual([
      [2, "duplicate", got.dana],
      [3, "duplicate", got.pell],
      [4, "duplicate", got.dana],
      [5, "duplicate", got.pell],
    ]);
    expect(got.short.outcome).toBe("created");
    expect(got.pairs.filter((p) => [p.a, p.b].includes(got.dana)).map((p) => [[p.a, p.b].sort(), p.reasons])).toEqual([[[got.dana, got.short.record_id].sort(), ["phone"]]]);
  });

  it("a client the importer can't see isn't a match: the row makes a new client, with no hint of the other", async () => {
    const got = await asUser(db, DEV, async (tx) => {
      const answer = await importRows(tx, [{ n: 2, values: { name: "Falcon Aerospace" } }]);
      return { answer, mine: (await clientNamed(tx, "Falcon Aerospace")).rows };
    });
    expect(outcomes(got.answer)).toEqual([[2, "created", null]]);
    expect(got.mine).toEqual([expect.objectContaining({ created_by: DEV })]);
    expect(got.mine[0]!.id).not.toBe(falcon);
  });

  it("Update the matching record sets the mapped values with history, and skips a row that changes nothing or matches two records", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      // Not RETURNING: that checks the new row against the read wall, which can't see it yet.
      await tx.query("insert into public.clients (workspace_id, kind, name, status, email, created_by) values ($1, 'organization', 'Harbor Freight Lines', 'client', 'ops@harbor.example', $2)", [
        firm,
        SAM,
      ]);
      const other = (await clientNamed(tx, "Harbor Freight Lines")).rows[0]!.id;
      const answer = await importRows(
        tx,
        [
          { n: 2, values: { name: "Acme Supply Co", industry: "Manufacturing", "properties.tier": "silver" } },
          { n: 3, values: { name: "Harbor Freight Lines", email: "ops@harbor.example" } },
          { n: 4, values: { name: "Someone Else", domain: "acme.example", email: "ops@harbor.example" } },
        ],
        { onMatch: "update" },
      );
      const changes = (
        await tx.query<{ property: string; new_value: unknown; source: string }>(
          "select property, new_value, source from public.property_changes where record_id = $1 order by property",
          [acme],
        )
      ).rows;
      const kept = await one<{ changes: unknown }>("select changes from public.import_rows where run_id = $1 and row_number = 2", [answer.run], tx);
      return { answer, other, changes, kept: kept.changes };
    });
    expect(got.answer.rows.map((r) => [r.n, r.outcome, r.reason, r.record_id])).toEqual([
      [2, "updated", null, acme],
      [3, "skipped", "unchanged", got.other],
      [4, "skipped", "ambiguous", null],
    ]);
    expect(got.changes).toEqual([
      { property: "industry", new_value: "Manufacturing", source: "import" },
      { property: "properties.tier", new_value: "silver", source: "import" },
    ]);
    expect(got.kept).toEqual({ industry: { before: null, after: "Manufacturing" }, "properties.tier": { before: null, after: "silver" } });
  });

  it("Update the matching record keeps a client's type and a person's client, which no one-at-a-time edit changes", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      await tx.query("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', 'Harbor Freight Lines', 'client', $2)", [firm, SAM]);
      await tx.query("insert into public.people (workspace_id, first_name, last_name, email, created_by) values ($1, 'Omar', 'Reyes', 'omar@reyes.example', $2)", [firm, SAM]);
      const clients = await importRows(tx, [{ n: 2, values: { name: "Acme Supply Co", kind: "person", industry: "Retail" } }], { onMatch: "update" });
      const people = await importRows(
        tx,
        [
          { n: 2, values: { first_name: "Lena", last_name: "Marsh", client: "Harbor Freight Lines", title: "General Counsel" } },
          // An update row's client isn't looked up, so one that names no client still updates the rest.
          { n: 3, values: { first_name: "Omar", last_name: "Reyes", client: "No Such Client", title: "CFO" } },
        ],
        { object: "person", file: "people.csv", onMatch: "update" },
      );
      const acmeNow = await one<{ kind: string; industry: string }>("select kind::text, industry from public.clients where id = $1", [acme], tx);
      const lenaNow = await one<{ client_id: string; title: string }>("select client_id, title from public.people where id = $1", [lena], tx);
      const omarNow = await one<{ client_id: string | null; title: string }>("select client_id, title from public.people where first_name = 'Omar'", [], tx);
      const changed = (await tx.query<{ property: string }>("select property from public.property_changes where record_id = any($1) order by property", [[acme, lena]])).rows;
      return { clients, people, acmeNow, lenaNow, omarNow, changed: changed.map((c) => c.property) };
    });
    expect(outcomes(got.clients)).toEqual([[2, "updated", null]]);
    expect(outcomes(got.people)).toEqual([
      [2, "updated", null],
      [3, "updated", null],
    ]);
    expect(got.acmeNow).toEqual({ kind: "organization", industry: "Retail" });
    expect(got.lenaNow).toEqual({ client_id: acme, title: "General Counsel" });
    expect(got.omarNow).toEqual({ client_id: null, title: "CFO" });
    expect(got.changed).toEqual(["industry", "title"]);
  });

  it("a person matched by name alone isn't updated when the row's phone is someone else's; with another email they're added", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const run = (values: Record<string, unknown>) =>
        importRows(tx, [{ n: 2, values: { first_name: "Lena", last_name: "Marsh", ...values } }], { object: "person", file: "people.csv", onMatch: "update" });
      const otherPhone = await run({ phone: "555-0199", title: "Partner" });
      const sameEmail = await run({ email: "lena@acme.example", phone: "555-0103" });
      const nameOnly = await run({ title: "Head of Legal" });
      const otherEmail = await run({ email: "lena.marsh@harbor.example", title: "Partner" });
      const lenaNow = await one<{ email: string; phone: string; title: string }>("select email, phone, title from public.people where id = $1", [lena], tx);
      return { otherEmail, otherPhone, sameEmail, nameOnly, lenaNow };
    });
    expect(outcomes(got.otherEmail)).toEqual([[2, "created", null]]);
    expect(got.otherPhone.rows.map((r) => [r.outcome, r.reason, r.record_id, r.detail])).toEqual([
      ["skipped", "ambiguous", lena, "Matches a person by name, but not their email or phone"],
    ]);
    expect(outcomes(got.sameEmail)).toEqual([[2, "updated", null]]);
    expect(outcomes(got.nameOnly)).toEqual([[2, "updated", null]]);
    expect(got.lenaNow).toEqual({ email: "lena@acme.example", phone: "555-0103", title: "Head of Legal" });
  });

  it("every new client is conflict-checked as Create client checks it", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      await importRows(tx, [{ n: 2, values: { name: "Jones Bakery" } }]);
      const [made] = (await clientNamed(tx, "Jones Bakery")).rows;
      await actAs(tx, RACHEL);
      return one<{ summary: string; query: string }>(
        "select summary, (detail -> 'conflict_check' ->> 'query') as query from public.audit_events where action = 'client.conflicts_checked' and target_id = $1",
        [made!.id],
        tx,
      );
    });
    expect(got).toEqual({ summary: "Searched for conflicts before adding Jones Bakery", query: "Jones Bakery" });
  });

  it("a person is linked to a client by its name, and refused when there's no such client", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const answer = await importRows(
        tx,
        [
          { n: 2, values: { first_name: "Nadia", last_name: "Cole", client: "acme supply co" } },
          { n: 3, values: { first_name: "Ravi", last_name: "Iyer", client: "No Such Client" } },
          { n: 4, values: { first_name: "Tomas", last_name: "Berg", client: "Falcon Aerospace" } },
        ],
        { object: "person", file: "people.csv" },
      );
      const nadia = await one<{ client_id: string }>("select client_id from public.people where first_name = 'Nadia'", [], tx);
      return { answer, nadia };
    });
    expect(outcomes(got.answer)).toEqual([
      [2, "created", null],
      [3, "refused", "client_not_found"],
      // Sam can see Falcon Aerospace? No: its only matter is walled. Its name tells him nothing.
      [4, "refused", "client_not_found"],
    ]);
    expect(got.nadia.client_id).toBe(acme);
  });

  it("Undo deletes what a run made, keeps a record that gained a matter, puts back what it changed unless changed since, and runs once", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const answer = await importRows(
        tx,
        [
          { n: 2, values: { name: "Ivory Textiles" } },
          { n: 3, values: { name: "Juniper Foods" } },
          { n: 4, values: { name: "Acme Supply Co", industry: "Wholesale", source: "Referral" } },
        ],
        { onMatch: "update" },
      );
      const juniper = answer.rows[1]!.record_id!;
      await tx.query("insert into public.matters (workspace_id, client_id, name, access, practice_area) values ($1, $2, 'Juniper supply contract', 'open', 'Commercial')", [firm, juniper]);
      await tx.query("update public.clients set source = 'Event' where id = $1", [acme]);
      const undone = await one<{ answer: unknown }>("select public.undo_import($1) as answer", [answer.run], tx);
      const acmeNow = await one<{ industry: string | null; source: string }>("select industry, source from public.clients where id = $1", [acme], tx);
      const ivory = await one<{ deleted: boolean }>("select deleted_at is not null as deleted from public.clients where id = $1", [answer.rows[0]!.record_id], tx);
      const again = await refused(tx, () => tx.query("select public.undo_import($1)", [answer.run]));
      const run = await one<{ undone_by: string }>("select undone_by from public.import_runs where id = $1", [answer.run], tx);
      await actAs(tx, RACHEL);
      const audit = (await tx.query<{ summary: string }>("select summary from public.audit_events where action like 'import.%' order by id")).rows;
      return { undone: undone.answer, juniper, acmeNow, ivory, again, run, audit };
    });
    expect(got.undone).toEqual({ deleted: 1, kept: [{ id: got.juniper, reason: "has_matters" }], reverted: 1, unchanged: 1 });
    expect(got.acmeNow).toEqual({ industry: null, source: "Event" });
    expect(got.ivory.deleted).toBe(true);
    expect(got.again).toBe("22023");
    expect(got.run.undone_by).toBe(SAM);
    expect(got.audit.map((a) => a.summary)).toEqual([
      "Imported clients.csv: 2 clients created, 1 updated",
      "Undid the import of clients.csv: 1 client deleted, 1 value put back",
    ]);
  });

  it("a dry run that would give someone clients tells no one; the run tells them", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const rows = [{ n: 2, values: { name: "Nimbus Air", responsible_id: PRIYA } }];
      await importRows(tx, rows, { dry: true });
      await actAs(tx, PRIYA);
      const afterDry = (await tx.query("select 1 from public.notifications where kind = 'assigned'")).rows.length;
      await actAs(tx, SAM);
      await importRows(tx, rows);
      await actAs(tx, PRIYA);
      const afterRun = (await tx.query("select 1 from public.notifications where kind = 'assigned'")).rows.length;
      return { afterDry, afterRun };
    });
    expect(got).toEqual({ afterDry: 0, afterRun: 1 });
  });

  it("a name a deleted client still holds is refused as taken, and the row says how to go on", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      await tx.query("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', 'Old Mill Bakery', 'lead', $2)", [firm, SAM]);
      await tx.query("update public.clients set deleted_at = now() where name = 'Old Mill Bakery'");
      return importRows(tx, [{ n: 2, values: { name: "Old Mill Bakery" } }, { n: 3, values: { name: "Orchard Lane Co" } }]);
    });
    expect(outcomes(got)).toEqual([
      [2, "refused", "name_taken"],
      [3, "created", null],
    ]);
    expect(got.rows[0]).toMatchObject({ column: "Name", detail: "A client named Old Mill Bakery already exists, perhaps in Recently deleted." });
  });

  it("a run is undone by its maker or an owner or admin, not by another attorney", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const sams = await importRows(tx, [{ n: 2, values: { name: "Quarry Stone Ltd" } }]);
      await actAs(tx, DEV);
      const dev = await refused(tx, () => tx.query("select public.undo_import($1)", [sams.run]));
      await actAs(tx, RACHEL);
      const rachel = (await one<{ answer: { deleted: number } }>("select public.undo_import($1) as answer", [sams.run], tx)).answer;
      const run = await one<{ undone_by: string }>("select undone_by from public.import_runs where id = $1", [sams.run], tx);
      return { dev, deleted: rachel.deleted, undoneBy: run.undone_by };
    });
    // Dev can't read Sam's run, so to him there's no such import.
    expect(got).toEqual({ dev: "P0002", deleted: 1, undoneBy: RACHEL });
  });

  it("only those who create clients import, and only into their own firm", async () => {
    const got = await asUser(db, PAT, async (tx) => {
      const pat = await refused(tx, () => importRows(tx, [{ n: 2, values: { name: "Keystone Partners" } }]));
      await actAs(tx, OLU);
      const olu = await refused(tx, () => importRows(tx, [{ n: 2, values: { name: "Keystone Partners" } }]));
      return { pat, olu };
    });
    expect(got).toEqual({ pat: "42501", olu: "42501" });
  });

  it("refuses a column that isn't importable, a kind of record that isn't, more than 10,000 rows, and headers that aren't a list of names", async () => {
    const got = await asUser(db, SAM, async (tx) => ({
      column: await refused(tx, () => importRows(tx, [{ n: 2, values: { name: "Lumen Co", created_by: RACHEL } }])),
      deleted: await refused(tx, () => importRows(tx, [{ n: 2, values: { name: "Lumen Co", deleted_at: "2026-01-01" } }])),
      matter: await refused(tx, () => importRows(tx, [{ n: 2, values: { name: "Lumen matter" } }], { object: "matter" })),
      mode: await refused(tx, () => importRows(tx, [{ n: 2, values: { name: "Lumen Co" } }], { onMatch: "merge" })),
      many: await refused(tx, () => importRows(tx, Array.from({ length: 10_001 }, (_, i) => ({ n: i + 2, values: { name: `Lumen ${i}` } })), { dry: true })),
      headers: await refused(tx, () => importRows(tx, [{ n: 2, values: { name: "Lumen Co" } }], { headers: { Name: 1 } })),
      header: await refused(tx, () => importRows(tx, [{ n: 2, values: { name: "Lumen Co" } }], { headers: ["Name", 7] })),
    }));
    expect(got).toEqual({ column: "22023", deleted: "22023", matter: "22023", mode: "22023", many: "22023", headers: "22023", header: "22023" });
  });

  it("a run is read by its maker and the firm's owners and admins; a row only while its record can be seen; and is written only as yourself", async () => {
    const got = await asUser(db, PRIYA, async (tx) => {
      // Priya can see Falcon Aerospace: her row about it is a duplicate of it.
      const priyas = await importRows(tx, [{ n: 2, values: { name: "Falcon Aerospace" } }, { n: 3, values: { name: "Maple Dental" } }]);
      await actAs(tx, SAM);
      const sam = (await tx.query("select 1 from public.import_runs where id = $1", [priyas.run])).rows;
      const forged = await refused(tx, () =>
        tx.query("insert into public.import_runs (workspace_id, object, file_name, on_match, mapping, created_by) values ($1, 'client', 'x.csv', 'skip', '{}', $2)", [firm, PRIYA]),
      );
      const intoHers = await refused(tx, () =>
        tx.query("insert into public.import_rows (run_id, workspace_id, row_number, outcome) values ($1, $2, 9, 'created')", [priyas.run, firm]),
      );
      await actAs(tx, PRIYA);
      const counts = await refused(tx, () => tx.query("update public.import_runs set created_count = 99 where id = $1", [priyas.run]));
      await actAs(tx, RACHEL);
      const rachel = {
        run: (await tx.query("select 1 from public.import_runs where id = $1", [priyas.run])).rows.length,
        rows: (await tx.query<{ row_number: number }>("select row_number from public.import_rows where run_id = $1 order by row_number", [priyas.run])).rows.map((r) => r.row_number),
      };
      await actAs(tx, OLU);
      const olu = (await tx.query("select 1 from public.import_runs union all select 1 from public.import_rows")).rows;
      return { priyas: outcomes(priyas), sam, forged, intoHers, counts, rachel, olu };
    });
    expect(got.priyas).toEqual([
      [2, "skipped", "duplicate"],
      [3, "created", null],
    ]);
    expect(got.sam).toEqual([]);
    expect(got.forged).toBe("42501");
    expect(got.intoHers).toBe("42501");
    expect(got.counts).toBe("42501");
    // Rachel isn't on Falcon's wall: she reads the run, and the row about Maple, not the one about Falcon.
    expect(got.rachel).toEqual({ run: 1, rows: [3] });
    expect(got.olu).toEqual([]);
  });
});
