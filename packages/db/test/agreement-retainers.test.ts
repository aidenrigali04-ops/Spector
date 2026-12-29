import { feeTableGaps, markupToDoc } from "@spector/core/agreements";
import { createHash } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { SEED, type SpectorDb } from "../src";
import { createTestDb, createUser, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/*
 * A retainer asked for in the agreement (Agreements, Slice 29): set as it's sent, asked for by the database when the
 * last person signs, and never in the way of a signature. Hale & Ortiz LLP is synthetic; every name is invented.
 */
const { dana, sam, priya } = SEED.people;
const bea = "5eed0000-0000-4000-8000-0000000b1568";
const lou = "5eed0000-0000-4000-8000-0000000a1568";
const firmId = SEED.firmId;
const dispute = SEED.matters.contractDispute;

let pg: TestPg;
let db: SpectorDb;
let client: string;

const run = <T>(who: string, sql: string, params: unknown[] = []) => db.asMember(who, (q) => q.query<T>(sql, params));
const raw = async <T>(sql: string, params: unknown[] = []) => (await pg.query<T>(sql, params)).rows;
const refusal = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (err) {
    const e = err as { code?: string; message?: string; hint?: string };
    return `${e.code}${e.hint ? ` ${e.hint}` : ""}: ${e.message}`;
  }
};

const TEXT = "# Engagement\n\nWe act for you.";
type Signer = { name: string; email: string; as: string };
const signedBy = (signers: Signer[]) => markupToDoc([TEXT, ...signers.map((s) => `[[signature:${s.as}]]`)].join("\n\n"));
const ADA: Signer = { name: "Ada Moss", email: "ada.moss@example.com", as: "client" };
const BO: Signer = { name: "Bo Reyes", email: "bo.reyes@example.com", as: "client_2" };
const GIL: Signer = { name: "Gil Stone", email: "gil.stone@example.com", as: "guarantor" };
let samSigns: Signer;

type PMDoc = ReturnType<typeof markupToDoc>;
interface Opts {
  matter?: string | null;
  signers?: Signer[];
  content?: PMDoc;
  variables?: Record<string, string>;
}
/** A draft of Sam's, ready to send. */
async function draft({ matter = dispute, signers = [ADA], content = signedBy(signers), variables = {} }: Opts = {}): Promise<string> {
  const on = matter ? (await raw<{ c: string }>("select client_id::text as c from public.matters where id = $1", [matter]))[0]!.c : client;
  return db.asMember(sam, async (q) => {
    const { rows } = await q.query<{ id: string }>(
      `insert into public.agreements (workspace_id, client_id, matter_id, title, content, variables, signing_order)
       values ($1, $2, $3, 'Engagement letter', $4::jsonb, $5::jsonb, false) returning id::text`,
      [firmId, on, matter, JSON.stringify(content), JSON.stringify(variables)],
    );
    for (const [i, s] of signers.entries()) {
      await q.query(
        "insert into public.agreement_recipients (agreement_id, workspace_id, name, email, role, role_key, signing_order) values ($1, $2, $3, $4, 'signer', $5, $6)",
        [rows[0]!.id, firmId, s.name, s.email, s.as, i + 1],
      );
    }
    return rows[0]!.id;
  });
}
const set = (who: string, ag: string, cents: number | null, days = 7, byEmail = false) =>
  run(who, "select public.agreement_retainer_set($1, $2, $3, $4)", [ag, cents, days, byEmail]);
const send = (who: string, ag: string) => run(who, "select public.send_agreement($1)", [ag]);
/** Sent by Sam, asking for a retainer. */
async function sent(opts: Opts & { cents?: number; days?: number; byEmail?: boolean; by?: string } = {}): Promise<string> {
  const ag = await draft(opts);
  await set(opts.by ?? sam, ag, opts.cents ?? 250000, opts.days ?? 7, opts.byEmail ?? false);
  await send(sam, ag);
  return ag;
}
const token = async (ag: string, email: string) =>
  (await raw<{ p: string }>("select link_path as p from public.agreement_outbox where agreement_id = $1 and to_email = $2 and kind = 'request'", [ag, email]))[0]!.p.replace("/sign/", "");
