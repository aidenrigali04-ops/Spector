import { markupToDoc } from "@spector/core/agreements";
import { beforeAll, describe, expect, it } from "vitest";
import type { Queryable } from "../src/types";
import { createTestDb, createUser, testSpectorDb, type TestPg } from "./harness";

/*
 * Sending and signing (Agreements, slice 3): only a lawyer sends a ready draft; the outbox holds what would be
 * emailed; the signing functions are the server's alone; signers consent, sign in order, and the last one completes
 * it. Hale & Ortiz LLP is synthetic; every name is invented.
 */
const RACHEL = "00000000-0000-4000-8000-0000000000b1"; // owner
const PRIYA = "00000000-0000-4000-8000-0000000000b2"; // paralegal, off the walled matter
const SAM = "00000000-0000-4000-8000-0000000000b3"; // attorney

let db: TestPg;
let firm: string;
let acme: string;
let bluefin: string;
let walledMatter: string;

async function one<T>(sql: string, params: unknown[] = [], on: Queryable = db): Promise<T> {
  const r = await on.query<T>(sql, params);
  return r.rows[0]!;
}

/** Whether a visitor (anon) may execute a function, read from the grants. */
async function visitorMay(fn: string): Promise<boolean> {
  return (await one<{ ok: boolean }>("select has_function_privilege('anon', $1, 'execute') as ok", [fn])).ok;
}
const id = async (sql: string, params: unknown[], on: Queryable = db) => (await one<{ id: string }>(sql, params, on)).id;
const asUser = <T>(user: string, fn: (tx: Queryable) => Promise<T>) => testSpectorDb(db).asMember(user, fn);

async function refused(p: Promise<unknown>): Promise<Error & { code?: string; hint?: string }> {
  return p.then(
    () => {
      throw new Error("expected a refusal");
    },
    (e: Error & { code?: string; hint?: string }) => e,
  );
}

const BODY = "# Engagement\n\nFor {{Client.Name}}.\n\n[[signature:client]] [[date:client]]\n\n[[signature:firm]] [[text:firm:Bar number]]";

/** A draft with a body, values and recipients, made as `user` the way the server makes one. */
async function ready(
  user: string,
  opts: { order?: boolean; matter?: string; client?: string; variables?: Record<string, string>; recipients?: [string, string, string | null, string][] } = {},
) {
  const doc = markupToDoc(BODY);
  return asUser(user, async (tx) => {
    const ag = await id(
      `insert into public.agreements (workspace_id, client_id, matter_id, title, content, variables, signing_order)
       values ($1, $2, $3, 'Engagement letter', $4::jsonb, $5::jsonb, $6) returning id`,
      [firm, opts.client ?? acme, opts.matter ?? null, JSON.stringify(doc), JSON.stringify(opts.variables ?? { "Client.Name": "Acme Corp" }), opts.order ?? true],
      tx,
    );
    const people = opts.recipients ?? [
      ["Ada Moss", "ada@acme.example", "client", "signer"],
      ["Rachel Lee", "rachel.lee@haleortiz.example", "firm", "signer"],
    ];
    let n = 0;
    for (const [name, email, roleKey, role] of people) {
      n += 1;
      await tx.query(
        `insert into public.agreement_recipients (agreement_id, workspace_id, name, email, role, role_key, signing_order)
         values ($1, $2, $3, $4, $5, $6, $7)`,
        [ag, firm, name, email, role, roleKey, n],
      );
    }
    return ag;
  });
}

const send = (user: string, ag: string, ...rest: unknown[]) =>
  asUser(user, (tx) => tx.query<{ r: { status: string; opened: number; hash: string } }>("select public.send_agreement($1) as r", [ag, ...rest]));

/** The token in a recipient's latest request: what the outbox's link carries. */
async function tokenFor(ag: string, email: string): Promise<string> {
  const m = await one<{ link_path: string }>(
    "select link_path from public.agreement_outbox where agreement_id = $1 and to_email = $2 and kind = 'request' order by created_at desc limit 1",
    [ag, email],
  );
  return m.link_path.replace("/sign/", "");
}

