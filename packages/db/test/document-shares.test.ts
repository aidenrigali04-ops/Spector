import { beforeAll, describe, expect, it } from "vitest";
import { SEED } from "../src";
import { createTestDb, seedTestFirm, type TestPg, type TestTx } from "./harness";

/*
 * Sharing a document (M4 Docs, Slice 5b; supabase/migrations/20261224005740_document_shares.sql): a share says
 * what someone who can already open a document may do there, and the document's general access says it for
 * everyone else. It never opens a wall. On the seeded firm: Dana owns the documents; Sam and Priya are members.
 */

const { dana, sam, priya } = SEED.people;
const firm = SEED.firmId;
const EMPTY_DOC = JSON.stringify({ type: "doc", content: [{ type: "paragraph" }] });
const ANCHOR = JSON.stringify({
  quote: "pay rent",
  prefix: "The Tenant shall ",
  suffix: ".",
  from: 17,
  to: 25,
});

let pg: TestPg;
let open: string; // on the contract dispute, which the whole firm sees
let secret: string; // on the walled Ridgeway acquisition: Dana and Sam, never Priya

const ROLLBACK = Symbol("rollback");

/** One rolled-back transaction, signed in as `authenticated`: people take turns in it. */
class Scene {
  constructor(readonly tx: TestTx) {}

  as = async (who: string) => {
    await this.tx.query("select set_config('request.jwt.claim.sub', $1, true)", [who]);
  };

  one = async <T>(sql: string, params: unknown[] = []): Promise<T> =>
    (await this.tx.query<T>(sql, params)).rows[0]!;

  /** "ok", or the SQLSTATE and message a statement fails with; the transaction carries on. */
  outcome = async (sql: string, params: unknown[] = []) => {
    await this.tx.query("savepoint s");
    try {
      await this.tx.query(sql, params);
      await this.tx.query("release savepoint s");
      return "ok";
    } catch (err) {
      await this.tx.query("rollback to savepoint s");
      const e = err as { code?: string; message?: string };
      return `${e.code} ${e.message}`;
    }
  };

  role = async (who: string, doc: string) =>
    (await this.one<{ r: string | null }>("select private.document_role_of($1, $2) r", [who, doc]))
      .r;
  share = (doc: string, person: string, role: string | null) =>
    this.outcome("select public.document_share($1, $2, $3)", [doc, person, role]);
  general = (doc: string, role: string) =>
    this.outcome("select public.document_general_access($1, $2)", [doc, role]);
  revision = async (doc: string) =>
    (
      await this.one<{ revision: number }>("select revision from public.documents where id = $1", [
        doc,
      ])
    ).revision;
  save = async (doc: string) =>
    this.outcome("select public.document_save($1, $2, $3::jsonb, 'x')", [
      doc,
      await this.revision(doc),
      EMPTY_DOC,
    ]);
}

async function scene(fn: (s: Scene) => Promise<void>): Promise<void> {
  await pg
    .transaction(async (tx) => {
      await tx.exec("set local role authenticated");
      await fn(new Scene(tx));
      throw ROLLBACK;
    })
    .catch((err) => {
      if (err !== ROLLBACK) throw err;
    });
}

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  const insert = async (client: string, matter: string, title: string) =>
    (
      await pg.query<{ id: string }>(
        "insert into public.documents (workspace_id, client_id, matter_id, title, owner_id, created_by) values ($1, $2, $3, $4, $5, $5) returning id",
        [firm, client, matter, title, dana],
      )
    ).rows[0]!.id;
  open = await insert(SEED.clients.bellhaven, SEED.matters.contractDispute, "Shares: open");
  secret = await insert(SEED.clients.ridgeway, SEED.matters.ridgewayAcquisition, "Shares: walled");
}, 120_000);

