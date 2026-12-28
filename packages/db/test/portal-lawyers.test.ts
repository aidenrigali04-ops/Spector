import { createHash } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { SEED, type SpectorDb } from "../src";
import { createTestDb, ON_REAL_POSTGRES, restoreAgreementStarters, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * "Your lawyer" on the portal's first page: who a client is told acts for them, and how to reach them. The seeded firm:
 * Dana owns it, Sam is an attorney there, Priya a paralegal.
 */
const { dana, sam, priya } = SEED.people;
const firmId = SEED.firmId;
const HERE = "marrow-lisle";
const hash = (word: string) => `scrypt$16384$8$1$${createHash("sha256").update(word).digest("base64url")}$${word}`;

let pg: TestPg;
let db: SpectorDb;
let danaName: string;
let samName: string;

interface Lawyers {
  phone: string | null;
  lawyers: { name: string; clients: string[]; email: string | null }[];
}
const one = async <T>(sql: string, params: unknown[] = []) => (await pg.query<{ v: T }>(sql, params)).rows[0]?.v as T;
const lawyers = (session: string, address = HERE) => one<Lawyers | null>("select public.portal_lawyers($1, $2) as v", [address, session]);
const names = async (session: string) => (await lawyers(session))!.lawyers.map((l) => l.name);

let n = 0;
/** A client of the firm's with nobody named on it, unless a test says so. */
const newClient = (over: { status?: string; responsible?: string | null } = {}) =>
  one<string>(
    "insert into public.clients (workspace_id, kind, name, status, responsible_id, created_by) values ($1, 'person', $2, $3, $4, $5) returning id as v",
    [firmId, `Client ${++n}`, over.status ?? "client", over.responsible ?? null, dana],
  );
/** Open, unless a test says so: its conflicts are cleared and its engagement signed. */
const newMatter = (client: string, lead: string | null, over: { access?: string; status?: string; engagement?: string } = {}) =>
  one<string>(
    `insert into public.matters (workspace_id, client_id, name, access, status, closed_on, lead_id, created_by, conflicts_status, conflicts_checked_at, engagement_status)
     values ($1, $2, $3, $4, $5::public.matter_status, case when $5::text = 'closed' then current_date end, $6, $7, 'cleared', now(), $8) returning id as v`,
    [firmId, client, `Matter ${++n}`, over.access ?? "open", over.status ?? "open", lead, dana, over.engagement ?? "signed"],
  );
/** Someone at the client, signed in by a link this lawyer made. */
async function signedIn(client: string, by: string = dana, email = `person${++n}@example.com`): Promise<string> {
  const link = await db.asMember(by, async (q) => (await q.query<{ v: { token: string } }>("select public.portal_invite($1, $2, $3) as v", [client, "Jo Park", email])).rows[0]!.v);
  await pg.query("select public.portal_link_passwords($1, $2, $3)", [HERE, link.token, email]);
  return (await one<{ session: string }>("select public.portal_join($1, $2, $3, $4) as v", [HERE, link.token, email, hash("first-password")])).session;
}

beforeAll(async () => {
  pg = await createTestDb();
  if (ON_REAL_POSTGRES) await restoreAgreementStarters(pg);
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  await pg.query(
    `insert into public.brand_kits (workspace_id, stage, color, font, portal_address, sender_name, updated_by)
     values ($1, 'published', '#2457f5', 'inter', $2, 'Marrow & Lisle LLP', $3)`,
    [firmId, HERE, dana],
  );
  const name = (id: string) => one<string>("select display_name as v from public.profiles where id = $1", [id]);
  danaName = await name(dana);
  samName = await name(sam);
}, 120_000);

describe("your lawyer", () => {
  it("is whoever leads their open matters, each once, with the clients they're for", async () => {
    const client = await newClient({ responsible: dana });
    await newMatter(client, sam);
    await newMatter(client, sam);
    const session = await signedIn(client);
    expect((await lawyers(session))!.lawyers).toEqual([{ name: samName, clients: [client], email: null }]);
    await newMatter(client, dana);
    expect(await names(session)).toEqual([danaName, samName].sort());
  });

  it("is the client's responsible attorney when no open matter has a lead", async () => {
    const client = await newClient({ responsible: sam });
    const session = await signedIn(client);
    expect(await names(session)).toEqual([samName]);
    await newMatter(client, null);
    await newMatter(client, dana, { status: "closed" });
    expect(await names(session)).toEqual([samName]);
  });

  it("is nobody for an inquiry, until its engagement is signed", async () => {
    const client = await newClient({ status: "lead", responsible: sam });
    const matter = await newMatter(client, sam, { status: "intake", engagement: "sent" });
    const session = await signedIn(client);
    expect((await lawyers(session))!.lawyers).toEqual([]);
    // Signed: it acts for them from now, before anyone moves the matter to Open.
    await pg.query("update public.matters set engagement_status = 'signed' where id = $1", [matter]);
    expect(await names(session)).toEqual([samName]);
    // With no lead on it, whoever answers for the client.
    await pg.query("update public.matters set lead_id = null where id = $1", [matter]);
    expect(await names(session)).toEqual([samName]);
  });

  it("is nobody once the firm no longer acts for them", async () => {
    const client = await newClient({ status: "former", responsible: sam });
    await newMatter(client, sam, { status: "closed" });
    expect(await names(await signedIn(client))).toEqual([]);
  });

  it("is never someone who isn't a lawyer there", async () => {
    const client = await newClient({ responsible: priya });
    await newMatter(client, priya);
    expect(await names(await signedIn(client))).toEqual([]);
  });

  it("says nothing of a matter whoever gave them the portal can't read, or of a lead its wall keeps out", async () => {
    const client = await newClient({ responsible: null });
    await newMatter(client, null);
    // Whoever made it is its team, and all of it.
    const walled = await newMatter(client, dana, { access: "walled" });
    expect(await one<string[]>("select array_agg(user_id::text) as v from public.matter_team where matter_id = $1", [walled])).toEqual([dana]);
    expect(await names(await signedIn(client, sam))).toEqual([]);
    const session = await signedIn(client, dana);
    expect(await names(session)).toEqual([danaName]);
    await pg.query("update public.matters set lead_id = $2 where id = $1", [walled, sam]);
    expect(await names(session)).toEqual([]);
  });

  it("is only theirs: another client's lawyer isn't there until they have that client's portal too", async () => {
    const email = `both${++n}@example.com`;
    const [mine, other] = [await newClient({ responsible: sam }), await newClient({ responsible: dana })];
    const session = await signedIn(mine, dana, email);
    expect(await names(session)).toEqual([samName]);
    const link = await db.asMember(dana, async (q) => (await q.query<{ v: { token: string } }>("select public.portal_invite($1, $2, $3) as v", [other, "Jo Park", email])).rows[0]!.v);
    await pg.query("select public.portal_take_link($1, $2, $3)", [HERE, session, link.token]);
    const both = (await lawyers(session))!.lawyers;
    expect(both.map((l) => [l.name, l.clients])).toEqual([[danaName, [other]], [samName, [mine]]].sort((a, b) => (a[0]! < b[0]! ? -1 : 1)));
  });

  it("gives the firm's phone while its public page is published, and an email only a published profile shows", async () => {
    const client = await newClient({ responsible: sam });
    const session = await signedIn(client);
    expect(await lawyers(session)).toEqual({ phone: null, lawyers: [{ name: samName, clients: [client], email: null }] });
    await pg.query("insert into public.firm_pages (workspace_id, phone, published) values ($1, '(212) 555-0142', false)", [firmId]);
    expect((await lawyers(session))!.phone).toBeNull();
    await pg.query("update public.firm_pages set published = true where workspace_id = $1", [firmId]);
    expect((await lawyers(session))!.phone).toBe("(212) 555-0142");

    const copy = (status: string, content: object) =>
      pg.query("insert into public.member_profile_versions (user_id, workspace_id, slug, visibility, content, status) values ($1, $2, 'sam-lawyer', 'public', $3, $4)", [sam, firmId, JSON.stringify(content), status]);
    await copy("pending", { name: samName, email: "sam@firm.example" });
    await copy("published", { name: samName });
    expect((await lawyers(session))!.lawyers[0]!.email).toBeNull();
    await pg.query("update public.member_profile_versions set status = 'replaced' where user_id = $1", [sam]);
    await copy("published", { name: samName, email: "sam@firm.example" });
    expect((await lawyers(session))!.lawyers[0]!.email).toBe("sam@firm.example");
  });

  it("is told to whoever is signed in there, and asked for by the server alone", async () => {
    const session = await signedIn(await newClient({ responsible: sam }));
    expect(await lawyers("0".repeat(64))).toBeNull();
    expect(await lawyers(session, "brook-legal")).toBeNull();
    const refused = await db.asMember(dana, (q) => q.query("select public.portal_lawyers($1, $2)", [HERE, session])).then(
      () => "ok",
      (e: { code?: string }) => e.code,
    );
    expect(refused).toBe("42501");
  });
});
