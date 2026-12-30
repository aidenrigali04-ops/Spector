import { beforeAll, describe, expect, it } from "vitest";
import { SEED, type SpectorDb } from "../src/index";
import { allowSeveralFirms, createTestDb, createTestDbBefore, ON_REAL_POSTGRES, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * A conflict search reads a record's other names (20261228000810): somebody the firm knows as Quill is found by Marsh,
 * the name they had before, and the hit says which name it was. What's behind a wall isn't found by any name. A matter's
 * own search asks about its people's other names, and a name that comes after it, however it came, asks for another.
 * Synthetic names.
 */
const { dana, sam, priya } = SEED.people;
const firm = SEED.firmId;

let pg: TestPg;
let db: SpectorDb;
let n = 0;
interface Hit { kind: string; record_id: string; name: string; alias: string | null; matter_id: string | null; role: string | null; as?: string; query?: string }
const one = async <T>(sql: string, params: unknown[] = []) => (await pg.query<{ v: T }>(sql, params)).rows[0]?.v as T;
const as = <T>(who: string, sql: string, params: unknown[] = []) => db.asMember(who, async (q) => (await q.query<{ v: T }>(sql, params)).rows[0]?.v as T);
const client = (name: string) => one<string>("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', $2, 'client', $3) returning id as v", [firm, name, dana]);
const person = (first: string, last: string) => one<string>("insert into public.people (workspace_id, first_name, last_name, created_by) values ($1, $2, $3, $4) returning id as v", [firm, first, last, dana]);
async function matter(c: string, access = "open", team: string[] = [dana]) {
  const m = await one<string>("insert into public.matters (workspace_id, client_id, name, access, created_by) values ($1, $2, $3, $4, $5) returning id as v", [firm, c, `Matter ${++n}`, access, dana]);
  for (const who of team) await pg.query("insert into public.matter_team (matter_id, workspace_id, user_id, role, added_by) values ($1, $2, $3, 'member', $4) on conflict do nothing", [m, firm, who, dana]);
  return m;
}
type Kind = "person" | "client" | "party";
const alias = (kind: Kind, target: string, name: string, who: string = dana) => as<{ added: boolean }>(who, "select public.add_name_alias($1, $2, $3) as v", [kind, target, name]);
const party = (m: string, role: string, who: { person?: string; client?: string; org?: string }) =>
  as<{ added: boolean; id: string }>(dana, "select public.add_matter_party($1, $2::public.party_role, $3, $4, $5) as v", [m, role, who.person ?? null, who.client ?? null, who.org ?? null]).then((a) => a.id);
const search = (who: string, q: string) => as<Hit[]>(who, "select coalesce(jsonb_agg(to_jsonb(h)), '[]') as v from public.conflict_search($1, $2) h", [q, firm]);
const check = (m: string, who: string = dana) => as<{ checked: boolean }>(who, "select public.check_matter_conflicts($1) as v", [m]);
const review = (m: string, who: string = dana) => as<{ hits: Hit[]; hidden: number }>(who, "select public.matter_conflict_review($1) as v", [m]);
const stale = (m: string) => one<boolean>("select conflicts_stale as v from public.matters where id = $1", [m]);
const flags = (...ms: string[]) => Promise.all(ms.map(stale));
/** A member's own change to a record. */
const change = (what: "people" | "clients", id: string, set: string) =>
  as(dana, `with u as (update public.${what} set ${set} where id = $1 returning 1) select count(*)::int as v from u`, [id]);
const merge = async (kind: "client" | "person", keep: string, goes: string, take: string[] = []) =>
  expect(await as(dana, "select public.merge_records($1, $2, $3, $4) as v", [kind, keep, goes, take])).toMatchObject({ merged: true });
/** A matter with this adverse party, searched. Its client, when none is given, shares no word with anyone. */
const searched = async (who: Parameters<typeof party>[2], c?: string) => {
  const m = await matter(c ?? (await client(`Kittiwake${1000 + ++n}`)));
  const id = await party(m, "adverse_party", who);
  expect(await check(m)).toMatchObject({ checked: true });
  return { m, id };
};

beforeAll(async () => {
  pg = await createTestDb();
  await allowSeveralFirms(pg);
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
}, 180_000);

describe("searching for a name", () => {
  it("finds a person, a client and an organization by another name, and says which", async () => {
    const [marla, harwick] = [await person("Marla", "Quill"), await client("Harwick Marine")];
    const m = await matter(harwick);
    await party(m, "witness", { person: marla });
    const org = await party(m, "adverse_party", { org: "Tern Logistics" });
    for (const [kind, target, name] of [["person", marla, "Marla Pellworth"], ["client", harwick, "Pellworth Boats"], ["party", org, "Pellworth Freight"]] as const)
      expect(await alias(kind, target, name)).toMatchObject({ added: true });

    const hits = await search(dana, "Pellworth");
    expect(new Set(hits.map((h) => `${h.kind} ${h.name}: ${h.alias} (${h.role})`))).toEqual(
      new Set(["person Marla Quill: Marla Pellworth (witness)", "client Harwick Marine: Pellworth Boats (null)", "organization Tern Logistics: Pellworth Freight (adverse_party)"]),
    );
    // Accents and case don't matter, as they don't for a record's own name.
    expect((await search(dana, "PÉLLWORTH")).length).toBe(3);
  });

  it("goes by the record's own name when that fits as well", async () => {
    const p = await person("Odalys", "Brandt");
    await alias("person", p, "Odalys Fenn");
    const of = async (q: string) => (await search(dana, q)).filter((h) => h.record_id === p).map((h) => h.alias);
    expect(await of("Odalys Brandt")).toEqual([null]);
    expect(await of("Odalys")).toEqual([null]);
    expect(await of("Fenn")).toEqual(["Odalys Fenn"]);
    expect(await of("Odalys Fenn")).toEqual(["Odalys Fenn"]);
  });

  it("gives the other name that fits best, and each record once", async () => {
    const p = await person("Renzo", "Aldrich");
    await alias("person", p, "R. Castellane");
    await alias("person", p, "Renato Castellane");
    expect((await search(dana, "Renato Castellane")).filter((h) => h.record_id === p).map((h) => h.alias)).toEqual(["Renato Castellane"]);
  });

  it("finds nothing by any name behind a wall", async () => {
    const quiet = await client("Skerry Holdings LLC");
    const m = await matter(quiet, "walled", [dana, sam]);
    await alias("client", quiet, "Zephyrine Partners");
    const org = await party(m, "adverse_party", { org: "Lowtide Shipping" });
    await alias("party", org, "Zephyrine Shipping");
    expect((await search(sam, "Zephyrine")).map((h) => h.name).sort()).toEqual(["Lowtide Shipping", "Skerry Holdings LLC"]);
    expect(await search(priya, "Zephyrine")).toEqual(await search(priya, "Xylophone"));
    expect(await search(priya, "Zephyrine")).toEqual([]);
  });

  it("stays in the firm", async () => {
    const theirs = await one<string>("insert into public.workspaces (kind, name, created_by) values ('org', 'Other Firm LLP', $1) returning id as v", [priya]);
    await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'owner') on conflict do nothing", [theirs, priya]);
    const c = await one<string>("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', 'Ruddy Shelduck', 'client', $2) returning id as v", [theirs, priya]);
    expect(await alias("client", c, "Pellworth Abroad", priya)).toMatchObject({ added: true });
    const there = (who: string) => as<Hit[]>(who, "select coalesce(jsonb_agg(to_jsonb(h)), '[]') as v from public.conflict_search('Pellworth', $1) h", [theirs]);
    expect((await there(priya)).map((h) => h.alias)).toEqual(["Pellworth Abroad"]);
    expect(await there(dana)).toEqual([]);
    expect((await search(priya, "Pellworth")).map((h) => h.alias)).not.toContain("Pellworth Abroad");
  });
});

