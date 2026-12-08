import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, createTestDbBefore, createUser, ON_REAL_POSTGRES, type TestPg, type TestTx } from "./harness";

// Slice 3's flows (parties, the matter's own conflict search, deleting a matter, the stage editor) keep the
// applied walls: whoever isn't on a walled matter's team learns nothing of it from them, owners and admins
// included. A conflict search's results are kept in conflict_evidence, which each reader selects only what
// they could read of; its audit lines hold counts. Each reader gets names only for what they can read
// (public.matter_conflict_review).
const OWNER = "00000000-0000-4000-8000-0000000003a1";
const ADMIN = "00000000-0000-4000-8000-0000000003a2"; // admin, not on the walled matter's team
const TEAM = "00000000-0000-4000-8000-0000000003a3"; // attorney who leads the walled matter
const OTHER = "00000000-0000-4000-8000-0000000003a4"; // attorney, not on the team
const PARA = "00000000-0000-4000-8000-0000000003a5"; // paralegal, not on the team

let db: TestPg;
let firm: string;
let quiet: string; // a client whose only matter is walled
let walled: string;
let walledParty: string;
let harbor: string; // an open matter, its conflicts cleared and its engagement signed
let loudSigns: string;

async function one<T>(sql: string, params: unknown[] = [], on: TestPg | TestTx = db): Promise<T> {
  return (await on.query<T>(sql, params)).rows[0]!;
}
const id = async (sql: string, params: unknown[], on: TestPg | TestTx = db) => (await one<{ id: string }>(sql, params, on)).id;

/** The same transaction, as someone else in the firm. */
const as = (tx: TestTx, user: string) => tx.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);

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

const intakeStage = (name: string) =>
  id(
    `select s.id from public.pipeline_stages s join public.pipelines p on p.id = s.pipeline_id
     where p.workspace_id = $1 and p.kind = 'intake' and s.name = $2`,
    [firm, name],
  );
const stageOf = (tx: TestTx, matter: string) =>
  one<{ name: string }>("select s.name from public.matters m join public.pipeline_stages s on s.id = m.intake_stage_id where m.id = $1", [matter], tx);

beforeAll(async () => {
  db = await createTestDb();
  for (const [user, email] of [
    [OWNER, "owner@walls3.example"],
    [ADMIN, "admin@walls3.example"],
    [TEAM, "team@walls3.example"],
    [OTHER, "other@walls3.example"],
    [PARA, "para@walls3.example"],
  ] as const) {
    await createUser(db, user, email);
  }
  firm = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Walls Three LLP', $1) returning id", [OWNER]);
  await db.query(
    "insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'admin'), ($1, $3, 'attorney'), ($1, $4, 'attorney'), ($1, $5, 'paralegal')",
    [firm, ADMIN, TEAM, OTHER, PARA],
  );
  quiet = await id("insert into public.clients (workspace_id, kind, name, created_by) values ($1, 'organization', 'Northwind Holdings', $2) returning id", [
    firm,
    TEAM,
  ]);
  walled = await id(
    "insert into public.matters (workspace_id, client_id, name, access, created_by) values ($1, $2, 'Quiet acquisition', 'walled', $3) returning id",
    [firm, quiet, TEAM],
  );
  walledParty = await id(
    "insert into public.matter_parties (workspace_id, matter_id, role, organization, created_by) values ($1, $2, 'adverse_party', 'Loud Corp', $3) returning id",
    [firm, walled, TEAM],
  );
  const bakery = await id("insert into public.clients (workspace_id, kind, name, created_by) values ($1, 'organization', 'Harbor Bakery', $2) returning id", [
    firm,
    OWNER,
  ]);
  harbor = await id(
    `insert into public.matters (workspace_id, client_id, name, access, conflicts_status, conflicts_checked_at, engagement_status, created_by)
     values ($1, $2, 'Harbor lease', 'open', 'cleared', '2026-12-01T15:00:00Z', 'signed', $3) returning id`,
    [firm, bakery, OWNER],
  );
  // A client with no matters, so anyone in the firm reads it: a search for "Loud Corp" finds it beside the walled party.
  loudSigns = await id("insert into public.clients (workspace_id, kind, name, created_by) values ($1, 'organization', 'Loud Signs', $2) returning id", [
    firm,
    OWNER,
  ]);
}, 60_000);

