import { beforeAll, describe, expect, it } from "vitest";
import { SEED } from "../src";
import { asAnon, createTestDb, seedTestFirm, type TestPg, type TestTx } from "./harness";

/*
 * One editor at a time (M4 Docs, Slice 2, Task 13): a document's lease and Ask to edit, on the seeded firm
 * (Marrow & Lisle). Dana and Sam both work on the Bellhaven contract dispute, open to the firm; Priya is walled off
 * the Ridgeway acquisition, and Sam isn't on Bellhaven's lease renewal (a team matter).
 *
 * Each test is one transaction, rolled back, in which people take turns: `s.as(who)` signs the next statements in
 * as them. In one transaction now() doesn't move, so the lease's 60 seconds are aged by moving a heartbeat back, as
 * the server.
 */
const { dana, sam, priya } = SEED.people;
const firm = SEED.firmId;
const MISSING = "0badc0de-0000-4000-8000-000000000000";
const EMPTY_DOC = JSON.stringify({ type: "doc", content: [{ type: "paragraph" }] });

let pg: TestPg;
let open: string; // on the contract dispute, which the whole firm sees
let secret: string; // on the walled Ridgeway acquisition: Dana and Sam, never Priya
let teamOnly: string; // on the lease renewal, a team matter Sam isn't on

type Acquired = { held: boolean; holder_name: string | null; since: string | Date | null };

const ROLLBACK = Symbol("rollback");

/** One rolled-back transaction, signed in as `authenticated`: people take turns in it. */
class Scene {
  constructor(readonly tx: TestTx) {}

  /** The next statements run as `who`. */
  as = async (who: string | null) => {
    await this.tx.query("select set_config('request.jwt.claim.sub', $1, true)", [who ?? ""]);
  };

  /** Runs `fn` as the server, past every policy, then signs back in as whoever was. */
  server = async <T>(fn: () => Promise<T>): Promise<T> => {
    await this.tx.exec("reset role");
    try {
      return await fn();
    } finally {
      await this.tx.exec("set local role authenticated");
    }
  };

  one = async <T>(sql: string, params: unknown[] = []): Promise<T> =>
    (await this.tx.query<T>(sql, params)).rows[0]!;

  /** The SQLSTATE a statement fails with, with its message and detail, or "ok"; the transaction carries on. */
  refusal = async (sql: string, params: unknown[] = []) => {
    await this.tx.query("savepoint s");
    try {
      await this.tx.query(sql, params);
      await this.tx.query("release savepoint s");
      return { code: "ok", message: "", detail: "" };
    } catch (err) {
      await this.tx.query("rollback to savepoint s");
      const e = err as { code?: string; message?: string; detail?: string };
      return { code: e.code ?? "no code", message: e.message ?? "", detail: e.detail ?? "" };
    }
  };

  code = async (sql: string, params: unknown[] = []) => (await this.refusal(sql, params)).code;

  acquire = (doc: string) =>
    this.one<Acquired>("select held, holder_name, since from public.document_lock_acquire($1)", [
      doc,
    ]);
  renew = async (doc: string) =>
    (await this.one<{ ok: boolean }>("select public.document_lock_renew($1) as ok", [doc])).ok;
  release = async (doc: string) =>
    (await this.one<{ ok: boolean }>("select public.document_lock_release($1) as ok", [doc])).ok;
  ask = async (doc: string) =>
    (await this.one<{ id: string | null }>("select public.document_edit_request($1) as id", [doc]))
      .id;
  answer = async (request: string, handOver: boolean) =>
    (
      await this.one<{ ok: boolean }>("select public.document_edit_answer($1, $2) as ok", [
        request,
        handOver,
      ])
    ).ok;

  /** The lease as the database has it, read as the server. */
  lease = (doc: string) =>
    this.server(() =>
      this.one<{ holder_id: string; fresh: boolean; acquired_now: boolean } | undefined>(
        `select holder_id, heartbeat_at = now() as fresh, acquired_at = now() as acquired_now
         from public.document_locks where document_id = $1`,
        [doc],
      ),
    );

