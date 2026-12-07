import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { SEED } from "../src";
import { asUser, createTestDb, createUser, seedTestFirm } from "./harness";

// Matter and client rows follow their own rule (F3, walls.test.ts); this is about the rest.
const SESSION_ROWS = "select actor_id from public.audit_events where action in ('signed_in', 'signed_out')";
const OUTSIDER = "00000000-0000-4000-8000-0000000000aa";
const { dana, sam, priya } = SEED.people;

let db: PGlite;

beforeAll(async () => {
  db = await createTestDb();
  await seedTestFirm(db);
  await createUser(db, OUTSIDER, "outsider@example.com");
}, 60_000);

describe("firm people", () => {
  it("a member reads a colleague's profile", async () => {
    const r = await asUser(db, sam, (tx) =>
      tx.query<{ display_name: string }>("select display_name from public.profiles where id = $1", [priya]),
    );
    expect(r.rows).toEqual([{ display_name: "Priya Natarajan" }]);
  });

  it("someone outside the firm reads no firm profile", async () => {
    const r = await asUser(db, OUTSIDER, (tx) =>
      tx.query("select id from public.profiles where id = any($1::uuid[])", [[dana, sam, priya]]),
    );
    expect(r.rows).toEqual([]);
  });

  it("member_role includes the firm roles", async () => {
    const r = await db.query<{ role: string }>("select unnest(enum_range(null::public.member_role))::text as role");
    expect(r.rows.map((x) => x.role)).toEqual(expect.arrayContaining(["attorney", "paralegal", "staff"]));
    const s = await db.query<{ s: string }>("select unnest(enum_range(null::public.run_status))::text as s");
    expect(s.rows.map((x) => x.s)).toContain("stopped");
  });
});

describe("audit_events", () => {
  it("is append-only, even for the server", async () => {
    await db.query("insert into public.audit_events (workspace_id, actor_id, action) values ($1, $2, 'signed_in')", [
      SEED.firmId,
      dana,
    ]);
    await expect(db.query("update public.audit_events set action = 'signed_out'")).rejects.toThrow(/append-only/);
    await expect(db.query("delete from public.audit_events")).rejects.toThrow(/append-only/);
  });

  it("a member records her own sign-in", async () => {
    const r = await asUser(db, priya, (tx) =>
      tx.query<{ action: string }>(
        "insert into public.audit_events (workspace_id, actor_id, action) values ($1, $2, 'signed_in') returning action",
        [SEED.firmId, priya],
      ),
    );
    expect(r.rows).toEqual([{ action: "signed_in" }]);
  });

  it("a member cannot write any other action, or as someone else", async () => {
    await expect(
      asUser(db, priya, (tx) =>
        tx.query("insert into public.audit_events (workspace_id, actor_id, action) values ($1, $2, 'client_created')", [
          SEED.firmId,
          priya,
        ]),
      ),
    ).rejects.toThrow(/row-level security/);
    await expect(
      asUser(db, priya, (tx) =>
        tx.query("insert into public.audit_events (workspace_id, actor_id, action) values ($1, $2, 'signed_in')", [
          SEED.firmId,
          sam,
        ]),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("someone outside the firm cannot write to its log", async () => {
    await expect(
      asUser(db, OUTSIDER, (tx) =>
        tx.query("insert into public.audit_events (workspace_id, actor_id, action) values ($1, $2, 'signed_in')", [
          SEED.firmId,
          OUTSIDER,
        ]),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("members read their own sign-ins; the owner reads the firm's", async () => {
    await db.query("insert into public.audit_events (workspace_id, actor_id, action) values ($1, $2, 'signed_out')", [
      SEED.firmId,
      sam,
    ]);
    const priyaSees = await asUser(db, priya, (tx) => tx.query<{ actor_id: string }>(SESSION_ROWS));
    expect(priyaSees.rows.every((r) => r.actor_id === priya)).toBe(true);
    const danaSees = await asUser(db, dana, (tx) =>
      tx.query<{ actor_id: string }>(`${SESSION_ROWS} group by actor_id`),
    );
    expect(danaSees.rows.map((r) => r.actor_id).sort()).toEqual([dana, sam].sort());
    const outsider = await asUser(db, OUTSIDER, (tx) => tx.query("select id from public.audit_events"));
    expect(outsider.rows).toEqual([]);
  });
});