type Review = {
  hits: { kind: string; record_id: string; name: string; matter_id: string | null; matter_name: string | null; query: string | null; as: string }[];
  hidden: number;
  sees_every_party: boolean;
};
const reviewOf = async (tx: TestTx, matter = harbor) => (await one<{ r: Review }>("select public.matter_conflict_review($1) as r", [matter], tx)).r;
const searchOf = (tx: TestTx) =>
  one<{ stale: boolean; status: string; checked_at: string | null; count: number }>(
    "select conflicts_stale as stale, conflicts_status::text as status, to_jsonb(conflicts_checked_at) #>> '{}' as checked_at, conflicts_hit_count as count from public.matters where id = $1",
    [harbor],
    tx,
  );
const clearHarbor = (tx: TestTx) =>
  one<{ a: unknown }>(`select public.update_property('matter', $1, 'conflicts_status', '"in_review"', '"cleared"') as a`, [harbor], tx);
const decide = (tx: TestTx, from: string, to: string) =>
  one<{ a: unknown }>("select public.update_property('matter', $1, 'conflicts_status', $2, $3) as a", [harbor, JSON.stringify(from), JSON.stringify(to)], tx);
/** On the open matter: the walled matter's client as adverse party, and an organization that's also on the walled matter. */
const addWalledParties = async (tx: TestTx) => {
  await tx.query("select public.add_matter_party($1, 'adverse_party', null, $2, null)", [harbor, quiet]);
  await tx.query("select public.add_matter_party($1, 'related_party', null, null, 'Loud Corp')", [harbor]);
};
/** Everything about the open matter its reader can select: the matter, its index row, its audit lines, and what its search found. */
async function readable(tx: TestTx): Promise<string> {
  const out: string[] = [];
  for (const sql of [
    "select to_jsonb(m)::text as t from public.matters m where m.id = $1",
    "select to_jsonb(i)::text as t from public.matter_index i where i.id = $1",
    "select summary || ' ' || detail::text as t from public.audit_events where matter_id = $1",
    "select to_jsonb(e)::text as t from public.conflict_evidence e where e.matter_id = $1",
  ]) {
    out.push(...(await tx.query<{ t: string }>(sql, [harbor])).rows.map((r) => r.t));
  }
  return out.join("\n");
}