/** The server's calls, as the page makes them: no member, the visitor's IP and browser. */
const server = {
  open: (token: string) => one<{ r: Record<string, any> | null }>("select public.agreement_for_signing($1) as r", [token]).then((x) => x.r),
  viewed: (token: string) => db.query("select public.agreement_signing_viewed($1, '203.0.113.9', 'Test browser')", [token]),
  sign: (token: string, values: object, consent = true) =>
    db.query("select public.agreement_sign($1, $2::jsonb, $3, '203.0.113.9', 'Test browser') as r", [token, JSON.stringify(values), consent]),
  decline: (token: string, reason: string) => db.query("select public.agreement_decline($1, $2, '203.0.113.9', 'Test browser')", [token, reason]),
};

const signature = (text: string) => ({ method: "typed", text });

beforeAll(async () => {
  db = await createTestDb();
  await createUser(db, RACHEL, "rachel.lee@haleortiz.example");
  await createUser(db, PRIYA, "priya.shah@haleortiz.example");
  await createUser(db, SAM, "sam.ortiz@haleortiz.example");
  await db.query("update public.profiles set display_name = 'Rachel Lee' where id = $1", [RACHEL]);
  firm = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id", [RACHEL]);
  await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'paralegal'), ($1, $3, 'attorney')", [firm, PRIYA, SAM]);
  const client = (name: string) =>
    id("insert into public.clients (workspace_id, kind, name, created_by) values ($1, 'organization', $2, $3) returning id", [firm, name, RACHEL]);
  acme = await client("Acme Corp");
  bluefin = await client("Bluefin Ltd");
  walledMatter = await id(
    "insert into public.matters (workspace_id, client_id, number, name, access, lead_id, created_by) values ($1, $2, '2002.001', 'Bluefin acquisition', 'walled', $3, $3) returning id",
    [firm, bluefin, RACHEL],
  );
}, 60_000);