describe("a matter's own search", () => {
  it("asks about its client's and parties' other names, and keeps what they found under them", async () => {
    const [ours, theirs, other] = [await client("Gannet Cove Inn"), await person("Ilse", "Varga"), await client("Merrow Dental")];
    await alias("client", ours, "Oystercatcher Lodge");
    await alias("person", theirs, "Ilse Thornbury");
    const old = await matter(other);
    await party(old, "adverse_party", { org: "Thornbury Estates" });
    await party(old, "witness", { org: "Oystercatcher Rentals" });
    const m = await matter(ours);
    const varga = await party(m, "adverse_party", { person: theirs });
    expect(await check(m)).toMatchObject({ checked: true });
    const found = await review(m);
    expect(found.hits.map((h) => `${h.name}, found for ${h.query} (${h.as})`)).toEqual([
      "Oystercatcher Rentals, found for Gannet Cove Inn (client)",
      "Thornbury Estates, found for Ilse Varga (adverse_party)",
    ]);
    expect(await one("select jsonb_agg(source order by source ->> 'as') as v from public.conflict_evidence where matter_id = $1", [m])).toEqual([
      { as: "adverse_party", party_id: varga },
      { as: "client", client_id: ours },
    ]);
    // The log says who was asked about, once each, and none of their names.
    expect(await one("select detail -> 'queries' as v from public.audit_events where target_id = $1 and action = 'matter.conflicts_checked'", [m])).toEqual([
      { as: "client", client_id: ours },
      { as: "adverse_party", party_id: varga },
    ]);
  });

  it("keeps a hit once under a party whose name and other name both found it", async () => {
    const [c, p, elsewhere] = [await client("Plover Bakery"), await person("Tobias", "Wren"), await client("Curlew Books")];
    await alias("person", p, "Toby Wren");
    const old = await matter(elsewhere);
    await party(old, "witness", { org: "Wren and Daughters" });
    const m = await matter(c);
    await party(m, "adverse_party", { person: p });
    await check(m);
    expect(await one("select count(*)::int as v from public.conflict_evidence where matter_id = $1", [m])).toBe(1);
    expect((await review(m)).hits).toHaveLength(1);
  });

  it("isn't a match for what was merged into its client or a party, and still is for anything else", async () => {
    const [ours, oursTwin, p, pTwin] = [await client("Fulmar Roofing"), await client("Fulmar Roofs"), await person("Petra", "Dunmore"), await person("Petra", "Dunmoor")];
    const m = await matter(ours);
    await party(m, "adverse_party", { person: p });
    // An opponent the firm has as a client is a match, once: not again as what was merged into it.
    const [theirs, theirsTwin] = [await client("Guillemot Tiles"), await client("Guillemot Tiling")];
    await party(m, "adverse_party", { client: theirs });
    const other = await client("Dunmoor Estates");
    await merge("client", ours, oursTwin);
    await merge("person", p, pTwin);
    await merge("client", theirs, theirsTwin);
    await pg.query("update public.clients set deleted_at = now() where id = $1", [other]);
    expect(await check(m)).toMatchObject({ checked: true });
    expect((await review(m)).hits.map((h) => h.name)).toEqual(["Dunmoor Estates", "Guillemot Tiles"]);
  });

  it("shows a hit's other names to whoever reads it", async () => {
    const [c, known] = [await client("Sandling Tools"), await person("Bea", "Holloway")];
    await alias("person", known, "Bea Sandling");
    await alias("person", known, "B. Holloway-Price");
    const m = await matter(c);
    await check(m);
    expect((await review(m)).hits).toEqual([expect.objectContaining({ name: "Bea Holloway", alias: "B. Holloway-Price, Bea Sandling" })]);
  });
});