describe("a party behind another matter's wall", () => {
  it("stays out of the audit line for the search it reopens", async () => {
    const got = await asUser(db, TEAM, async (tx) => {
      // Someone on both teams adds the walled matter's client as the adverse party on the open matter.
      const added = await one<{ a: { added: boolean } }>("select public.add_matter_party($1, 'adverse_party', null, $2, null) as a", [harbor, quiet], tx);
      const seen: Record<string, string[]> = {};
      for (const [who, user] of [
        ["para", PARA],
        ["admin", ADMIN],
      ] as const) {
        await as(tx, user);
        seen[who] = (
          await tx.query<{ line: string }>(
            "select summary || ' ' || detail::text as line from public.audit_events where matter_id = $1 and action = 'matter.conflicts_reopened'",
            [harbor],
          )
        ).rows.map((r) => r.line);
      }
      return { added: added.a, seen };
    });
    expect(got.added).toMatchObject({ added: true });
    // They see that the search was sent back, and not who joined it.
    for (const lines of Object.values(got.seen)) {
      expect(lines).toHaveLength(1);
      expect(lines[0]).toContain("a party was added as adverse party");
      expect(lines[0]).not.toContain("Northwind");
    }
  });

  it("is searched only by someone who can see it: another's search writes nothing, so the last full one stands", async () => {
    const got = await asUser(db, TEAM, async (tx) => {
      await tx.query("select public.add_matter_party($1, 'adverse_party', null, $2, null)", [harbor, quiet]);
      const reopened = await searchOf(tx);
      // An attorney who reads the open matter, but not the walled one, searches it and tries to clear it.
      await as(tx, OTHER);
      const partial = (await one<{ a: unknown }>("select public.check_matter_conflicts($1) as a", [harbor], tx)).a;
      const afterPartial = await searchOf(tx);
      const clearing = (await refused(tx, () => clearHarbor(tx))).code;
      // Someone who can see every party runs it: now it covers them, and they clear it.
      await as(tx, TEAM);
      const full = (await one<{ a: Record<string, unknown> }>("select public.check_matter_conflicts($1) as a", [harbor], tx)).a;
      const afterFull = await searchOf(tx);
      const cleared = (await clearHarbor(tx)).a;
      const afterClear = await searchOf(tx);
      // A second search from outside the wall doesn't undo it.
      await as(tx, OTHER);
      const again = (await one<{ a: unknown }>("select public.check_matter_conflicts($1) as a", [harbor], tx)).a;
      return { reopened, partial, afterPartial, clearing, full, afterFull, cleared, afterClear, again, afterAgain: await searchOf(tx) };
    });
    expect(got.reopened).toMatchObject({ stale: true, status: "in_review" });
    expect(got.partial).toEqual({ checked: false, reason: "partial" });
    expect(got.afterPartial).toEqual(got.reopened);
    expect(got.clearing).toBe("23514");
    expect(got.full).toMatchObject({ checked: true });
    expect(got.afterFull).toMatchObject({ stale: false, status: "in_review" });
    expect(got.afterFull.checked_at).not.toBe(got.reopened.checked_at);
    expect(got.cleared).toEqual({ saved: true, value: "cleared" });
    expect(got.again).toEqual({ checked: false, reason: "partial" });
    expect(got.afterAgain).toEqual(got.afterClear);
  });

  it("keeps what was found through it or behind the wall from everyone outside the wall: no name, and no id of what's behind it", async () => {
    const got = await asUser(db, TEAM, async (tx) => {
      await addWalledParties(tx);
      await tx.query("select public.check_matter_conflicts($1)", [harbor]);
      const seen: Record<string, { text: string; review: Review }> = {};
      for (const [who, user] of [
        ["team", TEAM],
        ["owner", OWNER],
        ["other", OTHER],
        ["admin", ADMIN],
        ["para", PARA],
      ] as const) {
        await as(tx, user);
        seen[who] = { text: await readable(tx), review: await reviewOf(tx) };
      }
      return seen;
    });
    // The matter, its index row, its audit lines and its search's rows hold no name, whoever reads them.
    for (const { text } of Object.values(got)) {
      expect(text).toContain("Checked conflicts for Harbor lease");
      expect(text).toContain("3 possible conflicts");
      for (const name of ["Northwind", "Loud", "Quiet acquisition"]) expect(text).not.toContain(name);
    }
    // Outside the wall, nothing they can select points at the walled matter, its client or its party.
    for (const who of ["owner", "other", "admin", "para"]) {
      for (const behind of [quiet, walled, walledParty]) expect(got[who]!.text).not.toContain(behind);
    }
    // The team reads every hit, under the name that found it.
    // (Both parties joined in one transaction, so which was searched first isn't fixed.)
    const brief = (r: Review) => r.hits.map((h) => [h.query, h.as, h.name, h.matter_name]);
    expect(brief(got.team!.review)).toHaveLength(3);
    expect(brief(got.team!.review)).toEqual(
      expect.arrayContaining([
        ["Northwind Holdings", "adverse_party", "Northwind Holdings", null],
        ["Loud Corp", "related_party", "Loud Signs", null],
        ["Loud Corp", "related_party", "Loud Corp", "Quiet acquisition"],
      ]),
    );
    expect(got.team!.review).toMatchObject({ hidden: 0, sees_every_party: true });
    // Everyone else: only what they can read, found through a party they can see, and how many they can't.
    for (const who of ["owner", "other", "admin", "para"]) {
      expect(brief(got[who]!.review)).toEqual([["Loud Corp", "related_party", "Loud Signs", null]]);
      expect(got[who]!.review).toMatchObject({ hidden: 2, sees_every_party: false });
    }
    expect(got.other!.review.hits[0]!.record_id).toBe(loudSigns);
  });

  it("is cleared only by someone who can see every party and everything the search found, each refusal saying which", async () => {
    const got = await asUser(db, TEAM, async (tx) => {
      await addWalledParties(tx);
      await tx.query("select public.check_matter_conflicts($1)", [harbor]);
      await as(tx, OTHER);
      const blind = await refused(tx, () => clearHarbor(tx));
      // Who may decide is asked first (guard_matter_conflicts): a paralegal is told that, not about the wall.
      await as(tx, PARA);
      const paralegal = (await refused(tx, () => clearHarbor(tx))).code;
      // The walled client comes off the matter. OTHER sees every party now, but not the hit behind the wall.
      await as(tx, TEAM);
      await tx.query("update public.matter_parties set removed_at = now() where matter_id = $1 and client_id = $2", [harbor, quiet]);
      await tx.query("select public.check_matter_conflicts($1)", [harbor]);
      await as(tx, OTHER);
      const { hidden, sees_every_party } = await reviewOf(tx);
      const partly = await refused(tx, () => clearHarbor(tx));
      // Calling it a conflict needs no clearance: anyone who can make the call can raise the alarm.
      const conflict = (await decide(tx, "in_review", "conflict")).a;
      await as(tx, TEAM);
      const cleared = (await decide(tx, "conflict", "cleared")).a;
      return {
        blind: [blind.code, blind.detail],
        paralegal,
        review: { hidden, sees_every_party },
        partly: [partly.code, partly.detail],
        conflict,
        cleared,
      };
    });
    expect(got).toEqual({
      blind: ["23514", "conflicts_walled_party"],
      paralegal: "42501",
      review: { hidden: 1, sees_every_party: true },
      partly: ["23514", "conflicts_hidden_hits"],
      conflict: { saved: true, value: "conflict" },
      cleared: { saved: true, value: "cleared" },
    });
  });

  it("can't be wiped by a search that can't see what the last one found: it writes nothing, so the call stands", async () => {
    const got = await asUser(db, TEAM, async (tx) => {
      // No walled party on the open matter: an organization anyone can see, named like the walled matter's adverse party.
      await tx.query("select public.add_matter_party($1, 'related_party', null, null, 'Loud Corp')", [harbor]);
      await tx.query("select public.check_matter_conflicts($1)", [harbor]);
      await decide(tx, "in_review", "conflict");
      const marked = await searchOf(tx);
      // OTHER sees every party, and one of the two hits.
      await as(tx, OTHER);
      const { hidden, sees_every_party } = await reviewOf(tx);
      const again = (await one<{ a: unknown }>("select public.check_matter_conflicts($1) as a", [harbor], tx)).a;
      const after = await searchOf(tx);
      const clearing = await refused(tx, () => decide(tx, "conflict", "cleared"));
      // Someone who sees it all may search again: it goes back to In review, for them to look at.
      await as(tx, TEAM);
      const full = (await one<{ a: { checked: boolean } }>("select public.check_matter_conflicts($1) as a", [harbor], tx)).a;
      return { marked, review: { hidden, sees_every_party }, again, after, clearing: [clearing.code, clearing.detail], full: full.checked, now: await searchOf(tx) };
    });
    expect(got.marked).toMatchObject({ status: "conflict", count: 2, stale: false });
    expect(got.review).toEqual({ hidden: 1, sees_every_party: true });
    expect(got.again).toEqual({ checked: false, reason: "partial" });
    expect(got.after).toEqual(got.marked);
    expect(got.clearing).toEqual(["23514", "conflicts_hidden_hits"]);
    expect(got.full).toBe(true);
    expect(got.now).toMatchObject({ status: "in_review", count: 2 });
  });

  it("hides a hit on a matter the reader can't read, even when they can read its record", async () => {
    const got = await asUser(db, TEAM, async (tx) => {
      // Loud Signs, which anyone reads, is a party on the walled matter too.
      await tx.query("select public.add_matter_party($1, 'related_party', null, $2, null)", [walled, loudSigns]);
      await tx.query("select public.add_matter_party($1, 'related_party', null, null, 'Loud Corp')", [harbor]);
      await tx.query("select public.check_matter_conflicts($1)", [harbor]);
      const team = await reviewOf(tx);
      await as(tx, OTHER);
      return { team, other: await reviewOf(tx) };
    });
    const onWalled = (r: Review) => r.hits.filter((h) => h.record_id === loudSigns && h.matter_id === walled);
    expect(onWalled(got.team)).toHaveLength(1);
    expect(onWalled(got.other)).toEqual([]);
    expect(got.other.hits.map((h) => [h.name, h.matter_id])).toEqual([["Loud Signs", null]]);
    expect(got.other.hidden).toBe(got.team.hits.length - 1);
  });

  it("says nothing of a matter the reader can't read", async () => {
    const got = await asUser(db, TEAM, async (tx) => {
      await tx.query("select public.check_matter_conflicts($1)", [walled]);
      const team = await reviewOf(tx, walled);
      await as(tx, OTHER);
      const rows = (await tx.query("select 1 from public.conflict_evidence where matter_id = $1", [walled])).rows.length;
      return { team, other: await reviewOf(tx, walled), rows };
    });
    expect(got.team.sees_every_party).toBe(true);
    expect(got.other).toEqual({ hits: [], hidden: 0, sees_every_party: false });
    expect(got.rows).toBe(0);
  });
});

