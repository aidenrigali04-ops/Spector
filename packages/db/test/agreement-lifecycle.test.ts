import { markupToDoc } from "@spector/core/agreements";
import { beforeAll, describe, expect, it } from "vitest";
import type { Queryable } from "../src/types";
import { createTestDb, createUser, testSpectorDb, type TestPg } from "./harness";

/*
 * After sending (Agreements, slice 4): a lawyer reminds whoever is still to sign, voids an agreement with a reason,
 * or reverts it to a draft; the sweep that pages run expires what's past its date and queues the reminders that
 * have come due. Hale & Ortiz LLP is synthetic; every name is invented.
 */
const RACHEL = "00000000-0000-4000-8000-0000000000c1"; // owner
const PRIYA = "00000000-0000-4000-8000-0000000000c2"; // paralegal, off the walled matter
const SAM = "00000000-0000-4000-8000-0000000000c3"; // attorney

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

/** A ready draft, made as `user`: Ada signs for the client, then Rachel for the firm. */
async function ready(user: string, opts: { order?: boolean; matter?: string; client?: string } = {}) {
  const doc = markupToDoc(BODY);
  return asUser(user, async (tx) => {
    const ag = await id(
      `insert into public.agreements (workspace_id, client_id, matter_id, title, content, variables, signing_order)
       values ($1, $2, $3, 'Engagement letter', $4::jsonb, '{"Client.Name": "Acme Corp"}'::jsonb, $5) returning id`,
      [firm, opts.client ?? acme, opts.matter ?? null, JSON.stringify(doc), opts.order ?? true],
      tx,
    );
    await tx.query(
      `insert into public.agreement_recipients (agreement_id, workspace_id, name, email, role, role_key, signing_order)
       values ($1, $2, 'Ada Moss', 'ada@acme.example', 'signer', 'client', 1),
              ($1, $2, 'Rachel Lee', 'rachel.lee@haleortiz.example', 'signer', 'firm', 2)`,
      [ag, firm],
    );
    return ag;
  });
}

/** A ready draft, sent by `user`, its requests passed on (copied) unless `passOn` is false. */
async function sent(user: string, opts: { order?: boolean; matter?: string; client?: string; passOn?: boolean } = {}) {
  const ag = await ready(user, opts);
  await asUser(user, (tx) => tx.query("select public.send_agreement($1)", [ag]));
  if (opts.passOn !== false) {
    const waiting = await db.query<{ id: string }>("select id from public.agreement_outbox where agreement_id = $1 and handled_at is null", [ag]);
    for (const m of waiting.rows) await asUser(user, (tx) => tx.query("select public.agreement_outbox_handled($1, 'copied')", [m.id]));
  }
  return ag;
}

async function tokenFor(ag: string, email: string): Promise<string> {
  const m = await one<{ link_path: string }>(
    "select link_path from public.agreement_outbox where agreement_id = $1 and to_email = $2 and kind = 'request' order by created_at desc limit 1",
    [ag, email],
  );
  return m.link_path.replace("/sign/", "");
}

const server = {
  open: (token: string) => one<{ r: Record<string, any> | null }>("select public.agreement_for_signing($1) as r", [token]).then((x) => x.r),
  sign: (token: string, values: object) =>
    db.query("select public.agreement_sign($1, $2::jsonb, true, '203.0.113.9', 'Test browser') as r", [token, JSON.stringify(values)]),
};
const adaSigns = async (ag: string) =>
  server.sign(await tokenFor(ag, "ada@acme.example"), { "signature-client-1": { method: "typed", text: "Ada Moss" } });

const remind = (user: string, ag: string) => asUser(user, (tx) => one<{ n: number }>("select public.remind_agreement($1) as n", [ag], tx));
const voidIt = (user: string, ag: string, reason: string | null) =>
  asUser(user, (tx) => tx.query("select public.void_agreement($1, $2)", [ag, reason]));
const revert = (user: string, ag: string) => asUser(user, (tx) => tx.query("select public.revert_agreement($1)", [ag]));
const sweep = (user: string) =>
  asUser(user, (tx) => one<{ r: { expired: number; reminded: number } }>("select public.agreement_sweep() as r", [], tx)).then((x) => x.r);

const status = async (ag: string) => (await one<{ status: string }>("select status from public.agreements where id = $1", [ag])).status;
const outbox = (ag: string, kind: string) =>
  db
    .query<{ to_email: string; link_path: string | null; handled_at: string | null; handled_how: string | null }>(
      "select to_email, link_path, handled_at, handled_how from public.agreement_outbox where agreement_id = $1 and kind = $2 order by created_at, to_email",
      [ag, kind],
    )
    .then((r) => r.rows);
const events = (ag: string, kind: string) =>
  db
    .query<{ actor_label: string | null; details: Record<string, any> }>(
      "select actor_label, details from public.agreement_events where agreement_id = $1 and kind = $2 order by id",
      [ag, kind],
    )
    .then((r) => r.rows);
