import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, createUser, type TestPg, type TestTx } from "./harness";

/*
 * M1 Clients and matters, Task 33a: duplicates and merge. The firm's suggested pairs come from import's keys, as
 * the reader can see them, minus pairs someone marked as not duplicates. A merge moves everything on the other
 * record to the kept one, takes the values the person picked, and sends the other to Recently deleted, in one
 * transaction and in the merger's name. Hale & Ortiz LLP is synthetic.
 *
 * Ridgeway Holdings (the other) is a duplicate of Ridgeway Holdings LLC (kept): same domain. Harbor & Pine LLC has
 * a walled matter Priya leads, so Dev (off the wall) can see the client but can't merge it. Falcon Aerospace's only
 * matter is walled, so Dev can't see it at all. Pat is a paralegal. Olu is in another firm.
 */
const RACHEL = "00000000-0000-4000-8000-0000000009c1"; // owner
const SAM = "00000000-0000-4000-8000-0000000009c2"; // attorney
const PRIYA = "00000000-0000-4000-8000-0000000009c3"; // attorney, on the walls
const DEV = "00000000-0000-4000-8000-0000000009c4"; // attorney, off the walls
const PAT = "00000000-0000-4000-8000-0000000009c5"; // paralegal
const OLU = "00000000-0000-4000-8000-0000000009c6"; // another firm's owner

let db: TestPg;
let firm: string;
let other: string; // Ridgeway Holdings
let kept: string; // Ridgeway Holdings LLC
let acme: string;
let harbor: string;
let harborDup: string;
let falcon: string;
let falconDup: string;
let otherMatter: string;
let acmeMatter: string;
let iris: string;
let otherNote: string;
let otherCall: string;
let otherTask: string;
let otherDoc: string;
let otherThread: string;
let spring: string;
let both: string;
let noor: string;
let noorAtAcme: string;
let tomAtAcme: string;
let tomAtRidgeway: string;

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

interface Answer {
  merged: boolean;
  reason?: string;
  moved?: Record<string, number>;
}
const merge = async (tx: TestTx, object: string, keep: string, gone: string, take: string[] = []) =>
  (await one<{ answer: Answer }>("select public.merge_records($1, $2, $3, $4) as answer", [object, keep, gone, take], tx)).answer;
const pairs = async (tx: TestTx, object: string, ws = firm) =>
  (await tx.query<{ record_a: string; record_b: string; reasons: string[] }>("select * from public.duplicate_pairs($1, $2)", [object, ws])).rows;
const hasPair = (rows: { record_a: string; record_b: string }[], a: string, b: string) =>
  rows.some((r) => (r.record_a === a && r.record_b === b) || (r.record_a === b && r.record_b === a));
