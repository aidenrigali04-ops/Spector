import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { openHostedDb, SEED, type SpectorDb } from "../src";
import { asUser, createTestDb, ON_REAL_POSTGRES, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * A deleted client keeps its name so that restoring it can't make two, but one that an import's Undo deleted gives it
 * back: the same file can come in again. So a restore asks whether the name is still free, as a new client does.
 */
const { dana, sam } = SEED.people;
const firm = SEED.firmId;

let pg: TestPg;
let db: SpectorDb;
let n = 0;
const fresh = () => `Dunlin ${++n}`;
const one = async <T>(sql: string, params: unknown[] = []) => (await pg.query<{ v: T }>(sql, params)).rows[0]?.v as T;
// Each is a transaction of its own, as in the app, so each has its own time.
const as = async <T>(who: string, sql: string, params: unknown[] = []) => db.asMember(who, async (q) => (await q.query<{ v: T }>(sql, params)).rows[0]?.v as T);
const said = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string; message?: string }) => `${e.code} ${e.message}`);

interface Answer {
  run: string;
  rows: { outcome: string; reason: string | null; record_id: string }[];
}
const bringIn = (who: string, names: string[], dry = false) =>
  as<Answer>(who, "select public.import_records('client', $1, 'clients.csv', 'skip', '{\"Name\": \"name\"}', $2::jsonb, $3, '[\"Name\"]') as v", [
    firm,
    JSON.stringify(names.map((name, i) => ({ n: i + 2, values: { name } }))),
    dry,
  ]);
const undo = (who: string, run: string) => as(who, "select public.undo_import($1) as v", [run]);
/** A client an import made and Undo deleted. */
const undone = async (name: string, who: string = sam) => {
  const { run, rows } = await bringIn(who, [name]);
  await undo(who, run);
  return rows[0]!.record_id;
};
const add = async (who: string, name: string) => {
  const id = randomUUID();
  await as(who, "insert into public.clients (id, workspace_id, kind, name, status, created_by) values ($1, $2, 'organization', $3, 'client', $4)", [id, firm, name, who]);
  return id;
};
const remove = (who: string, id: string) => as(who, "update public.clients set deleted_at = now() where id = $1 returning id as v", [id]);
const restore = (who: string, id: string) => as(who, "update public.clients set deleted_at = null where id = $1 and deleted_at is not null returning id as v", [id]);
const isLive = (id: string) => one<boolean>("select deleted_at is null as v from public.clients where id = $1", [id]);

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
}, 180_000);

describe("a name after Undo", () => {
  it("comes in again, for whoever brings it, and the check says so first", async () => {
    const [a, b] = [fresh(), fresh()];
    const first = await bringIn(sam, [a, b]);
    await undo(sam, first.run);
    expect((await bringIn(sam, [a, b], true)).rows.map((r) => r.outcome)).toEqual(["created", "created"]);
    // Sam's import isn't Dana's to read about, and the name is as free for her.
    const again = await bringIn(dana, [a, b.toUpperCase()]);
    expect(again.rows.map((r) => r.outcome)).toEqual(["created", "created"]);
    expect(again.rows[0]!.record_id).not.toBe(first.rows[0]!.record_id);
    expect(await one<number>("select count(*)::int as v from public.clients where name = $1 and deleted_at is null", [a])).toBe(1);
  });

  it("is free for a client added by hand, and for one that's renamed", async () => {
    const [a, b] = [fresh(), fresh()];
    await undone(a);
    await undone(b);
    expect(await said(add(dana, a))).toBe("ok");
    const other = await add(dana, fresh());
    expect(await said(pg.query("update public.clients set name = $2 where id = $1", [other, b]))).toBe("ok");
  });

  it("is still held by a client deleted by hand, also when an import made it", async () => {
    const [a, b] = [fresh(), fresh()];
    await remove(sam, await add(sam, a));
    await remove(sam, (await bringIn(sam, [b])).rows[0]!.record_id);
    for (const name of [a, b]) expect(await said(add(sam, name))).toBe(`23505 a client named ${name} already exists`);
  });

  it("is held again once that client is restored, and when it's then deleted by hand", async () => {
    const name = fresh();
    const id = await undone(name);
    await restore(sam, id);
    expect(await said(add(sam, name))).toMatch(/^23505/);
    await remove(sam, id);
    expect(await said(add(sam, name))).toMatch(/^23505/);
  });
});