describe("a name since the search", () => {
  it("asks for another search on every matter it touches, and on no other", async () => {
    const [c, p, q] = [await client("Turnstone Cider"), await person("Ansel", "Byrne"), await person("Cleo", "Marsh")];
    const [asParty, asOther, notSearched, removed] = [await matter(c), await matter(c), await matter(c), await matter(c)];
    for (const m of [asParty, notSearched, removed]) await party(m, "adverse_party", { person: p });
    const gone = await one<string>("select id as v from public.matter_parties where matter_id = $1", [removed]);
    await pg.query("update public.matter_parties set removed_at = now() where id = $1", [gone]);
    // A referral source isn't searched for, so their names aren't either.
    await party(asOther, "referral_source", { person: p });
    for (const m of [asParty, asOther, removed]) await check(m);
    expect(await flags(asParty, asOther, notSearched, removed)).toEqual([false, false, false, false]);

    await alias("person", q, "Cleo Tarrant");
    // Nor what the server records itself, as with a party.
    await pg.query("insert into public.name_aliases (workspace_id, person_id, alias, created_by) values ($1, $2, 'Ansel Rook', $3)", [firm, p, dana]);
    expect(await stale(asParty)).toBe(false);
    await alias("person", p, "Ansel Kestrel");
    expect(await flags(asParty, asOther, notSearched, removed)).toEqual([true, false, false, false]);
    await check(asParty);
    expect(await stale(asParty)).toBe(false);

    await alias("client", c, "Turnstone Perry");
    expect(await flags(asParty, asOther, notSearched, removed)).toEqual([true, true, false, true]);
  });

  it("doesn't for a name that would find what one it asked about did", async () => {
    const c = await client("Oriole Harbor Freight Corp");
    const { m, id } = await searched({ org: "The Group" }, c);
    // Filler, marks, and the same words another way round.
    await alias("client", c, "Oriole Harbor Freight Corporation");
    await alias("client", c, "Freight, Oriole Harbor-Oriole, Inc.");
    await change("clients", c, "name = 'Oriole Harbor Freight Company'");
    await alias("client", c, "O");
    expect(await stale(m)).toBe(false);
    // Fewer words, a word's own longer form, or words from two of its names find something else.
    for (const name of ["Oriole Freight", "Oriole Harbor Freightways", "Oriole Haulage", "Harbor Haulage"]) {
      await alias("client", c, name);
      expect([name, await stale(m)]).toEqual([name, true]);
      await check(m);
      expect(await stale(m)).toBe(false);
    }
    // Nothing but filler is looked for whole, so another such name is news to it.
    await alias("party", id, "The Company");
    expect(await stale(m)).toBe(true);
  });

  it("asks when a search full of others would miss whoever the new name finds", async () => {
    // "la" is in every one of these, and a search keeps its best fifty.
    for (let i = 0; i < 60; i++) await person(["Elan", "Slade", "Lana", "Blanca"][i % 4]!, `Wallace${i}`);
    const maria = await person("Maria", "de la Cruz");
    const { m: other } = await searched({ person: await person("Marisol", "Blake") });
    const { m } = await searched({ person: maria });
    const found = async () => (await review(m)).hits.map((h) => h.name);
    expect(await found()).not.toContain("Marisol Blake");
    await alias("person", maria, "Maria Blake");
    expect(await flags(m, other)).toEqual([true, false]);
    await check(m);
    expect(await found()).toContain("Marisol Blake");
  });

  it("asks when its client or a party is renamed, and not for a change of capitals or accents", async () => {
    const [c, p] = [await client("Sanderling Kites"), await person("Odile", "Fenwick")];
    const { m } = await searched({ person: p }, c);
    const { m: other } = await searched({ org: "Whimbrel Tiles" });
    expect(await change("people", p, "last_name = 'FÉNWICK', email = 'odile@fenwick.example'")).toBe(1);
    expect(await stale(m)).toBe(false);
    await change("people", p, "last_name = 'Thorne'");
    expect(await stale(m)).toBe(true);
    await check(m);
    expect(await stale(m)).toBe(false);
    // Back to a name it was asked about once, and isn't known by any more.
    await change("people", p, "last_name = 'Fenwick'");
    expect(await stale(m)).toBe(true);
    await check(m);
    await change("clients", c, "name = 'Sanderling Sails'");
    expect(await flags(m, other)).toEqual([true, false]);
  });

  it("leaves a cleared matter cleared, and says to search again", async () => {
    const { m, id } = await searched({ org: "Dunlin Paper" });
    await as(dana, "with u as (update public.matters set conflicts_status = 'cleared' where id = $1 returning 1) select count(*)::int as v from u", [m]);
    await alias("party", id, "Dunlin Pulp");
    expect(await one("select jsonb_build_array(conflicts_status, conflicts_stale, conflicts_on_hold) as v from public.matters where id = $1", [m])).toEqual(["cleared", true, false]);
  });

  it("is kept for a matter that's closed or deleted, for when it's back", async () => {
    const p = await person("Orla", "Quillon");
    const [closed, deleted] = [(await searched({ person: p })).m, (await searched({ person: p })).m];
    await pg.query("update public.matters set status = 'closed' where id = $1", [closed]);
    await pg.query("update public.matters set deleted_at = now() where id = $1", [deleted]);
    await alias("person", p, "Orla Tern");
    expect(await flags(closed, deleted)).toEqual([true, true]);
  });

  it("is seen when a party comes back, if they got it while they were off the matter", async () => {
    const off = (id: string, on = false) =>
      as(dana, `with u as (update public.matter_parties set removed_at = ${on ? "null" : "now()"} where id = $1 returning 1) select count(*)::int as v from u`, [id]);
    const people = await Promise.all(["Aldous", "Beatrix", "Corwin", "Delphine", "Edmund"].map((first) => person(first, "Avery")));
    const on = [];
    for (const who of people) on.push(await searched({ person: who }));
    for (const { id } of on) await off(id);
    const [, aliased, renamed, merged, before] = people as [string, string, string, string, string];
    // This one had it before the search, which asked about it.
    await pg.query("insert into public.name_aliases (workspace_id, person_id, alias, created_by, created_at) values ($1, $2, 'Edmund Stroud', $3, now() - interval '1 day')", [firm, before, dana]);
    await alias("person", aliased, "Beatrix Stroud");
    await change("people", renamed, "last_name = 'Stroud'");
    await merge("person", merged, await person("Delphine", "Stroud"));
    const ms = on.map(({ m }) => m);
    expect(await flags(...ms)).toEqual([false, false, false, false, false]);
    for (const { id } of on) await off(id, true);
    expect(await flags(...ms)).toEqual([false, true, true, true, false]);
  });
});