describe("what a conflict search keeps", () => {
  it("is read as the reader: the search, its review and what they ask about run as the caller", async () => {
    const { rows } = await db.query<{ fn: string; definer: boolean }>(
      `select n.nspname || '.' || p.proname as fn, p.prosecdef as definer from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where (n.nspname, p.proname) in (('public', 'matter_conflict_review'), ('public', 'check_matter_conflicts'),
                                        ('private', 'searched_names'), ('private', 'sees_every_party'))
       order by 1`,
    );
    expect(rows).toEqual([
      { fn: "private.searched_names", definer: false },
      { fn: "private.sees_every_party", definer: false },
      { fn: "public.check_matter_conflicts", definer: false },
      { fn: "public.matter_conflict_review", definer: false },
    ]);
    expect((await one<{ on: boolean }>("select relrowsecurity as on from pg_class where oid = 'public.conflict_evidence'::regclass")).on).toBe(true);
    // The hits are no longer on the matter.
    expect((await db.query("select 1 from information_schema.columns where table_schema = 'public' and table_name = 'matters' and column_name = 'conflicts_hits'")).rows).toEqual([]);
  });

  it("is written only by the search", async () => {
    const codes = await asUser(db, TEAM, async (tx) => {
      await addWalledParties(tx);
      await tx.query("select public.check_matter_conflicts($1)", [harbor]);
      return [
        (
          await refused(tx, () =>
            tx.query(
              `insert into public.conflict_evidence (workspace_id, matter_id, checked_at, kind, record_id, source)
               values ($1, $2, now(), 'client', $3, '{"as": "earlier"}')`,
              [firm, harbor, quiet],
            ),
          )
        ).code,
        (await refused(tx, () => tx.query("update public.conflict_evidence set role = null where matter_id = $1", [harbor]))).code,
        (await refused(tx, () => tx.query("delete from public.conflict_evidence where matter_id = $1", [harbor]))).code,
        // Nor by recording a search without running one.
        (await refused(tx, () => tx.query("update public.matters set conflicts_hit_count = 0 where id = $1", [harbor]))).code,
      ];
    });
    expect(codes).toEqual(["42501", "42501", "42501", "42501"]);
  });

  it("says nothing of where hidden rows sit: no sequence and no place in the results", async () => {
    const { rows } = await db.query<{ column_name: string; data_type: string }>(
      "select column_name, data_type from information_schema.columns where table_schema = 'public' and table_name = 'conflict_evidence' order by ordinal_position",
    );
    expect(rows.map((r) => r.column_name)).toEqual([
      "id", "workspace_id", "matter_id", "checked_at", "kind", "record_id", "hit_matter_id", "role", "deleted", "removed", "source",
    ]);
    expect(rows.find((r) => r.column_name === "id")!.data_type).toBe("uuid");
    // Each hit once under each name, a hit with no matter included.
    const twice = await asUser(db, OWNER, async (tx) => {
      await tx.query("reset role");
      const row = [firm, harbor, quiet, '{"as": "earlier"}'];
      const insert = () =>
        tx.query("insert into public.conflict_evidence (workspace_id, matter_id, checked_at, kind, record_id, source) values ($1, $2, now(), 'client', $3, $4)", row);
      await insert();
      return (await refused(tx, insert)).code;
    });
    expect(twice).toBe("23505");
  });

  it("is kept with its count: a search recorded without one leaves neither", async () => {
    const got = await asUser(db, TEAM, async (tx) => {
      await addWalledParties(tx);
      await tx.query("select public.check_matter_conflicts($1)", [harbor]);
      const searched = await searchOf(tx);
      // The server, signed in as no one.
      await tx.query("reset role");
      await tx.query("select set_config('request.jwt.claim.sub', '', true)");
      await tx.query("update public.matters set conflicts_checked_at = now() + interval '1 minute' where id = $1", [harbor]);
      const after = await one<{ count: number; rows: number }>(
        "select conflicts_hit_count as count, (select count(*)::int from public.conflict_evidence e where e.matter_id = m.id) as rows from public.matters m where m.id = $1",
        [harbor],
        tx,
      );
      return { searched: searched.count, after };
    });
    expect(got.searched).toBeGreaterThan(0);
    expect(got.after).toEqual({ count: 0, rows: 0 });
  });
});

