import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, createUser, type TestPg, type TestTx } from "./harness";

// O Firm operations, slice 6: a party added after conflicts were cleared puts the matter on hold and privately
// asks the conflicts reviewer whether to reopen. Nothing decides on its own; the team sees only the hold; walls
// hold for the names. Walls are tested as Priya, a paralegal on the open matter's team and off the walled one.
const OWNER = "00000000-0000-4000-8000-0000000006a1";
const DANA = "00000000-0000-4000-8000-0000000006a2"; // attorney, the firm's conflicts reviewer once named
const ALEX = "00000000-0000-4000-8000-0000000006a3"; // attorney on the open matter, who adds parties
const PRIYA = "00000000-0000-4000-8000-0000000006a4"; // paralegal on the open matter, off the walled one
const SAM = "00000000-0000-4000-8000-0000000006a5"; // attorney who leads the walled matter

let db: TestPg;
let firm: string;
let harbor: string; // intake, conflicts cleared, engagement signed
let walled: string;
let smith: string; // John Smith, the cleared adverse party
let acmeParty: string; // Acme Corp, a cleared adverse party, also known as "Acme"

async function one<T>(sql: string, params: unknown[] = [], on: TestPg | TestTx = db): Promise<T> {
  return (await on.query<T>(sql, params)).rows[0]!;
}
const id = async (sql: string, params: unknown[], on: TestPg | TestTx = db) => (await one<{ id: string }>(sql, params, on)).id;

/** As a member, kept: the next test sees what it did. */
async function commitAs<T>(user: string, fn: (tx: TestTx) => Promise<T>): Promise<T> {
  let result!: T;
  await db.transaction(async (tx) => {
    await tx.exec("set local role authenticated");
    await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);
    result = await fn(tx);
  });
  return result;
}

async function refused(tx: TestTx, write: () => Promise<unknown>): Promise<{ code?: string; message: string; detail?: string }> {
  await tx.query("savepoint refused");
  try {
    await write();
  } catch (err) {
    await tx.query("rollback to savepoint refused");
    return err as { code?: string; message: string; detail?: string };
  }
  await tx.query("release savepoint refused");
  throw new Error("The write went through");
}

type Recheck = {
  id: string;
  status: string;
  role: string;
  party_name: string | null;
  aliases: string[];
  matches: { as: string; basis: string; name: string | null; role: string | null }[];
  reason: string | null;
  decided_by: string | null;
  clearance: { basis: string; parties: number };
};
const rechecksOf = async (tx: TestTx, matter = harbor) => (await one<{ r: Recheck[] }>("select public.matter_conflict_rechecks($1) as r", [matter], tx)).r;
const stateOf = (tx: TestTx | TestPg = db) =>
  one<{ status: string; hold: boolean; stale: boolean }>(
    "select conflicts_status::text as status, conflicts_on_hold as hold, conflicts_stale as stale from public.matters where id = $1",
    [harbor],
    tx,
  );
const addPerson = async (tx: TestTx, first: string, last: string, role = "adverse_party") => {
  const person = await id("insert into public.people (workspace_id, first_name, last_name) values ($1, $2, $3) returning id", [firm, first, last], tx);
  return one<{ a: { added: boolean; id: string } }>("select public.add_matter_party($1, $2::public.party_role, $3, null, null) as a", [harbor, role, person], tx);
};
const addOrg = (tx: TestTx, name: string, role = "related_party", matter = harbor) =>
  one<{ a: { added: boolean; id: string } }>("select public.add_matter_party($1, $2::public.party_role, null, null, $3) as a", [matter, role, name], tx);
const decide = (tx: TestTx, recheck: string, decision: string, why: string | null) =>
  one<{ d: { decided: boolean; reason?: string; status?: string } }>("select public.decide_conflict_recheck($1, $2, $3) as d", [recheck, decision, why], tx);

