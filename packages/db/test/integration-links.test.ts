import { beforeAll, describe, expect, it } from "vitest";
import { openHostedDb, SEED, type SpectorDb } from "../src";
import { createTestDb, createUser, ON_REAL_POSTGRES, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * Which record in a connected tool each client and person is: read with that client or person and by nobody else, one
 * there being one here, and both ids kept when two are merged.
 */
const { dana, sam, priya } = SEED.people;
const firm = SEED.firmId;
const OUTSIDER = "5eed0000-0000-4000-8000-00000000c0de";

let pg: TestPg;
let db: SpectorDb;
let n = 0;
const one = async <T>(sql: string, params: unknown[] = []) => (await pg.query<{ v: T }>(sql, params)).rows[0]?.v as T;
const as = <T>(who: string, sql: string, params: unknown[] = []) => db.asMember(who, async (q) => (await q.query<{ v: T }>(sql, params)).rows.map((r) => r.v));
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string }) => e.code);
const client = (walled = false) =>
  one<string>("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', $2, 'client', $3) returning id as v", [firm, `Curlew ${++n}`, dana]).then(async (id) => {
    if (walled) await pg.query("insert into public.matters (workspace_id, client_id, name, access, lead_id, created_by) values ($1, $2, 'Sealed', 'walled', $3, $3)", [firm, id, dana]);
    return id;
  });
const person = (c: string | null = null) => one<string>("insert into public.people (workspace_id, client_id, first_name, last_name, created_by) values ($1, $2, 'Kit', $3, $4) returning id as v", [firm, c, `Curlew ${++n}`, dana]);
const link = (who: string, at: { client?: string; person?: string }, outside: string, o: { account?: string; kind?: string; by?: string; ws?: string } = {}) =>
  as<string>(who, "insert into public.integration_links (workspace_id, client_id, person_id, tool, account, host, kind, outside_id, made, created_by) values ($1, $2, $3, 'hubspot', $4, 'app.hubspot.com', $5, $6, true, $7) returning id as v",
    [o.ws ?? firm, at.client ?? null, at.person ?? null, o.account ?? "248", o.kind ?? (at.person ? "contact" : "company"), outside, o.by ?? who]);
const read = (who: string, outside: string) => as<string>(who, "select coalesce(client_id, person_id) as v from public.integration_links where outside_id = $1 order by created_at", [outside]);

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  await createUser(pg, OUTSIDER, "outsider@example.com");
  db = testSpectorDb(pg);
}, 180_000);

describe("who reads and writes them", () => {
  it("is whoever opens the client or the person, and nobody learns of one behind a wall", async () => {
    const [open, sealed] = [await client(), await client(true)];
    const inside = await person(sealed);
    await link(dana, { client: open }, "10");
    await link(dana, { client: sealed }, "11");
    await link(dana, { person: inside }, "12");
    expect([await read(sam, "10"), await read(sam, "11"), await read(sam, "12")]).toEqual([[open], [], []]);
    expect([await read(dana, "11"), await read(dana, "12")]).toEqual([[sealed], [inside]]);
    expect(await read(OUTSIDER, "10")).toEqual([]);
    // Nor by linking something to it: it's refused as a client that never was is.
    expect([await code(link(sam, { client: sealed }, "13")), await code(link(sam, { client: await one<string>("select gen_random_uuid() as v") }, "13"))]).toEqual(["42501", "42501"]);
  });

  it("is only who may import, in their own name, and nobody changes or removes one by hand", async () => {
    const c = await client();
    expect(await code(link(priya, { client: c }, "20"))).toBe("42501");
    expect(await code(link(OUTSIDER, { client: c }, "20"))).toBe("42501");
    expect(await code(link(sam, { client: c }, "20", { by: dana }))).toBe("42501");
    await link(sam, { client: c }, "20");
    expect(await code(as(sam, "update public.integration_links set outside_id = '21' where outside_id = '20' returning id as v"))).toBe("42501");
    expect(await code(as(sam, "delete from public.integration_links where outside_id = '20' returning id as v"))).toBe("42501");
  });

  it("takes one client or one person, and an id and an address that are ones", async () => {
    const [c, p] = [await client(), await person()];
    const put = (at: { c?: string; p?: string }, host = "app.hubspot.com", outside = "30") =>
      code(pg.query("insert into public.integration_links (workspace_id, client_id, person_id, tool, account, host, kind, outside_id, made, created_by) values ($1, $2, $3, 'hubspot', '1', $4, 'company', $5, true, $6)", [firm, at.c ?? null, at.p ?? null, host, outside, dana]));
    expect([await put({}), await put({ c, p }), await put({ c }, "app.hubspot.com", "30/../../settings")]).toEqual(["23514", "23514", "23514"]);
    // The link on a colleague's screen is made from it, so it's HubSpot's own address or nothing.
    for (const host of ["evil.example", "evil.example/x", "hubspot.com", "app.hubspot.com.evil.example", "app-.hubspot.com", "app.hubspot.com/x", "app.hubspot.com\nevil.example"])
      expect([host, await put({ c }, host)]).toEqual([host, "23514"]);
    expect([await put({ c }, "app.hubspot.com", "31"), await put({ c }, "app-na2.hubspot.com", "32"), await put({ c }, "app-eu1.hubspot.com", "33")]).toEqual(["ok", "ok", "ok"]);
    expect(await put({ c })).toBe("ok");
  });
});