const sign = async (ag: string, s: Signer) =>
  pg.query("select public.agreement_sign($1, $2::jsonb, true, '203.0.113.9', 'Test browser')", [
    await token(ag, s.email),
    JSON.stringify({ [`signature-${s.as}-1`]: { method: "typed", text: s.name } }),
  ]);
const status = async (ag: string) => (await raw<{ s: string }>("select status::text as s from public.agreements where id = $1", [ag]))[0]!.s;
const plan = async (ag: string) =>
  (
    await raw<{ retainer_id: string | null; stopped_by: string | null; amount: number }>(
      "select retainer_id::text, stopped_by, amount_cents::int as amount from public.agreement_retainers where agreement_id = $1",
      [ag],
    )
  )[0];
const requestOf = async (ag: string) =>
  (
    await raw<Record<string, unknown>>(
      "select id::text, matter_id::text, status, amount_cents::int, asked_on::text, due_on::text, note, recipients, created_by::text from public.retainer_requests where idempotency_key = $1",
      [ag],
    )
  )[0];
interface Told {
  user_id: string;
  object: string | null;
  record_id: string | null;
  agreement_id: string | null;
  detail: string;
}
/** The notices made since: by id, as a member's go when they leave. */
const since = async () => {
  const before = new Set((await raw<{ id: string }>("select id::text from public.notifications where kind = 'retainer_unasked'")).map((n) => n.id));
  return async () => {
    const rows = await raw<Told & { id: string }>("select id::text, user_id::text, object, record_id::text, agreement_id::text, detail from public.notifications where kind = 'retainer_unasked' order by user_id");
    return rows.flatMap(({ id, ...n }) => (before.has(id) ? [] : [n]));
  };
};
const unasked = (matter: string | null = null) =>
  raw<Told>(
    `select user_id::text, object, record_id::text, agreement_id::text, detail from public.notifications where kind = 'retainer_unasked' ${matter ? "and record_id = $1" : ""} order by created_at, user_id`,
    matter ? [matter] : [],
  );
const forSigning = async (t: string) =>
  (await db.asServer((q) => q.query<{ r: Record<string, unknown> | null }>("select public.agreement_retainer_for_signing($1) as r", [t]))).rows[0]!.r;
const setClock = (iso: string) =>
  pg.query("update public.billing_settings set clock_offset_seconds = extract(epoch from ($2::timestamptz - now()))::bigint where workspace_id = $1", [firmId, iso]);
/** A matter to close: a closed one can't just be opened again. */
let matters = 0;
const newMatter = async (access = "open") =>
  (
    await raw<{ id: string }>(
      "insert into public.matters (workspace_id, client_id, number, name, access, lead_id, created_by) values ($1, $2, $3, 'A matter that ends', $4, $5, $5) returning id::text",
      [firmId, client, `9${String(++matters).padStart(3, "0")}.001`, access, dana],
    )
  )[0]!.id;
const close = (matter: string) => pg.query("update public.matters set status = 'closed' where id = $1", [matter]);
/** Something done and then undone, for what a test changes about the firm. */
async function during<T>(change: [string, unknown[]], back: [string, unknown[]], fn: () => Promise<T>): Promise<T> {
  await pg.query(...change);
  try {
    return await fn();
  } finally {
    await pg.query(...back);
  }
}

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  for (const [id, email, role] of [[bea, "bea.asks@example.com", "billing"], [lou, "lou.asks@example.com", "attorney"]] as const) {
    await createUser(pg, id, email);
    await pg.query(`insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, '${role}')`, [firmId, id]);
  }
  client = (await raw<{ c: string }>("select client_id::text as c from public.matters where id = $1", [dispute]))[0]!.c;
  const { email } = (await raw<{ email: string }>("select email from public.profiles where id = $1", [sam]))[0]!;
  samSigns = { name: "Sam Ortiz", email, as: "firm" };
  // Wednesday 16 December 2026, mid-afternoon in New York.
  await setClock("2026-12-16T19:00:00Z");
}, 60_000);

