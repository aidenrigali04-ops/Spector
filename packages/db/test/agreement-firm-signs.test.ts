import { markupToDoc } from "@spector/core/agreements";
import { beforeAll, describe, expect, it } from "vitest";
import type { Queryable } from "../src/types";
import { createTestDb, createUser, testSpectorDb, type TestPg } from "./harness";

/*
 * The firm signs in Spector (Agreements, slice 6): a recipient who is a member signs from the agreement's page, so
 * their request is kept as "signs in Spector" and nothing else is queued for them; a lawyer who signs can sign
 * first as they send, and the client's link opens only once they have. Hale & Ortiz LLP is synthetic; every name
 * is invented.
 */
const RACHEL = "00000000-0000-4000-8000-0000000000c1"; // owner
const PRIYA = "00000000-0000-4000-8000-0000000000c2"; // paralegal, off the walled matter
const SAM = "00000000-0000-4000-8000-0000000000c3"; // attorney
const ELLIS = "00000000-0000-4000-8000-0000000000c4"; // at another firm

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
const WITH_GUARANTOR = `${BODY}\n\n[[signature:guarantor]]`;
const ADA: [string, string, string, string] = ["Ada Moss", "ada@acme.example", "client", "signer"];
const SAM_SIGNS: [string, string, string, string] = ["Sam Ortiz", "Sam.Ortiz@haleortiz.example", "firm", "signer"];
const RACHEL_SIGNS: [string, string, string, string] = ["Rachel Lee", "rachel.lee@haleortiz.example", "firm", "signer"];
const BO: [string, string, string, string] = ["Bo Reyes", "bo@acme.example", "guarantor", "signer"];
const PRIYA_SIGNS: [string, string, string, string] = ["Priya Shah", "priya.shah@haleortiz.example", "firm", "signer"];