const low = (a: string, b: string) => (a < b ? [a, b] : [b, a]);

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
  await db.query(
    "insert into public.property_definitions (workspace_id, object, key, label, type, options, group_name) values ($1, 'client', 'tier', 'Tier', 'choice', $2, 'Custom properties')",
    [firm, JSON.stringify([{ value: "gold", label: "Gold" }, { value: "bronze", label: "Bronze" }])],
  );

  const client = (name: string, extra: Record<string, unknown> = {}) =>
    id(
      `insert into public.clients (workspace_id, kind, name, status, domain, email, phone, industry, properties, created_by)
       values ($1, 'organization', $2, 'client', $3, $4, $5, $6, $7, $8) returning id`,
      [firm, name, extra.domain ?? null, extra.email ?? null, extra.phone ?? null, extra.industry ?? null, JSON.stringify(extra.properties ?? {}), RACHEL],
    );
  kept = await client("Ridgeway Holdings LLC", { domain: "ridgeway.example", phone: "555-0110" });
  other = await client("Ridgeway Holdings", { domain: "ridgeway.example", email: "legal@ridgeway.example", industry: "Shipping", properties: { tier: "gold" } });
  acme = await client("Acme Supply Co", { domain: "acme.example" });
  harbor = await client("Harbor & Pine", { email: "office@harborpine.example", properties: { tier: "bronze" } });
  harborDup = await client("Harbor and Pine LLC", { email: "office@harborpine.example" });
  falcon = await client("Falcon Aerospace", { domain: "falcon.example" });
  falconDup = await client("Falcon Aerospace Inc", { domain: "falcon.example" });
  // Harbor & Pine holds Bronze, archived since.
  await db.query("update public.property_definitions set options = $2 where workspace_id = $1 and key = 'tier'", [
    firm,
    JSON.stringify([{ value: "gold", label: "Gold" }, { value: "bronze", label: "Bronze", archived: true }]),
  ]);

  const matter = (clientId: string, name: string, access = "open", lead = RACHEL) =>
    id("insert into public.matters (workspace_id, client_id, name, access, practice_area, created_by) values ($1, $2, $3, $4, 'Corporate', $5) returning id", [
      firm,
      clientId,
      name,
      access,
      lead,
    ]);
  otherMatter = await matter(other, "Fleet lease");
  acmeMatter = await matter(acme, "Supply dispute");
  await matter(harborDup, "Harbor refinancing");
  await matter(harborDup, "Harbor acquisition", "walled", PRIYA);
  await matter(falcon, "Falcon acquisition", "walled", PRIYA);

  iris = await id("insert into public.people (workspace_id, first_name, last_name, client_id, created_by) values ($1, 'Iris', 'Okonkwo', $2, $3) returning id", [
    firm,
    other,
    RACHEL,
  ]);
  // The other is a related party on Acme's matter; both are adverse parties on it, which keeps one row.
  await db.query(
    "insert into public.matter_parties (workspace_id, matter_id, role, client_id, created_by) values ($1, $2, 'related_party', $3, $5), ($1, $2, 'adverse_party', $3, $5), ($1, $2, 'adverse_party', $4, $5)",
    [firm, acmeMatter, other, kept, RACHEL],
  );
  otherNote = await id("insert into public.activities (workspace_id, kind, client_id, body, created_by) values ($1, 'note', $2, 'Prefers calls before 10.', $3) returning id", [
    firm,
    other,
    SAM,
  ]);
  otherCall = await id(
    "insert into public.activities (workspace_id, kind, matter_id, body, direction, outcome, created_by) values ($1, 'call', $2, 'Lease terms.', 'outbound', 'connected', $3) returning id",
    [firm, otherMatter, PRIYA],
  );
  otherTask = await id("insert into public.tasks (workspace_id, client_id, title, assignee_id, created_by) values ($1, $2, 'Send the engagement letter', $3, $3) returning id", [
    firm,
    other,
    SAM,
  ]);
  otherDoc = await id("insert into public.documents (workspace_id, client_id, title, owner_id, created_by) values ($1, $2, 'Fleet memo', $3, $3) returning id", [
    firm,
    other,
    RACHEL,
  ]);
  const mailbox = await id("insert into public.mailboxes (workspace_id, owner_id, address) values ($1, $2, 'rachel.lee@haleortiz.example') returning id", [firm, RACHEL]);
  otherThread = await id(
    "insert into public.mail_threads (mailbox_id, workspace_id, subject, client_id, last_message_at) values ($1, $2, 'Fleet lease draft', $3, '2026-11-05T15:00:00Z') returning id",
    [mailbox, firm, other],
  );
  await db.query("insert into public.record_pins (workspace_id, object, record_id, activity_id, pinned_by) values ($1, 'client', $2, $3, $4)", [firm, other, otherNote, SAM]);
  await db.query("insert into public.follows (workspace_id, user_id, object, record_id) values ($1, $2, 'client', $3), ($1, $4, 'client', $3), ($1, $4, 'client', $5)", [
    firm,
    DEV,
    other,
    SAM,
    kept,
  ]);
  spring = await id("insert into public.segments (workspace_id, object, name, created_by) values ($1, 'client', 'Spring mailing', $2) returning id", [firm, SAM]);
  both = await id("insert into public.segments (workspace_id, object, name, created_by) values ($1, 'client', 'Holiday cards', $2) returning id", [firm, SAM]);
  await db.query("insert into public.segment_members (segment_id, workspace_id, record_id, added_by) values ($1, $3, $4, $5), ($2, $3, $4, $5), ($2, $3, $6, $5)", [
    spring,
    both,
    firm,
    other,
    SAM,
    kept,
  ]);
  await db.query("insert into public.notifications (workspace_id, user_id, kind, object, record_id) values ($1, $2, 'assigned', 'client', $3)", [firm, SAM, other]);

  // People: Noor twice (one at Acme, one with no client); Tom at two different clients.
  noor = await id("insert into public.people (workspace_id, first_name, last_name, phone, created_by) values ($1, 'Noor', 'Haddad', '555-0120', $2) returning id", [
    firm,
    RACHEL,
  ]);
  noorAtAcme = await id(
    "insert into public.people (workspace_id, first_name, last_name, email, title, client_id, client_roles, created_by) values ($1, 'Noor', 'Haddad', 'noor@acme.example', 'Controller', $2, '{billing_contact}', $3) returning id",
    [firm, acme, RACHEL],
  );
  await db.query("insert into public.matter_parties (workspace_id, matter_id, role, person_id, created_by) values ($1, $2, 'witness', $3, $4)", [firm, acmeMatter, noorAtAcme, RACHEL]);
  await db.query("insert into public.activities (workspace_id, kind, person_id, body, created_by) values ($1, 'note', $2, 'Met at the closing.', $3)", [firm, noorAtAcme, PRIYA]);
  await db.query("insert into public.tasks (workspace_id, person_id, title, assignee_id, created_by) values ($1, $2, 'Call Noor', $3, $3)", [firm, noorAtAcme, SAM]);
  tomAtAcme = await id("insert into public.people (workspace_id, first_name, last_name, client_id, created_by) values ($1, 'Tom', 'Reyes', $2, $3) returning id", [firm, acme, RACHEL]);
  tomAtRidgeway = await id("insert into public.people (workspace_id, first_name, last_name, client_id, created_by) values ($1, 'Tom', 'Reyes', $2, $3) returning id", [
    firm,
    kept,
    RACHEL,
  ]);
}, 60_000);

