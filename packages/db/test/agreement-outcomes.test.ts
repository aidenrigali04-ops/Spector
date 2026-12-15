import { markupToDoc } from "@spector/core/agreements";
import { beforeAll, describe, expect, it } from "vitest";
import type { Queryable } from "../src/types";
import { createTestDb, createUser, testSpectorDb, type TestPg } from "./harness";

/*
 * What came of an agreement (slice 20): those whose it is (its owner, its sender, the firm's signers) are told when
 * everyone has signed, when someone declines and when it expires, and the sweep runs on the hour for every firm.
 * Hale & Ortiz LLP is synthetic; every name is invented.
 */
const RACHEL = "00000000-0000-4000-8000-0000000000d1"; // owner
const PRIYA = "00000000-0000-4000-8000-0000000000d2"; // paralegal
const SAM = "00000000-0000-4000-8000-0000000000d3"; // attorney
const LEE = "00000000-0000-4000-8000-0000000000d4"; // attorney, on none of them
const OLU = "00000000-0000-4000-8000-0000000000d5"; // at another firm

let db: TestPg;
let firm: string;
let acme: string;

async function one<T>(sql: string, params: unknown[] = [], on: Queryable = db): Promise<T> {
  return (await on.query<T>(sql, params)).rows[0]!;
}
const id = async (sql: string, params: unknown[], on: Queryable = db) => (await one<{ id: string }>(sql, params, on)).id;
const asUser = <T>(user: string, fn: (tx: Queryable) => Promise<T>) => testSpectorDb(db).asMember(user, fn);

const BODY = "# Engagement\n\nFor {{Client.Name}}.\n\n[[signature:client]]\n\n[[signature:firm]]";

type Where = { firm?: string; client?: string; matter?: string | null };
/** Made by `maker`, signed by Ada for the client and Rachel for the firm, at once (or in order), and sent by `sender`. */
async function sent(maker: string, sender: string, opts: Where & { order?: boolean } = {}): Promise<string> {
  const ws = opts.firm ?? firm;
  const ag = await asUser(maker, async (tx) => {
    const made = await id(
      `insert into public.agreements (workspace_id, client_id, matter_id, title, content, variables, signing_order)
       values ($1, $2, $3, 'Engagement letter', $4::jsonb, '{"Client.Name": "Acme Corp"}'::jsonb, $5) returning id`,
      [ws, opts.client ?? acme, opts.matter ?? null, JSON.stringify(markupToDoc(BODY)), opts.order ?? false],
      tx,
    );
    await tx.query(
      `insert into public.agreement_recipients (agreement_id, workspace_id, name, email, role, role_key, signing_order)
       values ($1, $2, 'Ada Moss', 'ada@acme.example', 'signer', 'client', 1),
              ($1, $2, 'Rachel Lee', 'Rachel.Lee@haleortiz.example', 'signer', 'firm', 2)`,
      [made, ws],
    );
    return made;
  });
  await asUser(sender, (tx) => tx.query("select public.send_agreement($1)", [ag]));
  return ag;
}

/** Signs or declines through a signer's link, as the signing page does: the server, with no one signed in. */
async function act(ag: string, email: string, how: { sign: string } | { decline: string }): Promise<void> {
  const { link_path } = await one<{ link_path: string }>(
    "select link_path from public.agreement_outbox where agreement_id = $1 and lower(to_email) = $2 and kind = 'request' order by created_at desc limit 1",
    [ag, email],
  );
  const token = link_path.replace("/sign/", "");
  if ("decline" in how) {
    await db.query("select public.agreement_decline($1, $2, '203.0.113.9', 'Test browser')", [token, how.decline]);
    return;
  }
  const field = email.startsWith("ada") ? "signature-client-1" : "signature-firm-1";
  await db.query("select public.agreement_sign($1, $2::jsonb, true, '203.0.113.9', 'Test browser')", [
    token,
    JSON.stringify({ [field]: { method: "typed", text: how.sign } }),
  ]);
}
const adaSigns = (ag: string) => act(ag, "ada@acme.example", { sign: "Ada Moss" });
const rachelSigns = (ag: string) => act(ag, "rachel.lee@haleortiz.example", { sign: "Rachel Lee" });

type Told = { user_id: string; kind: string; detail: string | null; actor_id: string | null; object: string; record_id: string };
/** Who was told how it ended, by member. */
const told = (ag: string) =>
  db
    .query<Told>(
      "select user_id, kind, detail, actor_id, object, record_id from public.notifications where agreement_id = $1 and kind like 'agreement\\_%' order by user_id",
      [ag],
    )
    .then((r) => r.rows);
const who = async (ag: string) => (await told(ag)).map((n) => n.user_id);
const pastItsDate = (ag: string) => db.query("update public.agreements set expires_at = now() - interval '1 hour' where id = $1", [ag]);
const sweepAll = () => one<{ r: { expired: number; reminded: number } }>("select public.sweep_all_agreements() as r").then((x) => x.r);

