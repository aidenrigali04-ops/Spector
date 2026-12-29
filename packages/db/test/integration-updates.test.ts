import { beforeAll, describe, expect, it } from "vitest";
import { openHostedDb, SEED, type SpectorDb } from "../src";
import { createTestDb, createUser, ON_REAL_POSTGRES, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * Keep up to date: what a connected tool last gave for a client or person is read and changed with that client or person and
 * by nobody else, and one person keeps an account up to date in a firm, until theirs stops working.
 */
const { dana, sam, priya } = SEED.people;
const firm = SEED.firmId;
const OUTSIDER = "5eed0000-0000-4000-8000-00000000c0de";
const ALEX = "5eed0000-0000-4000-8000-0000000a1e00"; // attorney, whose role changes

let pg: TestPg;
let db: SpectorDb;
let n = 0;
const one = async <T>(sql: string, params: unknown[] = []) => (await pg.query<{ v: T }>(sql, params)).rows[0]?.v as T;
const as = <T>(who: string, sql: string, params: unknown[] = []) => db.asMember(who, async (q) => (await q.query<{ v: T }>(sql, params)).rows.map((r) => r.v));
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string }) => e.code);

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  await createUser(pg, OUTSIDER, "outsider@example.com");
  await createUser(pg, ALEX, "alex@example.com");
  await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney')", [firm, ALEX]);
  db = testSpectorDb(pg);
}, 180_000);

describe("what the tool last gave", () => {
  const client = (walled = false) =>
    one<string>("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', $2, 'client', $3) returning id as v", [firm, `Sorrel ${++n}`, dana]).then(async (id) => {
      if (walled) await pg.query("insert into public.matters (workspace_id, client_id, name, access, lead_id, created_by) values ($1, $2, 'Sealed', 'walled', $3, $3)", [firm, id, dana]);
      return id;
    });
  const person = (c: string) => one<string>("insert into public.people (workspace_id, client_id, first_name, last_name, created_by) values ($1, $2, 'Kit', $3, $4) returning id as v", [firm, c, `Sorrel ${++n}`, dana]);
  const link = async (at: { client?: string; person?: string }) => {
    const outside = `o${++n}`;
    await as(dana, "insert into public.integration_links (workspace_id, client_id, person_id, tool, account, host, kind, outside_id, made, seen) values ($1, $2, $3, 'hubspot', '248', 'app.hubspot.com', $4, $5, true, $6)",
      [firm, at.client ?? null, at.person ?? null, at.person ? "contact" : "company", outside, JSON.stringify({ phone: "555 0100" })]);
    return outside;
  };
  const seen = (who: string, outside: string) => as<{ phone: string }>(who, "select seen as v from public.integration_links where outside_id = $1", [outside]);
  const set = (who: string, outside: string, value: unknown = { phone: "555 0199" }) =>
    as<string>(who, "update public.integration_links set seen = $2 where outside_id = $1 returning outside_id as v", [outside, JSON.stringify(value)]);

  it("is behind the client's and the person's walls, to read and to change", async () => {
    const [open, sealed] = [await client(), await client(true)];
    const [a, b, c] = [await link({ client: open }), await link({ client: sealed }), await link({ person: await person(sealed) })];
    expect([await seen(sam, a), await seen(sam, b), await seen(sam, c), await seen(OUTSIDER, a)]).toEqual([[{ phone: "555 0100" }], [], [], []]);
    expect([await set(sam, a), await set(sam, b), await set(sam, c), await set(OUTSIDER, a)]).toEqual([[a], [], [], []]);
    expect([await seen(dana, a), await seen(dana, b), await seen(dana, c)]).toEqual([[{ phone: "555 0199" }], [{ phone: "555 0100" }], [{ phone: "555 0100" }]]);
  });

  // That a client someone may only view refuses it is view-only.test.ts's: the guard is on every write to a link.
  it("is changed only by who may import, and is all of a link that changes", async () => {
    const o = await link({ client: await client() });
    expect(await set(priya, o)).toEqual([]);
    expect(await code(as(dana, "update public.integration_links set client_id = $2 where outside_id = $1", [o, await client()]))).toBe("42501");
    expect([await code(set(dana, o, [])), await code(set(dana, o, "x"))]).toEqual(["23514", "23514"]);
  });

  it("goes with the client or person when they're deleted for good", async () => {
    const c = await client();
    const p = await person(c);
    const [a, b] = [await link({ client: c }), await link({ person: p })];
    await pg.query("delete from public.people where id = $1", [p]);
    await pg.query("delete from public.clients where id = $1", [c]);
    expect(await one<number>("select count(*)::int as v from public.integration_links where outside_id = any($1)", [[a, b]])).toBe(0);
  });
});