describe("suggested duplicates", () => {
  it("pairs live clients by import's keys, with the reasons", async () => {
    const rows = await asUser(db, PRIYA, (tx) => pairs(tx, "client"));
    const ridgeway = rows.find((r) => hasPair([r], kept, other));
    expect(ridgeway?.reasons).toEqual(["domain"]);
    expect(rows.find((r) => hasPair([r], harbor, harborDup))?.reasons).toEqual(["email"]);
    expect(hasPair(rows, falcon, falconDup)).toBe(true);
    expect(hasPair(rows, kept, acme)).toBe(false);
  });

  it("pairs people by full name, email or phone", async () => {
    const rows = await asUser(db, SAM, (tx) => pairs(tx, "person"));
    expect(rows.find((r) => hasPair([r], noor, noorAtAcme))?.reasons).toEqual(["name"]);
    expect(hasPair(rows, tomAtAcme, tomAtRidgeway)).toBe(true);
  });

  it("never pairs a record the reader can't see", async () => {
    const devs = await asUser(db, DEV, (tx) => pairs(tx, "client"));
    expect(hasPair(devs, falcon, falconDup)).toBe(false);
    expect(hasPair(devs, kept, other)).toBe(true);
    expect(await asUser(db, OLU, (tx) => pairs(tx, "client"))).toEqual([]);
  });

  it("leaves out a pair marked as not duplicates, for the whole firm, until it's undone", async () => {
    const got = await asUser(db, PAT, async (tx) => {
      const [a, b] = low(harbor, harborDup);
      await tx.query("insert into public.duplicate_dismissals (workspace_id, object, low_id, high_id) values ($1, 'client', $2, $3)", [firm, a, b]);
      const mine = hasPair(await pairs(tx, "client"), harbor, harborDup);
      const by = (await one<{ dismissed_by: string }>("select dismissed_by from public.duplicate_dismissals where low_id = $1", [a], tx)).dismissed_by;
      await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [SAM]);
      const sams = hasPair(await pairs(tx, "client"), harbor, harborDup);
      await tx.query("delete from public.duplicate_dismissals where low_id = $1 and high_id = $2", [a, b]);
      const back = hasPair(await pairs(tx, "client"), harbor, harborDup);
      return { mine, by, sams, back };
    });
    expect(got).toEqual({ mine: false, by: PAT, sams: false, back: true });
  });

  it("refuses a dismissal of a pair the member can't see, out of order, or in someone else's name", async () => {
    const codes = await asUser(db, DEV, async (tx) => {
      const [a, b] = low(falcon, falconDup);
      const [x, y] = low(kept, other);
      return [
        await refused(tx, () => tx.query("insert into public.duplicate_dismissals (workspace_id, object, low_id, high_id) values ($1, 'client', $2, $3)", [firm, a, b])),
        await refused(tx, () => tx.query("insert into public.duplicate_dismissals (workspace_id, object, low_id, high_id) values ($1, 'client', $2, $3)", [firm, y, x])),
        await refused(tx, () =>
          tx.query("insert into public.duplicate_dismissals (workspace_id, object, low_id, high_id, dismissed_by) values ($1, 'client', $2, $3, $4)", [firm, x, y, SAM]),
        ),
      ];
    });
    expect(codes).toEqual(["42501", "23514", "42501"]);
  });
});