describe("an organization in another role", () => {
  const role = (id: string, from: string, to: string) =>
    as<{ changed: boolean; id: string }>(dana, "select public.change_party_role($1, $2::public.party_role, $3::public.party_role) as v", [id, from, to]).then((a) => a.id);
  const off = (id: string) => as(dana, "with u as (update public.matter_parties set removed_at = now() where id = $1 returning 1) select count(*)::int as v from u", [id]);

  it("keeps its other names, taken off and added again or changed back", async () => {
    const elsewhere = await matter(await client("Veery Print"));
    await party(elsewhere, "witness", { org: "Sabine Kilns" });
    const m = await matter(await client(`Kittiwake${1000 + ++n}`));
    const first = await party(m, "co_counsel", { org: "Zelkova Pottery" });
    await alias("party", first, "Sabine Cooperage");
    const found = async () => {
      expect(await check(m)).toMatchObject({ checked: true });
      return (await review(m)).hits.map((h) => `${h.name} for ${h.query} (${h.as})`);
    };
    // Taken off and added again: a row of its own, with none of the names on it.
    await off(first);
    const second = await party(m, "adverse_party", { org: "ZELKOVA pottery" });
    expect(second).not.toBe(first);
    expect(await found()).toEqual(["Sabine Kilns for ZELKOVA pottery (adverse_party)"]);
    // Nor is it compared without them when it joins a cleared matter.
    expect(await one("select array_agg(p.name) as v from private.party_names($1) p where p.is_alias", [second])).toEqual(["sabine cooperage"]);
    // A name added to the row that's there now counts, and so does one on a row that's off.
    await alias("party", second, "Dunnock Linens");
    expect(await stale(m)).toBe(true);
    await check(m);
    await alias("party", first, "Dunnock Textiles");
    expect(await stale(m)).toBe(true);
    // Back to a role it's had: that row again.
    expect(await role(second, "adverse_party", "related_party")).toBe(second);
    const third = await party(m, "adverse_party", { org: "Zelkova Pottery" });
    await off(second);
    expect(await found()).toEqual(["Sabine Kilns for Zelkova Pottery (adverse_party)"]);
    expect(await role(third, "adverse_party", "related_party")).toBe(second);
    expect(await found()).toEqual(["Sabine Kilns for ZELKOVA pottery (related_party)"]);
  });
});