/** Moves everything an agreement's outbox holds `days` into the past. */
const age = (ag: string, days: number) =>
  db.query("update public.agreement_outbox set created_at = created_at - make_interval(days => $2) where agreement_id = $1", [ag, days]);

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
    "insert into public.matters (workspace_id, client_id, number, name, access, lead_id, created_by) values ($1, $2, '3003.001', 'Bluefin acquisition', 'walled', $3, $3) returning id",
    [firm, bluefin, RACHEL],
  );
}, 60_000);

describe("reminding", () => {
  it("is a lawyer's, for an agreement out for signature", async () => {
    const ag = await sent(SAM);
    expect((await refused(remind(PRIYA, ag))).code).toBe("42501");
    expect((await refused(remind(SAM, await ready(SAM)))).hint).toBe("agreement_not_open");
    const walled = await sent(RACHEL, { matter: walledMatter, client: bluefin });
    expect((await refused(remind(PRIYA, walled))).hint).toBe("agreement_not_found");
  });

  it("reminds whoever it's waiting on, with their own link", async () => {
    const ag = await sent(SAM);
    expect((await remind(SAM, ag)).n).toBe(1);
    const reminders = await outbox(ag, "reminder");
    expect(reminders).toEqual([expect.objectContaining({ to_email: "ada@acme.example", handled_at: null })]);
    expect(reminders[0]!.link_path).toBe(`/sign/${await tokenFor(ag, "ada@acme.example")}`);
    expect(await events(ag, "reminded")).toEqual([expect.objectContaining({ details: { reminded: 1, auto: false } })]);

    // Only Rachel is left, and she's a member: she signs in Spector, so there's nobody to remind.
    await adaSigns(ag);
    expect((await refused(remind(SAM, ag))).hint).toBe("agreement_nobody_waiting");
    expect((await outbox(ag, "reminder")).map((m) => m.to_email)).toEqual(["ada@acme.example"]);
  });

  it("the reminder helper isn't a member's to call", async () => {
    const ag = await sent(SAM);
    const e = await refused(
      asUser(SAM, (tx) => tx.query("select private.agreement_queue_reminders(a, null, null) from public.agreements a where a.id = $1", [ag])),
    );
    expect(e.code).toBe("42501");
  });
});

describe("the sweep", () => {
  it("expires what's past its date, for the agreements the member can see", async () => {
    const mine = await sent(SAM);
    const walled = await sent(RACHEL, { matter: walledMatter, client: bluefin });
    await db.query("update public.agreements set expires_at = now() - interval '1 hour' where id = any($1)", [[mine, walled]]);

    // Priya is off the walled matter: her sweep expires only what she can see.
    expect((await sweep(PRIYA)).expired).toBe(1);
    expect(await status(mine)).toBe("expired");
    expect(await status(walled)).toBe("sent");
    expect(await events(mine, "expired")).toEqual([expect.objectContaining({ actor_label: "Spector" })]);
    expect((await sweep(RACHEL)).expired).toBe(1);
    expect(await status(walled)).toBe("expired");
  });

  it("queues reminders as they come due, once, and not on top of a message nobody has passed on", async () => {
    const due = await sent(SAM);
    const notPassedOn = await sent(SAM, { passOn: false });
    const off = await sent(SAM);
    await db.query("update public.agreements set remind_every_days = null where id = $1", [off]);

    // Two days in, with reminders every three: nothing yet.
    await Promise.all([age(due, 2), age(notPassedOn, 2), age(off, 2)]);
    await sweep(SAM);
    expect(await outbox(due, "reminder")).toEqual([]);

    await Promise.all([age(due, 2), age(notPassedOn, 2), age(off, 2)]);
    await sweep(SAM);
    expect((await outbox(due, "reminder")).map((m) => m.to_email)).toEqual(["ada@acme.example"]);
    expect(await events(due, "reminded")).toEqual([expect.objectContaining({ actor_label: "Spector", details: { reminded: 1, auto: true } })]);
    expect(await outbox(notPassedOn, "reminder")).toEqual([]);
    expect(await outbox(off, "reminder")).toEqual([]);

    // Swept again at once: the reminder just queued (passed on or not) holds the next one off.
    await sweep(SAM);
    expect(await outbox(due, "reminder")).toHaveLength(1);
  });

  it("is Spector's on the record, not the member's whose page load ran it, who is themselves again after", async () => {
    const late = await sent(SAM);
    const due = await sent(SAM);
    await db.query("update public.agreements set expires_at = now() - interval '1 hour' where id = $1", [late]);
    await age(due, 4);
    // The sweep, then a read, in one transaction of Priya's: she's herself again once it's done.
    const after = await asUser(PRIYA, async (tx) => {
      const r = await one<{ r: { expired: number; reminded: number } }>("select public.agreement_sweep() as r", [], tx);
      return { ...r.r, uid: (await one<{ uid: string }>("select auth.uid()::text as uid", [], tx)).uid };
    });
    expect(after).toEqual({ expired: 1, reminded: 1, uid: PRIYA });

    const trail = await db.query<{ kind: string; actor_id: string | null; actor_label: string }>(
      "select kind, actor_id, actor_label from public.agreement_events where agreement_id = any($1) and kind in ('expired', 'reminded') order by kind",
      [[late, due]],
    );
    expect(trail.rows).toEqual([
      { kind: "expired", actor_id: null, actor_label: "Spector" },
      { kind: "reminded", actor_id: null, actor_label: "Spector" },
    ]);
    expect((await one<{ updated_by: string | null }>("select updated_by from public.agreements where id = $1", [late])).updated_by).toBeNull();
    const audit = await one<{ actor_label: string }>(
      "select actor_label from public.audit_events where target_id = $1 and action = 'agreement.expired'",
      [late],
    );
    expect(audit.actor_label).toBe("Spector");
  });

  it("isn't anyone's but a signed-in member's", async () => {
    // A visitor can't run it at all. Asked of the grants, not by calling it: a call the database refuses for want
    // of EXECUTE crashes the Supabase image's backend (supabase/tests/record-work-crash-probe.sh).
    expect(await visitorMay("public.agreement_sweep()")).toBe(false);
  });
});