describe("a restore", () => {
  it("is refused while a live client has the name, and goes through once that one is renamed", async () => {
    const name = fresh();
    const old = await undone(name);
    const now = await add(sam, name.toUpperCase());
    expect(await said(restore(sam, old))).toBe("P0001 name_taken");
    expect(await isLive(old)).toBe(false);
    await pg.query("update public.clients set name = $2 where id = $1", [now, fresh()]);
    expect(await said(restore(sam, old))).toBe("ok");
    expect(await isLive(old)).toBe(true);
  });

  it("brings back either of two with one name, and never both", async () => {
    const name = fresh();
    const [a, b] = [await undone(name), await undone(name)];
    expect(await said(restore(sam, a))).toBe("ok");
    expect(await said(restore(sam, b))).toBe("P0001 name_taken");
  });

  it("isn't stopped by another deleted one, whose own restore then is", async () => {
    const name = fresh();
    const old = await undone(name);
    const byHand = await add(sam, name);
    await remove(sam, byHand);
    expect(await said(restore(sam, old))).toBe("ok");
    expect(await said(restore(sam, byHand))).toBe("P0001 name_taken");
  });

  it("of many brings back what it can, and says which it couldn't", async () => {
    const [name, other] = [fresh(), fresh()];
    const ids = [await undone(name), await undone(name), await undone(other)];
    const back = await as<{ restored: string[]; refused: { id: string; reason: string }[] }>(sam, "select public.bulk_restore('client', $1::uuid[]) as v", [ids]);
    expect(back.restored).toHaveLength(2);
    expect(back.restored).toContain(ids[2]);
    expect(back.refused).toEqual([{ id: ids.slice(0, 2).find((id) => !back.restored.includes(id)), reason: "name_taken" }]);
  });

  it("is of the same name whichever way its letters are typed", async () => {
    // The sign for an ångström and the letter are one letter in lower case, and fold apart (20261228001572).
    const [sign, letter] = [`\u212bker ${++n}`, `\u00c5ker ${n}`];
    const old = await undone(sign);
    expect(await said(add(sam, letter))).toBe("ok");
    expect(await said(restore(sam, old))).toBe("P0001 name_taken");
  });

  it("says nothing of a client behind a wall, whose own reader is told", async () => {
    const name = fresh();
    const old = await undone(name);
    const sealed = await add(dana, name);
    await pg.query("insert into public.matters (workspace_id, client_id, name, access, lead_id, created_by) values ($1, $2, 'Sealed', 'walled', $3, $3)", [firm, sealed, dana]);
    expect(await said(restore(dana, old))).toBe("P0001 name_taken");
    expect(await said(restore(sam, old))).toBe("ok");
  });

  it("that's too late says so, not that the name is taken", async () => {
    const name = fresh();
    const old = await undone(name);
    await add(sam, name);
    await pg.query("update public.import_runs set undone_at = now() - interval '91 days' where id = (select run_id from public.import_rows where record_id = $1)", [old]);
    await pg.query("update public.clients set deleted_at = now() - interval '91 days' where id = $1", [old]);
    expect(await said(restore(sam, old))).toBe("P0001 restore_expired");
  });

  it("takes the lock that adding a client of that name takes", async () => {
    const name = fresh();
    const old = await undone(name);
    await asUser(pg, sam, async (tx) => {
      await tx.query("update public.clients set deleted_at = null where id = $1", [old]);
      const { rows } = await tx.query<{ held: boolean }>(
        `select exists (select 1 from pg_locks where locktype = 'advisory' and objsubid = 1 and pid = pg_backend_pid() and granted
           and ((classid::bigint << 32) | objid::bigint) = hashtextextended($1::text || '/' || lower($2), 0)) as held`,
        [firm, name],
      );
      expect(rows[0]!.held).toBe(true);
    });
  });

  // Two connections: the local database, and the one every other test here shares, have one.
  it.runIf(ON_REAL_POSTGRES).each(["restored", "added"])("at the same moment as a new client of that name: the one %s first has it", async (first) => {
    const name = fresh();
    const old = await undone(name);
    const second = openHostedDb(process.env.SPECTOR_TEST_DATABASE_URL!, { max: 1 });
    const sql = {
      restored: ["update public.clients set deleted_at = null where id = $1", [old]],
      added: ["insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', $2, 'client', $3)", [firm, name, sam]],
    } as const;
    const [begins, waits] = first === "restored" ? [sql.restored, sql.added] : [sql.added, sql.restored];
    let done = () => {};
    const underway = new Promise<void>((go) => (done = go));
    const ahead = db.asMember(sam, async (q) => {
      await q.query(begins[0], [...begins[1]]);
      done();
      await new Promise((go) => setTimeout(go, 500));
    });
    await underway;
    const behind = said(second.asMember(sam, (q) => q.query(waits[0], [...waits[1]])));
    await ahead;
    expect(await behind).toBe(first === "restored" ? `23505 a client named ${name} already exists` : "P0001 name_taken");
    await second.close();
    expect(await one<number>("select count(*)::int as v from public.clients where name = $1 and deleted_at is null", [name])).toBe(1);
  });
});