describe("a merge since the search", () => {
  it("asks for another on the matters of both, each of which has the other's name now", async () => {
    const [keep, goes] = [await client("Phalarope Wine"), await client("Phalarope Cellars")];
    const [ofKept, ofGone] = [(await searched({ org: "Smew Bottling" }, keep)).m, (await searched({ org: "Smew Bottling" }, goes)).m];
    const [againstKept, againstGone, neither] = [(await searched({ client: keep })).m, (await searched({ client: goes })).m, (await searched({ org: "Smew Glass" })).m];
    await merge("client", keep, goes);
    expect(await flags(ofKept, ofGone, againstKept, againstGone, neither)).toEqual([true, true, true, true, false]);
    // And the merged name is found from now on.
    expect((await search(dana, "Phalarope Cellars")).filter((h) => h.record_id === keep && !h.matter_id)).toEqual([expect.objectContaining({ name: "Phalarope Wine", alias: "Phalarope Cellars" })]);
  });

  it("does for a contact too, and finds what the matter's search couldn't", async () => {
    const [rufina, contact] = [await person("Rufina", "Dovekie"), await person("R.", "Skua")];
    await searched({ org: "Skua Freight" });
    const { m } = await searched({ person: rufina });
    expect((await review(m)).hits).toEqual([]);
    await merge("person", rufina, contact);
    expect(await stale(m)).toBe(true);
    await expect(as(dana, "with u as (update public.matters set conflicts_status = 'cleared' where id = $1 returning 1) select count(*)::int as v from u", [m])).rejects.toThrow(/covers the matter's parties/);
    await check(m);
    expect((await review(m)).hits.map((h) => h.name)).toEqual(["Skua Freight"]);
  });

  it("keeps what it found for both when they were on the matter in one role, so it can be searched and cleared", async () => {
    for (const kind of ["person", "client"] as const) {
      const make = (first: string, last: string) => (kind === "person" ? person(first, last) : client(`${first} ${last}`));
      const word = kind === "person" ? "Pipit" : "Dotterel";
      const [jonn, johan] = [await make("Jonn", word), await make("Johan", word)];
      const elsewhere = await matter(await client(`Kittiwake${1000 + ++n}`));
      for (const org of [`Jonn Airlines ${word}`, `Johan Glass`, `Jonn Boats`]) await party(elsewhere, "witness", { org });
      const m = await matter(await client(`Kittiwake${1000 + ++n}`));
      const rows = [await party(m, "adverse_party", { [kind]: jonn }), await party(m, "adverse_party", { [kind]: johan })] as const;
      // On a second matter, the one who's kept is off it.
      const other = await matter(await client(`Kittiwake${1000 + ++n}`));
      const kept = await party(other, "adverse_party", { [kind]: johan });
      const goes = await party(other, "adverse_party", { [kind]: jonn });
      await as(dana, "with u as (update public.matter_parties set removed_at = now() where id = $1 returning 1) select count(*)::int as v from u", [kept]);
      for (const id of [m, other]) expect(await check(id)).toMatchObject({ checked: true });
      const before = (await review(m)).hits.map((h) => h.name).sort();
      expect(before).toEqual(expect.arrayContaining([`Jonn Airlines ${word}`, "Johan Glass", "Jonn Boats"]));

      await merge(kind, johan, jonn);
      expect(await one("select jsonb_agg(id) as v from public.matter_parties where id = any ($1)", [[...rows, kept, goes]])).toEqual(expect.arrayContaining([rows[1], goes]));
      for (const id of [m, other]) {
        const after = await review(id);
        expect(after.hidden).toBe(0);
        expect(after.hits.map((h) => h.name)).toEqual(expect.arrayContaining(["Jonn Boats"]));
        expect(await check(id)).toMatchObject({ checked: true });
        expect(await as(dana, "with u as (update public.matters set conflicts_status = 'cleared' where id = $1 returning 1) select count(*)::int as v from u", [id])).toBe(1);
      }
    }
  });

  it("leaves a matter of the merged client's one that can be read and searched", async () => {
    const [keep, goes] = [await client("Wigeon Tiles"), await client("Gadwall Tiles")];
    await party(await matter(await client(`Kittiwake${1000 + ++n}`)), "witness", { org: "Gadwall Boats" });
    const m = await matter(goes);
    await check(m);
    expect((await review(m)).hits.map((h) => h.name)).toContain("Gadwall Boats");
    await merge("client", keep, goes);
    expect(await review(m)).toMatchObject({ hidden: 0 });
    expect(await stale(m)).toBe(true);
    expect(await check(m)).toMatchObject({ checked: true });
    expect((await review(m)).hits.map((h) => h.name)).toContain("Gadwall Boats");
  });

  it("asks when it puts one company on both sides", async () => {
    const [ours, theirs] = [await client("Ruff Bakery"), await client("Knot Foods")];
    const [acting, against, both] = [(await searched({ org: "Smew Bottling" }, ours)).m, (await searched({ client: theirs })).m, (await searched({ client: theirs }, ours)).m];
    const unrelated = (await searched({ org: "Smew Glass" })).m;
    for (const m of [acting, against, both, unrelated]) await as(dana, "with u as (update public.matters set conflicts_status = 'cleared' where id = $1 returning 1) select count(*)::int as v from u", [m]);
    await merge("client", theirs, ours);
    expect(await flags(acting, against, both, unrelated)).toEqual([true, true, true, false]);
    await check(acting);
    expect((await review(acting)).hits).toEqual(expect.arrayContaining([expect.objectContaining({ kind: "client", record_id: theirs, matter_id: against, role: "adverse_party" })]));
  });

  it("doesn't for a client's own web inquiry, whose name has a mark after it", async () => {
    const [keep, lead] = [await client("Tamsin Avocet"), await client("Tamsin Avocet (web inquiry 2)")];
    const { m } = await searched({ org: "Smew Bottling" }, keep);
    await merge("client", keep, lead);
    expect(await stale(m)).toBe(false);
    // Nor is the mark searched for.
    const marked = await client("Nerys Avocet (web inquiry)");
    expect((await search(dana, "Inquiry")).map((h) => h.record_id)).toContain(marked);
    expect((await search(dana, "Oswin Bunting (web inquiry)")).map((h) => h.record_id)).not.toContain(marked);
    // Without its mark, a one-letter name is too short to search for, as it is on its own.
    expect(await search(dana, "N (web inquiry) ")).toEqual([]);
  });

  it("doesn't when both went by the same words", async () => {
    const [keep, goes] = [await client("Jacana Dental Corp"), await client("Jacana Dental Corporation")];
    const [a, b] = [(await searched({ org: "Smew Bottling" }, keep)).m, (await searched({ org: "Smew Bottling" }, goes)).m];
    await merge("client", keep, goes);
    expect(await flags(a, b)).toEqual([false, false]);
  });

  it("does only on the side that's new to the other's names", async () => {
    // The firm knew Lapwing Boats went by Plover Boats, and had it twice.
    const [keep, goes] = [await client("Lapwing Boats"), await client("Plover Boats")];
    await alias("client", keep, "Plover Boats");
    const [ofKept, ofGone] = [(await searched({ org: "Smew Bottling" }, keep)).m, (await searched({ org: "Smew Bottling" }, goes)).m];
    await merge("client", keep, goes);
    expect(await flags(ofKept, ofGone)).toEqual([false, true]);

    // Another name of the merged one's moves with it.
    const [p, twin] = [await person("Wilf", "Garganey"), await person("Wilf", "Garganey")];
    await alias("person", twin, "Wilf Pochard");
    const [asKept, asTwin] = [(await searched({ person: p })).m, (await searched({ person: twin })).m];
    await merge("person", p, twin);
    expect(await flags(asKept, asTwin)).toEqual([true, false]);
  });
});

describe.skipIf(ON_REAL_POSTGRES)("matters searched before other names were asked about", () => {
  it("say to search again where one would find something else, and nothing else about them changes", async () => {
    const { db: old, applyRest } = await createTestDbBefore("20261228000810_other_names_in_conflicts.sql");
    await seedTestFirm(old);
    const was = testSpectorDb(old);
    const id = async (sql: string, params: unknown[]) => (await old.query<{ id: string }>(`${sql} returning id`, params)).rows[0]!.id;
    const aka = (column: "person_id" | "client_id" | "party_id", target: string, name: string) =>
      old.query(`insert into public.name_aliases (workspace_id, ${column}, alias, created_by) values ($1, $2, $3, $4)`, [firm, target, name, dana]);
    const c = await id("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', 'Ortolan Press', 'client', $2)", [firm, dana]);
    const make = async (who: { person?: string; org?: string; role?: string; off?: boolean }, state: "searched" | "not" | "closed" = "searched") => {
      const m = await id("insert into public.matters (workspace_id, client_id, name, access, created_by) values ($1, $2, $3, 'open', $4)", [firm, c, `Before ${++n}`, dana]);
      const p = await id("insert into public.matter_parties (workspace_id, matter_id, role, person_id, organization, created_by) values ($1, $2, $3::public.party_role, $4, $5, $6)", [firm, m, who.role ?? "adverse_party", who.person ?? null, who.org ?? null, dana]);
      if (who.off) await old.query("update public.matter_parties set removed_at = now() where id = $1", [p]);
      if (state !== "not") await was.asMember(dana, (q) => q.query("select public.check_matter_conflicts($1)", [m]));
      if (state === "closed") await old.query("update public.matters set status = 'closed' where id = $1", [m]);
      return { m, p };
    };
    const ilse = await id("insert into public.people (workspace_id, first_name, last_name, created_by) values ($1, 'Ilse', 'Varga', $2)", [firm, dana]);
    await aka("person_id", ilse, "Ilse Thornbury");
    const org = await make({ org: "Dipper Paper Corp" });
    const covered = await make({ org: "Dipper Mill Corp" });
    await aka("party_id", org.p, "Dipper Pulp");
    await aka("party_id", covered.p, "Dipper Mill Inc.");
    // Renamed since the search, which asked about the name before; and off the matter since, where it's put back.
    const [renamed, away] = [await id("insert into public.people (workspace_id, first_name, last_name, created_by) values ($1, 'Ann', 'Lee', $2)", [firm, dana]), await make({ person: ilse })];
    const since = await make({ person: renamed });
    await was.asMember(dana, (q) => q.query("update public.people set last_name = 'Whitlock' where id = $1", [renamed]));
    const capitals = await id("insert into public.people (workspace_id, first_name, last_name, created_by) values ($1, 'Jose', 'mcallister', $2)", [firm, dana]);
    const same = await make({ person: capitals });
    await was.asMember(dana, (q) => q.query("update public.people set first_name = 'José', last_name = 'McAllister' where id = $1", [capitals]));
    await old.query("update public.matter_parties set removed_at = now() where id = $1", [away.p]);
    const rows = {
      yes: [org, await make({ person: ilse }), await make({ person: ilse }, "closed"), since, away],
      no: [covered, await make({ person: ilse }, "not"), await make({ person: ilse, role: "witness" }), await make({ person: ilse, off: true }), await make({ org: "Smew Bottling" }), await make({ person: renamed }), same],
    };
    // Two of one party's rows were made one before today: what was found under the other is kept as an earlier search's.
    const stuck = await make({ org: "Smew Glass" });
    const hit = (source: string) =>
      old.query("insert into public.conflict_evidence (workspace_id, matter_id, checked_at, kind, record_id, source) values ($1, $2, now(), 'person', $3, $4)", [firm, stuck.m, ilse, source]);
    for (const party of [stuck.p, crypto.randomUUID(), crypto.randomUUID()]) await hit(JSON.stringify({ as: "adverse_party", party_id: party }));
    const rest = (m: string) => old.query("select to_jsonb(m) - 'conflicts_stale' as v from public.matters m where id = $1", [m]).then((r) => (r.rows[0] as { v: unknown }).v);
    const before = await Promise.all([...rows.yes, ...rows.no].map(({ m }) => rest(m)));
    await applyRest();
    const flag = async ({ m }: { m: string }) => (await old.query<{ v: boolean }>("select conflicts_stale as v from public.matters where id = $1", [m])).rows[0]!.v;
    expect(await Promise.all(rows.yes.map(flag))).toEqual(rows.yes.map(() => true));
    expect(await Promise.all(rows.no.map(flag))).toEqual(rows.no.map(() => false));
    const kept = await old.query<{ v: unknown }>("select source as v from public.conflict_evidence where matter_id = $1 and record_id = $2 order by source ->> 'as'", [stuck.m, ilse]);
    expect(kept.rows.map((r) => r.v)).toEqual([{ as: "adverse_party", party_id: stuck.p }, { as: "earlier" }]);
    expect(await Promise.all([...rows.yes, ...rows.no].map(({ m }) => rest(m)))).toEqual(before);
    // A change from now on counts again.
    await was.asMember(dana, (q) => q.query("update public.matters set name = 'Before, renamed' where id = $1", [org.m]));
    expect((await old.query<{ v: boolean }>("select updated_at > created_at as v from public.matters where id = $1", [org.m])).rows[0]!.v).toBe(true);
    await old.close();
  }, 120_000);
});