describe("voiding", () => {
  it("is a lawyer's, with a reason, for an agreement out for signature", async () => {
    const ag = await sent(SAM);
    expect((await refused(voidIt(PRIYA, ag, "Client went elsewhere"))).code).toBe("42501");
    expect((await refused(voidIt(SAM, ag, "  "))).hint).toBe("agreement_reason");
    expect((await refused(voidIt(SAM, ag, null))).hint).toBe("agreement_reason");
    expect((await refused(voidIt(SAM, await ready(SAM), "Wrong client"))).hint).toBe("agreement_not_open");
    expect(await status(ag)).toBe("sent");
  });

  it("withdraws it: links stop signing, those who had one hear so, and messages not passed on are dropped", async () => {
    const ag = await sent(SAM, { order: false, passOn: false });
    const [ada] = (await db.query<{ id: string }>("select id from public.agreement_outbox where agreement_id = $1 and to_email = 'ada@acme.example'", [ag])).rows;
    await asUser(SAM, (tx) => tx.query("select public.agreement_outbox_handled($1, 'mailed')", [ada!.id]));
    const adaToken = await tokenFor(ag, "ada@acme.example");

    await voidIt(SAM, ag, "  Terms changed after the call.  ");
    const row = await one<{ status: string; void_reason: string; voided_by: string }>(
      "select status, void_reason, voided_by from public.agreements where id = $1",
      [ag],
    );
    expect(row).toEqual({ status: "voided", void_reason: "Terms changed after the call.", voided_by: SAM });
    // Ada had her link: she hears it's withdrawn. Rachel signs in Spector: her request stays as the record, with no notice.
    expect(await outbox(ag, "voided")).toEqual([expect.objectContaining({ to_email: "ada@acme.example", link_path: `/sign/${adaToken}` })]);
    expect((await outbox(ag, "request")).map((m) => [m.to_email, m.handled_how])).toEqual([
      ["ada@acme.example", "mailed"],
      ["rachel.lee@haleortiz.example", "in_app"],
    ]);
    expect((await server.open(adaToken))?.agreement.status).toBe("voided");
    expect(
      (await refused(server.sign(adaToken, { "signature-client-1": { method: "typed", text: "Ada Moss" } }))).hint,
    ).toBe("signing_closed");
    expect(await events(ag, "voided")).toEqual([expect.objectContaining({ details: { reason: "Terms changed after the call." } })]);
    const audit = await one<{ action: string; detail: Record<string, unknown> }>(
      "select action, detail from public.audit_events where target_id = $1 and action = 'agreement.voided'",
      [ag],
    );
    expect(audit.detail).toEqual(expect.objectContaining({ reason: "Terms changed after the call." }));
    expect((await refused(voidIt(SAM, ag, "Again"))).hint).toBe("agreement_not_open");
  });
});