/** Everything about the open matter that Priya's role could read: the matter, its audit lines, its notices and rechecks. */
async function readable(tx: TestTx): Promise<string> {
  const out: string[] = [];
  for (const sql of [
    "select to_jsonb(m)::text as t from public.matters m where m.id = $1",
    "select summary || ' ' || detail::text as t from public.audit_events where matter_id = $1",
    "select to_jsonb(r)::text as t from public.conflict_rechecks r where r.matter_id = $1",
    "select public.matter_conflict_rechecks($1)::text as t",
    "select to_jsonb(c)::text as t from public.conflict_clearances c where c.matter_id = $1",
    "select to_jsonb(n)::text as t from public.notifications n where n.record_id = $1",
  ]) {
    out.push(...(await tx.query<{ t: string }>(sql, [harbor])).rows.map((r) => r.t));
  }
  return out.join("\n");
}

beforeAll(async () => {
  db = await createTestDb();
  for (const [user, email] of [
    [OWNER, "owner@rechecks.example"],
    [DANA, "dana@rechecks.example"],
    [ALEX, "alex@rechecks.example"],
    [PRIYA, "priya@rechecks.example"],
    [SAM, "sam@rechecks.example"],
  ] as const) {
    await createUser(db, user, email);
  }
  firm = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Recheck LLP', $1) returning id", [OWNER]);
  await db.query(
    "insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney'), ($1, $3, 'attorney'), ($1, $4, 'paralegal'), ($1, $5, 'attorney')",
    [firm, DANA, ALEX, PRIYA, SAM],
  );
  const bakery = await id("insert into public.clients (workspace_id, kind, name, created_by) values ($1, 'organization', 'Harbor Bakery', $2) returning id", [
    firm,
    OWNER,
  ]);
  harbor = await id(
    `insert into public.matters (workspace_id, client_id, name, access, status, conflicts_status, conflicts_checked_at, engagement_status, created_by)
     values ($1, $2, 'Harbor lease', 'team', 'intake', 'in_review', '2026-12-01T15:00:00Z', 'signed', $3) returning id`,
    [firm, bakery, OWNER],
  );
  await db.query("insert into public.matter_team (matter_id, user_id, role, added_by) values ($1, $2, 'member', $5), ($1, $3, 'member', $5), ($1, $4, 'member', $5) on conflict do nothing", [
    harbor,
    DANA,
    ALEX,
    PRIYA,
    OWNER,
  ]);
  const smithPerson = await id("insert into public.people (workspace_id, first_name, last_name, client_id) values ($1, 'John', 'Smith', $2) returning id", [
    firm,
    bakery,
  ]);
  smith = await id(
    "insert into public.matter_parties (workspace_id, matter_id, role, person_id, created_by) values ($1, $2, 'adverse_party', $3, $4) returning id",
    [firm, harbor, smithPerson, OWNER],
  );
  acmeParty = await id(
    "insert into public.matter_parties (workspace_id, matter_id, role, organization, created_by) values ($1, $2, 'adverse_party', 'Acme Corp', $3) returning id",
    [firm, harbor, OWNER],
  );
  await db.query("insert into public.name_aliases (workspace_id, party_id, alias, created_by) values ($1, $2, 'Acme', $3)", [firm, acmeParty, OWNER]);
  // Cleared by the server: the clearing is kept with the two parties it covered.
  await db.query("update public.matters set conflicts_status = 'cleared' where id = $1", [harbor]);

  // A walled matter Priya and Dana aren't on, with an organization that's about to join the open matter too.
  const quiet = await id("insert into public.clients (workspace_id, kind, name, created_by) values ($1, 'organization', 'Northwind Holdings', $2) returning id", [
    firm,
    SAM,
  ]);
  walled = await id(
    "insert into public.matters (workspace_id, client_id, name, access, created_by) values ($1, $2, 'Quiet acquisition', 'walled', $3) returning id",
    [firm, quiet, SAM],
  );
  await db.query("insert into public.matter_team (matter_id, user_id, role, added_by) values ($1, $2, 'lead', $2) on conflict do nothing", [walled, SAM]);
  await db.query("insert into public.matter_parties (workspace_id, matter_id, role, organization, created_by) values ($1, $2, 'adverse_party', 'Loud Corp', $3)", [
    firm,
    walled,
    SAM,
  ]);
}, 60_000);