  /** Moves the lease's last heartbeat `seconds` back, as a tab that stopped renewing would leave it. */
  age = (doc: string, seconds: number) =>
    this.server(() =>
      this.tx.query(
        "update public.document_locks set heartbeat_at = now() - make_interval(secs => $2), acquired_at = now() - make_interval(secs => $2) where document_id = $1",
        [doc, seconds],
      ),
    );

  /** Moves a request's last sign of its asker (asking, or their reader's poll) `seconds` back. */
  ageAsk = (request: string, seconds: number) =>
    this.server(() =>
      this.tx.query(
        "update public.document_edit_requests set asked_at = now() - make_interval(secs => $2) where id = $1",
        [request, seconds],
      ),
    );

  /** A request as the database has it, read as the server. */
  request = (id: string) =>
    this.server(() =>
      this.one<{ answered: boolean; handed_over: boolean | null; fresh: boolean }>(
        `select answered_at is not null as answered, handed_over, asked_at = now() as fresh
         from public.document_edit_requests where id = $1`,
        [id],
      ),
    );

  revision = (doc: string) =>
    this.server(
      async () =>
        (
          await this.one<{ revision: number }>(
            "select revision from public.documents where id = $1",
            [doc],
          )
        ).revision,
    );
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

const save = (doc: string, revision: number) =>
  `select public.document_save('${doc}', ${revision}, '${EMPTY_DOC}'::jsonb, 'x')`;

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
  open = await insert(SEED.clients.bellhaven, SEED.matters.contractDispute, "Locks: open");
  secret = await insert(SEED.clients.ridgeway, SEED.matters.ridgewayAcquisition, "Locks: walled");
  teamOnly = await insert(SEED.clients.bellhaven, SEED.matters.leaseRenewal, "Locks: team only");
}, 120_000);