describe("a client's conflict check", () => {
  it("keeps how many it found in the audit log, which everyone who reads the client reads", async () => {
    type Line = { action: string; detail: { conflict_check: { query: string; count: number | null; reason?: string } } };
    const made = "00000000-0000-4000-8000-0000000003c1";
    const lines = await asUser(db, TEAM, async (tx) => {
      // The team's search finds the walled matter's client, and the walled matter's party.
      await tx.query("select public.create_client(p_id => $1, p_firm => $2, p_kind => 'organization', p_name => 'Northwind Signs')", [made, firm]);
      await tx.query(`select public.update_property('client', $1, 'name', '"Northwind Signs"', '"Loud Northwind"')`, [made]);
      // A rename some other way isn't searched past the walls.
      await tx.query("update public.clients set name = 'Northwind Loud' where id = $1", [made]);
      // The new client has no matters: the whole firm reads it.
      await as(tx, PARA);
      return (
        await tx.query<Line>(
          "select action, summary, detail from public.audit_events where target_id = $1::text and action in ('client.conflicts_checked', 'client.renamed') order by id",
          [made],
        )
      ).rows;
    });
    expect(lines.map((l) => [l.action, l.detail.conflict_check])).toEqual([
      // The team's search: the walled matter's client, and its place on the walled matter; then Loud Corp and Loud Signs too.
      ["client.conflicts_checked", { query: "Northwind Signs", count: 2 }],
      ["client.renamed", { query: "Loud Northwind", count: 3 }],
      ["client.renamed", { query: "Northwind Loud", count: null, reason: "not searched" }],
    ]);
    for (const line of lines) {
      for (const behind of [quiet, walled, walledParty, "Holdings", "Quiet acquisition", "Loud Corp", "Loud Signs"]) expect(JSON.stringify(line)).not.toContain(behind);
    }
  });
});

