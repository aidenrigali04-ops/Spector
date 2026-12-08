import { beforeAll, describe, expect, it } from "vitest";
import { SEED } from "../src";
import { asAnon, asUser, createTestDb, seedTestFirm, type TestPg, type TestTx } from "./harness";

/**
 * Documents behind matter walls, on the seeded firm (Marrow & Lisle): the Ridgeway acquisition is walled
 * and Priya is walled off it, so a document filed there is hers to neither see nor touch, and a walled id
 * fails exactly like a missing one. Dana, on its team, does all of it. The Bellhaven lease renewal is a
 * team matter Sam isn't on, so its documents are hidden from him the same way.
 *
 * The firm may hold other documents (the local seed adds some): every check here is about this file's own.
 */
const { dana, sam, priya } = SEED.people;
const firm = SEED.firmId;
const ridgeway = SEED.clients.ridgeway;
const bellhaven = SEED.clients.bellhaven;
const walled = SEED.matters.ridgewayAcquisition;
const dispute = SEED.matters.contractDispute;
const lease = SEED.matters.leaseRenewal;
const MISSING = "0badc0de-0000-4000-8000-000000000000";
const EMPTY_DOC = JSON.stringify({ type: "doc", content: [{ type: "paragraph" }] });

let pg: TestPg;
let secret: string; // a document on the walled matter
let open: string; // a document on Bellhaven's open matter
let teamOnly: string; // a document on Bellhaven's team matter, which Sam isn't on
let template: string; // the firm's template, which secret and open were started from
/** What would tell Priya about Ridgeway: its client's and walled matter's ids, names and number. */
let ridgewayWords: string[];
/** How a line names a place: "<number> · <name>" for a matter, the name for a client. */
let label: { dispute: string; lease: string; bellhaven: string };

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

/** Every document function but create, called on one document. */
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

/** The ids among `docs` that `tx`'s reader finds in the index, sorted. */
const listed = async (tx: TestTx, docs: string[]) =>
  (
    await tx.query<{ id: string }>(
      `select id from public.document_index where id in (${docs.map((_, i) => `$${i + 1}`).join(", ")})`,
      docs,
    )
  ).rows
    .map((r) => r.id)
    .sort();

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  template = (
    await one<{ id: string }>(
      "insert into public.document_templates (workspace_id, name, source, content) values ($1, 'Share purchase agreement', 'firm', $2) returning id",
      [firm, EMPTY_DOC],
    )
  ).id;
  const insert = (
    client: string,
    matter: string,
    title: string,
    owner: string,
    from: string | null,
  ) =>
    one<{ id: string }>(
      "insert into public.documents (workspace_id, client_id, matter_id, title, owner_id, created_by, template_id) values ($1, $2, $3, $4, $5, $5, $6) returning id",
      [firm, client, matter, title, owner, from],
    ).then((r) => r.id);
  secret = await insert(ridgeway, walled, "Ridgeway SPA markup", dana, template);
  open = await insert(bellhaven, dispute, "Bellhaven demand", dana, template);
  teamOnly = await insert(bellhaven, lease, "Lease renewal notes", priya, null);
  // The firm's other documents, as a local seed's would be: one behind the wall, one in the open.
  await insert(ridgeway, walled, "Ridgeway board minutes", dana, null);
  await insert(bellhaven, dispute, "Bellhaven chronology", sam, null);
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

  const matter = (id: string) =>
    one<{ number: string; name: string }>("select number, name from public.matters where id = $1", [
      id,
    ]);
  const client = (id: string) =>
    one<{ name: string }>("select name from public.clients where id = $1", [id]).then(
      (c) => c.name,
    );
  const w = await matter(walled);
  ridgewayWords = [ridgeway, walled, await client(ridgeway), w.name, w.number];
  const placed = async (id: string) => {
    const m = await matter(id);
    return `${m.number} · ${m.name}`;
  };
  label = {
    dispute: await placed(dispute),
    lease: await placed(lease),
    bellhaven: await client(bellhaven),
  };
}, 120_000);