describe("setting it, as the agreement is sent", () => {
  it("keeps the amount, the days and who set it, and takes a new one in its place or none", async () => {
    const ag = await draft();
    await set(sam, ag, 250000, 14, true);
    await set(dana, ag, 300000, 0);
    const kept = await raw("select amount_cents::int, due_in_days, by_email, set_by::text from public.agreement_retainers where agreement_id = $1", [ag]);
    expect(kept).toEqual([{ amount_cents: 300000, due_in_days: 0, by_email: false, set_by: dana }]);
    await set(sam, ag, null);
    expect(await plan(ag)).toBeUndefined();
  });

  it.each([
    ["nothing", 0, 7, /more than nothing/],
    ["too much", 10_000_000_000, 7, /up to \$99,999,999\.99/],
    ["over a year", 5000, 366, /within a year/],
    ["before it's signed", 5000, -1, /within a year/],
  ])("refuses %s", async (_what, cents, days, why) => {
    expect(await refusal(set(sam, await draft(), cents, days))).toMatch(why);
  });

  it("needs a matter, and someone who signs as the client", async () => {
    expect(await refusal(set(sam, await draft({ matter: null }), 5000))).toMatch(/P0001 agreement_not_ready: .*isn't on one/);
    expect(await refusal(set(sam, await draft({ signers: [GIL] }), 5000))).toMatch(/P0001 agreement_not_ready: Nobody signs this as the client/);
    // Someone at the firm signing as the client is still not a client.
    expect(await refusal(set(sam, await draft({ signers: [{ ...samSigns, as: "client" }] }), 5000))).toMatch(/Nobody signs this as the client/);
  });

  it("needs an address that a request can go to", async () => {
    const quoted = await draft({ signers: [{ ...ADA, email: '"ada"@example.com' }] });
    expect(await refusal(set(sam, quoted, 5000))).toMatch(/P0001 agreement_not_ready: .*Check it for quotes and brackets/);
    expect(await refusal(set(sam, quoted, null))).toBe("ok");
  });

  it("is a lawyer's who can bill on the matter, on a draft only", async () => {
    const ag = await draft();
    expect(await refusal(set(priya, ag, 5000))).toMatch(/^42501: Only a lawyer/);
    expect(await refusal(set(bea, ag, 5000))).toMatch(/^42501: Only a lawyer/);
    await send(sam, ag);
    expect(await refusal(set(sam, ag, 5000))).toMatch(/P0001 agreement_not_draft/);
    expect(await refusal(set(sam, "00000000-0000-4000-8000-000000000000", 5000))).toMatch(/P0002 agreement_not_found/);
  });

  it("isn't for a closed matter", async () => {
    const matter = await newMatter();
    const ag = await draft({ matter });
    await close(matter);
    expect(await refusal(set(sam, ag, 5000))).toMatch(/closed\. Reopen it/);
  });

  it("is seen by whoever sees the matter's billing, and written by nobody directly", async () => {
    const ag = await sent();
    const see = async (who: string) => (await run(who, "select 1 from public.agreement_retainers where agreement_id = $1", [ag])).rows.length;
    expect([await see(sam), await see(dana), await see(bea), await see(priya)]).toEqual([1, 1, 1, 0]);
    expect(await refusal(run(sam, "update public.agreement_retainers set amount_cents = 1 where agreement_id = $1", [ag]))).toMatch(/^42501/);
    expect(await refusal(run(sam, "delete from public.agreement_retainers where agreement_id = $1", [ag]))).toMatch(/^42501/);
  });

  it("keeps its helpers to the database", async () => {
    expect(await refusal(run(sam, "select private.retainer_ask_as($1, $2, $3, '{}'::jsonb)", [dana, dispute, firmId]))).toMatch(/^42501/);
    expect(await refusal(run(sam, "select private.retainer_asker_stopped($1, $2)", [dana, dispute]))).toMatch(/^42501/);
    expect(await refusal(run(sam, "select * from private.agreement_client_signers($1)", [firmId]))).toMatch(/^42501/);
    expect(await refusal(run(sam, "select private.tell_retainer_unasked($1, $2, $2, $3, 'left')", [dana, dispute, firmId]))).toMatch(/^42501/);
    expect(await refusal(run(sam, "select private.agreement_retainer_make($1, $2, false)", [dana, dispute]))).toMatch(/^42501/);
    expect(await refusal(run(sam, "select private.agreement_retainer_to($1)", [dispute]))).toMatch(/^42501/);
    expect(await refusal(run(sam, "select public.agreement_retainer_for_signing('x')"))).toMatch(/^42501/);
  });
});

describe("when everyone has signed", () => {
  it("asks the client once, from the day of the last signature, in the name of who set it up", async () => {
    const ag = await sent({ signers: [ADA, BO, GIL, samSigns], days: 10, by: dana });
    await sign(ag, ADA);
    await sign(ag, BO);
    await sign(ag, GIL);
    expect(await requestOf(ag)).toBeUndefined();
    await sign(ag, samSigns);
    expect(await status(ag)).toBe("completed");
    const r = (await requestOf(ag))!;
    expect(r).toMatchObject({
      matter_id: dispute,
      status: "open",
      amount_cents: 250000,
      asked_on: "2026-12-16",
      due_on: "2026-12-26",
      note: null,
      // Not the guarantor, and nobody at the firm.
      recipients: [{ name: "Ada Moss", email: "ada.moss@example.com" }, { name: "Bo Reyes", email: "bo.reyes@example.com" }],
      created_by: dana,
    });
    expect(await plan(ag)).toEqual({ retainer_id: r.id, stopped_by: null, amount: 250000 });
    expect(await raw("select type, actor_id::text, details from public.retainer_events where retainer_id = $1", [r.id])).toEqual([
      { type: "asked", actor_id: dana, details: { agreement_id: ag, amount_cents: 250000, due_on: "2026-12-26" } },
    ]);
    expect(await raw("select 1 from public.email_outbox where retainer_id = $1", [r.id])).toEqual([]);
  });

  it("emails it when email was on, from who set it up", async () => {
    const ag = await sent({ byEmail: true });
    await sign(ag, ADA);
    const r = (await requestOf(ag))!;
    expect(await raw("select kind, status, requested_by::text from public.email_outbox where retainer_id = $1", [r.id])).toEqual([{ kind: "retainer", status: "queued", requested_by: sam }]);
  });

  it("asks for nothing when nothing was set", async () => {
    const ag = await draft();
    await send(sam, ag);
    await sign(ag, ADA);
    expect(await status(ag)).toBe("completed");
    expect(await requestOf(ag)).toBeUndefined();
  });

  it("asks for nothing when it's voided", async () => {
    const ag = await sent();
    await run(sam, "select public.void_agreement($1, 'Changed terms')", [ag]);
    expect(await status(ag)).toBe("voided");
    expect(await requestOf(ag)).toBeUndefined();
  });
});

describe("when it can't be asked for, the agreement is still signed", () => {
  it("the matter was closed: only who set it up hears", async () => {
    const matter = await newMatter();
    const ag = await sent({ by: lou, matter });
    await close(matter);
    await sign(ag, ADA);
    expect(await status(ag)).toBe("completed");
    expect(await requestOf(ag)).toBeUndefined();
    expect(await plan(ag)).toMatchObject({ retainer_id: null, stopped_by: "closed" });
    expect(await unasked(matter)).toEqual([{ user_id: lou, object: "matter", record_id: matter, agreement_id: ag, detail: "closed" }]);
  });

  it("they no longer do billing: they hear, and so does someone who can ask", async () => {
    const ag = await sent({ by: lou });
    const news = await since();
    await during(
      ["update public.workspace_members set role = 'paralegal' where workspace_id = $1 and user_id = $2", [firmId, lou]],
      ["update public.workspace_members set role = 'attorney' where workspace_id = $1 and user_id = $2", [firmId, lou]],
      () => sign(ag, ADA),
    );
    expect(await status(ag)).toBe("completed");
    expect(await plan(ag)).toMatchObject({ retainer_id: null, stopped_by: "billing" });
    const told = await news();
    expect(told.find((n) => n.user_id === lou)).toEqual({ user_id: lou, object: "matter", record_id: dispute, agreement_id: ag, detail: "billing" });
    expect(told.some((n) => n.user_id !== lou)).toBe(true);
  });

  it("they left the firm: whoever leads the matter hears", async () => {
    const ag = await sent({ by: lou });
    const news = await since();
    await during(
      ["delete from public.workspace_members where workspace_id = $1 and user_id = $2", [firmId, lou]],
      ["insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney')", [firmId, lou]],
      () => sign(ag, ADA),
    );
    expect(await status(ag)).toBe("completed");
    expect(await plan(ag)).toMatchObject({ stopped_by: "left" });
    const told = await news();
    expect(told.length).toBeGreaterThan(0);
    expect(told.every((n) => n.user_id !== lou && n.detail === "left")).toBe(true);
  });

  it("they were walled off: told without the matter's name", async () => {
    const matter = await newMatter();
    const ag = await sent({ by: lou, matter });
    const news = await since();
    await pg.query("update public.matters set access = 'walled' where id = $1", [matter]);
    await pg.query("delete from public.matter_team where matter_id = $1 and user_id = $2", [matter, lou]);
    await sign(ag, ADA);
    expect(await status(ag)).toBe("completed");
    expect(await plan(ag)).toMatchObject({ stopped_by: "access" });
    const told = await news();
    expect(told.find((n) => n.user_id === lou)).toEqual({ user_id: lou, object: null, record_id: null, agreement_id: null, detail: "access" });
    expect(told.find((n) => n.user_id === dana)).toEqual({ user_id: dana, object: "matter", record_id: matter, agreement_id: ag, detail: "access" });
  });

  it("they were left with viewing it", async () => {
    const matter = await newMatter();
    const ag = await sent({ by: lou, matter });
    await pg.query("update public.matters set access = 'team' where id = $1", [matter]);
    await pg.query("delete from public.matter_team where matter_id = $1 and user_id = $2", [matter, lou]);
    await run(dana, "select public.share_matter($1, $2, p_level => 'viewer')", [matter, lou]);
    await sign(ag, ADA);
    expect(await status(ag)).toBe("completed");
    expect(await plan(ag)).toMatchObject({ stopped_by: "access" });
  });

  it("they left and the matter was deleted: the firm's owners hear, without its name", async () => {
    const matter = await newMatter();
    const ag = await sent({ by: lou, matter });
    const news = await since();
    await pg.query("update public.matters set deleted_at = now() where id = $1", [matter]);
    await during(
      ["delete from public.workspace_members where workspace_id = $1 and user_id = $2", [firmId, lou]],
      ["insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney')", [firmId, lou]],
      () => sign(ag, ADA),
    );
    expect(await status(ag)).toBe("completed");
    expect(await plan(ag)).toMatchObject({ stopped_by: "matter" });
    const owners = await raw<{ id: string }>("select user_id::text as id from public.workspace_members where workspace_id = $1 and role in ('owner', 'admin') order by user_id", [firmId]);
    const told = await news();
    expect(owners.length).toBeGreaterThan(0);
    expect(told).toEqual(owners.map((o) => ({ user_id: o.id, object: null, record_id: null, agreement_id: null, detail: "matter" })));
  });

  it("the client's place went to someone at the firm", async () => {
    const ag = await sent({ byEmail: true, signers: [ADA, GIL] });
    await pg.query("update public.agreement_recipients set email = $2 where agreement_id = $1 and role_key = 'client'", [ag, samSigns.email]);
    await sign(ag, GIL);
    await pg.query("select public.agreement_sign($1, $2::jsonb, true, '203.0.113.9', 'Test browser')", [await token(ag, ADA.email), JSON.stringify({ "signature-client-1": { method: "typed", text: "Sam Ortiz" } })]);
    expect(await status(ag)).toBe("completed");
    expect(await plan(ag)).toMatchObject({ retainer_id: null, stopped_by: "nobody" });
    expect(await refusal(run(sam, "select public.agreement_retainer_ask($1)", [ag]))).toMatch(/Nobody outside the firm signed this as the client/);
  });

  it("anything else that goes wrong", async () => {
    const ag = await sent();
    const news = await since();
    await during(
      ["alter table public.retainer_requests add constraint test_refuses check (amount_cents <> 250000) not valid", []],
      ["alter table public.retainer_requests drop constraint test_refuses", []],
      () => sign(ag, ADA),
    );
    expect(await status(ag)).toBe("completed");
    expect(await plan(ag)).toMatchObject({ retainer_id: null, stopped_by: "other" });
    expect(await news()).toEqual([{ user_id: sam, object: "matter", record_id: dispute, agreement_id: ag, detail: "other" }]);
  });

  it("the notice can't be written either: the agreement's page still says why", async () => {
    const matter = await newMatter();
    const ag = await sent({ matter });
    await close(matter);
    await during(
      ["alter table public.notifications add constraint test_refuses check (kind <> 'retainer_unasked') not valid", []],
      ["alter table public.notifications drop constraint test_refuses", []],
      () => sign(ag, ADA),
    );
    expect(await status(ag)).toBe("completed");
    expect(await plan(ag)).toMatchObject({ stopped_by: "closed" });
  });
});

describe("asking for it afterwards, from the agreement", () => {
  const askNow = async (who: string, ag: string, byEmail = false) => (await run<{ id: string }>(who, "select public.agreement_retainer_ask($1, $2)::text as id", [ag, byEmail])).rows[0]!.id;
  /** One whose lawyer left before it was signed. */
  const unaskedFor = async (matter: string = dispute) => {
    const ag = await sent({ by: lou, days: 5, matter });
    await during(
      ["delete from public.workspace_members where workspace_id = $1 and user_id = $2", [firmId, lou]],
      ["insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney')", [firmId, lou]],
      () => sign(ag, ADA),
    );
    return ag;
  };

  it("is anyone's who can bill on the matter: one request, in their name, and the notices are done with", async () => {
    const ag = await unaskedFor();
    expect(await raw("select 1 from public.notifications where agreement_id = $1 and kind = 'retainer_unasked' and read_at is null", [ag])).not.toEqual([]);
    const id = await askNow(bea, ag, true);
    expect(await requestOf(ag)).toMatchObject({ id, amount_cents: 250000, due_on: "2026-12-21", created_by: bea, recipients: [{ name: ADA.name, email: ADA.email }] });
    expect(await plan(ag)).toEqual({ retainer_id: id, stopped_by: null, amount: 250000 });
    expect(await raw("select requested_by::text from public.email_outbox where retainer_id = $1", [id])).toEqual([{ requested_by: bea }]);
    expect(await raw("select 1 from public.notifications where agreement_id = $1 and kind = 'retainer_unasked' and read_at is null", [ag])).toEqual([]);
    // A second press, whoever's, is the same request.
    expect(await askNow(sam, ag)).toBe(id);
    expect(await forSigning(await token(ag, ADA.email))).toMatchObject({ request: { id, status: "open" } });
  });

  it("isn't for someone who can't bill, on a closed matter, before it's signed, or where nothing was set", async () => {
    const matter = await newMatter();
    const ag = await unaskedFor(matter);
    expect(await refusal(askNow(priya, ag))).toMatch(/^42501: You can't bill on this matter/);
    await close(matter);
    expect(await refusal(askNow(sam, ag))).toMatch(/closed\. Reopen it/);
    expect(await refusal(askNow(sam, await sent()))).toMatch(/no retainer to ask for now/);
    const plain = await draft();
    await send(sam, plain);
    await sign(plain, ADA);
    expect(await refusal(askNow(sam, plain))).toMatch(/no retainer to ask for now/);
    expect(await refusal(askNow(sam, "00000000-0000-4000-8000-000000000000"))).toMatch(/P0002 agreement_not_found/);
  });
});

describe("what the client's link shows", () => {
  it("says what will be asked, then the request with what's left, to the client's signers alone", async () => {
    const ag = await sent({ signers: [ADA, GIL], days: 3 });
    const [ada, gil] = [await token(ag, ADA.email), await token(ag, GIL.email)];
    expect(await forSigning(ada)).toEqual({ amount_cents: 250000, due_in_days: 3, request: null });
    expect(await forSigning(gil)).toBeNull();
    expect(await forSigning("f".repeat(64))).toBeNull();
    await sign(ag, ADA);
    await sign(ag, GIL);
    const r = (await requestOf(ag))!;
    expect(await forSigning(ada)).toEqual({ amount_cents: 250000, due_in_days: 3, request: { id: r.id, status: "open", due_on: "2026-12-19", left_cents: 250000 } });
    expect(await forSigning(gil)).toBeNull();
    // The server gives that request a link with nobody signed in.
    await db.asServer((q) => q.query("select public.retainer_pay_link_register($1, $2)", [r.id, createHash("sha256").update("tok-agreement").digest()]));
    await run(sam, "select public.retainer_payment_record($1, $2, $3::jsonb)", [r.id, "00000000-0000-4000-8000-000015680001", JSON.stringify({ method: "check", amount_cents: 100000, reference: "1041", received_on: "2026-12-16" })]);
    expect((await forSigning(ada))!.request).toMatchObject({ left_cents: 150000 });
  });

  it("shows nothing once it couldn't be asked for, or when nothing was set", async () => {
    const matter = await newMatter();
    const ag = await sent({ matter });
    const ada = await token(ag, ADA.email);
    await close(matter);
    await sign(ag, ADA);
    expect(await forSigning(ada)).toBeNull();
    const plain = await draft();
    await send(sam, plain);
    expect(await forSigning(await token(plain, ADA.email))).toBeNull();
  });
});

describe("a fee table is filled in before it's sent", () => {
  const table = (rows: Record<string, unknown>[]): PMDoc => {
    const doc = signedBy([ADA]);
    return { ...doc, content: [{ type: "agreementFeeTable", attrs: { rows } }, ...doc.content] } as PMDoc;
  };
  const row = (r: object = {}) => ({ service: "Advice", detail: "", charge: "flat", quantity: 1, cents: 50000, ...r });

  it.each([
    ["a price missing", [row({ cents: null })], {}],
    ["no service", [row({ service: "  " })], {}],
    ["a charge nobody offers", [row({ charge: "daily" })], {}],
    ["a quantity that isn't one", [row({ charge: "each", quantity: 0 })], {}],
    ["an empty variable", [row({ detail: "On [Matter.Name]" })], {}],
    ["all filled in", [row(), row({ service: "Hearing", charge: "each", quantity: 3 }), row({ service: "Calls", charge: "hourly", detail: "For [Matter.Name]" })], { "Matter.Name": "Northwind" }],
    ["a table with no rows", [], {}],
    ["a row with nothing in it", [row(), { service: "", detail: null, charge: "flat", quantity: 1, cents: null }], {}],
    ["words with no service", [{ service: "", detail: "Two rounds", charge: "flat", quantity: 1, cents: null }], {}],
  ])("%s: the database and the app agree", async (_what, rows, variables) => {
    const doc = table(rows);
    const gaps = feeTableGaps(doc, variables as Record<string, string>);
    const said = await refusal(send(sam, await draft({ content: doc, variables: variables as Record<string, string> })));
    expect(said).toBe(gaps[0] ? `P0001 agreement_not_ready: ${gaps[0]}` : "ok");
  });
});