describe("the lease: one editor at a time", () => {
  it("two members open the same document: the first holds it, the second is told who does and since when", async () => {
    await scene(async (s) => {
      await s.as(dana);
      const first = await s.acquire(open);
      expect(first).toMatchObject({ held: true, holder_name: "Dana Okafor" });
      expect(first.since).not.toBeNull();

      await s.as(sam);
      const second = await s.acquire(open);
      expect(second).toEqual({ held: false, holder_name: "Dana Okafor", since: first.since });
      expect((await s.lease(open))?.holder_id).toBe(dana);

      // The lease is the person's: Dana's second tab holds it too.
      await s.as(dana);
      expect(await s.acquire(open)).toMatchObject({ held: true, holder_name: "Dana Okafor" });
    });
  });

  it("acquiring again renews: the heartbeat moves, the time it was taken stays", async () => {
    await scene(async (s) => {
      await s.as(dana);
      await s.acquire(open);
      await s.age(open, 30);
      expect(await s.acquire(open)).toMatchObject({ held: true });
      expect(await s.lease(open)).toEqual({ holder_id: dana, fresh: true, acquired_now: false });
    });
  });

  it("free 60 seconds after the last heartbeat: then anyone who can see the document takes it", async () => {
    await scene(async (s) => {
      await s.as(dana);
      await s.acquire(open);
      await s.age(open, 59);
      await s.as(sam);
      expect(await s.acquire(open)).toMatchObject({ held: false, holder_name: "Dana Okafor" });

      await s.age(open, 61);
      expect(await s.acquire(open)).toMatchObject({ held: true, holder_name: "Sam Reyes" });
      expect(await s.lease(open)).toEqual({ holder_id: sam, fresh: true, acquired_now: true });

      // Dana's tab, back: her lease is gone, and the editor reads who has it now.
      await s.as(dana);
      expect(await s.renew(open)).toBe(false);
      expect(await s.acquire(open)).toMatchObject({ held: false, holder_name: "Sam Reyes" });
    });
  });

  it("only the holder renews or releases: for anyone else each is a no-op false", async () => {
    await scene(async (s) => {
      await s.as(dana);
      await s.acquire(open);
      await s.age(open, 30);
      await s.as(sam);
      expect(await s.renew(open)).toBe(false);
      expect(await s.release(open)).toBe(false);
      expect(await s.lease(open)).toMatchObject({ holder_id: dana, fresh: false });

      await s.as(dana);
      expect(await s.renew(open)).toBe(true);
      expect(await s.lease(open)).toMatchObject({ holder_id: dana, fresh: true });
      expect(await s.release(open)).toBe(true);
      expect(await s.lease(open)).toBeUndefined();
      expect(await s.release(open)).toBe(false);
      expect(await s.renew(open)).toBe(false);

      // Free now: Sam takes it.
      await s.as(sam);
      expect(await s.acquire(open)).toMatchObject({ held: true, holder_name: "Sam Reyes" });
    });
  });

  it("Ask to edit, then Hand over: the lease moves straight to the one who asked", async () => {
    await scene(async (s) => {
      await s.as(dana);
      await s.acquire(open);
      // The holder has nothing to ask for.
      expect(await s.ask(open)).toBeNull();

      await s.as(sam);
      const asked = await s.ask(open);
      expect(asked).toMatch(/^[0-9a-f-]{36}$/);
      // One open request per person per document.
      expect(await s.ask(open)).toBe(asked);
      // Only the holder answers.
      expect(await s.answer(asked!, true)).toBe(false);

      await s.as(dana);
      const open_asks = await s.tx.query<{ requester_id: string; answered_at: unknown }>(
        "select requester_id, answered_at from public.document_edit_requests where document_id = $1",
        [open],
      );
      expect(open_asks.rows).toEqual([{ requester_id: sam, answered_at: null }]);
      expect(await s.answer(asked!, true)).toBe(true);
      expect(await s.lease(open)).toEqual({ holder_id: sam, fresh: true, acquired_now: true });
      // Answered once: again is a no-op.
      expect(await s.answer(asked!, false)).toBe(false);
      expect(
        await s.one(
          "select handed_over, answered_at is not null as answered from public.document_edit_requests where id = $1",
          [asked],
        ),
      ).toEqual({ handed_over: true, answered: true });
      // Nobody can snatch it in between: Dana's tab is now a reader.
      expect(await s.acquire(open)).toMatchObject({ held: false, holder_name: "Sam Reyes" });

      await s.as(sam);
      expect(await s.acquire(open)).toMatchObject({ held: true, holder_name: "Sam Reyes" });
    });
  });

  it("Keep editing answers no: the lease stays, and the one who asked may ask again", async () => {
    await scene(async (s) => {
      await s.as(dana);
      await s.acquire(open);
      await s.as(priya);
      const asked = await s.ask(open);
      await s.as(dana);
      expect(await s.answer(asked!, false)).toBe(true);
      expect((await s.lease(open))?.holder_id).toBe(dana);
      expect(
        await s.one("select handed_over from public.document_edit_requests where id = $1", [asked]),
      ).toEqual({ handed_over: false });
      await s.as(priya);
      const again = await s.ask(open);
      expect(again).not.toBe(asked);
    });
  });

  it("taking a free lease closes the taker's own request", async () => {
    await scene(async (s) => {
      await s.as(dana);
      await s.acquire(open);
      await s.as(priya);
      const asked = await s.ask(open);
      await s.as(dana);
      await s.release(open);
      await s.as(priya);
      expect(await s.acquire(open)).toMatchObject({ held: true, holder_name: "Priya Natarajan" });
      expect(
        await s.one(
          "select answered_at is not null as answered, handed_over from public.document_edit_requests where id = $1",
          [asked],
        ),
      ).toEqual({ answered: true, handed_over: null });
    });
  });

  it("a document in the trash can't be locked or asked for; its holder can still let it go", async () => {
    await scene(async (s) => {
      await s.as(dana);
      await s.acquire(open);
      await s.server(() =>
        s.tx.query(
          "update public.documents set deleted_at = now(), deleted_by = $2 where id = $1",
          [open, dana],
        ),
      );
      const refused = await s.refusal("select * from public.document_lock_acquire($1)", [open]);
      expect(refused).toMatchObject({ code: "P0001", message: "removed" });
      await s.as(sam);
      expect(await s.refusal("select public.document_edit_request($1)", [open])).toMatchObject({
        code: "P0001",
        message: "removed",
      });
      await s.as(dana);
      expect(await s.release(open)).toBe(true);
    });
  });
});