describe("one record there", () => {
  it("is one client here, and saying so twice is saying it once", async () => {
    const [a, b] = [await client(), await client()];
    expect(await link(dana, { client: a }, "40")).toHaveLength(1);
    expect(await link(sam, { client: a }, "40")).toEqual([]);
    expect(await code(link(sam, { client: b }, "40"))).toBe("23505");
    // Another account's 40 is another record, and so is a contact with that number.
    expect(await link(dana, { client: b }, "40", { account: "249" })).toHaveLength(1);
    expect(await link(dana, { client: b }, "40", { kind: "contact" })).toHaveLength(1);
    // Someone can be a client, and a person.
    expect(await link(dana, { person: await person() }, "40", { kind: "contact" })).toHaveLength(1);
  });

  it("is free again when that client is deleted", async () => {
    const [a, b] = [await client(), await client()];
    await link(dana, { client: a }, "50");
    await as(dana, "select public.bulk_delete('client', $1::uuid[]) as v", [[a]]);
    expect(await link(dana, { client: b }, "50")).toHaveLength(1);
  });

  // Two connections: the local database, and the one every other test here shares, have one.
  it.runIf(ON_REAL_POSTGRES)("is one here when two people link it at the same moment", async () => {
    const [a, b] = [await client(), await client()];
    const second = openHostedDb(process.env.SPECTOR_TEST_DATABASE_URL!, { max: 1 });
    let linked = () => {};
    const underway = new Promise<void>((done) => (linked = done));
    const first = db.asMember(dana, async (q) => {
      await q.query("insert into public.integration_links (workspace_id, client_id, tool, account, host, kind, outside_id, made) values ($1, $2, 'hubspot', '248', 'app.hubspot.com', 'company', '70', true)", [firm, a]);
      linked();
      await new Promise((done) => setTimeout(done, 500));
    });
    await underway;
    const theirs = code(second.asMember(sam, (q) => q.query("insert into public.integration_links (workspace_id, client_id, tool, account, host, kind, outside_id, made) values ($1, $2, 'hubspot', '248', 'app.hubspot.com', 'company', '70', true)", [firm, b])));
    await first;
    // It waited for the first, and then saw it.
    expect(await theirs).toBe("23505");
    await second.close();
    expect(await read(sam, "70")).toEqual([a]);
  });

  it("is theirs to link when the client it is can't be opened by them", async () => {
    const [sealed, his] = [await client(true), await client()];
    await link(dana, { client: sealed }, "60");
    expect(await link(sam, { client: his }, "60")).toHaveLength(1);
    expect([await read(sam, "60"), await read(dana, "60")]).toEqual([[his], [sealed, his]]);
  });
});

