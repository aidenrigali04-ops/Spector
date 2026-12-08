import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, createUser, type TestPg, type TestTx } from "./harness";

// Slice 3's flows (parties, the matter's own conflict search, deleting a matter, the stage editor) keep the
// applied walls: whoever isn't on a walled matter's team learns nothing of it from them, owners and admins
// included.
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
}, 60_000);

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

  it("keeps the matter's search stale when the one who ran it couldn't see the party", async () => {
    const got = await asUser(db, TEAM, async (tx) => {
      await tx.query("select public.add_matter_party($1, 'adverse_party', null, $2, null)", [harbor, quiet]);
      // An attorney who reads the open matter, but not the walled one, searches it and tries to clear it.
      await as(tx, OTHER);
      const partial = await one<{ a: Record<string, unknown> }>("select public.check_matter_conflicts($1) as a", [harbor], tx);
      const afterPartial = await one<{ stale: boolean; status: string }>(
        "select conflicts_stale as stale, conflicts_status::text as status from public.matters where id = $1",
        [harbor],
        tx,
      );
      const clearing = await refused(tx, () =>
        tx.query(`select public.update_property('matter', $1, 'conflicts_status', '"in_review"', '"cleared"')`, [harbor]),
      );
      // Someone who can see every party runs it: now it covers them.
      await as(tx, TEAM);
      const full = await one<{ a: Record<string, unknown> }>("select public.check_matter_conflicts($1) as a", [harbor], tx);
      const afterFull = await one<{ stale: boolean }>("select conflicts_stale as stale from public.matters where id = $1", [harbor], tx);
      return { partial: partial.a, afterPartial, clearing: clearing.code, full: full.a, afterFull };
    });
    expect(got.partial).toMatchObject({ checked: true, partial: true });
    expect(got.afterPartial).toEqual({ stale: true, status: "in_review" });
    expect(got.clearing).toBe("23514");
    expect(got.full).toMatchObject({ checked: true });
    expect(got.full).not.toHaveProperty("partial");
    expect(got.afterFull).toEqual({ stale: false });
  });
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
    await db.query("update public.matters set intake_stage_id = $2 where id = $1", [walled, await intakeStage("Engagement")]);
    const got = await asUser(db, ADMIN, async (tx) => {
      // Everything in Engagement opens; the walled matter can't (its conflicts aren't cleared), so it goes first.
      const answer = await saveWithout(tx, "Engagement", (stage) => ({ [stage("Engagement")]: stage("Open") }));
      await as(tx, TEAM);
      return { answer, now: (await stageOf(tx, walled)).name };
    });
    expect(got).toEqual({ answer: { saved: true }, now: "New lead" });
  });
});