describe("merging two clients", () => {
  it("moves everything on the other to the kept one and sends the other to Recently deleted", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const answer = await merge(tx, "client", kept, other);
      const count = async (sql: string, params: unknown[]) => Number((await one<{ n: string }>(`select count(*) as n from ${sql}`, params, tx)).n);
      return {
        answer,
        matter: (await one<{ client_id: string; number: string }>("select client_id, number from public.matters where id = $1", [otherMatter], tx)).client_id,
        iris: (await one<{ client_id: string }>("select client_id from public.people where id = $1", [iris], tx)).client_id,
        parties: (
          await tx.query<{ role: string }>("select role::text from public.matter_parties where matter_id = $1 and client_id = $2 order by role", [acmeMatter, kept])
        ).rows.map((r) => r.role),
        partiesLeft: await count("public.matter_parties where client_id = $1", [other]),
        note: (await one<{ client_id: string }>("select client_id from public.activities where id = $1", [otherNote], tx)).client_id,
        call: (await one<{ client_id: string }>("select client_id from public.activities where id = $1", [otherCall], tx)).client_id,
        task: (await one<{ client_id: string }>("select client_id from public.tasks where id = $1", [otherTask], tx)).client_id,
        doc: (await one<{ client_id: string }>("select client_id from public.documents where id = $1", [otherDoc], tx)).client_id,
        pin: await one<{ record_id: string; pinned_by: string }>("select record_id, pinned_by from public.record_pins where activity_id = $1", [otherNote], tx),
        segments: await count("public.segment_members where record_id = $1", [kept]),
        segmentsLeft: await count("public.segment_members where record_id = $1", [other]),
        deleted: await one<{ deleted_by: string }>("select deleted_by from public.clients where id = $1 and deleted_at is not null", [other], tx),
        inDeleted: await count("public.deleted_records where id = $1", [other]),
      };
    });
    expect(got.answer).toEqual({
      merged: true,
      moved: { matters: 1, people: 1, parties: 1, activities: 2, tasks: 1, documents: 1, events: 0, meetings: 0 },
    });
    expect(got.matter).toBe(kept);
    expect(got.iris).toBe(kept);
    // The repeated adverse party is dropped, not doubled.
    expect(got.parties).toEqual(["adverse_party", "related_party"]);
    expect(got.partiesLeft).toBe(0);
    expect([got.note, got.call, got.task, got.doc]).toEqual([kept, kept, kept, kept]);
    // The pin moves with its note and keeps who pinned it, since the kept record had none.
    expect(got.pin).toEqual({ record_id: kept, pinned_by: SAM });
    expect(got.segments).toBe(2);
    expect(got.segmentsLeft).toBe(0);
    expect(got.deleted.deleted_by).toBe(SAM);
    expect(got.inDeleted).toBe(1);
  });

  it("moves filed email, everyone's follows and notifications, without doubling a follow", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      await merge(tx, "client", kept, other);
      // Read as the server: each follow and notice is its member's own.
      await tx.query("reset role");
      const follows = (await tx.query<{ user_id: string }>("select user_id from public.follows where object = 'client' and record_id = $1 order by user_id", [kept])).rows;
      const thread = await one<{ client_id: string }>("select client_id from public.mail_threads where id = $1", [otherThread], tx);
      const notices = (await tx.query<{ record_id: string }>("select record_id from public.notifications where user_id = $1 and kind = 'assigned'", [SAM])).rows;
      const left = (await tx.query("select 1 from public.follows where record_id = $1", [other])).rows.length;
      return { follows: follows.map((f) => f.user_id), thread: thread.client_id, notices: notices.map((n) => n.record_id), left };
    });
    expect(got).toEqual({ follows: [SAM, DEV].sort(), thread: kept, notices: [kept], left: 0 });
  });

  it("saves the picked values as edits, with history via merge", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      await merge(tx, "client", kept, other, ["email", "industry", "properties.tier"]);
      const row = await one<{ email: string; industry: string; phone: string; properties: Record<string, unknown> }>(
        "select email, industry, phone, properties from public.clients where id = $1",
        [kept],
        tx,
      );
      const history = (
        await tx.query<{ property: string; source: string; changed_by: string }>(
          "select property, source, changed_by from public.property_changes where object = 'client' and record_id = $1 order by property",
          [kept],
        )
      ).rows;
      return { row, history };
    });
    expect(got.row).toEqual({ email: "legal@ridgeway.example", industry: "Shipping", phone: "555-0110", properties: { tier: "gold" } });
    expect(got.history).toEqual([
      { property: "email", source: "merge", changed_by: SAM },
      { property: "industry", source: "merge", changed_by: SAM },
      { property: "properties.tier", source: "merge", changed_by: SAM },
    ]);
  });

  it("never takes a client's name, its type or a value the other doesn't hold", async () => {
    const got = await asUser(db, SAM, async (tx) => ({
      name: await refused(tx, () => merge(tx, "client", kept, other, ["name"])),
      kind: await refused(tx, () => merge(tx, "client", kept, other, ["kind"])),
      // The other has no phone: taking it clears nothing.
      blank: await merge(tx, "client", kept, other, ["phone"]),
      phone: (await one<{ phone: string }>("select phone from public.clients where id = $1", [kept], tx)).phone,
    }));
    expect(got.name).toBe("22023");
    expect(got.kind).toBe("22023");
    expect(got.blank.merged).toBe(true);
    expect(got.phone).toBe("555-0110");
  });

  it("refuses a value of an archived option, and nothing moves", async () => {
    const got = await asUser(db, PRIYA, async (tx) => ({
      code: await refused(tx, () => merge(tx, "client", harborDup, harbor, ["properties.tier"])),
      live: (await one<{ deleted_at: string | null }>("select deleted_at from public.clients where id = $1", [harbor], tx)).deleted_at,
    }));
    expect(got.code).toBe("23514");
    expect(got.live).toBeNull();
  });

  it("records the merge on both timelines and in the audit log", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      await merge(tx, "client", kept, other, ["email"]);
      const timeline = async (rec: string) =>
        (
          await tx.query<{ kind: string; title: string; by_id: string; data: Record<string, unknown> }>(
            "select kind, title, by_id, data from public.timeline('client', $1) where kind = 'merge'",
            [rec],
          )
        ).rows;
      const audit = (await tx.query<{ summary: string }>("select summary from public.audit_events where action = 'client.merged'")).rows;
      const merges = (await tx.query("select object, kept_id, merged_id, merged_name, took, merged_by from public.record_merges")).rows;
      return { keptLine: await timeline(kept), otherLine: await timeline(other), audit, merges };
    });
    expect(got.keptLine).toEqual([
      expect.objectContaining({ kind: "merge", title: "Merged Ridgeway Holdings into this record", by_id: SAM, data: expect.objectContaining({ role: "kept", other_id: other }) }),
    ]);
    expect(got.otherLine).toEqual([
      expect.objectContaining({ kind: "merge", title: "Merged into Ridgeway Holdings LLC", data: expect.objectContaining({ role: "merged", other_id: kept }) }),
    ]);
    expect(got.audit).toEqual([{ summary: "Merged the client Ridgeway Holdings into Ridgeway Holdings LLC" }]);
    expect(got.merges).toEqual([{ object: "client", kept_id: kept, merged_id: other, merged_name: "Ridgeway Holdings", took: ["email"], merged_by: SAM }]);
  });

  it("can restore the merged record, with its own values and nothing that moved", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      await merge(tx, "client", kept, other);
      await tx.query("update public.clients set deleted_at = null where id = $1", [other]);
      return {
        back: await one<{ name: string; email: string }>("select name, email from public.clients where id = $1 and deleted_at is null", [other], tx),
        matter: (await one<{ client_id: string }>("select client_id from public.matters where id = $1", [otherMatter], tx)).client_id,
      };
    });
    expect(got).toEqual({ back: { name: "Ridgeway Holdings", email: "legal@ridgeway.example" }, matter: kept });
  });
});