describe("conflict lines written before searches kept ids", () => {
  it("are read only by whoever wrote them; the log keeps them as they are", async () => {
    const got = await asUser(db, TEAM, async (tx) => {
      // Written as main wrote them, by TEAM: as the server, so the lines can be made by hand.
      await tx.exec("reset role");
      const write = (action: string, type: string, target: string, detail: unknown) =>
        tx.query("select private.audit($1, $2, 'An old line', $3, $4::text, $5::jsonb)", [firm, action, type, target, JSON.stringify(detail)]);
      const named = { kind: "organization", record_id: walledParty, name: "Loud Corp", matter_name: "Quiet acquisition" };
      await write("matter.conflicts_checked", "matter", harbor, { hits: [named], queries: [{ query: "Loud Corp", as: "related_party" }] });
      await write("matter.conflicts_checked", "matter", harbor, { hits: [], queries: [{ query: "Northwind Holdings", as: "adverse_party" }] });
      await write("matter.conflicts_cleared", "matter", harbor, { hits: [named] });
      await write("client.conflicts_checked", "client", loudSigns, { conflict_check: { query: "Loud Signs", hits: [named] } });
      await write("client.renamed", "client", loudSigns, { from: "Loud", to: "Loud Signs", conflict_check: { query: "Loud Signs", hits: [named] } });
      // A line written since: ids and a count.
      await write("matter.conflicts_checked", "matter", harbor, { count: 1, queries: [{ as: "client", client_id: harbor }] });
      await tx.exec("set local role authenticated");
      const old = (who: string) => as(tx, who).then(() => tx.query<{ old: number; since: number }>(
        `select count(*) filter (where summary = 'An old line' and (detail ? 'hits' or detail ? 'conflict_check' or detail #> '{queries,0}' ? 'query'))::int as old,
                count(*) filter (where summary = 'An old line' and detail ? 'count')::int as since
         from public.audit_events where workspace_id = $1`,
        [firm],
      ));
      return { team: (await old(TEAM)).rows[0], para: (await old(PARA)).rows[0], owner: (await old(OWNER)).rows[0] };
    });
    expect(got.team).toEqual({ old: 5, since: 1 });
    expect(got.para).toEqual({ old: 0, since: 1 });
    expect(got.owner).toEqual({ old: 0, since: 1 });
  });
});