describe("the clearing a recheck compares with", () => {
  it("keeps who cleared it and the parties it covered", async () => {
    const c = await one<{ basis: string; party_ids: string[] }>("select basis, party_ids from public.conflict_clearances where matter_id = $1", [harbor]);
    expect(c.basis).toBe("cleared");
    expect(c.party_ids.sort()).toEqual([smith, acmeParty].sort());
  });

  it("is read with the matter, and nobody writes it", async () => {
    await asUser(db, PRIYA, async (tx) => {
      expect((await tx.query("select 1 from public.conflict_clearances where matter_id = $1", [harbor])).rows).toHaveLength(1);
      const err = await refused(tx, () => tx.query("delete from public.conflict_clearances where matter_id = $1", [harbor]));
      expect(err.code).toBe("42501");
    });
    await asUser(db, SAM, async (tx) => {
      expect((await tx.query("select 1 from public.conflict_clearances where matter_id = $1", [harbor])).rows).toHaveLength(0);
    });
  });
});

describe("a party added after clearing", () => {
  it("holds the matter, asks the reviewer, and decides nothing: a common name, a hidden matter's party, an unrelated affiliate", async () => {
    await commitAs(ALEX, async (tx) => {
      expect((await addPerson(tx, "John", "Smith")).a.added).toBe(true); // a different John Smith
      expect((await addOrg(tx, "Loud Corp")).a.added).toBe(true); // also a party on the walled matter
      expect((await addOrg(tx, "Acme Holdings West")).a.added).toBe(true); // an affiliate's name, no alias in common
      expect((await addOrg(tx, "ACME", "opposing_counsel")).a.added).toBe(true); // Acme Corp's alias

      // Still cleared: on hold, and the next search is due before any new clearing.
      expect(await stateOf(tx)).toEqual({ status: "cleared", hold: true, stale: true });

      // No reviewer named: the owner, who reads team matters, is asked. Alex isn't.
      expect(await rechecksOf(tx)).toEqual([]);
      const ownerView = await asOwnerIn(tx, async () => rechecksOf(tx));
      const byName = [...ownerView].sort((a, b) => (a.party_name ?? "").localeCompare(b.party_name ?? ""));
      expect(byName.map((r) => [r.party_name, r.status, r.matches.map((m) => [m.basis, m.name])])).toEqual([
        ["ACME", "open", [["alias", "Acme Corp"]]],
        ["Acme Holdings West", "open", []],
        ["John Smith", "open", [["name", "John Smith"]]],
        ["Loud Corp", "open", []],
      ]);
      expect(ownerView.every((r) => r.decided_by === null && r.clearance.basis === "cleared" && r.clearance.parties === 2)).toBe(true);
      // Nothing about the walled matter, to anyone asked.
      expect(JSON.stringify(ownerView)).not.toMatch(/Quiet acquisition|Northwind/);
    });
  });

  it("shows Priya the hold and nothing else", async () => {
    const anyRecheck = (await db.query<{ id: string }>("select id from public.conflict_rechecks limit 1")).rows[0]!.id;
    await asUser(db, PRIYA, async (tx) => {
      expect(await stateOf(tx)).toMatchObject({ hold: true });
      expect((await tx.query("select 1 from public.conflict_rechecks")).rows).toHaveLength(0);
      const text = await readable(tx);
      expect(text).not.toMatch(/John Smith|Loud Corp|Acme Holdings|ACME|Quiet acquisition|Northwind/);
      expect(text).toMatch(/Held conflicts for Harbor lease .* for the conflicts reviewer: a party was added as adverse party after they were cleared/);
      // Nor can she lift the hold, answer a recheck, or read who's asked beyond names.
      const err = await refused(tx, () => tx.query("update public.matters set conflicts_on_hold = false where id = $1", [harbor]));
      expect(err.code).toBe("42501");
      expect((await decide(tx, anyRecheck, "keep", "fine")).d).toEqual({ decided: false, reason: "missing" });
      expect(await stateOf(tx)).toMatchObject({ hold: true });
    });
  });

  it("asks the named reviewer instead, privately, with a notice", async () => {
    await asUser(db, OWNER, async (tx) => {
      const err = await refused(tx, () => tx.query("update public.workspaces set conflicts_reviewer_id = $2 where id = $1", [firm, PRIYA]));
      expect(err.message).toMatch(/owners, admins or attorneys/);
      await tx.query("update public.workspaces set conflicts_reviewer_id = $2 where id = $1", [firm, DANA]);
      expect(await rechecksOf(tx)).toEqual([]);
    });
    // Made as Dana's reviewer in the database itself, for the rest of the file.
    await db.query("update public.workspaces set conflicts_reviewer_id = $2 where id = $1", [firm, DANA]);
    await asUser(db, DANA, async (tx) => {
      expect(await rechecksOf(tx)).toHaveLength(4);
      expect((await tx.query<{ r: string[] }>("select public.matter_conflicts_reviewers($1) as r", [harbor])).rows[0]!.r).toEqual(["dana"]);
    });
    await commitAs(ALEX, async (tx) => {
      // A new party now asks Dana, with a notice that names only the matter.
      await addOrg(tx, "Pier Nine LLC");
    });
    const notices = await db.query<{ user_id: string; detail: string | null }>(
      "select user_id, detail from public.notifications where kind = 'conflicts' and record_id = $1",
      [harbor],
    );
    expect(notices.rows.map((n) => n.user_id)).toContain(DANA);
    expect(notices.rows.every((n) => n.detail === null)).toBe(true);
  });

  it("doesn't let a held matter open", async () => {
    const err = await db.query("update public.matters set status = 'open' where id = $1", [harbor]).catch((e: Error) => e);
    expect(String(err)).toMatch(/on hold for a conflicts review/);
  });
});

