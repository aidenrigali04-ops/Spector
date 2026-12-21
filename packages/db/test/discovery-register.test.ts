import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, createUser, type TestPg, type TestTx } from "./harness";

/*
 * O: firm operations, slice 4: the discovery register. Hale & Ortiz LLP is synthetic; every name is invented.
 *
 * Falcon is walled: Priya (attorney) leads it and Paul (paralegal) is on its team. Dev is an attorney off the wall.
 * Acme's matter is open to the firm.
 */
const RACHEL = "00000000-0000-4000-8000-0000000006d1"; // owner, off the wall
const PRIYA = "00000000-0000-4000-8000-0000000006d3"; // attorney, on the wall
const DEV = "00000000-0000-4000-8000-0000000006d4"; // attorney, off the wall
const PAUL = "00000000-0000-4000-8000-0000000006d5"; // paralegal, on the wall

const PAST = "2020-01-15";
const FUTURE = "2099-06-30";

let db: TestPg;
let firm: string;
let falcon: string;
let acme: string;
let falconRecord: string;
let acmeRecord: string;

async function one<T>(sql: string, params: unknown[] = [], on: TestPg | TestTx = db): Promise<T> {
  return (await on.query<T>(sql, params)).rows[0]!;
}
const id = async (sql: string, params: unknown[], on: TestPg | TestTx = db) => (await one<{ id: string }>(sql, params, on)).id;

/** Runs a write that should be refused, in a savepoint so the transaction carries on, and returns its code. */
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

const newSet = (tx: TestTx, matter: string, due: string | null = FUTURE) =>
  id(
    `insert into public.discovery_sets (matter_id, direction, kind, title, other_party, served_on, response_due_on)
     values ($1, 'received', 'interrogatories', 'Defendant''s first interrogatories', 'Orbit Parts Inc', '2026-11-02', $2) returning id`,
    [matter, due],
    tx,
  );
const newItem = (tx: TestTx, set: string, number: number, body: string, parent: string | null = null, subpart: string | null = null) =>
  id("insert into public.discovery_items (set_id, number, body, parent_id, subpart) values ($1, $2, $3, $4, $5) returning id", [set, number, body, parent, subpart], tx);
const respond = (tx: TestTx, item: string, body: string) =>
  one<{ id: string; version: number; recorded_by: string }>(
    "insert into public.discovery_response_versions (item_id, body) values ($1, $2) returning id, version, recorded_by::text",
    [item, body],
    tx,
  );
const status = (tx: TestTx, item: string) =>
  one<{ state: string; late: boolean; answered: boolean; subparts: number; subparts_answered: number; latest_version: number | null; due_on: string | null }>(
    `select state, late, answered, subparts, subparts_answered, latest_version, to_char(due_on, 'YYYY-MM-DD') as due_on
     from public.discovery_item_status where item_id = $1`,
    [item],
    tx,
  );

beforeAll(async () => {
  db = await createTestDb();
  await createUser(db, RACHEL, "rachel.lee@haleortiz.example");
  await createUser(db, PRIYA, "priya.shah@haleortiz.example");
  await createUser(db, DEV, "dev.patel@haleortiz.example");
  await createUser(db, PAUL, "paul.okafor@haleortiz.example");
  firm = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id", [RACHEL]);
  await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney'), ($1, $3, 'attorney'), ($1, $4, 'paralegal')", [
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
  acme = await id(
    "insert into public.matters (workspace_id, client_id, name, access, practice_area, created_by) values ($1, $2, 'Falcon supply review', 'open', 'Litigation', $3) returning id",
    [firm, client, RACHEL],
  );
  await db.query("insert into public.matter_team (matter_id, workspace_id, user_id, added_by) values ($1, $2, $3, $4)", [falcon, firm, PAUL, PRIYA]);
  const record = (matter: string, name: string, hash: string) =>
    id(
      `insert into public.evidence_files (workspace_id, matter_id, name, sha256, bytes, content_type, storage_path, uploaded_by)
       values ($1, $2, $3, $4, 1024, 'application/pdf', 'x', $5) returning id`,
      [firm, matter, name, hash.repeat(64), PRIYA],
    );
  falconRecord = await record(falcon, "Purchase orders 2025.pdf", "a");
  acmeRecord = await record(acme, "Supply contract.pdf", "b");
}, 60_000);

