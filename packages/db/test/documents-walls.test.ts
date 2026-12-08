import { beforeAll, describe, expect, it } from "vitest";
import { SEED } from "../src";
import { asUser, createTestDb, seedTestFirm, type TestPg, type TestTx } from "./harness";

/**
 * Documents behind matter walls, on the seeded firm (Marrow & Lisle): the Ridgeway acquisition is walled
 * and Priya is walled off it, so a document filed there is hers to neither see nor touch, and a walled id
 * fails exactly like a missing one. Dana, on its team, does all of it.
 */
const { dana, priya } = SEED.people;
const firm = SEED.firmId;
const ridgeway = SEED.clients.ridgeway;
const bellhaven = SEED.clients.bellhaven;
const walled = SEED.matters.ridgewayAcquisition;
const dispute = SEED.matters.contractDispute;
const MISSING = "0badc0de-0000-4000-8000-000000000000";
const EMPTY_DOC = JSON.stringify({ type: "doc", content: [{ type: "paragraph" }] });

let pg: TestPg;
let secret: string; // a document on the walled matter
let open: string; // a document on Bellhaven's open matter

async function one<T>(sql: string, params: unknown[], on: TestTx = pg): Promise<T> {
  return (await on.query<T>(sql, params)).rows[0]!;
}

/** The SQLSTATE a statement fails with, or "ok". */
const outcome = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: { code?: string }) => e.code ?? "no code",
  );

/** Runs `sql` as `who`, in a transaction of its own (rolled back), and says how it went. */
const as = (who: string, sql: string, params: unknown[]) =>
  outcome(asUser(pg, who, (tx) => tx.query(sql, params)));

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  const insert =
    "insert into public.documents (workspace_id, client_id, matter_id, title, owner_id, created_by) values ($1, $2, $3, $4, $5, $5) returning id";
  secret = (
    await one<{ id: string }>(insert, [firm, ridgeway, walled, "Ridgeway SPA markup", dana])
  ).id;
  open = (await one<{ id: string }>(insert, [firm, bellhaven, dispute, "Bellhaven demand", dana]))
    .id;
  // Priya opened and starred the walled document before; her row stays hers, and unseen.
  await pg.query(
    "insert into public.document_user_state (document_id, workspace_id, user_id, starred, last_opened_at) values ($1, $2, $3, true, now())",
    [secret, firm, priya],
  );
  // On the record, as the server: removed and restored.
  await pg.query("update public.documents set deleted_at = now(), deleted_by = $2 where id = $1", [
    secret,
    dana,
  ]);
  await pg.query("update public.documents set deleted_at = null where id = $1", [secret]);
}, 120_000);