describe("who may do what", () => {
  it("every document starts as it was: everyone who can open it edits; nobody behind a wall has a role", async () => {
    await scene(async (s) => {
      await s.as(sam);
      expect(await s.role(sam, open)).toBe("editor");
      expect(await s.role(priya, open)).toBe("editor");
      expect(await s.role(dana, secret)).toBe("editor");
      expect(await s.role(priya, secret)).toBeNull();
      // Priya learns nothing about a document she can't open, not even her own role on it.
      await s.as(priya);
      expect(await s.role(sam, secret)).toBeNull();
    });
  });

  it("a viewer reads only: no save, rename, page setup, trash, move or lease, and no comment", async () => {
    await scene(async (s) => {
      await s.as(dana);
      expect(await s.share(open, sam, "viewer")).toBe("ok");
      await s.as(sam);
      expect(await s.role(sam, open)).toBe("viewer");
      expect(
        await s.one("select count(*)::int n from public.documents where id = $1", [open]),
      ).toEqual({ n: 1 });
      expect(await s.save(open)).toBe("P0001 read_only");
      expect(await s.outcome("select public.document_rename($1, 'Mine now')", [open])).toBe(
        "P0001 read_only",
      );
      expect(
        await s.outcome(
          `select public.document_page_setup($1, jsonb_set((select page_setup from public.documents where id = $1), '{pageless}', 'true'))`,
          [open],
        ),
      ).toBe("P0001 read_only");
      expect(await s.outcome("select public.document_remove($1)", [open])).toBe("P0001 read_only");
      expect(
        await s.outcome("select public.document_move($1, $2, null)", [
          open,
          SEED.clients.bellhaven,
        ]),
      ).toBe("P0001 read_only");
      expect(await s.outcome("select * from public.document_lock_acquire($1)", [open])).toBe(
        "P0001 read_only",
      );
      expect(await s.outcome("select public.document_edit_request($1)", [open])).toBe(
        "P0001 read_only",
      );
      expect(
        await s.outcome("select public.document_comment_add($1, $2::jsonb, 'Hm.')", [open, ANCHOR]),
      ).toBe("P0001 read_only");
      // Copying it, starring it and opening it are still theirs.
      expect(await s.outcome("select public.document_star($1, true)", [open])).toBe("ok");
      expect(await s.outcome("select public.document_copy($1)", [open])).toBe("ok");
    });
  });

  it("a commenter comments, replies, reacts and resolves, and edits nothing", async () => {
    await scene(async (s) => {
      await s.as(dana);
      const thread = (
        await s.one<{ id: string }>(
          "select public.document_comment_add($1, $2::jsonb, 'Check this.') id",
          [open, ANCHOR],
        )
      ).id;
      expect(await s.share(open, priya, "commenter")).toBe("ok");
      await s.as(priya);
      expect(await s.save(open)).toBe("P0001 read_only");
      expect(
        await s.outcome("select public.document_comment_add($1, $2::jsonb, 'Agreed.')", [
          open,
          ANCHOR,
        ]),
      ).toBe("ok");
      expect(await s.outcome("select public.document_comment_reply($1, 'Done.')", [thread])).toBe(
        "ok",
      );
      expect(
        await s.outcome("select public.document_comment_react($1, '👍', true)", [thread]),
      ).toBe("ok");
      expect(await s.outcome("select public.document_comment_resolve($1, true)", [thread])).toBe(
        "ok",
      );
      // Made a viewer, they can't comment any more, but may still take their own words back.
      await s.as(dana);
      expect(await s.share(open, priya, "viewer")).toBe("ok");
      await s.as(priya);
      const mine = (
        await s.one<{ id: string }>(
          "select id from public.document_comments where author_id = $1 and thread_id is null",
          [priya],
        )
      ).id;
      expect(await s.outcome("select public.document_comment_edit($1, 'Changed.')", [mine])).toBe(
        "P0001 read_only",
      );
      expect(await s.outcome("select public.document_comment_resolve($1, false)", [thread])).toBe(
        "P0001 read_only",
      );
      expect(await s.outcome("select public.document_comment_delete($1)", [mine])).toBe("ok");
    });
  });

  it("general access sets everyone without a share; a share beats it; the owner always edits", async () => {
    await scene(async (s) => {
      await s.as(dana);
      const before = await s.one<{ at: string }>(
        "select updated_at::text at from public.documents where id = $1",
        [open],
      );
      expect(await s.share(open, sam, "editor")).toBe("ok");
      expect(await s.general(open, "viewer")).toBe("ok");
      expect(await s.role(sam, open)).toBe("editor");
      expect(await s.role(priya, open)).toBe("viewer");
      expect(await s.role(dana, open)).toBe("editor");
      // Taking Sam's share away gives him the general access again.
      expect(await s.share(open, sam, null)).toBe("ok");
      expect(await s.role(sam, open)).toBe("viewer");
      // Changing who may do what isn't an edit: "last edited" stays.
      expect(
        await s.one("select updated_at::text at from public.documents where id = $1", [open]),
      ).toEqual(before);
    });
  });
});

