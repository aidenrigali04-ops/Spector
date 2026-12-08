import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, createTestDbBefore, createUser, ON_REAL_POSTGRES, type TestPg, type TestTx } from "./harness";

// Slice 3's flows (parties, the matter's own conflict search, deleting a matter, the stage editor) keep the
// applied walls: whoever isn't on a walled matter's team learns nothing of it from them, owners and admins
// included. A conflict search's stored results and audit lines hold ids; each reader gets names only for
// what they can read (public.matter_conflict_review).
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

async function refused(tx: TestTx, write: () => Promise<unknown>): Promise<{ code?: string; message: string }> {
  await tx.query("savepoint refused");
  try {
    await write();
  } catch (err) {
    await tx.query("rollback to savepoint refused");
    return err as { code?: string; message: string };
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
  hits: { kind: string; record_id: string; name: string; matter_name: string | null; query: string; as: string }[];
  hidden: number;
  sees_every_party: boolean;
};
const reviewOf = async (tx: TestTx) => (await one<{ r: Review }>("select public.matter_conflict_review($1) as r", [harbor], tx)).r;
const searchOf = (tx: TestTx) =>
  one<{ stale: boolean; status: string; checked_at: string | null; hits: string }>(
    "select conflicts_stale as stale, conflicts_status::text as status, to_jsonb(conflicts_checked_at) #>> '{}' as checked_at, conflicts_hits::text as hits from public.matters where id = $1",
    [harbor],
    tx,
  );
const clearHarbor = (tx: TestTx) =>
  one<{ a: unknown }>(`select public.update_property('matter', $1, 'conflicts_status', '"in_review"', '"cleared"') as a`, [harbor], tx);
/** On the open matter: the walled matter's client as adverse party, and an organization that's also on the walled matter. */
const addWalledParties = async (tx: TestTx) => {
  await tx.query("select public.add_matter_party($1, 'adverse_party', null, $2, null)", [harbor, quiet]);
  await tx.query("select public.add_matter_party($1, 'related_party', null, null, 'Loud Corp')", [harbor]);
};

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

  it("keeps the party's name, and what was found through it or behind the wall, from everyone outside the wall", async () => {
    const got = await asUser(db, TEAM, async (tx) => {
      await addWalledParties(tx);
      await tx.query("select public.check_matter_conflicts($1)", [harbor]);
      const seen: Record<string, { lines: string; stored: string; review: Review }> = {};
      for (const [who, user] of [
        ["team", TEAM],
        ["owner", OWNER],
        ["other", OTHER],
        ["admin", ADMIN],
        ["para", PARA],
      ] as const) {
        await as(tx, user);
        seen[who] = {
          lines: (
            await tx.query<{ line: string }>("select summary || ' ' || detail::text as line from public.audit_events where matter_id = $1", [harbor])
          ).rows
            .map((r) => r.line)
            .join("\n"),
          stored: (await searchOf(tx)).hits,
          review: await reviewOf(tx),
        };
      }
      return seen;
    });
    // What's stored on the matter and in its audit log is read by all of its readers: ids, never a name.
    for (const { lines, stored } of Object.values(got)) {
      expect(lines).toContain("Checked conflicts for Harbor lease");
      for (const text of [lines, stored]) {
        for (const name of ["Northwind", "Loud", "Quiet acquisition"]) expect(text).not.toContain(name);
      }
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

  it("is cleared only by someone who can see every party and everything the search found", async () => {
    const got = await asUser(db, TEAM, async (tx) => {
      await addWalledParties(tx);
      await tx.query("select public.check_matter_conflicts($1)", [harbor]);
      await as(tx, OTHER);
      const blind = (await refused(tx, () => clearHarbor(tx))).code;
      // Who may decide is asked first (guard_matter_conflicts): a paralegal is told that, not about the wall.
      await as(tx, PARA);
      const paralegal = (await refused(tx, () => clearHarbor(tx))).code;
      await as(tx, OTHER);
      // The walled client comes off the matter. OTHER sees every party now, but not the hit behind the wall.
      await as(tx, TEAM);
      await tx.query("update public.matter_parties set removed_at = now() where matter_id = $1 and client_id = $2", [harbor, quiet]);
      await tx.query("select public.check_matter_conflicts($1)", [harbor]);
      await as(tx, OTHER);
      const { hidden, sees_every_party } = await reviewOf(tx);
      const partly = (await refused(tx, () => clearHarbor(tx))).code;
      // Calling it a conflict needs no clearance: anyone who can make the call can raise the alarm.
      const conflict = (await one<{ a: unknown }>(`select public.update_property('matter', $1, 'conflicts_status', '"in_review"', '"conflict"') as a`, [harbor], tx)).a;
      await as(tx, TEAM);
      const cleared = (await one<{ a: unknown }>(`select public.update_property('matter', $1, 'conflicts_status', '"conflict"', '"cleared"') as a`, [harbor], tx)).a;
      return { blind, paralegal, review: { hidden, sees_every_party }, partly, conflict, cleared };
    });
    expect(got).toEqual({
      blind: "23514",
      paralegal: "42501",
      review: { hidden: 1, sees_every_party: true },
      partly: "23514",
      conflict: { saved: true, value: "conflict" },
      cleared: { saved: true, value: "cleared" },
    });
  });
});

describe("a client's conflict check", () => {
  it("keeps what it found as ids in the audit log, which everyone who reads the client reads", async () => {
    type Line = { action: string; summary: string; detail: { conflict_check: { query: string; hits: Record<string, unknown>[] } } };
    const made = "00000000-0000-4000-8000-0000000003c1";
    const lines = await asUser(db, TEAM, async (tx) => {
      // The team's search finds the walled matter's client, and the walled matter's party.
      await tx.query("select public.create_client(p_id => $1, p_firm => $2, p_kind => 'organization', p_name => 'Northwind Signs')", [made, firm]);
      await tx.query(`select public.update_property('client', $1, 'name', '"Northwind Signs"', '"Loud Northwind"')`, [made]);
      // The new client has no matters: the whole firm reads it.
      await as(tx, PARA);
      return (
        await tx.query<Line>(
          "select action, summary, detail from public.audit_events where target_id = $1::text and action in ('client.conflicts_checked', 'client.renamed') order by id",
          [made],
        )
      ).rows;
    });
    expect(lines.map((l) => [l.action, l.detail.conflict_check.query])).toEqual([
      ["client.conflicts_checked", "Northwind Signs"],
      ["client.renamed", "Loud Northwind"],
    ]);
    for (const line of lines) {
      for (const hit of line.detail.conflict_check.hits) {
        expect(Object.keys(hit).sort()).toEqual(["deleted", "kind", "matter_id", "record_id", "removed", "role"]);
      }
      expect(JSON.stringify(line)).not.toMatch(/Holdings|Quiet acquisition|Loud Corp|Loud Signs/);
    }
    expect(lines[0]!.detail.conflict_check.hits).toContainEqual(expect.objectContaining({ kind: "client", record_id: quiet, matter_id: null }));
    expect(lines[1]!.detail.conflict_check.hits).toContainEqual(
      expect.objectContaining({ kind: "organization", record_id: walledParty, matter_id: walled, role: "adverse_party" }),
    );
  });
});

describe.skipIf(ON_REAL_POSTGRES)("a search stored before its hits were ids", () => {
  it("is rewritten as ids, each hit with the name that found it", async () => {
    const { db: before, applyRest } = await createTestDbBefore("20261222100000_conflict_walls.sql");
    await createUser(before, OWNER, "owner@old3.example");
    const ws = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Old Three LLP', $1) returning id", [OWNER], before);
    const client = await id("insert into public.clients (workspace_id, kind, name, created_by) values ($1, 'organization', 'Elm Bakery', $2) returning id", [ws, OWNER], before);
    const matter = await id("insert into public.matters (workspace_id, client_id, name, created_by) values ($1, $2, 'Elm lease', $3) returning id", [ws, client, OWNER], before);
    const party = await id(
      "insert into public.matter_parties (workspace_id, matter_id, role, organization, created_by) values ($1, $2, 'adverse_party', 'Tidewater Supply', $3) returning id",
      [ws, matter, OWNER],
      before,
    );
    const [bakeryTwo, tidewater] = [
      await id("insert into public.clients (workspace_id, kind, name, created_by) values ($1, 'organization', 'Elm Bakery Two', $2) returning id", [ws, OWNER], before),
      await id("insert into public.clients (workspace_id, kind, name, created_by) values ($1, 'organization', 'Tidewater Marine', $2) returning id", [ws, OWNER], before),
    ];
    // One hit with names beside one already as ids (found through a party): only the first is rewritten. And a
    // matter never searched stays as it is.
    const asIds = { kind: "client", record_id: tidewater, matter_id: null, role: null, deleted: false, removed: false, sources: [{ as: "adverse_party", party_id: party }] };
    const named = { kind: "client", record_id: bakeryTwo, name: "Elm Bakery Two", matter_id: null, role: null, status: "lead", deleted: false, removed: false, query: "Elm Bakery", as: "client" };
    const [mixed, never] = [
      await id("insert into public.matters (workspace_id, client_id, name, conflicts_hits, created_by) values ($1, $2, 'Half done', $3, $4) returning id", [ws, client, JSON.stringify([named, asIds]), OWNER], before),
      await id("insert into public.matters (workspace_id, client_id, name, created_by) values ($1, $2, 'Never searched', $3) returning id", [ws, client, OWNER], before),
    ];
    // The search as it ran then: names on every hit.
    await before.query("select public.check_matter_conflicts($1)", [matter]);
    const stored = async () => (await one<{ hits: Record<string, unknown>[] }>("select conflicts_hits as hits from public.matters where id = $1", [matter], before)).hits;
    expect((await stored()).map((h) => h.name)).toEqual(["Elm Bakery Two", "Tidewater Marine"]);

    await applyRest();
    const hit = (record_id: string, source: Record<string, string>) => ({ kind: "client", record_id, matter_id: null, role: null, deleted: false, removed: false, sources: [source] });
    expect(await stored()).toEqual([hit(bakeryTwo, { as: "client", client_id: client }), hit(tidewater, { as: "adverse_party", party_id: party })]);
    const review = await asUser(before, OWNER, async (tx) => (await one<{ r: Review }>("select public.matter_conflict_review($1) as r", [matter], tx)).r);
    expect(review.hits.map((h) => [h.query, h.as, h.name])).toEqual([
      ["Elm Bakery", "client", "Elm Bakery Two"],
      ["Tidewater Supply", "adverse_party", "Tidewater Marine"],
    ]);
    expect(review).toMatchObject({ hidden: 0, sees_every_party: true });
    const hitsOf = async (m: string) => (await one<{ hits: unknown }>("select conflicts_hits as hits from public.matters where id = $1", [m], before)).hits;
    expect(await hitsOf(mixed)).toEqual([hit(bakeryTwo, { as: "client", client_id: client }), asIds]);
    expect(await hitsOf(never)).toEqual([]);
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
