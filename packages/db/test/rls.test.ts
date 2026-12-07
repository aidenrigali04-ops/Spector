import { beforeAll, describe, expect, it } from "vitest";
import { asAnon, asUser, createTestDb, createUser, type TestPg } from "./harness";

const ALICE = "00000000-0000-4000-8000-00000000a11c";
const BOB = "00000000-0000-4000-8000-000000000b0b";

let db: TestPg;
let aliceWs: string;
let bobWs: string;
let aliceRun: string;

async function personalWorkspace(userId: string): Promise<string> {
  const r = await db.query<{ id: string }>(
    "select id from public.workspaces where created_by = $1 and kind = 'personal'",
    [userId],
  );
  return r.rows[0]!.id;
}

beforeAll(async () => {
  db = await createTestDb();
  await createUser(db, ALICE, "alice@law.edu");
  await createUser(db, BOB, "bob@firm.com");
  aliceWs = await personalWorkspace(ALICE);
  bobWs = await personalWorkspace(BOB);

  // Seed a verification run in Alice's workspace as the server (superuser, like service_role).
  const run = await db.query<{ id: string }>(
    `insert into public.verification_runs (workspace_id, task, spector_model, created_by)
     values ($1, 'cite_check', 'anton-3', $2) returning id`,
    [aliceWs, ALICE],
  );
  aliceRun = run.rows[0]!.id;
}, 60_000);

describe("new user bootstrap", () => {
  it("creates a profile, a personal workspace, and owner membership", async () => {
    const r = await db.query<{ role: string; kind: string; display_name: string }>(
      `select m.role, w.kind, p.display_name
         from public.workspace_members m
         join public.workspaces w on w.id = m.workspace_id
         join public.profiles p on p.id = m.user_id
        where m.user_id = $1`,
      [ALICE],
    );
    expect(r.rows).toEqual([{ role: "owner", kind: "personal", display_name: "alice" }]);
  });
});