beforeAll(async () => {
  db = await createTestDb();
  await createUser(db, RACHEL, "rachel.lee@haleortiz.example");
  await createUser(db, PRIYA, "priya.shah@haleortiz.example");
  await createUser(db, SAM, "sam.ortiz@haleortiz.example");
  await createUser(db, LEE, "lee.park@haleortiz.example");
  await createUser(db, OLU, "olu.ade@brightline.example");
  firm = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id", [RACHEL]);
  await db.query(
    "insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'paralegal'), ($1, $3, 'attorney'), ($1, $4, 'attorney')",
    [firm, PRIYA, SAM, LEE],
  );
  acme = await id("insert into public.clients (workspace_id, kind, name, created_by) values ($1, 'organization', 'Acme Corp', $2) returning id", [firm, RACHEL]);
}, 60_000);

describe("telling them how it ended", () => {
  it("once everyone has signed: whoever made it, sent it or signs it, by who signed last", async () => {
    const ag = await sent(PRIYA, SAM);
    await rachelSigns(ag);
    // One signature of two ends nothing.
    expect(await told(ag)).toEqual([]);
    await adaSigns(ag);
    const notice = { kind: "agreement_signed", detail: "Ada Moss", actor_id: null, object: "client", record_id: acme };
    expect(await told(ag)).toEqual([
      { user_id: RACHEL, ...notice },
      { user_id: PRIYA, ...notice },
      { user_id: SAM, ...notice },
    ]);
  });

  it("never by their own signature: the member who signs last isn't told", async () => {
    const ag = await sent(PRIYA, SAM);
    await adaSigns(ag);
    await rachelSigns(ag);
    expect(await who(ag)).toEqual([PRIYA, SAM]);
    expect((await told(ag))[0]).toMatchObject({ detail: "Rachel Lee", actor_id: RACHEL });
  });

  it("when someone declines, on the agreement's matter; taken back to a draft, it's dealt with", async () => {
    const matter = await id(
      "insert into public.matters (workspace_id, client_id, number, name, access, lead_id, created_by) values ($1, $2, '7001.001', 'Acme general', 'open', $3, $3) returning id",
      [firm, acme, SAM],
    );
    const ag = await sent(SAM, SAM, { matter });
    await act(ag, "ada@acme.example", { decline: "The fee is higher than we agreed." });
    const notice = { kind: "agreement_declined", detail: "Ada Moss", actor_id: null, object: "matter", record_id: matter };
    expect(await told(ag)).toEqual([
      { user_id: RACHEL, ...notice },
      { user_id: SAM, ...notice },
    ]);
    // The reason is on the trail at the same moment: what the notice quotes.
    const reason = await one<{ reason: string }>(
      `select e.details ->> 'reason' as reason from public.notifications n
       join public.agreement_events e on e.agreement_id = n.agreement_id and e.kind = 'declined' and e.at = n.created_at
       where n.agreement_id = $1 and n.user_id = $2 and n.kind = 'agreement_declined'`,
      [ag, SAM],
    );
    expect(reason.reason).toBe("The fee is higher than we agreed.");

    const unread = async () =>
      (await one<{ n: number }>("select count(*)::int as n from public.notifications where agreement_id = $1 and kind = 'agreement_declined' and read_at is null", [ag])).n;
    expect(await unread()).toBe(2);
    await asUser(SAM, (tx) => tx.query("select public.revert_agreement($1)", [ag]));
    expect(await unread()).toBe(0);
  });

  it("when it expires before everyone signed, from no one", async () => {
    const ag = await sent(PRIYA, SAM);
    await pastItsDate(ag);
    await asUser(LEE, (tx) => tx.query("select public.agreement_sweep()"));
    const notice = { kind: "agreement_expired", detail: null, actor_id: null, object: "client", record_id: acme };
    expect(await told(ag)).toEqual([
      { user_id: RACHEL, ...notice },
      { user_id: PRIYA, ...notice },
      { user_id: SAM, ...notice },
    ]);
  });

  it("isn't told to someone who turned agreements off, or has left the firm", async () => {
    await asUser(RACHEL, (tx) => tx.query("insert into public.notification_preferences (workspace_id, agreements) values ($1, false)", [firm]));
    // Assignments off says nothing about how an agreement ended.
    await asUser(SAM, (tx) => tx.query("insert into public.notification_preferences (workspace_id, assignments) values ($1, false)", [firm]));
    const ag = await sent(LEE, SAM);
    await db.query("delete from public.workspace_members where workspace_id = $1 and user_id = $2", [firm, LEE]);
    await adaSigns(ag);
    await rachelSigns(ag);
    expect(await who(ag)).toEqual([SAM]);
    const declined = await sent(SAM, SAM);
    await act(declined, "ada@acme.example", { decline: "No longer needed." });
    expect(await who(declined)).toEqual([SAM]);
    await db.query("delete from public.notification_preferences where user_id = any($1)", [[RACHEL, SAM]]);
    await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney')", [firm, LEE]);
  });

  it("goes behind the wall with its matter, and with the agreement to the trash", async () => {
    const matter = await id(
      "insert into public.matters (workspace_id, client_id, number, name, access, lead_id, created_by) values ($1, $2, '7002.001', 'Acme sale', 'open', $3, $3) returning id",
      [firm, acme, SAM],
    );
    const ag = await sent(PRIYA, SAM, { matter });
    await act(ag, "ada@acme.example", { decline: "Going another way." });
    const sees = (user: string) =>
      asUser(user, (tx) => tx.query("select 1 from public.notifications where agreement_id = $1 and kind = 'agreement_declined'", [ag])).then((r) => r.rows.length);
    expect([await sees(PRIYA), await sees(SAM)]).toEqual([1, 1]);
    await db.query("update public.matters set access = 'walled' where id = $1", [matter]);
    expect([await sees(PRIYA), await sees(SAM)]).toEqual([0, 1]);
    await db.query("update public.agreements set deleted_at = now() where id = $1", [ag]);
    expect(await sees(SAM)).toBe(0);
  });
});