describe("sending", () => {
  it("only a lawyer sends", async () => {
    const ag = await ready(PRIYA);
    const e = await refused(send(PRIYA, ag));
    expect(e.code).toBe("42501");
    expect((await one<{ status: string }>("select status from public.agreements where id = $1", [ag])).status).toBe("draft");
  });

  it("refuses a draft that isn't ready, saying what's missing", async () => {
    const reason = async (ag: string) => {
      const e = await refused(send(SAM, ag));
      expect(e.hint).toBe("agreement_not_ready");
      return e.message;
    };
    expect(await reason(await ready(SAM, { recipients: [] }))).toBe("Add someone who signs.");
    expect(await reason(await ready(SAM, { recipients: [["Ada Moss", "ada@acme.example", "client", "signer"]] }))).toBe(
      "No recipient signs as firm, who has fields to fill.",
    );
    expect(
      await reason(
        await ready(SAM, {
          recipients: [
            ["Ada Moss", "ada@acme.example", "client", "signer"],
            ["Rachel Lee", "rachel.lee@haleortiz.example", "firm", "signer"],
            ["Bo Chen", "bo@acme.example", null, "signer"],
          ],
        }),
      ),
    ).toBe("Bo Chen has nothing to sign: place a field for them.");
    expect(await reason(await ready(SAM, { variables: {} }))).toBe("Client.Name is empty.");
  });

  it("freezes what was sent with its hash, opens the first signer's link and writes the outbox", async () => {
    const ag = await ready(SAM);
    const r = (await send(SAM, ag)).rows[0]!.r;
    expect(r).toMatchObject({ status: "sent", opened: 1 });
    expect(r.hash).toMatch(/^[0-9a-f]{64}$/);
    const a = await one<{ status: string; sent_by: string; sent_content: { content: unknown; variables: unknown }; expires_at: string }>(
      "select status, sent_by, sent_content, expires_at from public.agreements where id = $1",
      [ag],
    );
    expect(a.status).toBe("sent");
    expect(a.sent_by).toBe(SAM);
    expect(a.sent_content.variables).toEqual({ "Client.Name": "Acme Corp" });
    expect(new Date(a.expires_at).getTime()).toBeGreaterThan(Date.now() + 29 * 86400_000);

    const recipients = await db.query<{ email: string; status: string; token_hash: string | null }>(
      "select email, status, token_hash from public.agreement_recipients where agreement_id = $1 order by signing_order",
      [ag],
    );
    expect(recipients.rows.map((x) => [x.email, x.status, x.token_hash !== null])).toEqual([
      ["ada@acme.example", "sent", true],
      ["rachel.lee@haleortiz.example", "pending", false],
    ]);
    const outbox = await asUser(SAM, (tx) =>
      tx.query<{ kind: string; to_email: string; subject: string; link_path: string }>("select kind, to_email, subject, link_path from public.agreement_outbox where agreement_id = $1", [ag]),
    );
    expect(outbox.rows).toHaveLength(1);
    expect(outbox.rows[0]).toMatchObject({ kind: "request", to_email: "ada@acme.example", subject: "Please sign: Engagement letter" });
    expect(outbox.rows[0]!.link_path).toMatch(/^\/sign\/[0-9a-f]{64}$/);

    const again = await refused(send(SAM, ag));
    expect(again.hint).toBe("agreement_not_draft");
    const kinds = await db.query<{ kind: string }>("select kind from public.agreement_events where agreement_id = $1 order by id", [ag]);
    expect(kinds.rows.map((k) => k.kind)).toEqual(["created", "sent"]);
    const audit = await db.query<{ action: string }>("select action from public.audit_events where target_id = $1 order by id", [ag]);
    expect(audit.rows.map((x) => x.action)).toContain("agreement.sent");
  });

  it("an agreement behind a wall can't be sent, and its outbox stays hidden, by someone off the matter", async () => {
    const ag = await ready(RACHEL, { client: bluefin, matter: walledMatter });
    await send(RACHEL, ag);
    const seen = await asUser(PRIYA, (tx) => tx.query("select 1 from public.agreement_outbox where agreement_id = $1", [ag]));
    expect(seen.rows).toHaveLength(0);
    const m = await one<{ id: string }>("select id from public.agreement_outbox where agreement_id = $1", [ag]);
    const e = await refused(asUser(PRIYA, (tx) => tx.query("select public.agreement_outbox_handled($1, 'copied')", [m.id])));
    expect(e.hint).toBe("agreement_not_found");
    const sent = await refused(asUser(PRIYA, (tx) => tx.query("select public.send_agreement($1)", [ag])));
    expect(sent.hint).toBe("agreement_not_found");
  });
});