describe("tenant isolation", () => {
  it("a user sees only their own workspace", async () => {
    const seen = await asUser(db, BOB, (tx) => tx.query<{ id: string }>("select id from public.workspaces"));
    expect(seen.rows.map((r) => r.id)).toEqual([bobWs]);
  });

  it("a user cannot read another user's verification runs or events", async () => {
    await db.query(
      `insert into public.run_events (run_id, workspace_id, seq, type, payload)
       values ($1, $2, 0, 'run_started', '{}')`,
      [aliceRun, aliceWs],
    );
    const bobView = await asUser(db, BOB, async (tx) => ({
      runs: (await tx.query("select id from public.verification_runs")).rows.length,
      events: (await tx.query("select id from public.run_events")).rows.length,
    }));
    expect(bobView).toEqual({ runs: 0, events: 0 });

    const aliceView = await asUser(db, ALICE, async (tx) => ({
      runs: (await tx.query("select id from public.verification_runs")).rows.length,
      events: (await tx.query("select id from public.run_events")).rows.length,
    }));
    expect(aliceView).toEqual({ runs: 1, events: 1 });
  });

  it("a user cannot write into another user's workspace", async () => {
    await expect(
      asUser(db, BOB, (tx) =>
        tx.query("insert into public.spaces (workspace_id, kind, name, created_by) values ($1, 'course', 'Torts', $2)", [
          aliceWs,
          BOB,
        ]),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("a forged workspace_id on a child row is overwritten by the parent's", async () => {
    // Bob owns a conversation; he tries to file a message under Alice's workspace id.
    const ws = await asUser(db, BOB, async (tx) => {
      const c = await tx.query<{ id: string }>(
        "insert into public.conversations (workspace_id, created_by) values ($1, $2) returning id",
        [bobWs, BOB],
      );
      const m = await tx.query<{ workspace_id: string }>(
        `insert into public.messages (conversation_id, workspace_id, role, content, created_by)
         values ($1, $2, 'user', '{"text":"hi"}', $3) returning workspace_id`,
        [c.rows[0]!.id, aliceWs, BOB],
      );
      return m.rows[0]!.workspace_id;
    });
    expect(ws).toBe(bobWs);
  });

  it("a user cannot stamp a row as created by someone else", async () => {
    await expect(
      asUser(db, BOB, (tx) =>
        tx.query("insert into public.spaces (workspace_id, kind, name, created_by) values ($1, 'course', 'Torts', $2)", [
          bobWs,
          ALICE,
        ]),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("a conversation cannot point at a space in another workspace", async () => {
    const aliceSpace = await db.query<{ id: string }>(
      "insert into public.spaces (workspace_id, kind, name, created_by) values ($1, 'matter', 'Smith v. Jones', $2) returning id",
      [aliceWs, ALICE],
    );
    await expect(
      asUser(db, BOB, (tx) =>
        tx.query("insert into public.conversations (workspace_id, space_id, created_by) values ($1, $2, $3)", [
          bobWs,
          aliceSpace.rows[0]!.id,
          BOB,
        ]),
      ),
    ).rejects.toThrow(/not in workspace/);
  });
});

describe("membership and ownership", () => {
  it("a user cannot add themselves to someone else's workspace", async () => {
    await expect(
      asUser(db, BOB, (tx) =>
        tx.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'member')", [
          aliceWs,
          BOB,
        ]),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("the owner cannot be removed through the API", async () => {
    const deleted = await asUser(db, ALICE, (tx) =>
      tx.query("delete from public.workspace_members where workspace_id = $1 and user_id = $2 returning user_id", [
        aliceWs,
        ALICE,
      ]),
    );
    expect(deleted.rows).toHaveLength(0);
  });

  it("users cannot create a second personal workspace", async () => {
    await expect(
      asUser(db, BOB, (tx) =>
        tx.query("insert into public.workspaces (kind, name, created_by) values ('personal', 'Another', $1)", [BOB]),
      ),
    ).rejects.toThrow();
  });

  it("users can create org workspaces and become their owner", async () => {
    const role = await asUser(db, BOB, async (tx) => {
      const w = await tx.query<{ id: string }>(
        "insert into public.workspaces (kind, name, created_by) values ('org', 'Bob Law PLLC', $1) returning id",
        [BOB],
      );
      const m = await tx.query<{ role: string }>(
        "select role from public.workspace_members where workspace_id = $1 and user_id = $2",
        [w.rows[0]!.id, BOB],
      );
      return m.rows[0]?.role;
    });
    expect(role).toBe("owner");
  });
});

describe("append-only audit trail", () => {
  it("run events cannot be edited, even by the server", async () => {
    await expect(db.query("update public.run_events set type = 'tampered'")).rejects.toThrow(/append-only/);
  });

  it("run events cannot be deleted by a user", async () => {
    const deleted = await asUser(db, ALICE, (tx) => tx.query("delete from public.run_events returning id"));
    expect(deleted.rows).toHaveLength(0);
  });
});

describe("shared legal sources and anonymous access", () => {
  it("signed-in users can read sources but not write them", async () => {
    await db.query(
      `insert into public.sources (kind, provider, external_id, citation, case_name)
       values ('opinion', 'courtlistener', '123', '248 N.Y. 339', 'Palsgraf v. Long Island R.R. Co.')`,
    );
    const read = await asUser(db, BOB, (tx) => tx.query("select case_name from public.sources"));
    expect(read.rows).toHaveLength(1);
    await expect(
      asUser(db, BOB, (tx) =>
        tx.query("insert into public.sources (kind, provider, external_id) values ('opinion', 'fake', 'x')"),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("anonymous visitors can read nothing", async () => {
    await expect(asAnon(db, (tx) => tx.query("select * from public.sources"))).rejects.toThrow(/permission denied/);
    await expect(asAnon(db, (tx) => tx.query("select * from public.workspaces"))).rejects.toThrow(/permission denied/);
  });

  it("only Spector model names can be stored, never provider names", async () => {
    await expect(
      db.query(
        "insert into public.verification_runs (workspace_id, task, spector_model, created_by) values ($1, 'answer', 'claude-opus-5-5', $2)",
        [aliceWs, ALICE],
      ),
    ).rejects.toThrow(/spector_model/);
  });
});

describe("function grants (Supabase Postgres 17)", () => {
  // On the Postgres 17 image a signed-in member calling a function they may not execute crashed the server
  // (20261207500000_refuse_inside_record_work). So no function in a schema members can use is closed by a
  // missing EXECUTE grant: each is granted, and refuses inside. Trigger functions aren't EXECUTE-checked.
  it("members may execute every non-trigger function in public and private", async () => {
    const { rows } = await db.query<{ fn: string }>(`
      select n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as fn
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('public', 'private') and p.prokind = 'f'
        and p.prorettype <> 'trigger'::regtype
        and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
        and not has_function_privilege('authenticated', p.oid, 'execute')
      order by 1`);
    expect(rows).toEqual([]);
  });
});

describe("indexes", () => {
  it("every foreign key has a covering index", async () => {
    // Mirrors Supabase's unindexed_foreign_keys advisor: a foreign key is covered when some index
    // on the same table starts with the key's columns.
    const { rows } = await db.query<{ table: string; fkey: string }>(`
      select c.conrelid::regclass::text as table, c.conname as fkey
      from pg_constraint c
      join pg_namespace n on n.oid = c.connamespace
      where c.contype = 'f' and n.nspname = 'public'
        and not exists (
          select 1 from pg_index i
          where i.indrelid = c.conrelid
            and (i.indkey::int2[])[0:cardinality(c.conkey) - 1] = c.conkey
        )`);
    expect(rows).toEqual([]);
  });
});