describe("requests to edit last while the one asking is there", () => {
  it("a reader leaving withdraws their request: release closes it, and Hand over has nothing to give", async () => {
    await scene(async (s) => {
      await s.as(dana);
      await s.acquire(open);
      await s.as(sam);
      const asked = await s.ask(open);
      // Sam's reader closes: release lets go of nothing (Sam holds nothing), and withdraws the request.
      expect(await s.release(open)).toBe(false);
      expect(await s.request(asked!)).toMatchObject({ answered: true, handed_over: null });
      await s.as(dana);
      expect(await s.answer(asked!, true)).toBe(false);
      expect((await s.lease(open))?.holder_id).toBe(dana);
    });
  });

  it("the one asking keeps their request fresh: each poll of their reader, and asking again", async () => {
    await scene(async (s) => {
      await s.as(dana);
      await s.acquire(open);
      await s.as(sam);
      const asked = await s.ask(open);
      expect(await s.request(asked!)).toMatchObject({ answered: false, fresh: true });
      await s.ageAsk(asked!, 50);
      expect(await s.request(asked!)).toMatchObject({ fresh: false });
      // Sam's reader polls (acquire, which Dana's lease refuses): the request is fresh again.
      expect(await s.acquire(open)).toMatchObject({ held: false, holder_name: "Dana Okafor" });
      expect(await s.request(asked!)).toMatchObject({ answered: false, fresh: true });
      await s.ageAsk(asked!, 50);
      expect(await s.ask(open)).toBe(asked);
      expect(await s.request(asked!)).toMatchObject({ answered: false, fresh: true });
    });
  });

  it("a request quiet for 60 seconds has lapsed: Hand over closes it and keeps the lease, and a poll doesn't revive it", async () => {
    await scene(async (s) => {
      await s.as(dana);
      await s.acquire(open);
      await s.as(sam);
      const asked = await s.ask(open);
      // Sam's tab went without withdrawing it (it crashed): no poll for a minute.
      await s.ageAsk(asked!, 61);
      await s.as(dana);
      expect(await s.answer(asked!, true)).toBe(false);
      expect(await s.request(asked!)).toMatchObject({ answered: true, handed_over: null });
      expect(await s.lease(open)).toMatchObject({ holder_id: dana });

      // Back a minute later, Sam's reader polls before asking: the quiet request closes rather than coming back.
      await s.as(sam);
      const again = await s.ask(open);
      expect(again).not.toBe(asked);
      await s.ageAsk(again!, 61);
      expect(await s.acquire(open)).toMatchObject({ held: false });
      expect(await s.request(again!)).toMatchObject({ answered: true, handed_over: null });
      // Asking now is a new request.
      const third = await s.ask(open);
      expect(third).not.toBe(again);
      expect(await s.request(third!)).toMatchObject({ answered: false, fresh: true });
    });
  });

  it("Hand over to someone who can't see the document any more closes the request and keeps the lease, saying only false", async () => {
    await scene(async (s) => {
      // The lease renewal is a team matter: Dana and Priya.
      await s.as(dana);
      await s.acquire(teamOnly);
      await s.as(priya);
      const asked = await s.ask(teamOnly);
      // Priya leaves the matter's team after asking.
      await s.server(() =>
        s.tx.query("delete from public.matter_team where matter_id = $1 and user_id = $2", [
          SEED.matters.leaseRenewal,
          priya,
        ]),
      );
      await s.as(dana);
      expect(await s.answer(asked!, true)).toBe(false);
      expect(await s.request(asked!)).toMatchObject({ answered: true, handed_over: null });
      expect(await s.lease(teamOnly)).toMatchObject({ holder_id: dana });
      // Priya now gets not_found, as for a missing document.
      await s.as(priya);
      expect(await s.code(`select * from public.document_lock_acquire('${teamOnly}')`)).toBe(
        "P0002",
      );
    });
  });

  it("private.document_visible_to agrees with the documents' own wall, for each person and document", async () => {
    await scene(async (s) => {
      const outsider = "0ffc0de0-0000-4000-8000-000000000001";
      const docs = await s.server(async () => {
        const clientOnly = async (client: string) =>
          (
            await s.one<{ id: string }>(
              "insert into public.documents (workspace_id, client_id, matter_id, title, owner_id, created_by) values ($1, $2, null, 'Locks: client only', $3, $3) returning id",
              [firm, client, dana],
            )
          ).id;
        const ids = [
          open,
          secret,
          teamOnly,
          await clientOnly(SEED.clients.bellhaven),
          await clientOnly(SEED.clients.ridgeway),
        ];
        return (
          await s.tx.query<{
            id: string;
            workspace_id: string;
            client_id: string | null;
            matter_id: string | null;
          }>(
            "select id, workspace_id, client_id, matter_id from public.documents where id = any($1::uuid[])",
            [ids],
          )
        ).rows;
      });
      const seen: boolean[] = [];
      for (const who of [dana, sam, priya, outsider]) {
        await s.as(who);
        for (const d of docs) {
          const r = await s.one<{ wall: boolean; ours: boolean }>(
            "select private.can_see_linked($1, $2, $3) as wall, private.document_visible_to($4, $5) as ours",
            [d.workspace_id, d.client_id, d.matter_id, who, d.id],
          );
          expect(r.ours, `${who} on ${d.id}`).toBe(r.wall);
          seen.push(r.ours);
        }
      }
      // Both answers came up: the comparison isn't empty.
      expect(seen).toContain(true);
      expect(seen).toContain(false);
    });
  });
});