describe("the reviewer's answer", () => {
  it("needs a reason, is made once, and keeps the matter cleared with a new clearing", async () => {
    await commitAs(DANA, async (tx) => {
      const all = await rechecksOf(tx);
      const affiliate = all.find((r) => r.party_name === "Acme Holdings West")!;
      expect((await decide(tx, affiliate.id, "keep", "  ")).d).toEqual({ decided: false, reason: "reason" });
      const [first, second] = await Promise.all([
        decide(tx, affiliate.id, "keep", "A different company: checked its filings."),
        decide(tx, affiliate.id, "reopen", "Double click"),
      ]);
      expect(first.d).toEqual({ decided: true, status: "kept" });
      expect(second.d).toEqual({ decided: false, reason: "decided", status: "kept" });
      const after = (await rechecksOf(tx)).find((r) => r.id === affiliate.id)!;
      expect(after).toMatchObject({ status: "kept", reason: "A different company: checked its filings.", decided_by: "dana" });
      // Others are still open: the hold stays.
      expect(await stateOf(tx)).toEqual({ status: "cleared", hold: true, stale: true });
      const kept = await tx.query<{ basis: string; n: number }>(
        "select basis, cardinality(party_ids) as n from public.conflict_clearances where matter_id = $1 order by decided_at, basis",
        [harbor],
      );
      expect(kept.rows).toEqual([
        { basis: "cleared", n: 2 },
        { basis: "kept", n: 3 },
      ]);
    });
  });

  it("refuses someone who can't see every party", async () => {
    // Sam's matter client becomes a party Dana can't see: only the server could do that here.
    const quiet = (await db.query<{ client_id: string }>("select client_id from public.matters where id = $1", [walled])).rows[0]!.client_id;
    await db.query("insert into public.matter_team (matter_id, user_id, role, added_by) values ($1, $2, 'member', $3) on conflict do nothing", [harbor, SAM, OWNER]);
    await commitAs(SAM, async (tx) => {
      await tx.query("select public.add_matter_party($1, 'adverse_party', null, $2, null)", [harbor, quiet]);
    });
    await asUser(db, DANA, async (tx) => {
      const open = (await rechecksOf(tx)).find((r) => r.status === "open")!;
      expect((await decide(tx, open.id, "keep", "Looks fine")).d).toEqual({ decided: false, reason: "walled" });
      // The walled client's recheck: Dana is asked, but its name isn't hers to read.
      const hidden = (await rechecksOf(tx)).filter((r) => r.party_name === null);
      expect(hidden).toHaveLength(1);
      expect(JSON.stringify(await rechecksOf(tx))).not.toMatch(/Northwind|Quiet acquisition/);
    });
    // Taken off again, its recheck is answered as superseded, and Dana can decide the rest.
    await commitAs(SAM, async (tx) => {
      await tx.query("update public.matter_parties set removed_at = now() where matter_id = $1 and client_id = $2", [harbor, quiet]);
    });
  });

  it("reopens: the matter goes In review, the earlier clearings stay, the other questions are superseded", async () => {
    await commitAs(DANA, async (tx) => {
      const smithCheck = (await rechecksOf(tx)).find((r) => r.party_name === "John Smith" && r.status === "open")!;
      expect((await decide(tx, smithCheck.id, "reopen", "Can't tell the two John Smiths apart yet.")).d).toEqual({ decided: true, status: "reopened" });
      expect(await stateOf(tx)).toEqual({ status: "in_review", hold: false, stale: true });
      const statuses = (await rechecksOf(tx)).map((r) => r.status);
      expect(statuses).not.toContain("open");
      expect(statuses.filter((s) => s === "superseded").length).toBeGreaterThan(0);
      const clearings = await tx.query("select 1 from public.conflict_clearances where matter_id = $1", [harbor]);
      expect(clearings.rows).toHaveLength(2);
      // Clearing again waits for a search that covers the parties.
      const err = await refused(tx, () =>
        tx.query("select public.update_property('matter', $1, 'conflicts_status', '\"in_review\"', '\"cleared\"')", [harbor]),
      );
      expect(err.message).toMatch(/conflict search that covers/);
    });
    const unread = await db.query("select 1 from public.notifications where kind = 'conflicts' and record_id = $1 and read_at is null", [harbor]);
    expect(unread.rows).toHaveLength(0);
  });

  it("logs each answer without the reason or a name", async () => {
    await asUser(db, PRIYA, async (tx) => {
      const lines = await tx.query<{ action: string; summary: string; detail: unknown }>(
        "select action, summary, detail from public.audit_events where matter_id = $1 and action in ('matter.conflicts_kept', 'matter.conflicts_reopened') order by at",
        [harbor],
      );
      expect(lines.rows.map((l) => l.action)).toEqual(["matter.conflicts_kept", "matter.conflicts_reopened"]);
      expect(JSON.stringify(lines.rows)).not.toMatch(/filings|John Smith|Acme/);
    });
  });
});

