import { beforeAll, describe, expect, it } from "vitest";
import { SEED } from "../src";
import {
  asAnon,
  asUser,
  createTestDb,
  createUser,
  seedTestFirm,
  type TestPg,
  type TestTx,
} from "./harness";

/**
 * Comments on documents (M4 Slice 4, Task 20), on the seeded firm (Marrow & Lisle). The Ridgeway acquisition is
 * walled and Priya is walled off it, so its document's comments are hers neither to read nor to add to. Bellhaven's
 * contract dispute is open: Dana, Sam and Priya all comment there. Another firm's owner sees none of it.
 */
const { dana, sam, priya } = SEED.people;
const firm = SEED.firmId;
const OUTSIDER = "00000000-0000-4000-8000-0000000007c1";
const MISSING = "0badc0de-0000-4000-8000-000000000000";
const ANCHOR = { quote: "pay rent", prefix: "The Tenant shall ", suffix: ".", from: 17, to: 25 };

let pg: TestPg;
let secret: string; // a document on the walled matter
let open: string; // a document on Bellhaven's open matter
let other: string; // another document on the open matter
let trashed: string; // a document in the trash

async function one<T>(sql: string, params: unknown[], on: TestTx = pg): Promise<T> {
  return (await on.query<T>(sql, params)).rows[0]!;
}

/** As a signed-in member, kept: these steps build on each other. A statement that fails keeps nothing. */
async function kept<T>(who: string, fn: (tx: TestTx) => Promise<T>): Promise<T> {
  let result!: T;
  let failed: { error: unknown } | null = null;
  await pg
    .transaction(async (tx) => {
      await tx.exec("set local role authenticated");
      await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [who]);
      try {
        result = await fn(tx);
      } catch (error) {
        failed = { error };
        throw error;
      }
    })
    .catch((error: unknown) => {
      throw failed ? failed.error : error;
    });
  return result;
}

/** The SQLSTATE a statement fails with, or "ok". */
const outcome = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: { code?: string }) => e.code ?? "no code",
  );

const add = (tx: TestTx, doc: string, body = "Is this right?", anchor: unknown = ANCHOR) =>
  one<{ id: string }>(
    "select public.document_comment_add($1, $2::jsonb, $3) id",
    [doc, JSON.stringify(anchor), body],
    tx,
  ).then((r) => r.id);
const reply = (tx: TestTx, comment: string, body = "Yes.") =>
  one<{ id: string }>("select public.document_comment_reply($1, $2) id", [comment, body], tx).then(
    (r) => r.id,
  );
const call = <T>(tx: TestTx, sql: string, params: unknown[]) =>
  one<{ r: T }>(sql, params, tx).then((x) => x.r);
const seen = (tx: TestTx, doc: string) =>
  tx
    .query<{ id: string }>(
      "select id from public.document_comments where document_id = $1 order by created_at, id",
      [doc],
    )
    .then((r) => r.rows.map((x) => x.id));

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  const insert = (
    ws: string,
    client: string,
    matter: string | null,
    title: string,
    owner: string,
  ) =>
    one<{ id: string }>(
      "insert into public.documents (workspace_id, client_id, matter_id, title, owner_id, created_by) values ($1, $2, $3, $4, $5, $5) returning id",
      [ws, client, matter, title, owner],
    ).then((r) => r.id);
  secret = await insert(
    firm,
    SEED.clients.ridgeway,
    SEED.matters.ridgewayAcquisition,
    "Ridgeway SPA markup",
    dana,
  );
  open = await insert(
    firm,
    SEED.clients.bellhaven,
    SEED.matters.contractDispute,
    "Bellhaven demand",
    dana,
  );
  other = await insert(
    firm,
    SEED.clients.bellhaven,
    SEED.matters.contractDispute,
    "Bellhaven chronology",
    sam,
  );
  trashed = await insert(
    firm,
    SEED.clients.bellhaven,
    SEED.matters.contractDispute,
    "Old draft",
    dana,
  );
  await pg.query("update public.documents set deleted_at = now() where id = $1", [trashed]);
  await createUser(pg, OUTSIDER, "owner@northgate.example");
});