/** A draft ready to send, made as `user`, with its recipients in the order given. */
async function ready(
  user: string,
  opts: { order?: boolean; matter?: string; client?: string; body?: string; recipients?: [string, string, string, string][] } = {},
) {
  return asUser(user, async (tx) => {
    const ag = await id(
      `insert into public.agreements (workspace_id, client_id, matter_id, title, content, variables, signing_order)
       values ($1, $2, $3, 'Engagement letter', $4::jsonb, '{"Client.Name": "Acme Corp"}'::jsonb, $5) returning id`,
      [firm, opts.client ?? acme, opts.matter ?? null, JSON.stringify(markupToDoc(opts.body ?? BODY)), opts.order ?? true],
      tx,
    );
    let n = 0;
    for (const [name, email, roleKey, role] of opts.recipients ?? [ADA, SAM_SIGNS]) {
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

type Sent = { status: string; opened: number; hash: string; expires_at: string; sign_path?: string };
const send = (user: string, ag: string, signFirst = false) =>
  asUser(user, (tx) => one<{ r: Sent }>("select public.send_agreement($1, p_sign_first => $2) as r", [ag, signFirst], tx)).then((x) => x.r);
const signInApp = (user: string, ag: string) =>
  asUser(user, (tx) => one<{ r: { link_path: string; recipient_id: string; role: string } }>("select public.agreement_sign_in_app($1) as r", [ag], tx)).then(
    (x) => x.r,
  );

// Text orders are byte-wise (collate "C"), as PGlite's are: real Postgres would put "ada@" before "Sam.Ortiz@".
const requests = (ag: string) =>
  db
    .query<{ to_email: string; link_path: string; handled_at: string | null; handled_how: string | null; handled_by: string | null }>(
      "select to_email, link_path, handled_at, handled_how, handled_by from public.agreement_outbox where agreement_id = $1 and kind = 'request' order by created_at, to_email collate \"C\"",
      [ag],
    )
    .then((r) => r.rows);
const notices = (ag: string, kind: string) =>
  db
    .query<{ to_email: string }>("select to_email from public.agreement_outbox where agreement_id = $1 and kind = $2 order by to_email collate \"C\"", [ag, kind])
    .then((r) => r.rows.map((m) => m.to_email));
const order = (ag: string) =>
  db
    .query<{ email: string; signing_order: number; status: string }>(
      "select email, signing_order, status from public.agreement_recipients where agreement_id = $1 order by signing_order, email collate \"C\"",
      [ag],
    )
    .then((r) => r.rows.map((x) => [x.email.toLowerCase(), x.signing_order, x.status]));
const tokenOf = (path: string) => path.replace("/sign/", "");

const server = {
  sign: (token: string, values: object) =>
    db.query("select public.agreement_sign($1, $2::jsonb, true, '203.0.113.9', 'Test browser') as r", [token, JSON.stringify(values)]),
};
const adaSigns = async (ag: string) => {
  const ada = (await requests(ag)).find((m) => m.to_email === "ada@acme.example")!;
  return server.sign(tokenOf(ada.link_path), { "signature-client-1": { method: "typed", text: "Ada Moss" } });
};
const firmSigns = (path: string, name: string) =>
  server.sign(tokenOf(path), { "signature-firm-1": { method: "typed", text: name }, "text-firm-1": "BAR-12345" });

beforeAll(async () => {
  db = await createTestDb();
  await createUser(db, RACHEL, "rachel.lee@haleortiz.example");
  await createUser(db, PRIYA, "priya.shah@haleortiz.example");
  await createUser(db, SAM, "sam.ortiz@haleortiz.example");
  firm = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id", [RACHEL]);
  await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'paralegal'), ($1, $3, 'attorney')", [firm, PRIYA, SAM]);
  const client = (name: string) =>
    id("insert into public.clients (workspace_id, kind, name, created_by) values ($1, 'organization', $2, $3) returning id", [firm, name, RACHEL]);
  acme = await client("Acme Corp");
  bluefin = await client("Bluefin Ltd");
  walledMatter = await id(
    "insert into public.matters (workspace_id, client_id, number, name, access, lead_id, created_by) values ($1, $2, '4004.001', 'Bluefin acquisition', 'walled', $3, $3) returning id",
    [firm, bluefin, RACHEL],
  );
}, 60_000);

describe("someone at the firm signs in Spector", () => {
  it("keeps their request as signing in Spector, so it never waits to be passed on", async () => {
    const ag = await ready(SAM, { order: false });
    expect((await send(SAM, ag)).opened).toBe(2);
    expect(await requests(ag)).toEqual([
      expect.objectContaining({ to_email: "Sam.Ortiz@haleortiz.example", handled_how: "in_app", handled_by: SAM }),
      expect.objectContaining({ to_email: "ada@acme.example", handled_at: null, handled_how: null }),
    ]);
    expect((await requests(ag))[0]!.handled_at).not.toBeNull();
  });

  it("queues no reminder, void notice or signed copy for them", async () => {
    const ag = await ready(SAM, { order: false, recipients: [ADA, RACHEL_SIGNS] });
    await send(SAM, ag);
    expect(await asUser(SAM, (tx) => one<{ n: number }>("select public.remind_agreement($1) as n", [ag], tx))).toEqual({ n: 1 });
    expect(await notices(ag, "reminder")).toEqual(["ada@acme.example"]);
    // Even a notice written straight to them isn't queued.
    await db.query(
      "insert into public.agreement_outbox (agreement_id, workspace_id, recipient_id, kind, to_name, to_email, subject, body) select $1, $2, id, 'voided', name, email, 'Voided', 'Withdrawn' from public.agreement_recipients where agreement_id = $1",
      [ag, firm],
    );
    expect(await notices(ag, "voided")).toEqual(["ada@acme.example"]);

    const done = await ready(SAM, { order: false, recipients: [ADA, RACHEL_SIGNS] });
    await send(SAM, done);
    await adaSigns(done);
    await firmSigns((await signInApp(RACHEL, done)).link_path, "Rachel Lee");
    expect((await one<{ status: string }>("select status from public.agreements where id = $1", [done])).status).toBe("completed");
    expect(await notices(done, "completed")).toEqual(["ada@acme.example"]);
  });

  it("knows a member by their email, whatever its case, and only inside their own firm", async () => {
    await createUser(db, ELLIS, "ellis.ward@elsewhere.example");
    await db.query("insert into public.workspaces (kind, name, created_by) values ('org', 'Elsewhere LLP', $1)", [ELLIS]);
    const ag = await ready(SAM);
    const member = (email: string) =>
      one<{ m: string | null }>("select private.agreement_recipient_member($1, $2) as m", [ag, email]).then((x) => x.m);
    expect(await member("SAM.ORTIZ@haleortiz.example")).toBe(SAM);
    expect(await member("ada@acme.example")).toBeNull();
    expect(await member("ellis.ward@elsewhere.example")).toBeNull();
  });

  it("a member walled off its matter signs by link, like anyone outside the firm", async () => {
    const walled = await ready(RACHEL, { matter: walledMatter, client: bluefin, recipients: [ADA, PRIYA_SIGNS], order: false });
    await send(RACHEL, walled);
    expect(await requests(walled)).toEqual([
      expect.objectContaining({ to_email: "ada@acme.example", handled_how: null }),
      expect.objectContaining({ to_email: "priya.shah@haleortiz.example", handled_at: null, handled_how: null }),
    ]);
    expect(await asUser(RACHEL, (tx) => tx.query("select private.agreement_in_app_recipients($1) as id", [walled]).then((r) => r.rows))).toEqual([]);
    // On the team, they sign in Spector.
    const open = await ready(RACHEL, { client: acme, recipients: [ADA, PRIYA_SIGNS], order: false });
    await send(RACHEL, open);
    expect((await requests(open)).find((m) => m.to_email === "priya.shah@haleortiz.example")?.handled_how).toBe("in_app");
    const inApp = await asUser(RACHEL, (tx) => tx.query<{ id: string }>("select private.agreement_in_app_recipients($1) as id", [open]).then((r) => r.rows));
    expect(inApp).toHaveLength(1);
    // Someone who can't see the agreement learns nothing from it.
    expect(await asUser(PRIYA, (tx) => tx.query("select private.agreement_in_app_recipients($1) as id", [walled]).then((r) => r.rows))).toEqual([]);
  });

  it("reads a matter for a member exactly as the walls do for them", async () => {
    const team = await id(
      "insert into public.matters (workspace_id, client_id, number, name, access, lead_id, created_by) values ($1, $2, '4004.002', 'Bluefin financing', 'team', $3, $3) returning id",
      [firm, bluefin, SAM],
    );
    const matters = (await db.query<{ id: string }>("select id from public.matters where workspace_id = $1", [firm])).rows.map((m) => m.id);
    expect(matters).toEqual(expect.arrayContaining([walledMatter, team]));
    for (const member of [RACHEL, PRIYA, SAM]) {
      for (const matter of matters) {
        const theirs = await asUser(member, (tx) => one<{ ok: boolean }>("select private.can_read_matter($1) as ok", [matter], tx));
        const ours = await one<{ ok: boolean }>("select private.agreement_member_reads_matter($1, $2) as ok", [member, matter]);
        expect([member, matter, ours.ok]).toEqual([member, matter, theirs.ok]);
      }
    }
  });

  it("the helpers are the database's own: a member can't ask who's at a firm, or who signs", async () => {
    const ag = await ready(SAM);
    expect((await refused(asUser(SAM, (tx) => tx.query("select private.agreement_recipient_member($1, 'x@y.example')", [ag])))).code).toBe("42501");
    expect((await refused(asUser(SAM, (tx) => tx.query("select private.agreement_member_reads_matter($1, $2)", [RACHEL, walledMatter])))).code).toBe("42501");
    expect(
      (await refused(asUser(SAM, (tx) => tx.query("select private.agreement_my_recipient(a, $2) from public.agreements a where a.id = $1", [ag, SAM])))).code,
    ).toBe("42501");
    expect(
      (
        await refused(
          asUser(SAM, (tx) => tx.query("select private.agreement_notify_turn(null::public.agreement_outbox, $1)", [RACHEL])),
        )
      ).code,
    ).toBe("42501");
  });

  it("marking a message passed on leaves a request kept for someone at the firm as it was", async () => {
    const ag = await ready(RACHEL, { order: false });
    await send(RACHEL, ag);
    const sams = await one<{ id: string }>("select id from public.agreement_outbox where agreement_id = $1 and to_email ilike 'sam.ortiz@%'", [ag]);
    await asUser(RACHEL, (tx) => tx.query("select public.agreement_outbox_handled($1, 'copied')", [sams.id]));
    expect(await requests(ag)).toEqual([
      expect.objectContaining({ to_email: "Sam.Ortiz@haleortiz.example", handled_how: "in_app", handled_by: SAM }),
      expect.objectContaining({ to_email: "ada@acme.example", handled_how: null }),
    ]);
  });
});

describe("telling a member it's their turn", () => {
  const signNotices = (user: string, ag: string) =>
    db
      .query<{ actor_id: string; object: string; record_id: string; detail: string | null }>(
        "select actor_id, object, record_id, detail from public.notifications where user_id = $1 and kind = 'sign' and agreement_id = $2",
        [user, ag],
      )
      .then((r) => r.rows);

  it("notifies them when their link opens, from whoever sent it, but never the one acting", async () => {
    const ag = await ready(SAM, { order: false, recipients: [ADA, RACHEL_SIGNS] });
    await send(SAM, ag);
    expect(await signNotices(RACHEL, ag)).toEqual([{ actor_id: SAM, object: "client", record_id: acme, detail: null }]);
    // Signing first, the sender's own link opens: nobody is told.
    const first = await ready(SAM);
    await send(SAM, first, true);
    expect(await signNotices(SAM, first)).toEqual([]);
  });

  it("names who signed just before, and sits on the agreement's matter", async () => {
    const matter = await id(
      "insert into public.matters (workspace_id, client_id, number, name, access, lead_id, created_by) values ($1, $2, '4005.001', 'Acme general', 'open', $3, $3) returning id",
      [firm, acme, SAM],
    );
    const ag = await ready(SAM, { matter, recipients: [ADA, SAM_SIGNS] });
    await send(SAM, ag);
    expect(await signNotices(SAM, ag)).toEqual([]);
    await adaSigns(ag);
    expect(await signNotices(SAM, ag)).toEqual([{ actor_id: SAM, object: "matter", record_id: matter, detail: "Ada Moss" }]);
    expect((await asUser(SAM, (tx) => tx.query("select id from public.notifications where kind = 'sign' and agreement_id = $1", [ag]))).rows).toHaveLength(1);
  });

  it("is read once their turn is over: they signed, or it was withdrawn", async () => {
    const unread = (user: string, ag: string) =>
      db
        .query("select 1 from public.notifications where user_id = $1 and agreement_id = $2 and read_at is null", [user, ag])
        .then((r) => r.rows.length);
    const ag = await ready(SAM, { order: false, recipients: [ADA, RACHEL_SIGNS] });
    await send(SAM, ag);
    expect(await unread(RACHEL, ag)).toBe(1);
    await firmSigns((await signInApp(RACHEL, ag)).link_path, "Rachel Lee");
    expect(await unread(RACHEL, ag)).toBe(0);

    const voided = await ready(SAM, { order: false, recipients: [ADA, RACHEL_SIGNS] });
    await send(SAM, voided);
    expect(await unread(RACHEL, voided)).toBe(1);
    await asUser(SAM, (tx) => tx.query("select public.void_agreement($1, 'Wrong client')", [voided]));
    expect(await unread(RACHEL, voided)).toBe(0);
  });

  it("isn't made for the sender's own link when nothing just happened (a seed, a job)", async () => {
    const ag = await ready(SAM, { order: false, recipients: [ADA, SAM_SIGNS] });
    // Opened without anyone signed in, as the seed does, by Sam.
    await db.query("update public.agreements set status = 'sent', sent_at = now(), sent_by = $2 where id = $1", [ag, SAM]);
    await db.query(
      `insert into public.agreement_outbox (agreement_id, workspace_id, recipient_id, kind, to_name, to_email, subject, body, link_path, created_by)
       select $1, $2, r.id, 'request', r.name, r.email, 'Please sign', 'Sign it', '/sign/' || repeat('b', 64), $3
       from public.agreement_recipients r where r.agreement_id = $1 and r.role_key = 'firm'`,
      [ag, firm, SAM],
    );
    expect(await signNotices(SAM, ag)).toEqual([]);
  });

  it("is off when they've turned assignments off, and goes with the agreement", async () => {
    await asUser(RACHEL, (tx) => tx.query("insert into public.notification_preferences (workspace_id, assignments) values ($1, false)", [firm]));
    const quiet = await ready(SAM, { order: false, recipients: [ADA, RACHEL_SIGNS] });
    await send(SAM, quiet);
    expect(await signNotices(RACHEL, quiet)).toEqual([]);
    await db.query("delete from public.notification_preferences where user_id = $1", [RACHEL]);

    const ag = await ready(SAM, { order: false, recipients: [ADA, RACHEL_SIGNS] });
    await send(SAM, ag);
    const seen = () => asUser(RACHEL, (tx) => tx.query("select id from public.notifications where agreement_id = $1", [ag])).then((r) => r.rows.length);
    expect(await seen()).toBe(1);
    await db.query("update public.agreements set deleted_at = now() where id = $1", [ag]);
    expect(await seen()).toBe(0);
  });
});

describe("signing first", () => {
  it("puts the lawyer first and opens only their link; the client's opens once they've signed", async () => {
    const ag = await ready(SAM);
    const r = await send(SAM, ag, true);
    expect(r).toMatchObject({ status: "sent", opened: 1 });
    expect(r.sign_path).toMatch(/^\/sign\/[A-Za-z0-9_-]+$/);
    expect(await order(ag)).toEqual([
      ["sam.ortiz@haleortiz.example", 1, "sent"],
      ["ada@acme.example", 2, "pending"],
    ]);
    expect((await requests(ag)).map((m) => [m.to_email, m.handled_how, m.link_path])).toEqual([["Sam.Ortiz@haleortiz.example", "in_app", r.sign_path]]);
    const sent = await one<{ details: Record<string, unknown> }>("select details from public.agreement_events where agreement_id = $1 and kind = 'sent'", [ag]);
    expect(sent.details).toMatchObject({ sign_first: true, opened: 1 });

    await firmSigns(r.sign_path!, "Sam Ortiz");
    // The client's link opens now, waiting to be passed on, on a copy the firm has signed.
    expect((await requests(ag)).map((m) => [m.to_email, m.handled_at])).toEqual([
      ["Sam.Ortiz@haleortiz.example", expect.anything()],
      ["ada@acme.example", null],
    ]);
    expect(await order(ag)).toEqual([
      ["sam.ortiz@haleortiz.example", 1, "signed"],
      ["ada@acme.example", 2, "sent"],
    ]);
    await adaSigns(ag);
    expect((await one<{ status: string }>("select status from public.agreements where id = $1", [ag])).status).toBe("completed");
  });

  it("turns signing order on, the rest signing together after the lawyer", async () => {
    const ag = await ready(SAM, { order: false, body: WITH_GUARANTOR, recipients: [ADA, BO, SAM_SIGNS] });
    await send(SAM, ag, true);
    expect((await one<{ signing_order: boolean }>("select signing_order from public.agreements where id = $1", [ag])).signing_order).toBe(true);
    expect(await order(ag)).toEqual([
      ["sam.ortiz@haleortiz.example", 1, "sent"],
      ["ada@acme.example", 2, "pending"],
      ["bo@acme.example", 2, "pending"],
    ]);
  });

  it("keeps the others' order behind the lawyer", async () => {
    const ag = await ready(SAM, { body: WITH_GUARANTOR, recipients: [ADA, BO, SAM_SIGNS] });
    await send(SAM, ag, true);
    expect(await order(ag)).toEqual([
      ["sam.ortiz@haleortiz.example", 1, "sent"],
      ["ada@acme.example", 2, "pending"],
      ["bo@acme.example", 3, "pending"],
    ]);
  });

  it("is refused to a lawyer who doesn't sign it, and the draft stays as it was", async () => {
    const ag = await ready(SAM, { recipients: [ADA, RACHEL_SIGNS] });
    const e = await refused(send(SAM, ag, true));
    expect(e.hint).toBe("agreement_not_signer");
    expect((await one<{ status: string }>("select status from public.agreements where id = $1", [ag])).status).toBe("draft");
    expect(await order(ag)).toEqual([
      ["ada@acme.example", 1, "pending"],
      ["rachel.lee@haleortiz.example", 2, "pending"],
    ]);
    expect((await refused(send(PRIYA, await ready(PRIYA, { recipients: [ADA, ["Priya Shah", "priya.shah@haleortiz.example", "firm", "signer"]] }), true))).code).toBe(
      "42501",
    );
  });

  it("without it, sending is as before: no sign_path", async () => {
    const r = await send(SAM, await ready(SAM));
    expect(r).not.toHaveProperty("sign_path");
    expect(r.opened).toBe(1);
  });
});

describe("a member's own link", () => {
  it("is theirs when it's their turn, and says why when it isn't", async () => {
    const ag = await ready(SAM);
    expect((await refused(signInApp(SAM, ag))).hint).toBe("agreement_not_open");
    await send(SAM, ag);
    const early = await refused(signInApp(SAM, ag));
    expect(early.hint).toBe("signing_not_turn");
    expect(early.message).toBe("It isn't your turn yet: Ada Moss signs first.");
    expect((await refused(signInApp(PRIYA, ag))).hint).toBe("agreement_not_signer");

    await adaSigns(ag);
    const mine = await signInApp(SAM, ag);
    expect(mine).toMatchObject({ role: "signer", link_path: expect.stringMatching(/^\/sign\//) });
    expect(mine.link_path).toBe((await requests(ag)).find((m) => m.to_email.toLowerCase() === "sam.ortiz@haleortiz.example")!.link_path);

    await firmSigns(mine.link_path, "Sam Ortiz");
    const done = await refused(signInApp(SAM, ag));
    expect(done.hint).toBe("signing_done");
    expect(done.message).toBe("You've already signed it.");
  });

  it("names everyone ahead of them", async () => {
    const ag = await ready(SAM, { body: WITH_GUARANTOR, recipients: [ADA, BO, SAM_SIGNS] });
    await send(SAM, ag);
    expect((await refused(signInApp(SAM, ag))).message).toBe("It isn't your turn yet: Ada Moss and Bo Reyes sign first.");
  });

  it("isn't found behind a wall, or without signing in", async () => {
    const walled = await ready(RACHEL, { matter: walledMatter, client: bluefin, recipients: [ADA, RACHEL_SIGNS] });
    await send(RACHEL, walled);
    expect((await refused(signInApp(PRIYA, walled))).hint).toBe("agreement_not_found");
    // A visitor can't run it at all. Asked of the grants, not by calling it: a call the database refuses for want
    // of EXECUTE crashes the Supabase image's backend (supabase/tests/record-work-crash-probe.sh).
    expect(await visitorMay("public.agreement_sign_in_app(uuid)")).toBe(false);
  });
});

describe("whose turn it is", () => {
  const canAct = (ag: string, email: string) =>
    one<{ ok: boolean }>(
      "select private.agreement_can_act(a, r) as ok from public.agreements a join public.agreement_recipients r on r.agreement_id = a.id where a.id = $1 and lower(r.email) = lower($2)",
      [ag, email],
    ).then((x) => x.ok);

  it("never opens a link out of turn, however it's written", async () => {
    const ag = await ready(SAM, { recipients: [ADA, SAM_SIGNS] });
    await send(SAM, ag);
    const e = await refused(
      db.query("update public.agreement_recipients set status = 'sent' where agreement_id = $1 and role_key = 'firm'", [ag]),
    );
    expect(e.hint).toBe("signing_out_of_turn");
    expect(e.message).toBe("Sam Ortiz's link can't open before those ahead of them have signed.");
    // Nor written that way from the start.
    const fresh = await ready(SAM, { recipients: [ADA] });
    const insert = await refused(
      db.query(
        `insert into public.agreement_recipients (agreement_id, workspace_id, name, email, role, role_key, signing_order, status)
         values ($1, $2, 'Sam Ortiz', 'sam.ortiz@haleortiz.example', 'signer', 'firm', 2, 'viewed')`,
        [fresh, firm],
      ),
    );
    expect(insert.hint).toBe("signing_out_of_turn");
    // In any order, every link opens at once.
    const any = await ready(SAM, { order: false });
    await send(SAM, any);
    expect(await canAct(any, "ada@acme.example")).toBe(true);
    expect(await canAct(any, "sam.ortiz@haleortiz.example")).toBe(true);
  });

  it("is the same rule signing applies: in order, after those ahead, and only while it's open", async () => {
    const ag = await ready(SAM, { recipients: [ADA, SAM_SIGNS] });
    await send(SAM, ag);
    expect(await canAct(ag, "ada@acme.example")).toBe(true);
    expect(await canAct(ag, "sam.ortiz@haleortiz.example")).toBe(false);
    expect((await refused(signInApp(SAM, ag))).message).toBe("It isn't your turn yet: Ada Moss signs first.");
    await adaSigns(ag);
    expect(await canAct(ag, "ada@acme.example")).toBe(false);
    expect(await canAct(ag, "sam.ortiz@haleortiz.example")).toBe(true);
    expect((await signInApp(SAM, ag)).link_path).toMatch(/^\/sign\//);
    // Past its expiry, before the sweep marks it, nobody can act on it.
    await db.query("update public.agreements set expires_at = now() - interval '1 minute' where id = $1", [ag]);
    expect(await canAct(ag, "sam.ortiz@haleortiz.example")).toBe(false);
    expect((await refused(signInApp(SAM, ag))).hint).toBe("agreement_not_open");
  });

  it("lets those with the same number sign together, and the next waits for all of them", async () => {
    const ag = await ready(SAM, { body: WITH_GUARANTOR, recipients: [ADA, BO, SAM_SIGNS] });
    await db.query("update public.agreement_recipients set signing_order = 1 where agreement_id = $1 and role_key = 'guarantor'", [ag]);
    await send(SAM, ag);
    expect(await canAct(ag, "ada@acme.example")).toBe(true);
    expect(await canAct(ag, "bo@acme.example")).toBe(true);
    expect(await canAct(ag, "sam.ortiz@haleortiz.example")).toBe(false);
    await adaSigns(ag);
    expect(await canAct(ag, "bo@acme.example")).toBe(true);
    expect(await canAct(ag, "sam.ortiz@haleortiz.example")).toBe(false);
    expect((await refused(signInApp(SAM, ag))).message).toBe("It isn't your turn yet: Bo Reyes signs first.");
    const bo = (await requests(ag)).find((m) => m.to_email === "bo@acme.example")!;
    await server.sign(tokenOf(bo.link_path), { "signature-guarantor-1": { method: "typed", text: "Bo Reyes" } });
    expect(await canAct(ag, "sam.ortiz@haleortiz.example")).toBe(true);
    expect(await order(ag)).toEqual([
      ["ada@acme.example", 1, "signed"],
      ["bo@acme.example", 1, "signed"],
      ["sam.ortiz@haleortiz.example", 3, "sent"],
    ]);
  });

  it("a link forced open out of turn still isn't theirs to sign in Spector", async () => {
    const ag = await ready(SAM, { recipients: [ADA, SAM_SIGNS] });
    await send(SAM, ag);
    await db.query("alter table public.agreement_recipients disable trigger agreement_recipients_in_turn");
    try {
      await db.query("update public.agreement_recipients set status = 'sent' where agreement_id = $1 and role_key = 'firm'", [ag]);
    } finally {
      await db.query("alter table public.agreement_recipients enable trigger agreement_recipients_in_turn");
    }
    expect(await canAct(ag, "sam.ortiz@haleortiz.example")).toBe(false);
    expect((await refused(signInApp(SAM, ag))).message).toBe("It isn't your turn yet: Ada Moss signs first.");
  });

  it("is signed by a named signer who can only view its matter", async () => {
    const kept = await id(
      "insert into public.matters (workspace_id, client_id, number, name, access, lead_id, created_by) values ($1, $2, '4101.090', 'Acme lease renewal', 'team', $3, $3) returning id",
      [firm, acme, RACHEL],
    );
    await asUser(RACHEL, (tx) => tx.query("select public.share_matter($1, $2, p_level => 'viewer')", [kept, SAM]));
    const ag = await ready(RACHEL, { matter: kept, order: false });
    await send(RACHEL, ag);
    // Its matter is Sam's to read, not to change. Signing is Sam's own act.
    expect((await refused(asUser(SAM, (tx) => tx.query("update public.agreements set title = 'Changed' where id = $1", [ag])))).hint).toBe("view_only");
    const mine = await signInApp(SAM, ag);
    expect(mine.role).toBe("signer");
    await firmSigns(mine.link_path, "Sam Ortiz");
    expect((await order(ag)).find(([email]) => email === "sam.ortiz@haleortiz.example")?.[2]).toBe("signed");
    await adaSigns(ag);
    expect((await one<{ status: string }>("select status from public.agreements where id = $1", [ag])).status).toBe("completed");
  });
});