describe("merging two people", () => {
  it("moves parties, activities and tasks, and the kept person takes the only client with its roles", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const answer = await merge(tx, "person", noor, noorAtAcme, ["email", "title"]);
      return {
        answer,
        noor: await one<Record<string, unknown>>("select client_id, client_roles, email, title, phone from public.people where id = $1", [noor], tx),
        party: (await tx.query("select 1 from public.matter_parties where person_id = $1 and role = 'witness'", [noor])).rows.length,
        activity: (await tx.query("select client_id from public.activities where person_id = $1", [noor])).rows,
        task: (await tx.query("select 1 from public.tasks where person_id = $1", [noor])).rows.length,
        gone: (await one<{ deleted_by: string }>("select deleted_by from public.people where id = $1", [noorAtAcme], tx)).deleted_by,
      };
    });
    expect(got.answer).toEqual({ merged: true, moved: { parties: 1, activities: 1, tasks: 1 } });
    expect(got.noor).toEqual({ client_id: acme, client_roles: ["billing_contact"], email: "noor@acme.example", title: "Controller", phone: "555-0120" });
    expect(got.party).toBe(1);
    expect(got.activity).toEqual([{ client_id: acme }]);
    expect(got.task).toBe(1);
    expect(got.gone).toBe(SAM);
  });

  it("refuses two people at different clients", async () => {
    const got = await asUser(db, SAM, async (tx) => ({
      answer: await merge(tx, "person", tomAtAcme, tomAtRidgeway),
      live: (await tx.query("select 1 from public.people where id = $1 and deleted_at is null", [tomAtRidgeway])).rows.length,
    }));
    expect(got).toEqual({ answer: { merged: false, reason: "different_clients" }, live: 1 });
  });
});