describe("past its date, and after a revert", () => {
  it("an agreement past its date isn't reminded or voided, and expiring it drops what nobody passed on", async () => {
    const ag = await sent(SAM, { passOn: false });
    await db.query("update public.agreements set expires_at = now() - interval '1 minute' where id = $1", [ag]);
    expect(await refused(remind(SAM, ag))).toMatchObject({ hint: "agreement_not_open", message: "This agreement has expired." });
    expect((await refused(voidIt(SAM, ag, "Late"))).hint).toBe("agreement_not_open");
    expect(await outbox(ag, "request")).toHaveLength(1);
    await sweep(SAM);
    expect(await status(ag)).toBe("expired");
    expect(await outbox(ag, "request")).toEqual([]);
  });

  it("voiding after a revert and a fresh send tells only those sent a link this time", async () => {
    const ag = await sent(SAM, { order: false });
    await revert(SAM, ag);
    await asUser(SAM, (tx) => tx.query("select public.send_agreement($1)", [ag]));
    // Nothing from this round was passed on: nobody holds a working link, so nobody is told.
    await voidIt(SAM, ag, "Wrong client");
    expect(await outbox(ag, "voided")).toEqual([]);
  });
});

describe("the firm's audit log", () => {
  it("credits a decline through a link to Spector, not the sender, and a void to the lawyer who voided it", async () => {
    const declined = await sent(SAM);
    await db.query("select public.agreement_decline($1, 'Not this year', '203.0.113.9', 'Test browser')", [await tokenFor(declined, "ada@acme.example")]);
    const voided = await sent(SAM);
    await voidIt(SAM, voided, "Sent to the wrong contact");
    const by = async (ag: string, action: string) =>
      (await one<{ actor_label: string }>("select actor_label from public.audit_events where target_id = $1 and action = $2", [ag, action])).actor_label;
    expect(await by(declined, "agreement.declined")).toBe("Spector");
    expect(await by(voided, "agreement.voided")).toBe("sam.ortiz");
    expect(await by(voided, "agreement.sent")).toBe("sam.ortiz");
  });
});

describe("reverting to a draft", () => {
  it("clears what was signed and every link, so it can be changed and sent again", async () => {
    const ag = await sent(SAM);
    const oldAda = await tokenFor(ag, "ada@acme.example");
    await adaSigns(ag);
    await db.query("insert into public.agreement_outbox (agreement_id, workspace_id, recipient_id, kind, to_name, to_email, subject, body) select $1, $2, id, 'reminder', name, email, 'Reminder', 'Waiting' from public.agreement_recipients where agreement_id = $1 and role_key = 'client'", [ag, firm]);

    expect((await refused(revert(PRIYA, ag))).code).toBe("42501");
    await revert(SAM, ag);
    const row = await one<Record<string, unknown>>(
      "select status, sent_at, sent_content, content_hash, expires_at from public.agreements where id = $1",
      [ag],
    );
    expect(row).toEqual({ status: "draft", sent_at: null, sent_content: null, content_hash: null, expires_at: null });
    const people = await db.query<{ status: string; token_hash: string | null; completed_at: string | null }>(
      "select status, token_hash, completed_at from public.agreement_recipients where agreement_id = $1",
      [ag],
    );
    expect(people.rows.every((p) => p.status === "pending" && p.token_hash === null && p.completed_at === null)).toBe(true);
    expect((await one<{ n: number }>("select count(*)::int as n from public.agreement_field_values where agreement_id = $1", [ag])).n).toBe(0);
    // The reminder nobody passed on is dropped; what was passed on stays as the record of what was sent.
    expect(await outbox(ag, "reminder")).toEqual([]);
    expect((await outbox(ag, "request")).map((m) => m.handled_how)).toEqual(["copied", "in_app"]);
    expect(await server.open(oldAda)).toBeNull();
    expect(await events(ag, "reverted")).toEqual([expect.objectContaining({ details: { signatures_cleared: 1 } })]);

    // Edited and sent again, with new links.
    await asUser(SAM, (tx) => tx.query("update public.agreements set title = 'Engagement letter (revised)' where id = $1", [ag]));
    await asUser(SAM, (tx) => tx.query("select public.send_agreement($1)", [ag]));
    expect(await status(ag)).toBe("sent");
    expect(await tokenFor(ag, "ada@acme.example")).not.toBe(oldAda);
  });

  it("takes back a voided agreement, and leaves a completed one as the signed record", async () => {
    const voided = await sent(SAM);
    await voidIt(SAM, voided, "Wrong matter");
    await revert(SAM, voided);
    expect(
      await one("select status, voided_at, void_reason from public.agreements where id = $1", [voided]),
    ).toEqual({ status: "draft", voided_at: null, void_reason: null });

    const done = await sent(SAM, { order: false });
    await adaSigns(done);
    await server.sign(await tokenFor(done, "rachel.lee@haleortiz.example"), {
      "signature-firm-1": { method: "typed", text: "Rachel Lee" },
      "text-firm-1": "B-1",
    });
    expect(await status(done)).toBe("completed");
    expect((await refused(revert(SAM, done))).hint).toBe("agreement_completed");

    // A draft reverts to itself, quietly.
    const draft = await ready(SAM);
    await revert(SAM, draft);
    expect(await events(draft, "reverted")).toEqual([]);
  });
});