describe("aliases", () => {
  it("follow the record they name, behind its walls", async () => {
    const loudOnWalled = (await db.query<{ id: string }>("select id from public.matter_parties where matter_id = $1", [walled])).rows[0]!.id;
    await asUser(db, SAM, async (tx) => {
      expect((await tx.query<{ a: unknown }>("select public.add_name_alias('party', $1, 'Loud') as a", [loudOnWalled])).rows[0]!.a).toMatchObject({ added: true });
      expect((await tx.query<{ a: unknown }>("select public.add_name_alias('party', $1, 'loud') as a", [loudOnWalled])).rows[0]!.a).toEqual({
        added: false,
        reason: "taken",
      });
    });
    await asUser(db, PRIYA, async (tx) => {
      expect((await tx.query("select 1 from public.name_aliases where party_id = $1", [loudOnWalled])).rows).toHaveLength(0);
      expect((await tx.query<{ a: unknown }>("select public.add_name_alias('party', $1, 'Sneaky') as a", [loudOnWalled])).rows[0]!.a).toEqual({
        added: false,
        reason: "missing",
      });
      expect((await tx.query("select 1 from public.name_aliases where party_id = $1", [acmeParty])).rows).toHaveLength(1);
    });
  });
});

/** The owner's view, inside the same transaction. */
async function asOwnerIn<T>(tx: TestTx, fn: () => Promise<T>): Promise<T> {
  await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [OWNER]);
  try {
    return await fn();
  } finally {
    await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [ALEX]);
  }
}