describe.skipIf(ON_REAL_POSTGRES)("a search stored before its hits were ids", () => {
  it("moves to what a search keeps, each hit under the name that found it, or an earlier search when that can't be matched", async () => {
    const { db: before, applyRest } = await createTestDbBefore("20261222100000_conflict_walls.sql");
    await createUser(before, OWNER, "owner@old3.example");
    const ws = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Old Three LLP', $1) returning id", [OWNER], before);
    const org = (name: string) => id("insert into public.clients (workspace_id, kind, name, created_by) values ($1, 'organization', $2, $3) returning id", [ws, name, OWNER], before);
    const client = await org("Elm Bakery");
    const matter = await id("insert into public.matters (workspace_id, client_id, name, created_by) values ($1, $2, 'Elm lease', $3) returning id", [ws, client, OWNER], before);
    const party = (role: string, name: string) =>
      id("insert into public.matter_parties (workspace_id, matter_id, role, organization, created_by) values ($1, $2, $3, $4, $5) returning id", [ws, matter, role, name, OWNER], before);
    const tidewaterSupply = await party("adverse_party", "Tidewater Supply");
    const granite = await party("related_party", "Granite Works");
    const [bakeryTwo, tidewater, quarry] = [await org("Elm Bakery Two"), await org("Tidewater Marine"), await org("Granite Quarry")];
    // A matter never searched, and one whose hits were kept with their names' ids already.
    const never = await id("insert into public.matters (workspace_id, client_id, name, created_by) values ($1, $2, 'Never searched', $3) returning id", [ws, client, OWNER], before);
    const asIds = { kind: "client", record_id: tidewater, matter_id: null, role: null, deleted: false, removed: false, sources: [{ as: "adverse_party", party_id: tidewaterSupply }] };
    const half = await id("insert into public.matters (workspace_id, client_id, name, conflicts_hits, created_by) values ($1, $2, 'Half done', $3, $4) returning id", [ws, client, JSON.stringify([asIds]), OWNER], before);
    // The search as it ran then: names on every hit. Then a party is renamed, so its hit can't be matched to it.
    await before.query("select public.check_matter_conflicts($1)", [matter]);
    expect((await one<{ hits: { name: string }[] }>("select conflicts_hits as hits from public.matters where id = $1", [matter], before)).hits.map((h) => h.name)).toEqual([
      "Elm Bakery Two",
      "Tidewater Marine",
      "Granite Quarry",
    ]);
    await before.query("update public.matter_parties set organization = 'Granite Works Inc' where id = $1", [granite]);
    const stamp = async () => (await one<{ at: string }>("select updated_at::text as at from public.matters where id = $1", [matter], before)).at;
    const updatedBefore = await stamp();

    await applyRest();
    const kept = async (m: string) =>
      (await before.query("select record_id, source from public.conflict_evidence where matter_id = $1 order by source ->> 'as', record_id", [m])).rows;
    expect(await kept(matter)).toEqual([
      { record_id: tidewater, source: { as: "adverse_party", party_id: tidewaterSupply } },
      { record_id: bakeryTwo, source: { as: "client", client_id: client } },
      { record_id: quarry, source: { as: "earlier" } },
    ]);
    expect(await kept(half)).toEqual([{ record_id: tidewater, source: { as: "adverse_party", party_id: tidewaterSupply } }]);
    expect(await kept(never)).toEqual([]);
    const counts = await before.query("select name, conflicts_hit_count as count from public.matters where workspace_id = $1 order by name", [ws]);
    expect(counts.rows).toEqual([
      { name: "Elm lease", count: 3 },
      { name: "Half done", count: 1 },
      { name: "Never searched", count: 0 },
    ]);
    // Moving them changed nothing else about the matter.
    expect(await stamp()).toBe(updatedBefore);

    const review = await asUser(before, OWNER, async (tx) => (await one<{ r: Review }>("select public.matter_conflict_review($1) as r", [matter], tx)).r);
    expect(review.hits.map((h) => [h.query, h.as, h.name])).toEqual([
      ["Elm Bakery", "client", "Elm Bakery Two"],
      ["Tidewater Supply", "adverse_party", "Tidewater Marine"],
      [null, "earlier", "Granite Quarry"],
    ]);
    // A hit an earlier search found is shown to whoever can read it: it isn't hidden, and clearing can go on.
    expect(review).toMatchObject({ hidden: 0, sees_every_party: true });
    await before.close();
  }, 120_000);
});