describe("every way in", () => {
  it("a viewer can't write a document's columns directly, move a thread's anchor, add a picture, or name or seal a version", async () => {
    await scene(async (s) => {
      await s.as(dana);
      const thread = (
        await s.one<{ id: string }>(
          "select public.document_comment_add($1, $2::jsonb, 'Check this.') id",
          [open, ANCHOR],
        )
      ).id;
      expect(await s.share(open, sam, "viewer")).toBe("ok");
      await s.as(sam);
      for (const set of [
        "matter_id = null",
        "revision = revision + 5",
        "template_id = null",
        "client_id = client_id",
      ])
        expect(
          await s.outcome(`update public.documents set ${set} where id = $1`, [open]),
          set,
        ).toBe("P0001 read_only");
      const moved = JSON.stringify([
        { id: thread, anchor: { quote: "forged", prefix: "", suffix: "", from: 1, to: 7 } },
      ]);
      expect(
        await s.outcome("select public.document_comments_reanchor($1, $2::jsonb)", [open, moved]),
      ).toBe("P0001 read_only");
      expect(
        await s.outcome(
          "select * from public.document_image_add($1, 'image/png', 10, repeat('a', 64), 10, 10)",
          [open],
        ),
      ).toBe("P0001 read_only");

      // Naming a version and sealing the newest (version history) are an editor's too.
      await s.as(dana);
      const { revision } = await s.one<{ revision: number }>("select revision from public.documents where id = $1", [open]);
      await s.tx.query("select public.document_save($1, $2, $3::jsonb, 'x')", [open, revision, EMPTY_DOC]);
      await s.as(sam);
      expect(await s.outcome("select public.document_version_name_current($1, 'Final')", [open])).toBe("P0001 read_only");
      expect(await s.outcome("select public.document_version_seal($1)", [open])).toBe("P0001 read_only");
      await s.as(dana);
      expect(await s.outcome("select public.document_version_name_current($1, 'Final')", [open])).toBe("ok");
    });
  });

  it("merging two clients still moves a document whoever may only view it", async () => {
    const twin = "d1000000-0000-4000-8000-00000000c5e1";
    await pg.query(
      "insert into public.clients (id, workspace_id, name, kind, created_by) values ($1, $2, 'Bellhaven Marine Supply, Inc.', 'organization', $3)",
      [twin, firm, dana],
    );
    const doc = (
      await pg.query<{ id: string }>(
        "insert into public.documents (workspace_id, client_id, title, owner_id, created_by, general_role) values ($1, $2, 'Shares: on the twin', $3, $3, 'viewer') returning id",
        [firm, twin, sam],
      )
    ).rows[0]!.id;
    await scene(async (s) => {
      await s.as(dana);
      expect(await s.role(dana, doc)).toBe("viewer");
      const merged = await s.one<{ a: { merged: boolean } }>(
        "select public.merge_records('client', $1, $2, '{}') a",
        [SEED.clients.bellhaven, twin],
      );
      expect(merged.a).toMatchObject({ merged: true });
      expect(await s.one("select client_id from public.documents where id = $1", [doc])).toEqual({
        client_id: SEED.clients.bellhaven,
      });
    });
  });
});

describe("changing who has access", () => {
  it("only editors share; the owner's role isn't anyone's to change; nobody is shared past a wall", async () => {
    await scene(async (s) => {
      await s.as(dana);
      expect(await s.share(open, sam, "viewer")).toBe("ok");
      await s.as(sam);
      expect(await s.share(open, priya, "viewer")).toBe("P0001 read_only");
      expect(await s.general(open, "editor")).toBe("P0001 read_only");
      expect(await s.share(open, sam, "editor")).toBe("P0001 read_only");

      await s.as(dana);
      expect(await s.share(open, dana, "viewer")).toBe("P0001 owner");
      expect(await s.share(secret, priya, "editor")).toBe("P0001 cant_open");
      expect(await s.share(open, sam, "owner")).toBe("22023 invalid");
      expect(await s.general(open, "nobody")).toBe("22023 invalid");
      // Priya can't open the walled document, so she can't share it either: it isn't there for her.
      await s.as(priya);
      expect(await s.share(secret, sam, "viewer")).toBe("P0002 not_found");
      // Nobody writes a share directly.
      expect(
        await s.outcome(
          "insert into public.document_shares (document_id, workspace_id, user_id, role) values ($1, $2, $3, 'editor')",
          [open, firm, priya],
        ),
      ).toMatch(/^42501/);
    });
  });

  it("an editor made a viewer loses the lease, and their open request to edit closes", async () => {
    await scene(async (s) => {
      await s.as(sam);
      expect(
        (
          await s.one<{ held: boolean }>("select held from public.document_lock_acquire($1)", [
            open,
          ])
        ).held,
      ).toBe(true);
      await s.as(priya);
      const asked = (
        await s.one<{ id: string }>("select public.document_edit_request($1) id", [open])
      ).id;
      expect(asked).toBeTruthy();

      await s.as(dana);
      expect(await s.share(open, sam, "viewer")).toBe("ok");
      expect(
        await s.one("select count(*)::int n from public.document_locks where document_id = $1", [
          open,
        ]),
      ).toEqual({
        n: 0,
      });
      // Priya is still an editor: her request stands. Made a commenter, it closes.
      expect(await s.general(open, "commenter")).toBe("ok");
      expect(
        await s.one(
          "select answered_at is not null as answered from public.document_edit_requests where id = $1",
          [asked],
        ),
      ).toEqual({ answered: true });
      // Sam's heartbeat from before can't bring the lease back.
      await s.as(sam);
      expect(await s.outcome("select public.document_lock_renew($1)", [open])).toBe("ok");
      expect(
        await s.one("select count(*)::int n from public.document_locks where document_id = $1", [
          open,
        ]),
      ).toEqual({
        n: 0,
      });
    });
  });

  it("anyone who can open the document sees its shares; nobody else does", async () => {
    await scene(async (s) => {
      await s.as(dana);
      expect(await s.share(secret, sam, "commenter")).toBe("ok");
      await s.as(sam);
      expect(
        await s.one("select count(*)::int n from public.document_shares where document_id = $1", [
          secret,
        ]),
      ).toEqual({
        n: 1,
      });
      await s.as(priya);
      expect(
        await s.one("select count(*)::int n from public.document_shares where document_id = $1", [
          secret,
        ]),
      ).toEqual({
        n: 0,
      });
    });
  });
});