describe("saving while someone else edits", () => {
  it("is refused only while someone else holds a live lease, naming them; the holder saves", async () => {
    await scene(async (s) => {
      await s.as(dana);
      await s.acquire(open);
      const rev = await s.revision(open);

      await s.as(sam);
      const refused = await s.refusal(save(open, rev));
      expect(refused).toMatchObject({ code: "P0001", message: "locked" });
      expect(JSON.parse(refused.detail)).toEqual({ holder_name: "Dana Okafor" });
      expect(await s.revision(open)).toBe(rev);

      await s.as(dana);
      expect(await s.code(save(open, rev))).toBe("ok");
      expect(await s.revision(open)).toBe(rev + 1);
    });
  });

  it("saves as before with no lease at all (a tab from before the lease, during a deploy) or once it has lapsed", async () => {
    await scene(async (s) => {
      await s.as(sam);
      const rev = await s.revision(open);
      expect(await s.code(save(open, rev))).toBe("ok");

      await s.as(dana);
      await s.acquire(open);
      await s.age(open, 61);
      await s.as(sam);
      expect(await s.code(save(open, rev + 1))).toBe("ok");
      // The stale check still guards: an old revision is refused as stale, not saved.
      expect(await s.refusal(save(open, rev))).toMatchObject({ code: "P0001", message: "stale" });
    });
  });

  it("says removed, not locked, for a document in the trash", async () => {
    await scene(async (s) => {
      await s.as(dana);
      await s.acquire(open);
      const rev = await s.revision(open);
      await s.server(() =>
        s.tx.query(
          "update public.documents set deleted_at = now(), deleted_by = $2 where id = $1",
          [open, dana],
        ),
      );
      await s.as(sam);
      expect(await s.refusal(save(open, rev))).toMatchObject({ code: "P0001", message: "removed" });
    });
  });
});