describe("a walled matter, from outside its team", () => {
  it("can't have parties added or changed", async () => {
    for (const user of [ADMIN, OTHER]) {
      const got = await asUser(db, user, async (tx) => ({
        added: (await one<{ a: unknown }>("select public.add_matter_party($1, 'adverse_party', null, null, 'Prying Ltd') as a", [walled], tx)).a,
        changed: (await one<{ a: unknown }>("select public.change_party_role($1, 'adverse_party', 'witness') as a", [walledParty], tx)).a,
      }));
      expect(got).toEqual({ added: { added: false, reason: "missing" }, changed: { changed: false, reason: "missing" } });
    }
    expect(await one<{ n: number }>("select count(*)::int as n from public.matter_parties where matter_id = $1", [walled])).toEqual({ n: 1 });
  });

  it("can't be deleted or restored, and isn't in Recently deleted", async () => {
    const got = await asUser(db, OTHER, async (tx) => {
      const deleting = (await tx.query("update public.matters set deleted_at = now() where id = $1 returning id", [walled])).rows;
      // Its team deletes it.
      await as(tx, TEAM);
      await tx.query("update public.matters set deleted_at = now() where id = $1", [walled]);
      const listed: Record<string, number> = {};
      for (const [who, user] of [
        ["team", TEAM],
        ["other", OTHER],
        ["admin", ADMIN],
        ["para", PARA],
      ] as const) {
        await as(tx, user);
        listed[who] = (await one<{ n: number }>("select count(*)::int as n from public.deleted_records where id = $1", [walled], tx)).n;
      }
      await as(tx, OTHER);
      const restoring = (await tx.query("update public.matters set deleted_at = null where id = $1 returning id", [walled])).rows;
      return { deleting, listed, restoring };
    });
    expect(got.deleting).toEqual([]);
    expect(got.listed).toEqual({ team: 1, other: 0, admin: 0, para: 0 });
    expect(got.restoring).toEqual([]);
  });
});

describe("editing stages with a walled matter in a removed stage", () => {
  const editable = async (tx: TestTx) => {
    const pipeline = await id("select id from public.pipelines where workspace_id = $1 and kind = 'intake'", [firm], tx);
    return {
      pipeline,
      updated_at: (await one<{ at: string }>("select to_jsonb(updated_at) #>> '{}' as at from public.pipelines where id = $1", [pipeline], tx)).at,
      stages: (
        await tx.query<{ id: string; name: string; stalled_after_days: number | null; required: string[] }>(
          "select id, name, stalled_after_days, required from public.pipeline_stages where pipeline_id = $1 order by position",
          [pipeline],
        )
      ).rows,
    };
  };
  /** Saves the intake pipeline as it is, without the named stage, its matters going where `moves` says. */
  const saveWithout = async (tx: TestTx, gone: string, moves: (stage: (name: string) => string) => Record<string, string>) => {
    const opened = await editable(tx);
    const stage = (name: string) => opened.stages.find((s) => s.name === name)!.id;
    return (
      await one<{ answer: Record<string, unknown> }>("select public.save_pipeline($1, $2, $3::jsonb, $4::jsonb) as answer", [
        opened.pipeline,
        opened.updated_at,
        JSON.stringify(opened.stages.filter((s) => s.name !== gone)),
        JSON.stringify(moves(stage)),
      ], tx)
    ).answer;
  };

  it("an admin outside its team saves without being told of it, and it moves", async () => {
    await db.query("update public.matters set intake_stage_id = $2 where id = $1", [walled, await intakeStage("Consultation")]);
    const got = await asUser(db, ADMIN, async (tx) => {
      // The editor shows the stage empty: the save neither asks where its matters go nor counts them.
      const shown = (
        await one<{ n: number }>(
          "select count(*)::int as n from public.matter_index mi join public.pipeline_stages s on s.id = mi.intake_stage_id where s.name = 'Consultation' and mi.workspace_id = $1",
          [firm],
          tx,
        )
      ).n;
      const answer = await saveWithout(tx, "Consultation", () => ({}));
      await as(tx, TEAM);
      return { shown, answer, now: (await stageOf(tx, walled)).name };
    });
    expect(got).toEqual({ shown: 0, answer: { saved: true }, now: "New lead" });
  });

  it("and isn't counted when it can't open", async () => {
    // Engagement holds a matter the admin reads that's ready to open, and the walled one, which isn't (its
    // conflicts aren't cleared).
    await db.query("update public.matters set intake_stage_id = $2 where id = any($1::uuid[])", [[walled, harbor], await intakeStage("Engagement")]);
    const got = await asUser(db, ADMIN, async (tx) => {
      // Everything in Engagement opens. The admin is told nothing of the walled matter: it goes first, unasked.
      const answer = await saveWithout(tx, "Engagement", (stage) => ({ [stage("Engagement")]: stage("Open") }));
      await as(tx, TEAM);
      return { answer, harbor: (await stageOf(tx, harbor)).name, walled: (await stageOf(tx, walled)).name };
    });
    expect(got).toEqual({ answer: { saved: true }, harbor: "Open", walled: "New lead" });
  });
});