describe("documents behind a matter wall", () => {
  it("Priya can't list or read the walled document, its per-person row or its audit lines", async () => {
    await asUser(pg, priya, async (tx) => {
      expect((await tx.query("select id from public.document_index")).rows).toEqual([{ id: open }]);
      expect(
        (await tx.query("select 1 from public.documents where id = $1", [secret])).rows,
      ).toHaveLength(0);
      expect(
        (
          await tx.query("select 1 from public.document_user_state where document_id = $1", [
            secret,
          ])
        ).rows,
      ).toHaveLength(0);
      expect(
        (await tx.query("select 1 from public.audit_events where target_id = $1", [secret])).rows,
      ).toHaveLength(0);
    });
  });

  it("Priya can't save, rename, move, star, open, set up, copy, remove or restore it: each fails as for a missing one", async () => {
    const calls: [string, string, (doc: string) => unknown[]][] = [
      ["save", "select public.document_save($1, 0, $2, 'x')", (d) => [d, EMPTY_DOC]],
      ["rename", "select public.document_rename($1, 'Mine now')", (d) => [d]],
      ["move", "select public.document_move($1, $2, $3)", (d) => [d, bellhaven, dispute]],
      ["star", "select public.document_star($1, true)", (d) => [d]],
      ["open", "select public.document_opened($1)", (d) => [d]],
      [
        "page setup",
        "select public.document_page_setup($1, $2::jsonb)",
        (d) => [
          d,
          JSON.stringify({
            size: "a4",
            orientation: "portrait",
            margins: { top: 1, right: 1, bottom: 1, left: 1 },
            pageless: false,
          }),
        ],
      ],
      ["copy", "select public.document_copy($1)", (d) => [d]],
      ["remove", "select public.document_remove($1)", (d) => [d]],
      ["restore", "select public.document_restore($1)", (d) => [d]],
    ];
    for (const [what, sql, params] of calls) {
      const walledCode = await as(priya, sql, params(secret));
      expect(walledCode, what).toBe("P0002");
      expect(await as(priya, sql, params(MISSING)), what).toBe(walledCode);
    }
    // A direct write reaches nothing either.
    await asUser(pg, priya, async (tx) => {
      const r = await tx.query("update public.documents set title = 'Mine now' where id = $1", [
        secret,
      ]);
      expect(r.affectedRows).toBe(0);
    });
    expect(
      await one("select title, deleted_at from public.documents where id = $1", [secret]),
    ).toEqual({
      title: "Ridgeway SPA markup",
      deleted_at: null,
    });
  });

  it("Priya can't create a document on the walled matter, or move hers there: a walled matter fails like a missing one", async () => {
    const create = "select public.document_create($1, $2, $3, 'Notes', null)";
    const onWalled = await as(priya, create, [firm, null, walled]);
    expect(onWalled).toBe("23503");
    expect(await as(priya, create, [firm, null, MISSING])).toBe(onWalled);
    expect(await as(priya, create, [firm, ridgeway, walled])).toBe(onWalled);
    // Ridgeway's only matter is walled, so the client is closed to her too, and fails like a missing one.
    expect(await as(priya, create, [firm, ridgeway, null])).toBe("23503");
    expect(await as(priya, create, [firm, MISSING, null])).toBe("23503");

    const moved = await as(priya, "select public.document_move($1, null, $2)", [open, walled]);
    expect(moved).toBe("23503");
    expect(await as(priya, "select public.document_move($1, null, $2)", [open, MISSING])).toBe(
      moved,
    );
    expect(await as(priya, "select public.document_move($1, $2, null)", [open, ridgeway])).toBe(
      "23503",
    );
    expect(
      await one("select client_id, matter_id from public.documents where id = $1", [open]),
    ).toEqual({
      client_id: bellhaven,
      matter_id: dispute,
    });
  });

  it("Dana, on the matter's team, lists, reads, saves, renames, stars, moves and removes it, creates there and sees its audit lines", async () => {
    await asUser(pg, dana, async (tx) => {
      const listed = await tx.query<{ id: string }>(
        "select id from public.document_index order by title",
      );
      expect(listed.rows.map((r) => r.id).sort()).toEqual([open, secret].sort());
      expect(await one("select title from public.documents where id = $1", [secret], tx)).toEqual({
        title: "Ridgeway SPA markup",
      });
      expect(
        (
          await one<{ r: number }>(
            "select public.document_save($1, 0, $2, 'Draft SPA') as r",
            [secret, EMPTY_DOC],
            tx,
          )
        ).r,
      ).toBe(1);
      expect(
        (
          await one<{ t: string }>(
            "select public.document_rename($1, 'Ridgeway SPA v2') as t",
            [secret],
            tx,
          )
        ).t,
      ).toBe("Ridgeway SPA v2");
      await tx.query("select public.document_star($1, true)", [secret]);
      await tx.query("select public.document_opened($1)", [secret]);
      expect(
        (
          await tx.query("select 1 from public.document_user_state where document_id = $1", [
            secret,
          ])
        ).rows,
      ).toHaveLength(1);
      const made = await one<{ id: string }>(
        "select public.document_create($1, null, $2, 'Closing checklist', null) as id",
        [firm, walled],
        tx,
      );
      expect(
        await one("select client_id, matter_id from public.documents where id = $1", [made.id], tx),
      ).toEqual({ client_id: ridgeway, matter_id: walled });
      // Out from behind the wall and back.
      await tx.query("select public.document_move($1, $2, $3)", [made.id, bellhaven, dispute]);
      await tx.query("select public.document_move($1, null, $2)", [made.id, walled]);
      await tx.query("select public.document_remove($1)", [secret]);
      const lines = await tx.query<{ action: string; matter_id: string; client_id: string }>(
        "select action, matter_id, client_id from public.audit_events where target_id = $1 order by id",
        [secret],
      );
      expect(lines.rows).toEqual([
        { action: "document.deleted", matter_id: walled, client_id: ridgeway },
        { action: "document.restored", matter_id: walled, client_id: ridgeway },
        { action: "document.deleted", matter_id: walled, client_id: ridgeway },
      ]);
    });
  });

  it("a move into the wall is logged behind the wall, so only the matter's team reads it", async () => {
    await asUser(pg, dana, async (tx) => {
      await tx.query("select public.document_move($1, null, $2)", [open, walled]);
      expect(
        (
          await tx.query(
            "select 1 from public.audit_events where target_id = $1 and action = 'document.moved'",
            [open],
          )
        ).rows,
      ).toHaveLength(1);
      await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [priya]);
      expect(
        (await tx.query("select 1 from public.documents where id = $1", [open])).rows,
      ).toHaveLength(0);
      expect(
        (await tx.query("select 1 from public.audit_events where target_id = $1", [open])).rows,
      ).toHaveLength(0);
    });
  });
});