describe("signing", () => {
  it("is the server's alone: a member or a visitor calling the functions is refused", async () => {
    const ag = await ready(SAM);
    await send(SAM, ag);
    const token = await tokenFor(ag, "ada@acme.example");
    for (const run of [
      (tx: Queryable) => tx.query("select public.agreement_for_signing($1)", [token]),
      (tx: Queryable) => tx.query("select public.agreement_sign($1, '{}'::jsonb, true)", [token]),
      (tx: Queryable) => tx.query("select public.agreement_decline($1, 'no')", [token]),
      (tx: Queryable) => tx.query("select private.agreement_by_token($1)", [token]),
      (tx: Queryable) => tx.query("select private.agreement_open_links(a, $2) from public.agreements a where a.id = $1", [ag, SAM]),
    ]) {
      expect((await refused(asUser(SAM, run))).code).toBe("42501");
    }
    // A visitor can't run it at all. Asked of the grants, not by calling it: a call the database refuses for want
    // of EXECUTE crashes the Supabase image's backend (supabase/tests/record-work-crash-probe.sh).
    expect(await visitorMay("public.agreement_for_signing(text)")).toBe(false);
  });

  it("tells a client who signs, never the firm's approver or who is copied; the firm's own see everyone", async () => {
    const ag = await ready(SAM, {
      order: false,
      recipients: [
        ["Ada Moss", "ada@acme.example", "client", "signer"],
        ["Rachel Lee", "Rachel.Lee@haleortiz.example", "firm", "signer"],
        ["Priya Shah", "priya.shah@haleortiz.example", null, "approver"],
        ["Omar Reyes", "omar@acmecounsel.example", null, "approver"],
        ["Records", "records@haleortiz.example", null, "cc"],
      ],
    });
    await send(SAM, ag);
    const names = async (email: string) => {
      const view = await server.open(await tokenFor(ag, email));
      return (view!.recipients as { name: string }[]).map((r) => r.name);
    };
    expect(await names("ada@acme.example")).toEqual(["Ada Moss", "Rachel Lee", "Omar Reyes"]);
    // The client's own counsel, approving, sees what the client does.
    expect(await names("omar@acmecounsel.example")).toEqual(["Ada Moss", "Rachel Lee", "Omar Reyes"]);
    // Someone at the firm sees them all, whatever case their email was added in.
    expect(await names("Rachel.Lee@haleortiz.example")).toEqual(["Ada Moss", "Rachel Lee", "Priya Shah", "Omar Reyes", "Records"]);
  });

  it("goes in order, each signer consenting and signing their own fields, and the last one completes it", async () => {
    const ag = await ready(SAM);
    await send(SAM, ag);
    const ada = await tokenFor(ag, "ada@acme.example");
    expect(await server.open("f".repeat(64))).toBeNull();

    const page = await server.open(ada);
    expect(page!.me).toMatchObject({ name: "Ada Moss", role_key: "client", status: "sent", turn: true });
    expect(page!.agreement).toMatchObject({ title: "Engagement letter", status: "sent" });
    expect(page!.firm).toMatchObject({ name: "Hale & Ortiz LLP" });

    await server.viewed(ada);
    await server.viewed(ada);
    expect((await one<{ status: string }>("select status from public.agreements where id = $1", [ag])).status).toBe("viewed");

    const noConsent = await refused(server.sign(ada, { "signature-client-1": signature("Ada Moss") }, false));
    expect(noConsent.hint).toBe("signing_consent");
    const unsigned = await refused(server.sign(ada, {}));
    expect(unsigned.hint).toBe("signing_incomplete");

    // Her values for the firm's fields are ignored; her date is the database's.
    await server.sign(ada, { "signature-client-1": signature("Ada Moss"), "date-client-1": "1999-01-01", "text-firm-1": "forged" });
    const mine = await db.query<{ field_id: string; value: string; method: string | null }>(
      "select field_id, value, method from public.agreement_field_values where agreement_id = $1 order by field_id",
      [ag],
    );
    expect(mine.rows.map((v) => v.field_id)).toEqual(["date-client-1", "signature-client-1"]);
    expect(mine.rows[0]!.value).not.toBe("1999-01-01");
    expect(mine.rows[1]).toMatchObject({ value: "Ada Moss", method: "typed" });
    expect((await refused(server.sign(ada, { "signature-client-1": signature("Again") }))).hint).toBe("signing_done");

    // Rachel's link opened when Ada finished.
    const rachel = await tokenFor(ag, "rachel.lee@haleortiz.example");
    expect((await refused(server.sign(rachel, { "signature-firm-1": signature("Rachel Lee") }))).hint).toBe("signing_incomplete");
    await server.sign(rachel, {
      "signature-firm-1": { method: "drawn", image: "data:image/png;base64,iVBORw0KGgo=" },
      "text-firm-1": "BAR-12345",
    });

    const done = await one<{ status: string; completed_at: string | null; content_hash: string }>(
      "select status, completed_at, content_hash from public.agreements where id = $1",
      [ag],
    );
    expect(done.status).toBe("completed");
    expect(done.completed_at).not.toBeNull();
    expect(done.content_hash).toMatch(/^[0-9a-f]{64}$/);
    const trail = await db.query<{ kind: string; ip: string | null; actor_label: string | null }>(
      "select kind, ip, actor_label from public.agreement_events where agreement_id = $1 order by id",
      [ag],
    );
    expect(trail.rows.map((t) => t.kind)).toEqual(["created", "sent", "viewed", "signed", "signed", "completed"]);
    expect(trail.rows[3]).toMatchObject({ ip: "203.0.113.9", actor_label: "Ada Moss (ada@acme.example)" });
    const completed = await db.query<{ to_email: string; link_path: string | null }>(
      "select to_email, link_path from public.agreement_outbox where agreement_id = $1 and kind = 'completed' order by to_email",
      [ag],
    );
    // Ada's own link opens the signed copy. Rachel is a member: she sees it in Spector, so nothing is queued for her.
    expect(completed.rows.map((m) => m.to_email)).toEqual(["ada@acme.example"]);
    expect(completed.rows.map((m) => m.link_path)).toEqual([`/sign/${ada}`]);
    const finished = await one<{ details: { hash: string; sent_hash: string } }>(
      "select details from public.agreement_events where agreement_id = $1 and kind = 'completed'",
      [ag],
    );
    expect(finished.details.hash).toBe(done.content_hash);
    expect(finished.details.sent_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(finished.details.sent_hash).not.toBe(done.content_hash);
    expect((await refused(server.decline(rachel, "too late"))).hint).toBe("signing_closed");
  });

  it("a later signer waits their turn", async () => {
    const ag = await ready(SAM, { order: false });
    await send(SAM, ag);
    // Order off: both links open at once.
    const outbox = await db.query("select 1 from public.agreement_outbox where agreement_id = $1 and kind = 'request'", [ag]);
    expect(outbox.rows).toHaveLength(2);
    const ordered = await ready(SAM);
    await send(SAM, ordered);
    // Order on, Rachel has no link yet, and the database won't open one out of turn.
    const open = () =>
      db.query(
        "update public.agreement_recipients set status = 'sent', token_hash = private.agreement_token_hash($2) where agreement_id = $1 and role_key = 'firm'",
        [ordered, "a".repeat(64)],
      );
    expect((await refused(open())).hint).toBe("signing_out_of_turn");
    // Forced open anyway (the guard off), signing still checks the turn.
    await db.query("alter table public.agreement_recipients disable trigger agreement_recipients_in_turn");
    try {
      await open();
    } finally {
      await db.query("alter table public.agreement_recipients enable trigger agreement_recipients_in_turn");
    }
    const e = await refused(server.sign("a".repeat(64), { "signature-firm-1": signature("Rachel Lee"), "text-firm-1": "B-1" }));
    expect(e.hint).toBe("signing_not_turn");
    expect((await server.open("a".repeat(64)))!.me.turn).toBe(false);
  });

  it("each party has one signer, and a group in the order opens only when the one before is done", async () => {
    const e = await refused(
      ready(SAM, {
        recipients: [
          ["Ada Moss", "ada@acme.example", "client", "signer"],
          ["Bo Moss", "bo@acme.example", "client", "signer"],
        ],
      }),
    );
    expect(e.code).toBe("23505");
    // postgres.js (real Postgres) names it constraint_name; PGlite names it constraint.
    const named = e as { constraint_name?: string; constraint?: string };
    expect(named.constraint_name ?? named.constraint).toBe("agreement_recipients_signer_role_idx");

    // An approver tied with Ada at 1: Rachel (2) waits for both, not just the first to finish.
    const ag = await ready(SAM, {
      recipients: [
        ["Ada Moss", "ada@acme.example", "client", "signer"],
        ["Lee Park", "lee@acme.example", null, "approver"],
        ["Rachel Lee", "rachel.lee@haleortiz.example", "firm", "signer"],
      ],
    });
    await db.query("update public.agreement_recipients set signing_order = 1 where agreement_id = $1 and role = 'approver'", [ag]);
    await send(SAM, ag);
    await server.sign(await tokenFor(ag, "lee@acme.example"), {});
    const early = await db.query("select 1 from public.agreement_outbox where agreement_id = $1 and to_email = $2", [ag, "rachel.lee@haleortiz.example"]);
    expect(early.rows).toHaveLength(0);
    // Approving twice (a double click) is refused, not logged twice.
    expect((await refused(server.sign(await tokenFor(ag, "lee@acme.example"), {}))).hint).toBe("signing_done");
    await server.sign(await tokenFor(ag, "ada@acme.example"), { "signature-client-1": signature("Ada Moss") });
    expect(await tokenFor(ag, "rachel.lee@haleortiz.example")).toMatch(/^[0-9a-f]{64}$/);
    const approvals = await db.query("select 1 from public.agreement_events where agreement_id = $1 and kind = 'approved'", [ag]);
    expect(approvals.rows).toHaveLength(1);
  });

  it("a decline needs a reason and closes the agreement for everyone", async () => {
    const ag = await ready(SAM, { order: false });
    await send(SAM, ag);
    const ada = await tokenFor(ag, "ada@acme.example");
    expect((await refused(server.decline(ada, "  "))).hint).toBe("signing_reason");
    await server.decline(ada, "The retainer is too high.");
    const a = await one<{ status: string }>("select status from public.agreements where id = $1", [ag]);
    expect(a.status).toBe("declined");
    const rachel = await tokenFor(ag, "rachel.lee@haleortiz.example");
    expect((await refused(server.sign(rachel, { "signature-firm-1": signature("Rachel Lee"), "text-firm-1": "B-1" }))).hint).toBe("signing_closed");
    const ev = await one<{ details: { reason: string } }>("select details from public.agreement_events where agreement_id = $1 and kind = 'declined'", [ag]);
    expect(ev.details.reason).toBe("The retainer is too high.");
  });

  it("an agreement past its expiry expires when its link is opened", async () => {
    const ag = await ready(SAM);
    await send(SAM, ag);
    await db.query("update public.agreements set expires_at = now() - interval '1 minute' where id = $1", [ag]);
    const ada = await tokenFor(ag, "ada@acme.example");
    expect((await server.open(ada))!.agreement.status).toBe("expired");
    expect((await refused(server.sign(ada, { "signature-client-1": signature("Ada Moss") }))).hint).toBe("signing_closed");
  });
});

describe("the outbox", () => {
  it("a member marks a message sent on; copying a link is on the trail", async () => {
    const ag = await ready(SAM);
    await send(SAM, ag);
    const m = await one<{ id: string }>("select id from public.agreement_outbox where agreement_id = $1", [ag]);
    await asUser(PRIYA, (tx) => tx.query("select public.agreement_outbox_handled($1, 'copied')", [m.id]));
    await asUser(SAM, (tx) => tx.query("select public.agreement_outbox_handled($1, 'mailed')", [m.id]));
    const after = await one<{ handled_how: string; handled_by: string }>("select handled_how, handled_by from public.agreement_outbox where id = $1", [m.id]);
    expect(after).toEqual({ handled_how: "mailed", handled_by: PRIYA });
    const copied = await one<{ actor_label: string }>("select actor_label from public.agreement_events where agreement_id = $1 and kind = 'link_copied'", [ag]);
    expect(copied.actor_label).toBe("priya.shah");
    const write = await refused(asUser(SAM, (tx) => tx.query("update public.agreement_outbox set to_email = 'x@y.example' where id = $1", [m.id])));
    expect(write.code).toBe("42501");
  });
});