describe("the hourly sweep", () => {
  it("expires and reminds for every firm, with nobody looking, as Spector", async () => {
    const theirs = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Brightline Legal', $1) returning id", [OLU]);
    const client = await id("insert into public.clients (workspace_id, kind, name, created_by) values ($1, 'organization', 'Cove Ltd', $2) returning id", [theirs, OLU]);
    const ours = await sent(SAM, SAM);
    const other = await sent(OLU, OLU, { firm: theirs, client });
    const quiet = await sent(SAM, SAM);
    await Promise.all([pastItsDate(ours), pastItsDate(other)]);
    await db.query("update public.agreement_outbox set handled_at = now(), handled_how = 'copied' where agreement_id = $1 and handled_at is null", [quiet]);
    await db.query("update public.agreement_outbox set created_at = created_at - interval '4 days' where agreement_id = $1", [quiet]);

    expect(await sweepAll()).toEqual({ expired: 2, reminded: 1 });
    expect(await who(ours)).toEqual([RACHEL, SAM]);
    // Brightline's: its owner. Rachel signs it too, but isn't at that firm.
    expect(await who(other)).toEqual([OLU]);
    const trail = await db.query<{ actor_id: string | null; actor_label: string }>(
      "select actor_id, actor_label from public.agreement_events where agreement_id = any($1) and kind in ('expired', 'reminded')",
      [[ours, other, quiet]],
    );
    expect(trail.rows).toEqual(Array(3).fill({ actor_id: null, actor_label: "Spector" }));
    // Nothing left to do: an hour later it does nothing, and tells nobody twice.
    expect(await sweepAll()).toEqual({ expired: 0, reminded: 0 });
    expect(await who(ours)).toEqual([RACHEL, SAM]);
  });

  it("does the rest when one of them can't be done, and leaves that one as it was", async () => {
    const stuck = await sent(SAM, SAM);
    const fine = await sent(SAM, SAM);
    await Promise.all([pastItsDate(stuck), pastItsDate(fine)]);
    await db.exec(`
      create function public.refuse_one() returns trigger language plpgsql as $$ begin raise exception 'not this one'; end; $$;
      create trigger a_refuse_one before update of status on public.agreements for each row
        when (new.id = '${stuck}') execute function public.refuse_one();
    `);
    const status = (ag: string) => one<{ status: string }>("select status from public.agreements where id = $1", [ag]).then((r) => r.status);
    expect(await sweepAll()).toEqual({ expired: 1, reminded: 0 });
    expect([await status(stuck), await status(fine)]).toEqual(["sent", "expired"]);
    expect(await who(stuck)).toEqual([]);
    await db.exec("drop trigger a_refuse_one on public.agreements; drop function public.refuse_one();");
    // Nothing in its way any more: the next run takes it.
    expect(await sweepAll()).toEqual({ expired: 1, reminded: 0 });
    expect(await who(stuck)).toEqual([RACHEL, SAM]);
  });

  it("is the server's alone, and so is its work", async () => {
    const refusal = (sql: string, params: unknown[] = []) =>
      asUser(SAM, (tx) => tx.query(sql, params)).then(
        () => "allowed",
        (e: { code?: string }) => e.code,
      );
    expect(await refusal("select public.sweep_all_agreements()")).toBe("42501");
    expect(await refusal("select private.agreement_sweep_these('{}'::uuid[])")).toBe("42501");
    for (const fn of ["public.sweep_all_agreements()", "private.agreement_sweep_these(uuid[])", "private.agreement_due(uuid, timestamptz, integer)"]) {
      expect((await one<{ ok: boolean }>("select has_function_privilege('anon', $1, 'execute') as ok", [fn])).ok).toBe(false);
    }
  });
});