describe("behind a wall", () => {
  /** Every lock function, on one document. */
  const calls: [string, (doc: string) => string][] = [
    ["acquire", (d) => `select * from public.document_lock_acquire('${d}')`],
    ["renew", (d) => `select public.document_lock_renew('${d}')`],
    ["release", (d) => `select public.document_lock_release('${d}')`],
    ["ask", (d) => `select public.document_edit_request('${d}')`],
  ];

  it("a walled member gets not_found from every function, exactly as for a missing document, and reads no rows", async () => {
    await scene(async (s) => {
      // Dana edits the walled document; Sam, on its team, asks.
      await s.as(dana);
      await s.acquire(secret);
      await s.as(sam);
      const asked = await s.ask(secret);
      expect(asked).not.toBeNull();

      await s.as(priya);
      for (const [what, sql] of calls) {
        const walled = await s.code(sql(secret));
        expect(walled, what).toBe("P0002");
        expect(await s.code(sql(MISSING)), what).toBe(walled);
      }
      const answerWalled = await s.code("select public.document_edit_answer($1, true)", [asked]);
      expect(answerWalled).toBe("P0002");
      expect(await s.code("select public.document_edit_answer($1, true)", [MISSING])).toBe(
        answerWalled,
      );
      expect(
        (await s.tx.query("select 1 from public.document_locks where document_id = $1", [secret]))
          .rows,
      ).toHaveLength(0);
      expect(
        (
          await s.tx.query("select 1 from public.document_edit_requests where document_id = $1", [
            secret,
          ])
        ).rows,
      ).toHaveLength(0);
      // Nothing changed for Dana and Sam.
      expect((await s.lease(secret))?.holder_id).toBe(dana);
    });
  });

  it("a team matter someone isn't on reads the same: Sam gets not_found and sees no rows", async () => {
    await scene(async (s) => {
      await s.as(priya);
      await s.acquire(teamOnly);
      await s.as(sam);
      for (const [what, sql] of calls) expect(await s.code(sql(teamOnly)), what).toBe("P0002");
      expect(
        (await s.tx.query("select 1 from public.document_locks where document_id = $1", [teamOnly]))
          .rows,
      ).toHaveLength(0);
    });
  });

  it("someone signed in to no one, and another firm's member, get not_found", async () => {
    await scene(async (s) => {
      await s.as(null);
      expect(await s.code(`select * from public.document_lock_acquire('${open}')`)).toBe("P0002");
      await s.as("0ffc0de0-0000-4000-8000-000000000001");
      expect(await s.code(`select * from public.document_lock_acquire('${open}')`)).toBe("P0002");
    });
  });
});