describe("the discovery register", () => {
  it("a request with three subparts, one still overdue: the request is partly answered and late", async () => {
    const got = await asUser(db, PAUL, async (tx) => {
      const set = await newSet(tx, falcon, PAST);
      const request = await newItem(tx, set, 3, "Identify every supplier of flight-control parts.");
      const [a, b, c] = [
        await newItem(tx, set, 99, "Name each supplier.", request, "a"),
        await newItem(tx, set, 99, "State each contract's dates.", request, "b"),
        await newItem(tx, set, 99, "Identify who approved each contract.", request, "c"),
      ];
      // Subparts a and b get an extension and an answer; c is still owed under the set's lapsed deadline.
      await tx.query("insert into public.discovery_extensions (set_id, item_id, due_on, reason) values ($1, $2, $3, 'Agreed by letter')", [set, a, FUTURE]);
      await tx.query("insert into public.discovery_extensions (set_id, item_id, due_on, reason) values ($1, $2, $3, 'Agreed by letter')", [set, b, FUTURE]);
      await respond(tx, a, "Orbit Parts Inc and Delta Machining LLC.");
      await respond(tx, b, "March 2024 to March 2026.");
      // A whole-request answer is refused once it has subparts: a partial response closes a subpart only.
      const wholeAnswer = await refused(tx, () => respond(tx, request, "See documents."));
      const numbers = (await tx.query<{ number: number }>("select number from public.discovery_items where parent_id = $1", [request])).rows.map((r) => r.number);
      return {
        request: await status(tx, request),
        a: await status(tx, a),
        c: await status(tx, c),
        wholeAnswer,
        numbers,
        late: (await tx.query("select item_id from public.discovery_item_status where set_id = $1 and late order by item_id", [set])).rows.length,
      };
    });
    expect(got.request).toMatchObject({ state: "partly_answered", late: true, answered: false, subparts: 3, subparts_answered: 2 });
    expect(got.a).toMatchObject({ state: "answered", late: false, due_on: FUTURE });
    expect(got.c).toMatchObject({ state: "requested", late: true, due_on: PAST });
    expect(got.wholeAnswer).toBe("23514");
    // Subparts carry their request's number, whatever was sent.
    expect(got.numbers).toEqual([3, 3, 3]);
    // The request and its overdue subpart.
    expect(got.late).toBe(2);
  });

  it("replacing a response keeps the earlier version; a review counts for the version it read", async () => {
    const got = await asUser(db, PRIYA, async (tx) => {
      const set = await newSet(tx, falcon);
      const item = await newItem(tx, set, 1, "State the date the first defect was reported.");
      const v1 = await respond(tx, item, "June 2025.");
      await tx.query("insert into public.discovery_reviews (response_id) values ($1)", [v1.id]);
      const reviewedFirst = await status(tx, item);
      const v2 = await respond(tx, item, "May 28, 2025, by email from the line supervisor.");
      const afterSupplement = await status(tx, item);
      const versions = (await tx.query<{ version: number; body: string }>("select version, body from public.discovery_response_versions where item_id = $1 order by version", [item])).rows;
      const edit = await tx.query("update public.discovery_response_versions set body = 'changed' where id = $1", [v1.id]).then(
        () => "ran",
        (e: { code?: string }) => e.code,
      );
      return { v1, v2, reviewedFirst, afterSupplement, versions, edit };
    });
    expect(got.v1).toMatchObject({ version: 1, recorded_by: PRIYA });
    expect(got.v2.version).toBe(2);
    expect(got.reviewedFirst.state).toBe("reviewed");
    expect(got.afterSupplement).toMatchObject({ state: "supplemented", latest_version: 2 });
    expect(got.versions).toEqual([
      { version: 1, body: "June 2025." },
      { version: 2, body: "May 28, 2025, by email from the line supervisor." },
    ]);
    // A version is never edited: members hold no update on it.
    expect(got.edit).toBe("42501");
  });

  it("a substantive objection disputes the item until an attorney resolves it, recording who and against which version", async () => {
    const got = await asUser(db, PAUL, async (tx) => {
      const set = await newSet(tx, falcon);
      const item = await newItem(tx, set, 2, "Produce all internal emails about the recall.");
      await respond(tx, item, "Non-privileged emails will be produced.");
      const objection = await id("insert into public.discovery_objections (item_id, ground, substantive) values ($1, 'Attorney-client privilege', true) returning id", [item], tx);
      const form = await id("insert into public.discovery_objections (item_id, ground, substantive) values ($1, 'Compound', false) returning id", [item], tx);
      const disputed = await status(tx, item);
      // Paul, a paralegal, resolves the form objection but not the substantive one; nor can he review.
      await tx.query("update public.discovery_objections set outcome = 'withdrawn' where id = $1", [form]);
      const paralegalResolve = await refused(tx, () => tx.query("update public.discovery_objections set outcome = 'stands', outcome_note = 'Log served' where id = $1", [objection]));
      const resp = await one<{ id: string }>("select id from public.discovery_response_versions where item_id = $1", [item], tx);
      const paralegalReview = await refused(tx, () => tx.query("insert into public.discovery_reviews (response_id) values ($1)", [resp.id]));
      return { item, objection, disputed, paralegalResolve, paralegalReview };
    });
    expect(got.disputed.state).toBe("disputed");
    expect(got.paralegalResolve).toBe("42501");
    expect(got.paralegalReview).toBe("42501");

    // Priya resolves it in her own session: the record says she did, and against version 1.
    const resolved = await asUser(db, PRIYA, async (tx) => {
      const set = await newSet(tx, falcon);
      const item = await newItem(tx, set, 4, "Produce the recall committee's minutes.");
      await respond(tx, item, "Minutes will be produced subject to the objection.");
      const objection = await id("insert into public.discovery_objections (item_id, ground, substantive) values ($1, 'Work product', true) returning id", [item], tx);
      const row = await one<{ outcome: string; resolved_by: string; resolved_against_version: number }>(
        "update public.discovery_objections set outcome = 'stands', outcome_note = 'Privilege log served' where id = $1 returning outcome, resolved_by::text, resolved_against_version",
        [objection],
        tx,
      );
      const again = await refused(tx, () => tx.query("update public.discovery_objections set outcome = 'withdrawn' where id = $1", [objection]));
      return { row, again, after: await status(tx, item) };
    });
    expect(resolved.row).toEqual({ outcome: "stands", resolved_by: PRIYA, resolved_against_version: 1 });
    expect(resolved.again).toBe("23514");
    expect(resolved.after.state).toBe("answered");
  });

  it("an extension records the deadline it replaced", async () => {
    const got = await asUser(db, PRIYA, async (tx) => {
      const set = await newSet(tx, falcon, "2027-01-04");
      const item = await newItem(tx, set, 1, "Admit the contract was signed.");
      const ext = await one<{ prior: string; due: string; by: string }>(
        `insert into public.discovery_extensions (set_id, due_on, reason) values ($1, '2027-02-01', 'Stipulated')
         returning to_char(prior_due_on, 'YYYY-MM-DD') as prior, to_char(due_on, 'YYYY-MM-DD') as due, recorded_by::text as by`,
        [set],
        tx,
      );
      return { ext, item: await status(tx, item) };
    });
    expect(got.ext).toEqual({ prior: "2027-01-04", due: "2027-02-01", by: PRIYA });
    expect(got.item.due_on).toBe("2027-02-01");
  });

  it("checks every attachment: a record from another matter is refused as missing, and only someone who can open the matter is assigned", async () => {
    const got = await asUser(db, PRIYA, async (tx) => {
      const set = await newSet(tx, falcon);
      const item = await newItem(tx, set, 5, "Produce all purchase orders.");
      const link = await one<{ linked_by: string }>(
        "insert into public.discovery_production_links (item_id, evidence_file_id, bates) values ($1, $2, 'FAL000001-FAL000240') returning linked_by::text",
        [item, falconRecord],
        tx,
      );
      const otherMatter = await refused(tx, () => tx.query("insert into public.discovery_production_links (item_id, evidence_file_id) values ($1, $2)", [item, acmeRecord]));
      const assignDev = await refused(tx, () => tx.query("update public.discovery_items set assigned_to = $2 where id = $1", [item, DEV]));
      await tx.query("update public.discovery_items set assigned_to = $2 where id = $1", [item, PAUL]);
      const unlinked = await one<{ unlinked_by: string }>(
        "update public.discovery_production_links set unlinked_at = now() where item_id = $1 returning unlinked_by::text",
        [item],
        tx,
      );
      return { link, otherMatter, assignDev, unlinked };
    });
    expect(got.link.linked_by).toBe(PRIYA);
    expect(got.otherMatter).toBe("23503");
    expect(got.assignDev).toBe("23514");
    expect(got.unlinked.unlinked_by).toBe(PRIYA);
  });

  it("a walled colleague sees nothing and can file nothing; the firm's owner off the wall neither", async () => {
    // Filed by the service, so it outlasts the member sessions below.
    const set = await id(
      "insert into public.discovery_sets (matter_id, direction, kind, title, response_due_on, created_by) values ($1, 'served', 'production', 'Plaintiff''s first requests', $2, $3) returning id",
      [falcon, PAST, PRIYA],
    );
    const item = await id("insert into public.discovery_items (set_id, number, body, created_by) values ($1, 1, 'Produce the maintenance logs.', $2) returning id", [set, PRIYA]);
    await db.query("insert into public.discovery_objections (item_id, ground, substantive, raised_by) values ($1, 'Overbroad', true, $2)", [item, PRIYA]);
    await db.query("insert into public.discovery_extensions (set_id, due_on, reason, recorded_by) values ($1, $2, 'Courtesy', $3)", [set, FUTURE, PRIYA]);

    const tables = [
      "discovery_sets",
      "discovery_items",
      "discovery_response_versions",
      "discovery_objections",
      "discovery_reviews",
      "discovery_extensions",
      "discovery_production_links",
      "discovery_item_status",
    ];
    const seen = (user: string) =>
      asUser(db, user, async (tx) => {
        const counts: Record<string, number> = {};
        for (const t of tables) counts[t] = (await one<{ n: number }>(`select count(*)::int as n from public.${t} where matter_id = $1`, [falcon], tx)).n;
        return counts;
      });
    for (const outsider of [DEV, RACHEL]) {
      expect(Object.values(await seen(outsider)).every((n) => n === 0)).toBe(true);
      const writes = await asUser(db, outsider, async (tx) => ({
        set: await refused(tx, () => newSet(tx, falcon)),
        item: await refused(tx, () => newItem(tx, set, 2, "More.")),
        response: await refused(tx, () => respond(tx, item, "An answer.")),
        objection: await refused(tx, () => tx.query("insert into public.discovery_objections (item_id, ground, substantive) values ($1, 'x', false)", [item])),
        extension: await refused(tx, () => tx.query("insert into public.discovery_extensions (set_id, due_on, reason) values ($1, $2, 'x')", [set, FUTURE])),
        link: await refused(tx, () => tx.query("insert into public.discovery_production_links (item_id, evidence_file_id) values ($1, $2)", [item, falconRecord])),
        edit: (await tx.query("update public.discovery_items set body = 'changed' where id = $1", [item])).affectedRows,
        resolve: (await tx.query("update public.discovery_objections set outcome = 'withdrawn' where item_id = $1", [item])).affectedRows,
      }));
      // Walled reads the same as missing: 23503, never a hint that the matter exists.
      expect(writes).toEqual({ set: "23503", item: "23503", response: "23503", objection: "23503", extension: "23503", link: "23503", edit: 0, resolve: 0 });
    }
    // The team sees it all, disputed (and not late: the set was extended).
    expect(await seen(PAUL)).toMatchObject({ discovery_sets: expect.any(Number), discovery_objections: expect.any(Number) });
    expect(await asUser(db, PAUL, (tx) => status(tx, item))).toMatchObject({ state: "disputed", late: false, due_on: FUTURE });
  });

  it("nothing is deleted by a member", async () => {
    const deleted = await asUser(db, PRIYA, async (tx) => {
      const set = await newSet(tx, falcon);
      await newItem(tx, set, 1, "Admit receipt.");
      return refused(tx, () => tx.query("delete from public.discovery_sets where id = $1", [set]));
    });
    expect(deleted).toBe("42501");
  });
});