describe("a merge", () => {
  const merge = (kind: string, keep: string, gone: string) => as<{ merged: boolean }>(dana, "select public.merge_records($1, $2, $3) as v", [kind, keep, gone]);
  const ids = (col: string, id: string) => pg.query<{ v: string }>(`select outside_id as v from public.integration_links where ${col} = $1 order by 1`, [id]).then((r) => r.rows.map((x) => x.v));

  it("keeps both ids on the record that's kept, each once", async () => {
    for (const [kind, make] of [["client", client], ["person", person]] as const) {
      const [keep, gone] = [await make(), await make()];
      const at = (id: string) => (kind === "client" ? { client: id } : { person: id });
      await link(dana, at(keep), `${kind}-1`);
      await link(dana, at(gone), `${kind}-2`);
      // Both were the first: it came in again while the kept one was deleted, and that one has been restored since.
      await as(dana, "select public.bulk_delete($1, $2::uuid[]) as v", [kind, [keep]]);
      expect(await link(dana, at(gone), `${kind}-1`)).toHaveLength(1);
      await as(dana, "select public.bulk_restore($1, $2::uuid[]) as v", [kind, [keep]]);
      expect([await ids(`${kind}_id`, keep), await ids(`${kind}_id`, gone)]).toEqual([[`${kind}-1`], [`${kind}-1`, `${kind}-2`]]);
      expect((await merge(kind, keep, gone))[0]).toMatchObject({ merged: true });
      expect([await ids(`${kind}_id`, keep), await ids(`${kind}_id`, gone)]).toEqual([[`${kind}-1`, `${kind}-2`], []]);
      // Found by either.
      expect([await read(sam, `${kind}-1`), await read(sam, `${kind}-2`)]).toEqual([[keep], [keep]]);
    }
  });
});

describe("import_records", () => {
  const run = (object: string, match: string, row: object) =>
    as<{ counts: Record<string, number>; rows: { outcome: string; reason: string | null; record_id: string | null }[] }>(
      sam, "select public.import_records($1, $2, 'f', $3, '{}'::jsonb, $4::jsonb, true) as v", [object, firm, match, JSON.stringify([{ n: 2, cells: [], ...row }])]).then((r) => r[0]!.rows[0]!);

  it("matches the record a row says it is, and any other row as before", async () => {
    const [c, other] = [await client(), await client()];
    const named = await one<string>("select name as v from public.clients where id = $1", [other]);
    expect(await run("client", "skip", { record: c, values: { name: named } })).toMatchObject({ outcome: "skipped", reason: "duplicate", record_id: c });
    expect(await run("client", "skip", { values: { name: named } })).toMatchObject({ reason: "duplicate", record_id: other });
  });

  it("takes a person of the same name and another email for the one it says it is", async () => {
    const p = await person();
    const last = await one<string>("update public.people set email = 'kit@old.example' where id = $1 returning last_name as v", [p]);
    const values = { first_name: "Kit", last_name: last, email: "kit@new.example" };
    expect(await run("person", "update", { record: p, values })).toMatchObject({ outcome: "updated", record_id: p });
    expect(await run("person", "update", { values })).toMatchObject({ outcome: "created" });
  });

  it("goes on as if a record they can't open, or that's deleted, hadn't been said", async () => {
    const [sealed, gone] = [await client(true), await client()];
    await as(dana, "select public.bulk_delete('client', $1::uuid[]) as v", [[gone]]);
    const never = await one<string>("select gen_random_uuid() as v");
    const said = await Promise.all([sealed, gone, never].map((record) => run("client", "skip", { record, values: { name: "Curlew Anew" } })));
    expect(said.map(({ outcome, reason }) => [outcome, reason])).toEqual([["created", null], ["created", null], ["created", null]]);
    expect(await code(run("client", "skip", { record: "x", values: { name: "Curlew Anew" } }))).toBe("22023");
  });
});