describe("documents behind a matter wall", () => {
  it("Priya can't list or read the walled document, its per-person row or its audit lines", async () => {
    // They are there: the server reads her row and the document's two audit lines.
    expect(
      (await pg.query("select 1 from public.document_user_state where document_id = $1", [secret]))
        .rows,
    ).toHaveLength(1);
    expect(
      (
        await pg.query("select action from public.audit_events where target_id = $1 order by id", [
          secret,
        ])
      ).rows,
    ).toEqual([{ action: "document.deleted" }, { action: "document.restored" }]);
    await asUser(pg, priya, async (tx) => {
      expect(await listed(tx, [open, secret])).toEqual([open]);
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
      expect(await listed(tx, [open, secret])).toEqual([open, secret].sort());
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

  it("no audit line Priya reads names a client or matter she can't: moves onto, off and between matters and clients, removals and restores", async () => {
    type Line = {
      target_id: string;
      summary: string;
      detail: unknown;
      matter_id: string | null;
      client_id: string | null;
    };
    await asUser(pg, dana, async (tx) => {
      const make = (client: string | null, matter: string | null, title: string) =>
        one<{ id: string }>(
          "select public.document_create($1, $2, $3, $4, null) as id",
          [firm, client, matter, title],
          tx,
        ).then((r) => r.id);
      const move = (doc: string, client: string | null, matter: string | null) =>
        tx.query("select public.document_move($1, $2, $3)", [doc, client, matter]);
      const removeAndRestore = async (doc: string) => {
        await tx.query("select public.document_remove($1)", [doc]);
        await tx.query("select public.document_restore($1)", [doc]);
      };

      // From an open matter onto the walled one.
      const intoWall = await make(null, dispute, "Into the wall");
      await move(intoWall, null, walled);
      // Off the walled matter onto an open one: removed and restored behind the wall first, and again after.
      const outOfWall = await make(null, walled, "Out of the wall");
      await removeAndRestore(outOfWall);
      await move(outOfWall, null, dispute);
      await removeAndRestore(outOfWall);
      // Off an open matter onto Ridgeway alone, with no matter.
      const toWalledClient = await make(null, dispute, "To the walled client");
      await move(toWalledClient, ridgeway, null);
      // Between the two clients, with no matter, both ways.
      const offWalledClient = await make(ridgeway, null, "Off the walled client");
      await move(offWalledClient, bellhaven, null);
      const ontoWalledClient = await make(bellhaven, null, "Onto the walled client");
      await move(ontoWalledClient, ridgeway, null);
      // Between matters: off the walled one onto the team matter she is on.
      const toTeam = await make(null, walled, "To the team matter");
      await move(toTeam, null, lease);
      // Behind the wall throughout: off the walled matter onto Ridgeway alone, removed and restored.
      const behind = await make(null, walled, "Behind the wall");
      await move(behind, ridgeway, null);
      await removeAndRestore(behind);
      await removeAndRestore(secret);

      // Dana, on both sides of every wall, reads both lines of a move: where it was, and where it went.
      const lines = async (doc: string) =>
        (
          await tx.query<Line>(
            "select target_id, summary, detail, matter_id, client_id from public.audit_events where target_id = $1 and action = 'document.moved' order by id",
            [doc],
          )
        ).rows.map(({ target_id: _, ...line }) => line);
      expect(await lines(toWalledClient)).toEqual([
        {
          summary: `Moved the document To the walled client from ${label.dispute}`,
          detail: { from: { client_id: bellhaven, matter_id: dispute } },
          matter_id: dispute,
          client_id: bellhaven,
        },
        {
          summary: "Moved the document To the walled client to Ridgeway Holdings LLC",
          detail: { to: { client_id: ridgeway, matter_id: null } },
          matter_id: null,
          client_id: ridgeway,
        },
      ]);

      // Priya, in the same moment, reads every document line her walls let her.
      await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [priya]);
      const seen = (
        await tx.query<Line & { action: string }>(
          "select target_id, action, summary, detail, matter_id, client_id from public.audit_events where target_type = 'document' order by id",
        )
      ).rows;
      for (const line of seen) {
        for (const word of ridgewayWords) expect(JSON.stringify(line)).not.toContain(word);
      }
      const of = (doc: string) =>
        seen
          .filter((l) => l.target_id === doc)
          .map((l) => (l.action === "document.moved" ? { ...l, target_id: undefined } : l.action));
      const left = (
        title: string,
        place: string,
        from: { client_id: string; matter_id: string | null },
      ) => ({
        target_id: undefined,
        action: "document.moved",
        summary: `Moved the document ${title} from ${place}`,
        detail: { from },
        matter_id: from.matter_id,
        client_id: from.client_id,
      });
      const went = (
        title: string,
        place: string,
        to: { client_id: string; matter_id: string | null },
      ) => ({
        target_id: undefined,
        action: "document.moved",
        summary: `Moved the document ${title} to ${place}`,
        detail: { to },
        matter_id: to.matter_id,
        client_id: to.client_id,
      });
      // She reads that a document left a place she can see, never where it went behind the wall.
      expect(of(intoWall)).toEqual([
        left("Into the wall", label.dispute, { client_id: bellhaven, matter_id: dispute }),
      ]);
      expect(of(toWalledClient)).toEqual([
        left("To the walled client", label.dispute, { client_id: bellhaven, matter_id: dispute }),
      ]);
      expect(of(ontoWalledClient)).toEqual([
        left("Onto the walled client", label.bellhaven, { client_id: bellhaven, matter_id: null }),
      ]);
      // She reads that a document came to a place she can see, never where from.
      expect(of(outOfWall)).toEqual([
        went("Out of the wall", label.dispute, { client_id: bellhaven, matter_id: dispute }),
        "document.deleted",
        "document.restored",
      ]);
      expect(of(offWalledClient)).toEqual([
        went("Off the walled client", label.bellhaven, { client_id: bellhaven, matter_id: null }),
      ]);
      expect(of(toTeam)).toEqual([
        went("To the team matter", label.lease, { client_id: bellhaven, matter_id: lease }),
      ]);
      // And nothing of what stays behind the wall.
      expect(of(behind)).toEqual([]);
      expect(of(secret)).toEqual([]);
    });
  });
});

describe("documents on a team matter", () => {
  it("Sam, not on the Bellhaven lease renewal's team, can't list, read or touch its document: each call fails as for a missing one", async () => {
    await asUser(pg, sam, async (tx) => {
      expect(await listed(tx, [open, teamOnly])).toEqual([open]);
      expect(
        (await tx.query("select 1 from public.documents where id = $1", [teamOnly])).rows,
      ).toHaveLength(0);
    });
    for (const [what, sql, params] of calls) {
      expect(await as(sam, sql, params(teamOnly)), what).toBe("P0002");
      expect(await as(sam, sql, params(MISSING)), what).toBe("P0002");
    }
    const create = "select public.document_create($1, null, $2, 'Notes', null)";
    expect(await as(sam, create, [firm, lease])).toBe("23503");
    expect(await as(sam, create, [firm, MISSING])).toBe("23503");
    // Priya, on its team, and Dana, the firm's owner and on it too, read it.
    for (const who of [priya, dana]) {
      await asUser(pg, who, async (tx) => {
        expect(await listed(tx, [teamOnly])).toEqual([teamOnly]);
      });
    }
  });
});

describe("what a wall leaves out", () => {
  it("a template's uses count only the documents the reader can see: the walled one isn't Priya's to count", async () => {
    for (const [who, uses] of [
      [priya, 1],
      [dana, 2],
    ] as const) {
      await asUser(pg, who, async (tx) => {
        expect(
          (
            await tx.query(
              "select uses from public.document_template_uses where template_id = $1",
              [template],
            )
          ).rows,
          who,
        ).toEqual([{ uses }]);
      });
    }
  });

  it("an anonymous caller may call every document function and is refused inside (42501), reaching no document", async () => {
    const all: [string, string, (doc: string) => unknown[]][] = [
      ...calls,
      [
        "create",
        "select public.document_create($1, $2, $3, 'Theirs', null)",
        () => [firm, bellhaven, dispute],
      ],
    ];
    for (const [what, sql, params] of all) {
      expect(await outcome(asAnon(pg, (tx) => tx.query(sql, params(open)))), what).toBe("42501");
    }
    expect(
      await one("select title, deleted_at, revision from public.documents where id = $1", [open]),
    ).toEqual({ title: "Bellhaven demand", deleted_at: null, revision: 0 });
    expect(
      (await pg.query("select 1 from public.documents where title = 'Theirs'", [])).rows,
    ).toHaveLength(0);
  });
});