describe("who may merge, and what", () => {
  it("refuses a paralegal, and someone who can't see a record as if it weren't there", async () => {
    expect(await asUser(db, PAT, (tx) => merge(tx, "client", kept, other))).toEqual({ merged: false, reason: "not_allowed" });
    expect(await asUser(db, DEV, (tx) => merge(tx, "client", falconDup, falcon))).toEqual({ merged: false, reason: "missing" });
    expect(await asUser(db, OLU, (tx) => merge(tx, "client", kept, other))).toEqual({ merged: false, reason: "missing" });
  });

  it("refuses the same record twice, a deleted record and one of another kind", async () => {
    const got = await asUser(db, SAM, async (tx) => ({
      same: await merge(tx, "client", kept, kept),
      kind: await merge(tx, "person", kept, other),
      deleted: await (async () => {
        await tx.query("update public.clients set deleted_at = now() where id = $1", [harbor]);
        return merge(tx, "client", kept, harbor);
      })(),
    }));
    expect(got).toEqual({
      same: { merged: false, reason: "missing" },
      kind: { merged: false, reason: "missing" },
      deleted: { merged: false, reason: "missing" },
    });
  });

  it("refuses to move a matter the merger can't open, and nothing moves", async () => {
    const got = await asUser(db, DEV, async (tx) => ({
      answer: await merge(tx, "client", harbor, harborDup),
      matters: (await tx.query("select 1 from public.matters where client_id = $1", [harbor])).rows.length,
    }));
    expect(got).toEqual({ answer: { merged: false, reason: "restricted" }, matters: 0 });
    // Priya, on the wall, may.
    expect((await asUser(db, PRIYA, (tx) => merge(tx, "client", harbor, harborDup))).merged).toBe(true);
  });

  it("lets no one write a merge directly, and a matter still can't change client outside one", async () => {
    const codes = await asUser(db, RACHEL, async (tx) => [
      await refused(tx, () =>
        tx.query("insert into public.record_merges (workspace_id, object, kept_id, merged_id, merged_name) values ($1, 'client', $2, $3, 'x')", [firm, kept, other]),
      ),
      await refused(tx, () => tx.query("update public.matters set client_id = $1 where id = $2", [kept, otherMatter])),
    ]);
    expect(codes).toEqual(["42501", "23514"]);
  });
});
