import type { PGlite, Transaction } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { SEED } from "../src";
import { asUser, createTestDb, seedTestFirm } from "./harness";

/**
 * Client names: the trigger that refuses a taken name first takes a transaction-scoped advisory lock on
 * (firm, lower(name)), so two people creating or renaming to the same name run one after the other. The
 * key is hashtextextended(<firm uuid text> || '/' || lower(name), 0): a 64-bit hash of an unambiguous
 * string (a uuid's text is always 36 characters). What a person sees, and the error, are unchanged; the
 * wall (a walled client's name neither blocks nor confirms) is covered in matter-access.test.ts.
 *
 * PGlite has one connection, so the two-connection race itself cannot run here; this proves the lock is
 * taken with the expected key on every path that can set a name.
 */
const { dana, sam } = SEED.people;
const NEW_CLIENT = "c11e0000-0000-4000-8000-00000000a001";
let pg: PGlite;

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
}, 60_000);

async function expectedKey(tx: Transaction, firm: string, name: string): Promise<string> {
  const { rows } = await tx.query<{ key: string }>("select hashtextextended($1::text || '/' || lower($2), 0)::text as key", [firm, name]);
  return rows[0]!.key;
}

async function heldAdvisoryKeys(tx: Transaction): Promise<string[]> {
  const { rows } = await tx.query<{ key: string }>(`
    select ((classid::bigint << 32) | objid::bigint)::text as key
    from pg_locks
    where locktype = 'advisory' and objsubid = 1 and pid = pg_backend_pid() and granted`);
  return rows.map((r) => r.key);
}

describe("client-name lock", () => {
  it("creating a client takes the lock on (firm, lower(name))", async () => {
    await asUser(pg, sam, async (tx) => {
      await tx.query("insert into public.clients (id, workspace_id, name, kind, created_by) values ($1, $2, 'Harbor Point LLC', 'organization', $3)", [
        NEW_CLIENT,
        SEED.firmId,
        sam,
      ]);
      expect(await heldAdvisoryKeys(tx)).toContain(await expectedKey(tx, SEED.firmId, "HARBOR POINT llc"));
    });
  });

  it("renaming a client takes the lock on the new name (members cannot rename; the server can)", async () => {
    const ROLLBACK = new Error("rollback");
    await pg
      .transaction(async (tx) => {
        await tx.query("update public.clients set name = 'Bellhaven Marine (renamed)' where id = $1", [SEED.clients.bellhaven]);
        expect(await heldAdvisoryKeys(tx)).toContain(await expectedKey(tx, SEED.firmId, "bellhaven marine (renamed)"));
        throw ROLLBACK;
      })
      .catch((err) => {
        if (err !== ROLLBACK) throw err;
      });
  });

  it("the same name in another firm takes a different key", async () => {
    await asUser(pg, sam, async (tx) => {
      const other = await expectedKey(tx, "00000000-0000-4000-8000-000000000000", "Harbor Point LLC");
      expect(other).not.toBe(await expectedKey(tx, SEED.firmId, "Harbor Point LLC"));
    });
  });

  it("a taken name still fails with the same code and message", async () => {
    const err = await asUser(pg, dana, (tx) =>
      tx
        .query("insert into public.clients (workspace_id, name, kind, created_by) values ($1, 'BELLHAVEN marine supply inc.', 'organization', $2)", [
          SEED.firmId,
          dana,
        ])
        .then(
          () => null,
          (e: { code?: string; message?: string }) => ({ code: e.code, message: e.message }),
        ),
    );
    expect(err).toEqual({ code: "23505", message: "a client named BELLHAVEN marine supply inc. already exists" });
  });
});