describe("the tables", () => {
  it("members who can see the document read its lease and requests; nobody writes them directly", async () => {
    await scene(async (s) => {
      await s.as(dana);
      await s.acquire(open);
      await s.as(sam);
      await s.ask(open);
      // Sam and Priya both see the open document's lease and its request.
      for (const who of [sam, priya]) {
        await s.as(who);
        expect(
          (
            await s.tx.query("select holder_id from public.document_locks where document_id = $1", [
              open,
            ])
          ).rows,
        ).toEqual([{ holder_id: dana }]);
        expect(
          (
            await s.tx.query(
              "select requester_id from public.document_edit_requests where document_id = $1",
              [open],
            )
          ).rows,
        ).toEqual([{ requester_id: sam }]);
      }
      // Writes go only through the functions.
      await s.as(sam);
      for (const sql of [
        `insert into public.document_locks (document_id, holder_id, acquired_at, heartbeat_at) values ('${teamOnly}', '${sam}', now(), now())`,
        `update public.document_locks set holder_id = '${sam}' where document_id = '${open}'`,
        `delete from public.document_locks where document_id = '${open}'`,
        `insert into public.document_edit_requests (document_id, requester_id) values ('${open}', '${sam}')`,
        `update public.document_edit_requests set handed_over = true where document_id = '${open}'`,
        `delete from public.document_edit_requests where document_id = '${open}'`,
      ])
        expect(await s.code(sql), sql).toBe("42501");
      expect((await s.lease(open))?.holder_id).toBe(dana);
    });
  });

  it("anonymous visitors read neither table, and every lock function answers them not_found", async () => {
    for (const sql of [
      "select * from public.document_locks",
      "select * from public.document_edit_requests",
    ])
      await expect(
        asAnon(pg, (tx) => tx.query(sql)),
        sql,
      ).rejects.toThrow(/permission denied/);
    // Granted, and refused inside (a missing EXECUTE grant crashed the Postgres 17 image): the same answer as a
    // document that isn't there, for a real document and a request alike.
    const request = await pg.query<{ id: string }>(
      "insert into public.document_edit_requests (document_id, requester_id) values ($1, $2) returning id",
      [open, sam],
    );
    try {
      for (const sql of [
        `select * from public.document_lock_acquire('${open}')`,
        `select public.document_lock_renew('${open}')`,
        `select public.document_lock_release('${open}')`,
        `select public.document_edit_request('${open}')`,
        `select public.document_edit_answer('${request.rows[0]!.id}', true)`,
      ])
        await expect(
          asAnon(pg, (tx) => tx.query(sql)),
          sql,
        ).rejects.toThrow(/not_found/);
    } finally {
      await pg.query("delete from public.document_edit_requests where id = $1", [
        request.rows[0]!.id,
      ]);
    }
  });

  it("each function is security definer with an empty search_path, run by members, and the public ones by anyone", async () => {
    const fns = await pg.query<{
      fn: string;
      definer: boolean;
      path: string[] | null;
      member: boolean;
      anon: boolean;
    }>(
      `select p.oid::regprocedure::text as fn, p.prosecdef as definer, p.proconfig as path,
              has_function_privilege('authenticated', p.oid, 'execute') as member,
              has_function_privilege('anon', p.oid, 'execute') as anon
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where (n.nspname = 'public' and (p.proname like 'document\\_lock\\_%' or p.proname like 'document\\_edit\\_%'))
          or (n.nspname = 'private' and p.proname in ('doc_lockable', 'document_visible_to'))
       order by 1`,
    );
    expect(fns.rows.map((r) => r.fn)).toEqual([
      "document_edit_answer(uuid,boolean)",
      "document_edit_request(uuid)",
      "document_lock_acquire(uuid)",
      "document_lock_release(uuid)",
      "document_lock_renew(uuid)",
      "private.doc_lockable(uuid)",
      "private.document_visible_to(uuid,uuid)",
    ]);
    for (const r of fns.rows) {
      // The public ones are anyone's to call and refuse inside, as main's are; the private helpers aren't.
      const anon = !r.fn.startsWith("private.");
      expect(r, r.fn).toMatchObject({ definer: true, member: true, anon });
      expect(r.path, r.fn).toEqual(['search_path=""']);
    }
  });

  it("document_save stays as it was granted: security invoker, callable by members", async () => {
    const r = await pg.query<{ definer: boolean; member: boolean }>(
      `select p.prosecdef as definer, has_function_privilege('authenticated', p.oid, 'execute') as member
       from pg_proc p where p.oid = 'public.document_save(uuid, integer, jsonb, text, uuid)'::regprocedure`,
    );
    expect(r.rows).toEqual([{ definer: false, member: true }]);
  });
});