describe("document comments", () => {
  it("a thread keeps its anchor's own keys, and whoever reads the document reads it", async () => {
    const id = await kept(dana, (tx) =>
      add(tx, open, "Check the amount.", { ...ANCHOR, extra: "dropped" }),
    );
    const row = await one<{
      anchor: unknown;
      author_id: string;
      thread_id: string | null;
      workspace_id: string;
    }>(
      "select anchor, author_id, thread_id, workspace_id from public.document_comments where id = $1",
      [id],
    );
    expect(row).toEqual({ anchor: ANCHOR, author_id: dana, thread_id: null, workspace_id: firm });
    expect(await kept(priya, (tx) => seen(tx, open))).toContain(id);
    expect(await kept(OUTSIDER, (tx) => seen(tx, open))).toEqual([]);
    expect(await asAnon(pg, (tx) => outcome(seen(tx, open)))).toBe("42501");
  });

  it("behind a wall, missing or signed out, there's no document to comment on; in the trash, it takes none", async () => {
    const walled = await kept(dana, (tx) => add(tx, secret));
    expect(await kept(priya, (tx) => seen(tx, secret))).toEqual([]);
    expect(await asUser(pg, priya, (tx) => outcome(add(tx, secret)))).toBe("P0002");
    expect(await asUser(pg, priya, (tx) => outcome(reply(tx, walled)))).toBe("P0002");
    expect(await asUser(pg, OUTSIDER, (tx) => outcome(add(tx, open)))).toBe("P0002");
    expect(await asUser(pg, dana, (tx) => outcome(add(tx, MISSING)))).toBe("P0002");
    expect(await asAnon(pg, (tx) => outcome(add(tx, open)))).toBe("P0002");
    expect(await asUser(pg, dana, (tx) => outcome(add(tx, trashed)))).toBe("P0001");
  });

  it("refuses a blank comment and an anchor that isn't one", async () => {
    const bad = [
      { ...ANCHOR, quote: "" },
      { ...ANCHOR, prefix: "x".repeat(33) },
      { ...ANCHOR, from: 25, to: 25 },
      { ...ANCHOR, from: 1.5 },
      { ...ANCHOR, to: "25" },
      { quote: "pay rent" },
    ];
    for (const anchor of bad)
      expect(await asUser(pg, dana, (tx) => outcome(add(tx, open, "Hi", anchor)))).toBe("23514");
    expect(await asUser(pg, dana, (tx) => outcome(add(tx, open, "   ")))).toBe("23514");
    expect(await asUser(pg, dana, (tx) => outcome(add(tx, open, "x".repeat(5001))))).toBe("23514");
  });

  it("replies join the thread, a reply to a reply too, and a reply reopens a resolved thread", async () => {
    const thread = await kept(dana, (tx) => add(tx, open));
    const first = await kept(sam, (tx) => reply(tx, thread));
    const second = await kept(priya, (tx) => reply(tx, first, "Agreed."));
    const threads = await pg.query<{ id: string; thread_id: string }>(
      "select id, thread_id from public.document_comments where id = any($1::uuid[]) order by created_at",
      [[first, second]],
    );
    expect(threads.rows.map((r) => r.thread_id)).toEqual([thread, thread]);
    await kept(sam, (tx) =>
      call(tx, "select public.document_comment_resolve($1, true) r", [thread]),
    );
    await kept(dana, (tx) => reply(tx, thread, "One more thing."));
    expect(
      (
        await one<{ r: string | null }>(
          "select resolved_at r from public.document_comments where id = $1",
          [thread],
        )
      ).r,
    ).toBeNull();
  });

  it("a thread takes at most 200 replies", async () => {
    const thread = await kept(dana, (tx) => add(tx, open));
    await pg.query(
      `insert into public.document_comments (workspace_id, document_id, thread_id, author_id, body)
       select $1, $2, $3, $4, 'r' || n from generate_series(1, 200) n`,
      [firm, open, thread, sam],
    );
    expect(await asUser(pg, sam, (tx) => outcome(reply(tx, thread)))).toBe("P0001");
  });

  it("only its author edits or deletes a comment; a thread's first comment takes the thread with it", async () => {
    const thread = await kept(dana, (tx) => add(tx, open));
    const answer = await kept(sam, (tx) => reply(tx, thread));
    await kept(priya, (tx) =>
      call(tx, "select public.document_comment_react($1, '👍', true) r", [answer]),
    );
    expect(
      await kept(sam, (tx) =>
        call(tx, "select public.document_comment_edit($1, 'Mine now') r", [thread]),
      ),
    ).toBe(false);
    expect(
      await kept(dana, (tx) =>
        call(tx, "select public.document_comment_edit($1, 'Fixed') r", [thread]),
      ),
    ).toBe(true);
    const edited = await one<{ body: string; edited: boolean }>(
      "select body, edited_at is not null edited from public.document_comments where id = $1",
      [thread],
    );
    expect(edited).toEqual({ body: "Fixed", edited: true });
    expect(
      await kept(dana, (tx) => call(tx, "select public.document_comment_delete($1) r", [answer])),
    ).toBe(false);
    expect(
      await kept(sam, (tx) => call(tx, "select public.document_comment_delete($1) r", [thread])),
    ).toBe(false);
    expect(
      await kept(dana, (tx) => call(tx, "select public.document_comment_delete($1) r", [thread])),
    ).toBe(true);
    const left = await one<{ n: number }>(
      `select (select count(*) from public.document_comments where id = any($1::uuid[]))::int
            + (select count(*) from public.document_comment_reactions where comment_id = $2)::int n`,
      [[thread, answer], answer],
    );
    expect(left.n).toBe(0);
  });

  it("anyone who reads the document resolves and reopens a thread; a reply isn't one", async () => {
    const thread = await kept(dana, (tx) => add(tx, open));
    const answer = await kept(sam, (tx) => reply(tx, thread));
    expect(
      await kept(priya, (tx) =>
        call(tx, "select public.document_comment_resolve($1, true) r", [thread]),
      ),
    ).toBe(true);
    // Resolving again keeps who resolved it first.
    await kept(sam, (tx) =>
      call(tx, "select public.document_comment_resolve($1, true) r", [thread]),
    );
    expect(
      (
        await one<{ r: string }>(
          "select resolved_by r from public.document_comments where id = $1",
          [thread],
        )
      ).r,
    ).toBe(priya);
    expect(
      await kept(sam, (tx) =>
        call(tx, "select public.document_comment_resolve($1, true) r", [answer]),
      ),
    ).toBe(false);
    await kept(dana, (tx) =>
      call(tx, "select public.document_comment_resolve($1, false) r", [thread]),
    );
    const back = await one<{ at: string | null; by: string | null }>(
      "select resolved_at at, resolved_by by from public.document_comments where id = $1",
      [thread],
    );
    expect(back).toEqual({ at: null, by: null });
    const walled = await kept(dana, (tx) => add(tx, secret));
    expect(
      await asUser(pg, priya, (tx) =>
        outcome(call(tx, "select public.document_comment_resolve($1, true) r", [walled])),
      ),
    ).toBe("P0002");
  });

  it("reactions are the picker's, one of each per person, taken back by their own", async () => {
    const thread = await kept(dana, (tx) => add(tx, open));
    const react = (who: string, emoji: string, on: boolean) =>
      kept(who, (tx) =>
        call(tx, "select public.document_comment_react($1, $2, $3) r", [thread, emoji, on]),
      );
    await react(sam, "👍", true);
    await react(sam, "👍", true);
    await react(priya, "👍", true);
    await react(priya, "🎉", true);
    expect(await outcome(react(sam, "🤡", true))).toBe("23514");
    await react(sam, "👍", false);
    const rows = await kept(dana, (tx) =>
      tx.query<{ user_id: string; emoji: string }>(
        "select user_id, emoji from public.document_comment_reactions where comment_id = $1 order by emoji, user_id",
        [thread],
      ),
    );
    expect(rows.rows).toEqual(
      [
        { user_id: priya, emoji: "🎉" },
        { user_id: priya, emoji: "👍" },
      ].sort((a, b) => (a.emoji < b.emoji ? -1 : 1)),
    );
    expect(
      await kept(OUTSIDER, (tx) =>
        tx
          .query("select 1 from public.document_comment_reactions where comment_id = $1", [thread])
          .then((r) => r.rows.length),
      ),
    ).toBe(0);
  });

  it("only the person editing moves anchors, and only of this document's threads", async () => {
    const mine = await kept(dana, (tx) => add(tx, open));
    const answer = await kept(sam, (tx) => reply(tx, mine));
    const elsewhere = await kept(sam, (tx) => add(tx, other));
    const moved = { ...ANCHOR, from: 40, to: 48, prefix: "and the Tenant shall " };
    const anchors = JSON.stringify([
      { id: mine, anchor: moved },
      { id: answer, anchor: moved },
      { id: elsewhere, anchor: moved },
    ]);
    const reanchor = (who: string) =>
      kept(who, (tx) =>
        call(tx, "select public.document_comments_reanchor($1, $2::jsonb) r", [open, anchors]),
      );
    await pg.query(
      "insert into public.document_locks (document_id, holder_id, acquired_at, heartbeat_at) values ($1, $2, now(), now())",
      [open, sam],
    );
    expect(await outcome(reanchor(dana))).toBe("P0001");
    expect(await reanchor(sam)).toBe(1);
    await pg.query("delete from public.document_locks where document_id = $1", [open]);
    expect(await reanchor(priya)).toBe(1);
    const anchorOf = (id: string) =>
      one<{ a: unknown }>("select anchor a from public.document_comments where id = $1", [id]).then(
        (r) => r.a,
      );
    expect(await anchorOf(mine)).toEqual(moved);
    expect(await anchorOf(answer)).toBeNull();
    expect(await anchorOf(elsewhere)).toEqual(ANCHOR);
    const tooMany = JSON.stringify(
      Array.from({ length: 1001 }, () => ({ id: mine, anchor: moved })),
    );
    expect(
      await asUser(pg, dana, (tx) =>
        outcome(
          call(tx, "select public.document_comments_reanchor($1, $2::jsonb) r", [open, tooMany]),
        ),
      ),
    ).toBe("22023");
    expect(
      await asUser(pg, priya, (tx) =>
        outcome(call(tx, "select public.document_comments_reanchor($1, '[]'::jsonb) r", [secret])),
      ),
    ).toBe("P0002");
  });

  it("nobody writes the tables directly", async () => {
    const thread = await kept(dana, (tx) => add(tx, open));
    const writes = [
      `insert into public.document_comments (workspace_id, document_id, body, anchor) values ('${firm}', '${open}', 'x', '${JSON.stringify(ANCHOR)}')`,
      `update public.document_comments set body = 'x' where id = '${thread}'`,
      `delete from public.document_comments where id = '${thread}'`,
      `insert into public.document_comment_reactions (comment_id, user_id, emoji) values ('${thread}', '${dana}', '👍')`,
    ];
    for (const sql of writes)
      expect(await asUser(pg, dana, (tx) => outcome(tx.query(sql)))).toBe("42501");
  });
});