describe("the switch", () => {
  const CHOSEN = JSON.stringify({ companies: { object: "client", columns: [{ source: "phone", key: "phone" }], stages: {} } });
  const account = () => `acc${++n}`;
  const bring = (who: string, acc: string, ws = firm) => as(who, "insert into public.integration_updates (workspace_id, tool, account, chosen) values ($1, 'hubspot', $2, $3)", [ws, acc, CHOSEN]);
  const start = async (who: string, acc: string) => (await as<string | null>(who, "select public.start_integration_updates($1, 'hubspot', $2) as v", [firm, acc]))[0];
  const row = (who: string, acc: string) => one<{ is_on: boolean; stopped: string | null }>("select jsonb_build_object('is_on', is_on, 'stopped', stopped) as v from public.integration_updates where user_id = $1 and account = $2", [who, acc]);
  /** One conditional update, so of two tabs one gets to look. */
  const claim = (who: string, acc: string) =>
    as<string>(who, "update public.integration_updates set tried_at = now() where account = $1 and is_on and (tried_at is null or tried_at < now() - interval '1 hour') returning account as v", [acc]);

  it("is each person's own, off to begin with, and only for who may import", async () => {
    const acc = account();
    await bring(dana, acc);
    expect(await row(dana, acc)).toEqual({ is_on: false, stopped: null });
    const mine = (who: string) => as<string>(who, "select account as v from public.integration_updates where account = $1", [acc]);
    expect([await mine(dana), await mine(sam), await mine(OUTSIDER)]).toEqual([[acc], [], []]);
    expect(await as(sam, "update public.integration_updates set is_on = true where account = $1 returning account as v", [acc])).toEqual([]);
    expect(await as(sam, "delete from public.integration_updates where account = $1 returning account as v", [acc])).toEqual([]);
    expect([await code(bring(priya, acc)), await code(bring(OUTSIDER, acc))]).toEqual(["42501", "42501"]);
    expect(await code(as(dana, "insert into public.integration_updates (workspace_id, user_id, tool, account, chosen) values ($1, $2, 'hubspot', $3, $4)", [firm, sam, acc, CHOSEN]))).toBe("42501");
    expect(await code(as(dana, "insert into public.integration_updates (workspace_id, tool, account, chosen, is_on) values ($1, 'hubspot', $2, $3, true)", [firm, account(), CHOSEN]))).toBe("42501");
    expect([await code(start(priya, acc)), await code(start(OUTSIDER, acc)), await code(start(sam, acc))]).toEqual(["42501", "42501", "P0002"]);
  });

  it("is on for one person at a time, and tells a colleague whose it is", async () => {
    const [acc, other] = [account(), account()];
    for (const who of [dana, sam]) for (const a of [acc, other]) await bring(who, a);
    expect(await start(dana, acc)).toBeNull();
    expect(await start(dana, acc)).toBeNull();
    expect(await start(sam, acc)).toBe(dana);
    expect(await row(sam, acc)).toEqual({ is_on: false, stopped: null });
    expect(await code(as(sam, "update public.integration_updates set is_on = true where account = $1 returning account as v", [acc]))).toBe("23505");
    // Another account is another matter, and so is this one once theirs is off.
    expect(await start(sam, other)).toBeNull();
    await as(dana, "update public.integration_updates set is_on = false where account = $1", [acc]);
    expect(await start(sam, acc)).toBeNull();
  });

  it("is a colleague's to take over once it isn't working, and says so to whose it was", async () => {
    const lapse = async (sql: string) => {
      const acc = account();
      for (const who of [ALEX, sam]) await bring(who, acc);
      await start(ALEX, acc);
      await pg.query(sql.replaceAll("ROW", "where user_id = $1 and account = $2"), sql.includes("ROW") ? [ALEX, acc] : [ALEX, firm]);
      const held = await start(sam, acc);
      await pg.query("update public.workspace_members set role = 'attorney' where user_id = $1 and workspace_id = $2", [ALEX, firm]);
      return [held, await row(ALEX, acc), (await row(sam, acc)).is_on];
    };
    const taken = [null, { is_on: false, stopped: "colleague" }, true];
    const kept = [ALEX, { is_on: true, stopped: null }, false];
    expect(await lapse("update public.integration_updates set stopped = 'expired' ROW")).toEqual(taken);
    expect(await lapse("update public.integration_updates set on_at = now() - interval '30 days', checked_at = now() - interval '8 days' ROW")).toEqual(taken);
    expect(await lapse("update public.integration_updates set on_at = now() - interval '8 days' ROW")).toEqual(taken);
    expect(await lapse("update public.workspace_members set role = 'paralegal' where user_id = $1 and workspace_id = $2")).toEqual(taken);
    expect(await lapse("update public.integration_updates set on_at = now() - interval '30 days', checked_at = now() - interval '6 days' ROW")).toEqual(kept);
  });

  it("tells whose it is when it stops, once, until it's going again or it's off or gone", async () => {
    const acc = account();
    await bring(sam, acc);
    await pg.query("delete from public.notifications where kind = 'tool_stopped'");
    const told = () => as<string>(sam, "select detail as v from public.notifications where kind = 'tool_stopped' and read_at is null");
    const all = () => one<number>("select count(*)::int as v from public.notifications where kind = 'tool_stopped'");
    const say = (why: string | null) => as(sam, "update public.integration_updates set stopped = $2 where account = $1", [acc, why]);
    // Off, whatever it says of why, there's nothing to tell.
    await say("not_allowed");
    await start(sam, acc);
    expect(await all()).toBe(0);
    await say("expired");
    await say("expired");
    await say("not_connected");
    expect([await told(), await all()]).toEqual([["hubspot"], 1]);
    expect(await as(dana, "select detail as v from public.notifications where kind = 'tool_stopped'")).toEqual([]);
    await say(null);
    expect([await told(), await all()]).toEqual([[], 1]);
    await say("expired");
    expect([await told(), await all()]).toEqual([["hubspot"], 2]);
    await as(sam, "update public.integration_updates set is_on = false, stopped = null where account = $1", [acc]);
    expect(await told()).toEqual([]);
    await start(sam, acc);
    await say("other_account");
    expect(await told()).toEqual(["hubspot"]);
    await as(sam, "delete from public.integration_updates where account = $1", [acc]);
    expect([await told(), await all()]).toEqual([[], 3]);
  });

  it("is a notice of a tool alone, and only the database makes one", async () => {
    const make = "insert into public.notifications (workspace_id, user_id, kind, detail, actor_id) values ($1, $2, 'tool_stopped', $3, $4) returning id as v";
    expect(await code(as(sam, make, [firm, sam, "hubspot", null]))).toBe("42501");
    expect([await code(pg.query(make, [firm, sam, "elsewhere", null])), await code(pg.query(make, [firm, sam, null, null])), await code(pg.query(make, [firm, sam, "hubspot", dana]))]).toEqual(["23514", "23514", "23514"]);
  });

  it("can be turned off, and only that, by somebody who may no longer import", async () => {
    const acc = account();
    await bring(ALEX, acc);
    await start(ALEX, acc);
    await pg.query("update public.workspace_members set role = 'paralegal' where user_id = $1 and workspace_id = $2", [ALEX, firm]);
    try {
      expect(await code(claim(ALEX, acc))).toBe("42501");
      expect(await as(ALEX, "update public.integration_updates set is_on = false, stopped = 'not_allowed' where account = $1 returning stopped as v", [acc])).toEqual(["not_allowed"]);
      expect(await code(start(ALEX, acc))).toBe("42501");
    } finally {
      await pg.query("update public.workspace_members set role = 'attorney' where user_id = $1 and workspace_id = $2", [ALEX, firm]);
    }
  });

  it("goes when they leave the firm, and a colleague may then turn on theirs", async () => {
    const acc = account();
    for (const who of [ALEX, sam]) await bring(who, acc);
    await start(ALEX, acc);
    await pg.query("delete from public.workspace_members where user_id = $1 and workspace_id = $2", [ALEX, firm]);
    try {
      expect(await row(ALEX, acc)).toBeUndefined();
      expect(await start(sam, acc)).toBeNull();
    } finally {
      await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney')", [firm, ALEX]);
    }
  });

  it("is looked at again from an earlier moment for whoever has it, and never from a later one", async () => {
    const [acc, other] = [account(), account()];
    for (const a of [acc, other]) await bring(dana, a);
    await pg.query("update public.integration_updates set since = '{\"companies\": \"2026-12-29T12:00:00+00:00\", \"contacts\": \"2026-12-29T12:00:00+00:00\"}' where account = any($1)", [[acc, other]]);
    const from = (who: string, moment: string) => as(who, "select public.integration_updates_look_from($1, 'hubspot', $2, 'companies', $3)::text as v", [firm, acc, moment]);
    const since = async (a: string) => {
      const s = await one<Record<string, string>>("select since as v from public.integration_updates where account = $1", [a]);
      return [s.companies, s.contacts].map((t) => new Date(t!).toISOString().slice(11, 16));
    };
    await from(sam, "2026-12-29T12:30:00Z");
    expect(await since(acc)).toEqual(["12:00", "12:00"]);
    await from(sam, "2026-12-29T11:00:00Z");
    expect([await since(acc), await since(other)]).toEqual([["11:00", "12:00"], ["12:00", "12:00"]]);
    expect([await code(from(priya, "2026-12-29T10:00:00Z")), await code(from(OUTSIDER, "2026-12-29T10:00:00Z"))]).toEqual(["42501", "42501"]);
    expect(await since(acc)).toEqual(["11:00", "12:00"]);
  });

  it("lets one of two tabs look, and nobody again for an hour", async () => {
    const acc = account();
    await bring(dana, acc);
    expect(await claim(dana, acc)).toEqual([]);
    await start(dana, acc);
    expect([await claim(dana, acc), await claim(dana, acc)]).toEqual([[acc], []]);
    await pg.query("update public.integration_updates set tried_at = now() - interval '61 minutes' where account = $1", [acc]);
    expect(await claim(dana, acc)).toEqual([acc]);
  });

  it.runIf(ON_REAL_POSTGRES)("is one tab's and one person's when both ask at the same moment", async () => {
    const acc = account();
    for (const who of [dana, sam]) await bring(who, acc);
    const open = [1, 2].map(() => openHostedDb(process.env.SPECTOR_TEST_DATABASE_URL!, { max: 1 }));
    try {
      const on = (d: SpectorDb, who: string) => d.asMember(who, async (q) => (await q.query<{ v: string | null }>("select public.start_integration_updates($1, 'hubspot', $2) as v", [firm, acc])).rows[0]!.v);
      const both = await Promise.all([on(open[0]!, dana), on(open[1]!, sam)]);
      expect(both.filter((v) => v === null)).toHaveLength(1);
      const mine = both[0] === null ? dana : sam;
      const look = (d: SpectorDb) =>
        d.asMember(mine, async (q) => (await q.query("update public.integration_updates set tried_at = now() where account = $1 and is_on and (tried_at is null or tried_at < now() - interval '1 hour') returning account", [acc])).rows.length);
      expect((await Promise.all(open.map(look))).sort()).toEqual([0, 1]);
    } finally {
      await Promise.all(open.map((d) => d.close()));
    }
  });
});
