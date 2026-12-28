import { createHash } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { removeFromTeam, SEED, type SpectorDb } from "../src";
import { SEED_AGREEMENTS } from "../src/seed-agreements";
import { asUser, createTestDb, createUser, ON_REAL_POSTGRES, restoreAgreementStarters, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * Client accounts (client portal, slice 3): someone at a client signs in to the firm's portal, by a link a lawyer passes
 * on, and sees the agreements sent to them and what the firm told the client there. The seeded firm: Dana can open
 * everything; Sam, an attorney, is off the lease renewal (team-only); Priya, a paralegal, is walled off from Ridgeway.
 */
const { dana, sam, priya } = SEED.people;
const firmId = SEED.firmId;
const { bellhaven, ridgeway } = SEED.clients;
const { leaseRenewal, contractDispute, ridgewayAcquisition } = SEED.matters;
const MARCUS = "marcus.hale@example.com";
const JORDAN = "jordan.pike@example.com";
const ELENA = "elena.voss@example.com";
const OMAR = "00000000-0000-4000-8000-0000000006a1"; // an attorney who joins the firm, on no matter
const RIVAL = "00000000-0000-4000-8000-0000000006a2"; // another firm's owner
const HERE = "marrow-lisle";
/** What the server makes of a password. */
const hash = (word: string) => `scrypt$16384$8$1$${createHash("sha256").update(word).digest("base64url")}$${word}`;

let pg: TestPg;
let db: SpectorDb;

interface Link {
  access: string;
  address: string;
  token: string;
  expires_at: string;
}
interface Home {
  email: string;
  clients: { id: string; name: string; as: string }[];
  agreements: { id: string; title: string; client_id: string; state: string }[];
  updates: { id: string; body: string; matter: { id: string; name: string } | null; seen: boolean }[];
}
interface Person {
  id: string;
  name: string;
  email: string;
  seen_at: string | null;
  link_expires_at: string | null;
  /** They've used a link for this client; and whether something new on it (or on the matter asked about) would show. */
  joined: boolean;
  sees: boolean;
  /** They've joined the firm since. */
  member: boolean;
  /** On this client, what's there that they aren't shown: all of it, or these matters. */
  stopped: "left" | "closed" | null;
  hidden: { id: string; name: string }[];
}

const one = async <T>(sql: string, params: unknown[] = []) => (await pg.query<{ v: T }>(sql, params)).rows[0]?.v as T;
/** As a member of a firm, and kept (`asUser` rolls back). */
const as = async <T>(who: string, sql: string, params: unknown[] = []) =>
  db.asMember(who, async (q) => (await q.query<{ v: T }>(sql, params)).rows[0]?.v as T);
/** Its hint, or its code, when it's refused; "ok" when it isn't. */
const refusal = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    // Supabase's image adds its own hint to a permission error ("Grant the required privileges…"): that one is read by its code.
    (err: { hint?: string; code?: string }) => (err.code === "42501" && err.hint?.startsWith("Grant the required privileges") ? err.code : (err.hint ?? err.code)),
  );

const invite = (by: string, client: string, name: string, email: string) => as<Link>(by, "select public.portal_invite($1, $2, $3) as v", [client, name, email]);
const newLink = (by: string, access: string) => as<Link>(by, "select public.portal_new_link($1) as v", [access]);
const turnOff = (by: string, access: string) => as(by, "select public.portal_turn_off($1) as v", [access]);
const people = (by: string, client: string, matter: string | null = null) => as<Person[]>(by, "select public.portal_people($1, $2) as v", [client, matter]);
interface Answer {
  session?: string;
  expires_at?: string;
  error?: string;
}
const passwordsFor = (token: string, email: string | null, session: string | null = null, address = HERE) =>
  one<{ email?: string; passwords?: { id: string; hash: string; kept: boolean }[]; error?: string }>("select public.portal_link_passwords($1, $2, $3, $4) as v", [
    address,
    token,
    email,
    session,
  ]);
/** As the server does: it asks first, which counts a wrong address, then chooses a password with the link. */
async function join(token: string, email: string, word = "first-password", address = HERE): Promise<Answer> {
  const asked = await passwordsFor(token, email, null, address);
  if (asked.error) return { error: asked.error };
  return one<Answer>("select public.portal_join($1, $2, $3, $4) as v", [address, token, email, hash(word)]);
}
/** Signed in: added as it is, or with a new password. */
const take = (session: string, token: string, word?: string) =>
  one<Answer & { added?: true }>("select public.portal_take_link($1, $2, $3, $4) as v", [HERE, session, token, word ? hash(word) : null]);
const linkState = async (token: string, session: string | null = null, address = HERE) =>
  (await one<{ offer: string; email?: string } | null>("select public.portal_link_state($1, $2, $3) as v", [address, token, session]))?.offer ?? null;
const home = (session: string, address = HERE) => one<Home | null>("select public.portal_home($1, $2) as v", [address, session]);
const passwords = (email: string, address = HERE) => one<{ id: string; hash: string }[]>("select public.portal_passwords($1, $2) as v", [address, email]);
/** As the server does: the account the password opens, of the ones the address has there. */
async function signIn(email: string, word: string, address = HERE): Promise<{ session: string } | null> {
  const mine = (await passwords(email, address)).find((p) => p.hash === hash(word));
  return mine ? one("select public.portal_sign_in($1, $2) as v", [address, mine.id]) : null;
}
const agreementLink = (session: string, recipient: string) => one<string | null>("select public.portal_agreement($1, $2, $3) as v", [HERE, session, recipient]);

/** Someone signed in, by a link this lawyer made. */
async function signedIn(by: string, client: string, name: string, email: string, word?: string): Promise<{ session: string; access: string }> {
  const link = await invite(by, client, name, email);
  const { session } = await join(link.token, email, word);
  return { session: session!, access: link.access };
}
/** Someone at the firm, for as long as a test needs them. */
async function joiner(id: string, email: string, role = "attorney"): Promise<string> {
  await createUser(pg, id, email);
  await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, $3)", [firmId, id, role]);
  return id;
}
const leave = (id: string) => pg.query("delete from public.workspace_members where workspace_id = $1 and user_id = $2", [firmId, id]);
/** A new client, with no matters, which everyone at the firm can open. */
const newClient = (name: string) =>
  one<string>("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', $2, 'client', $3) returning id as v", [firmId, name, dana]);
/** Dana's matter, and hers alone when it's walled. */
const newMatter = (client: string, name: string, access: "open" | "walled" = "open") =>
  one<string>(
    "insert into public.matters (workspace_id, client_id, name, access, lead_id, created_by) values ($1, $2, $3, $4, $5, $5) returning id as v",
    [firmId, client, name, access, dana],
  );
/** Every password they've had, as the server is told of them to check a new one. */
const everUsed = async (token: string, email: string) => Object.fromEntries((await passwordsFor(token, email)).passwords!.map((p) => [p.hash.split("$").at(-1)!, p.kept]));
const tell = (by: string, at: { client: string; matter?: string | null }, body: string, over: { channel?: string; status?: string } = {}) =>
  as<string>(
    by,
    "insert into public.client_updates (workspace_id, client_id, matter_id, channel, body, status) values ($1, $2, $3, $4, $5, $6) returning id as v",
    [firmId, at.client, at.matter ?? null, over.channel ?? "portal", body, over.status ?? "sent"],
  );
const person = async (by: string, client: string, email: string, matter: string | null = null) => (await people(by, client, matter)).find((p) => p.email === email)!;
const titles = (h: Home | null) => h!.agreements.map((a) => a.title).sort();
const words = (h: Home | null) => h!.updates.map((u) => u.body).sort();

beforeAll(async () => {
  pg = await createTestDb();
  if (ON_REAL_POSTGRES) await restoreAgreementStarters(pg);
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  await createUser(pg, OMAR, "omar@example.com");
  await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney')", [firmId, OMAR]);
  await createUser(pg, RIVAL, "owner@brooklegal.example");
  const rivals = await one<string>("insert into public.workspaces (kind, name, created_by) values ('org', 'Brook Legal', $1) returning id as v", [RIVAL]);
  await pg.query(
    `insert into public.brand_kits (workspace_id, stage, color, font, portal_address, sender_name, updated_by)
     values ($1, 'published', '#2457f5', 'inter', 'brook-legal', 'Brook Legal', $2)`,
    [rivals, RIVAL],
  );
}, 120_000);

describe("giving someone at a client a sign-in", () => {
  it("waits for the firm's published address", async () => {
    expect(await refusal(invite(dana, bellhaven, "Marcus Hale", MARCUS))).toBe("portal_no_address");
    await pg.query(
      `insert into public.brand_kits (workspace_id, stage, color, font, portal_address, sender_name, updated_by)
       values ($1, 'published', '#2457f5', 'inter', $2, 'Marrow & Lisle LLP', $3)`,
      [firmId, HERE, dana],
    );
    expect(await invite(dana, bellhaven, "Marcus Hale", MARCUS)).toMatchObject({ address: HERE, token: expect.stringMatching(/^[0-9a-f]{64}$/) });
  });

  it("is a lawyer's to do, for a client they can see; one they can't is the same as none", async () => {
    expect(await refusal(invite(priya, bellhaven, "Marcus Hale", MARCUS))).toBe("portal_not_lawyer");
    const walled = await refusal(invite(OMAR, ridgeway, "Elena Voss", ELENA));
    expect(walled).toBe("portal_client_not_found");
    expect(await refusal(invite(OMAR, "5eed0000-0000-4000-8000-0000000fffff", "Elena Voss", ELENA))).toBe(walled);
    const { access } = await invite(dana, ridgeway, "Elena Voss", ELENA);
    for (const act of [newLink(OMAR, access), turnOff(OMAR, access), newLink(OMAR, "5eed0000-0000-4000-8000-0000000fffff")])
      expect(await refusal(act)).toBe("portal_client_not_found");
    expect(await people(OMAR, ridgeway)).toEqual([]);
    expect(await people(RIVAL, ridgeway)).toEqual([]);
    // Someone who can see the client sees who has it, a paralegal too.
    expect((await people(priya, bellhaven)).map((p) => p.name)).toContain("Marcus Hale");
    expect(await refusal(newLink(priya, (await people(priya, bellhaven))[0]!.id))).toBe("portal_not_lawyer");
  });

  it("asks for a name and an address, and not one of the firm's own people", async () => {
    expect(await refusal(invite(dana, bellhaven, "  ", MARCUS))).toBe("portal_name");
    expect(await refusal(invite(dana, bellhaven, "Marcus Hale", "marcus"))).toBe("portal_email");
    expect(await refusal(invite(dana, bellhaven, "Sam Reyes", "Sam@example.com"))).toBe("portal_member");
  });

  it("keeps only hashes, and nobody at the firm reads or writes any of it directly", async () => {
    const link = await invite(dana, bellhaven, "Marcus Hale", MARCUS);
    const { session } = await join(link.token, MARCUS);
    const stored = JSON.stringify([
      (await pg.query("select * from public.portal_links")).rows,
      (await pg.query("select * from public.portal_sessions")).rows,
    ]);
    expect(stored).not.toContain(link.token);
    expect(stored).not.toContain(session);
    for (const table of ["portal_accounts", "portal_access", "portal_links", "portal_sessions"]) {
      expect(await refusal(as(dana, `select 1 as v from public.${table}`))).toBe("42501");
      expect(await refusal(as(dana, `delete from public.${table}`))).toBe("42501");
    }
    // Nor does anyone run what's the server's, or the database's own.
    for (const call of [
      `public.portal_home('${HERE}', '${session}')`,
      `public.portal_passwords('${HERE}', '${MARCUS}')`,
      `public.portal_link_passwords('${HERE}', '${link.token}', '${MARCUS}')`,
      `public.portal_sign_in('${HERE}', '${link.access}', '${hash("first-password")}')`,
      `public.portal_join('${HERE}', '${link.token}', '${MARCUS}', '${hash("mine-now")}')`,
      `public.portal_take_link('${HERE}', '${session}', '${link.token}')`,
      `public.portal_link_state('${HERE}', '${link.token}')`,
      `public.portal_agreement('${HERE}', '${session}', '${SEED_AGREEMENTS.waiverSent}')`,
      `public.portal_seen('${HERE}', '${session}', '{}')`,
      `public.portal_sign_out('${session}')`,
      `private.portal_make_link('${link.access}')`,
      `private.portal_session('${HERE}', '${session}')`,
      `private.portal_shows('${link.access}', '${bellhaven}', null)`,
    ])
      expect(await refusal(as(dana, `select ${call} as v`)), call).toBe("42501");
    expect(await home(session!)).not.toBeNull();
  });
});

describe("a firm's portal", () => {
  const firm = (address: string) => one<Record<string, unknown> | null>("select public.portal_firm($1) as v", [address]);

  it("has the firm's published brand, for paper and for its own colour, and its clock", async () => {
    const png = Buffer.from("89504e470d0a1a0a", "hex");
    const logo = await one<string>(
      "insert into public.brand_assets (workspace_id, content_type, bytes, created_by) values ($1, 'image/png', $2, $3) returning id as v",
      [firmId, png, dana],
    );
    await pg.query("update public.brand_kits set logo_dark = $2 where workspace_id = $1 and stage = 'published'", [firmId, logo]);
    expect(await firm(HERE)).toMatchObject({
      firm: "Marrow & Lisle LLP",
      color: "#2457f5",
      logo: null,
      logo_on_brand: `data:image/png;base64,${png.toString("base64")}`,
      time_zone: "America/New_York",
    });
  });

  it("isn't at an address no firm has published, and only the server asks", async () => {
    expect(await firm("no-such-firm")).toBeNull();
    expect(await refusal(as(dana, "select public.portal_firm($1) as v", [HERE]))).toBe("42501");
  });
});

describe("a link", () => {
  it("opens once, for whoever types the address it was made for", async () => {
    const link = await invite(dana, bellhaven, "Marcus Hale", MARCUS);
    expect(await linkState(link.token)).toBe("open");
    expect(await join(link.token, JORDAN)).toEqual({ error: "email" });
    expect(await join(link.token, ` ${MARCUS.toUpperCase()} `)).toMatchObject({ session: expect.stringMatching(/^[0-9a-f]{64}$/) });
    expect(await join(link.token, MARCUS)).toEqual({ error: "link" });
    expect(await linkState(link.token)).toBeNull();
  });

  it("closes after five wrong addresses, seven days, a newer link, or at another firm's portal", async () => {
    const guessed = await invite(dana, bellhaven, "Marcus Hale", MARCUS);
    const tries = [];
    for (let i = 0; i < 5; i++) tries.push((await join(guessed.token, `guess${i}@example.com`)).error);
    expect(tries).toEqual(["email", "email", "email", "email", "link"]);
    expect(await join(guessed.token, MARCUS)).toEqual({ error: "link" });

    const old = await newLink(dana, guessed.access);
    await pg.query("update public.portal_links set expires_at = now() - interval '1 second' where access_id = $1 and used_at is null", [old.access]);
    expect(await join(old.token, MARCUS)).toEqual({ error: "link" });

    const first = await newLink(dana, guessed.access);
    const second = await newLink(sam, guessed.access);
    expect(await linkState(first.token)).toBeNull();
    expect(await linkState(second.token, null, "brook-legal")).toBeNull();
    expect(await join(second.token, MARCUS, "a", "brook-legal")).toEqual({ error: "link" });
    expect(await linkState(second.token)).toBe("open");
    expect(await linkState("nothing")).toBeNull();
  });

  it("stops with whoever made it leaving the firm", async () => {
    const leaver = await joiner("00000000-0000-4000-8000-0000000006a3", "leaver@example.com");
    const link = await invite(leaver, bellhaven, "Jordan Pike", JORDAN);
    await leave(leaver);
    expect(await join(link.token, JORDAN)).toEqual({ error: "link" });
  });

  it("stops when the firm's portal moves to another address, and the client's record says there's none", async () => {
    const client = await newClient("Quarry & Lane");
    const link = await invite(dana, client, "Ines Lane", "ines@quarrylane.example");
    const move = (to: string) => pg.query("update public.brand_kits set portal_address = $2 where workspace_id = $1 and stage = 'published'", [firmId, to]);
    const open = async () => (await person(dana, client, "ines@quarrylane.example")).link_expires_at !== null;
    expect(await open()).toBe(true);
    await move("marrow-and-lisle");
    expect(await linkState(link.token, null, "marrow-and-lisle")).toBeNull();
    expect(await linkState(link.token)).toBeNull();
    expect(await open()).toBe(false);
    await move(HERE);
    expect(await linkState(link.token)).toBe("open");
  });
});

describe("signing in", () => {
  it("takes the password the server checked, at that firm's portal, until they sign out", async () => {
    await signedIn(dana, bellhaven, "Marcus Hale", MARCUS, "quiet harbor lights");
    const [mine, ...others] = await passwords(" Marcus.Hale@example.com ");
    expect([mine!.hash, others]).toEqual([hash("quiet harbor lights"), []]);
    expect(await passwords(MARCUS, "brook-legal")).toEqual([]);
    expect(await passwords("nobody@example.com")).toEqual([]);
    // Not at another firm's portal.
    expect(await one("select public.portal_sign_in($1, $2) as v", ["brook-legal", mine!.id])).toBeNull();
    expect(await signIn(MARCUS, "another password")).toBeNull();
    const { session } = (await signIn(MARCUS, "quiet harbor lights"))!;
    expect((await home(session))!.email).toBe(MARCUS);
    expect(await home(session, "brook-legal")).toBeNull();
    await one("select public.portal_sign_out($1) as v", [session]);
    expect(await home(session)).toBeNull();
  });

  it("lasts twelve hours, and a new password signs every other browser out", async () => {
    const before = await signedIn(dana, bellhaven, "Marcus Hale", MARCUS, "one password");
    const [checked] = await passwords(MARCUS);
    const { session } = (await signIn(MARCUS, "one password"))!;
    await pg.query("update public.portal_sessions set expires_at = now() - interval '1 second' where token_hash = encode(sha256(convert_to($1, 'UTF8')), 'hex')", [session]);
    expect(await home(session)).toBeNull();
    expect(await home(before.session)).not.toBeNull();
    const after = await signedIn(dana, bellhaven, "Marcus Hale", MARCUS, "a newer one");
    expect(await home(before.session)).toBeNull();
    expect(await signIn(MARCUS, "one password")).toBeNull();
    // Nor when the server had checked the old one just before.
    expect(await one("select public.portal_sign_in($1, $2) as v", [HERE, checked!.id])).toBeNull();
    expect(await home(after.session)).not.toBeNull();
  });

  it("knows every password they've had, so one a lawyer could know is never taken for a new one", async () => {
    const zoe = "zoe@lund.example";
    const client = await newClient("Lund Studio");
    // Sam opens his own link and picks the password. Dana turns it off, then gives Zoe the portal again.
    const sams = await signedIn(sam, client, "Zoe Lund", zoe, "chosen by sam");
    await turnOff(dana, sams.access);
    const first = await invite(dana, client, "Zoe Lund", zoe);
    expect(await passwords(zoe)).toEqual([]);
    expect(await everUsed(first.token, zoe)).toEqual({ "chosen by sam": false });
    const { session } = await join(first.token, zoe, "zoes own");
    // The one she has now can take Dana's links. After another, neither can, at any client.
    expect(await everUsed((await newLink(dana, first.access)).token, zoe)).toEqual({ "zoes own": true, "chosen by sam": false });
    expect((await take(session!, (await newLink(dana, first.access)).token, "zoes second")).session).toBeDefined();
    const elsewhere = await invite(dana, await newClient("Lund Family"), "Zoe Lund", zoe);
    expect(await everUsed(elsewhere.token, zoe)).toEqual({ "zoes second": true, "zoes own": false, "chosen by sam": false });
  });
});

describe("what they see", () => {
  it("is the agreements that reached their own address, and never a draft or one that's over", async () => {
    const marcus = await signedIn(dana, bellhaven, "Marcus Hale", MARCUS);
    const jordan = await signedIn(dana, bellhaven, "Jordan Pike", JORDAN);
    const elena = await signedIn(dana, ridgeway, "Elena Voss", ELENA);
    const title = (id: string) => one<string>("select title as v from public.agreements where id = $1", [id]);
    const states = async (session: string) => Object.fromEntries((await home(session))!.agreements.map((a) => [a.title, a.state]));
    expect(await states(marcus.session)).toEqual({
      [await title(SEED_AGREEMENTS.engagementCompleted)]: "completed",
      [await title(SEED_AGREEMENTS.waiverSent)]: "theirs",
    });
    expect(await states(jordan.session)).toEqual({ [await title(SEED_AGREEMENTS.hourlyViewed)]: "theirs" });
    // Declined, and a draft on the walled matter.
    expect(await states(elena.session)).toEqual({});
  });

  it("opens each by their own link, and by nobody else's", async () => {
    const marcus = await signedIn(dana, bellhaven, "Marcus Hale", MARCUS);
    const jordan = await signedIn(dana, bellhaven, "Jordan Pike", JORDAN);
    const [own] = (await home(jordan.session))!.agreements;
    const path = await agreementLink(jordan.session, own!.id);
    const token = path!.replace("/sign/", "");
    expect(await one("select token_hash as v from public.agreement_recipients where id = $1", [own!.id])).toBe(createHash("sha256").update(token).digest("hex"));
    expect(await agreementLink(marcus.session, own!.id)).toBeNull();
    // Someone else signs in their place now: it's theirs no more.
    await pg.query("update public.agreement_recipients set email = 'someone.else@example.com' where id = $1", [own!.id]);
    expect(await agreementLink(jordan.session, own!.id)).toBeNull();
    expect((await home(jordan.session))!.agreements).toEqual([]);
    await pg.query("update public.agreement_recipients set email = $2 where id = $1", [own!.id, JORDAN]);
    // From there, the way back is the firm's portal, and no other firm's.
    const back = (link: string) => one<string | null>("select public.portal_of_link($1) as v", [link]);
    expect(await back(token)).toBe(HERE);
    expect(await back("0".repeat(64))).toBeNull();
    expect(await back("not a link")).toBeNull();
    expect(await refusal(as(dana, "select public.portal_of_link($1) as v", [token]))).toBe("42501");
    await one("select public.portal_sign_out($1) as v", [jordan.session]);
    expect(await agreementLink(jordan.session, own!.id)).toBeNull();
  });

  it("has no agreement before it gets to them, once it's in the trash, or once it has run out", async () => {
    const { session } = await signedIn(dana, bellhaven, "Marcus Hale", MARCUS);
    const waiver = SEED_AGREEMENTS.waiverSent;
    const there = async () => (await home(session))!.agreements.some((a) => a.state === "theirs");
    expect(await there()).toBe(true);
    for (const [change, back] of [
      ["update public.agreement_recipients set status = 'pending' where agreement_id = $1", "update public.agreement_recipients set status = 'sent' where agreement_id = $1"],
      ["update public.agreements set deleted_at = now() where id = $1", "update public.agreements set deleted_at = null where id = $1"],
      ["update public.agreements set expires_at = now() - interval '1 minute' where id = $1", "update public.agreements set expires_at = now() + interval '9 days' where id = $1"],
    ] as const) {
      await pg.query(change, [waiver]);
      expect(await there(), change).toBe(false);
      await pg.query(back, [waiver]);
      expect(await there(), back).toBe(true);
    }
  });

  it("is what the firm told the client by the portal, by matter: not a draft, one held, or one sent another way", async () => {
    const { session } = await signedIn(dana, bellhaven, "Marcus Hale", MARCUS);
    const filed = await tell(dana, { client: bellhaven, matter: contractDispute }, "We filed your answer today.");
    await tell(dana, { client: bellhaven }, "Our office is closed on Monday.");
    await tell(dana, { client: bellhaven, matter: contractDispute }, "Drafting this one.", { status: "draft" });
    await tell(dana, { client: bellhaven, matter: contractDispute }, "Held for review.", { status: "held" });
    await tell(dana, { client: bellhaven, matter: contractDispute }, "Told them by phone.", { channel: "other" });
    const gone = await tell(dana, { client: bellhaven, matter: contractDispute }, "Sent, then taken back.");
    await pg.query("update public.client_updates set deleted_at = now() where id = $1", [gone]);
    await tell(dana, { client: ridgeway, matter: ridgewayAcquisition }, "For Ridgeway only.");
    const seen = await home(session);
    expect(words(seen)).toEqual(["Our office is closed on Monday.", "We filed your answer today."]);
    expect(seen!.updates.find((u) => u.id === filed)).toMatchObject({ matter: { id: contractDispute, name: "Bellhaven contract dispute" }, seen: false });
    expect(seen!.updates.find((u) => u.body.startsWith("Our office"))!.matter).toBeNull();
  });

  it("tells the firm an update reached them once it was on screen, and only one that was theirs to see", async () => {
    const { session } = await signedIn(dana, bellhaven, "Marcus Hale", MARCUS);
    const theirs = await tell(dana, { client: bellhaven, matter: contractDispute }, "The hearing is set.");
    const another = await tell(dana, { client: ridgeway, matter: ridgewayAcquisition }, "Not Marcus's.");
    const draft = await tell(dana, { client: bellhaven, matter: contractDispute }, "Not sent.", { status: "draft" });
    const status = (id: string) => one<string>("select status as v from public.client_updates where id = $1", [id]);
    await home(session);
    expect(await status(theirs)).toBe("sent");
    await one("select public.portal_seen($1, $2, $3) as v", [HERE, session, [theirs, another, draft]]);
    expect(await Promise.all([theirs, another, draft].map(status))).toEqual(["delivered", "sent", "draft"]);
    expect((await home(session))!.updates.find((u) => u.id === theirs)!.seen).toBe(true);
    expect((await people(dana, bellhaven)).find((p) => p.email === MARCUS)!.seen_at).not.toBeNull();
  });
});

describe("what whoever made the link can't read", () => {
  const LEASE = "The landlord has agreed.";
  const DISPUTE = "We filed your answer today.";
  const hourly = () => one<string>("select id as v from public.agreement_recipients where agreement_id = $1 and email = $2", [SEED_AGREEMENTS.hourlyViewed, JORDAN]);

  it("doesn't show: they could have used it themselves, so they could know the password", async () => {
    await tell(dana, { client: bellhaven, matter: leaseRenewal }, LEASE);
    // Sam can't open the lease renewal.
    const { session } = await signedIn(sam, bellhaven, "Jordan Pike", JORDAN, "chosen by sam");
    await one("select public.portal_seen($1, $2, '{}') as v", [HERE, session]);
    const seen = await home(session);
    expect(words(seen)).toContain(DISPUTE);
    expect(words(seen)).not.toContain(LEASE);
    expect(titles(seen)).toEqual([]);
    expect(await agreementLink(session, await hourly())).toBeNull();
    // Dana, who can open it, is told; Sam isn't.
    expect((await person(dana, bellhaven, JORDAN)).hidden).toEqual([{ id: leaseRenewal, name: "Bellhaven lease renewal" }]);
    expect((await person(sam, bellhaven, JORDAN)).hidden).toEqual([]);
    // Nor would the next update there reach Jordan, as one on the open matter would.
    expect((await person(dana, bellhaven, JORDAN, leaseRenewal)).sees).toBe(false);
    for (const at of [contractDispute, null]) expect((await person(dana, bellhaven, JORDAN, at)).sees).toBe(true);
    // About a matter the reader can't open, or another client's, nothing's said at all.
    expect(await people(sam, bellhaven, leaseRenewal)).toEqual([]);
    expect(await people(dana, bellhaven, ridgewayAcquisition)).toEqual([]);
  });

  it("shows once the client has chosen a password with someone else's link, which whoever made the first never had", async () => {
    // Sam makes Jordan's link, opens it himself, and tells Jordan the password he chose.
    const sams = await signedIn(sam, bellhaven, "Jordan Pike", JORDAN, "chosen by sam");
    const jordans = (await signIn(JORDAN, "chosen by sam"))!.session;
    const danas = await newLink(dana, sams.access);
    expect(await linkState(danas.token, jordans)).toBe("password");
    expect(await take(jordans, danas.token)).toEqual({ error: "password" });
    expect(await linkState(danas.token)).toBe("open");
    // The one Sam knows is no new password.
    expect((await passwordsFor(danas.token, null, jordans)).passwords).toContainEqual(expect.objectContaining({ hash: hash("chosen by sam"), kept: false }));
    const { session } = await take(jordans, danas.token, "jordans own");
    expect(words(await home(session!))).toEqual(expect.arrayContaining([LEASE, DISPUTE]));
    expect(titles(await home(session!))).toHaveLength(1);
    expect(await agreementLink(session!, await hourly())).toMatch(/^\/sign\//);
    expect(await person(dana, bellhaven, JORDAN, leaseRenewal)).toMatchObject({ sees: true, stopped: null, hidden: [] });
    // Sam is signed out of the browser he had, and his password opens nothing.
    for (const old of [sams.session, jordans]) expect(await home(old)).toBeNull();
    expect(await signIn(JORDAN, "chosen by sam")).toBeNull();
    expect(await signIn(JORDAN, "jordans own")).not.toBeNull();
    // No one at the firm could know it now, so it doesn't hang on who made a link: another one is added as it is.
    expect(await linkState((await newLink(sam, sams.access)).token, session!)).toBe("yours");
    await pg.query("update public.matters set access = 'walled' where id = $1", [contractDispute]);
    expect(words(await home(session!))).toEqual(expect.arrayContaining([LEASE, DISPUTE]));
    await pg.query("update public.matters set access = 'open' where id = $1", [contractDispute]);

    // Sam sets a new one with a link of his own: what he can't open is gone again.
    const again = await newLink(sam, sams.access);
    const his = await join(again.token, JORDAN, "sams again");
    expect(words(await home(his.session!))).not.toContain(LEASE);
    expect(await signIn(JORDAN, "jordans own")).toBeNull();
  });

  it("shows with a link from someone who can read it, used without signing in", async () => {
    await signedIn(sam, bellhaven, "Jordan Pike", JORDAN, "by sam");
    const { session } = await signedIn(dana, bellhaven, "Jordan Pike", JORDAN, "by dana");
    expect(words(await home(session))).toEqual(expect.arrayContaining([LEASE, DISPUTE]));
    // It was their only client, so the first password signs nobody in.
    expect((await passwords(JORDAN)).map((p) => p.hash)).toEqual([hash("by dana")]);
  });

  it("stays shut whatever link they use for another client, and this client's record is as it was", async () => {
    const [fennel, own] = [await newClient("Fennel & Co"), await newClient("Kim Roe (personal)")];
    const kim = "kim@fennel.example";
    await newMatter(fennel, "Supply contract");
    const probe = await newMatter(fennel, "Finance investigation", "walled");
    await tell(dana, { client: fennel, matter: probe }, "We should interview Kim.");
    await tell(dana, { client: fennel }, "The contract is signed.");
    const { session, access } = await signedIn(OMAR, fennel, "Kim Roe", kim, "kims own");
    const before = await person(dana, fennel, kim, probe);
    expect(before).toMatchObject({ sees: false, stopped: null, hidden: [{ id: probe }] });

    // Sam's link for her own client, with a new password; then Dana's for that one too, who can read the investigation.
    const sams = await invite(sam, own, "Kim Roe", kim);
    const { session: second } = await take(session, sams.token, "kims second");
    expect(await take(second!, (await newLink(dana, sams.access)).token)).toEqual({ added: true });
    expect((await home(second!))!.clients.map((c) => c.id).sort()).toEqual([fennel, own].sort());
    expect(words(await home(second!))).toEqual(["The contract is signed."]);
    expect(await person(dana, fennel, kim, probe)).toEqual(before);
    // Omar leaves the firm: what he gave goes, and her other client stays.
    await leave(OMAR);
    expect((await home(second!))!.clients.map((c) => c.id)).toEqual([own]);
    expect(await person(dana, fennel, kim)).toMatchObject({ joined: true, sees: false, stopped: "left" });
    await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney')", [firmId, OMAR]);
    // Dana's link for this client opens it.
    expect(await take(second!, (await newLink(dana, access)).token)).toEqual({ added: true });
    expect(words(await home(second!))).toEqual(["The contract is signed.", "We should interview Kim."]);
  });

  it("counts only the links used with the password they have now", async () => {
    // Sam's link moves the lease renewal's reader to a password he could know: Dana's earlier link counts no more.
    const first = await signedIn(dana, bellhaven, "Jordan Pike", JORDAN, "with dana");
    expect(words(await home(first.session))).toContain(LEASE);
    const { session } = await join((await newLink(sam, first.access)).token, JORDAN, "with sam");
    expect(words(await home(session!))).not.toContain(LEASE);
    // And she's used one for another client with her own: taking his link there brings nothing of hers along.
    const other = await signedIn(dana, await newClient("Pike Rentals"), "Jordan Pike", JORDAN, "pike rentals");
    expect(await take(other.session, (await newLink(sam, first.access)).token)).toEqual({ error: "password" });
    const { session: both } = await take(other.session, (await newLink(sam, first.access)).token, "for both");
    expect(words(await home(both!))).toContain(DISPUTE);
    expect(words(await home(both!))).not.toContain(LEASE);
  });

  it("can't be reached by taking a link made for someone else", async () => {
    const marcus = await signedIn(sam, bellhaven, "Marcus Hale", MARCUS);
    const { token } = await invite(dana, bellhaven, "Jordan Pike", JORDAN);
    expect(await linkState(token, marcus.session)).toBe("open");
    expect(await take(marcus.session, token)).toEqual({ error: "link" });
    expect(await take(marcus.session, token, "marcuss new")).toEqual({ error: "link" });
    expect(await passwordsFor(token, null, marcus.session)).toEqual({ error: "link" });
    expect(await linkState(token)).toBe("open");
    expect(await home(marcus.session)).not.toBeNull();
  });

  it("goes as they lose it: off its team, when it's walled, and everything once they've left the firm", async () => {
    const maker = await joiner("00000000-0000-4000-8000-0000000006a4", "joiner@example.com");
    await pg.query("insert into public.matter_team (matter_id, workspace_id, user_id, role, added_by) values ($1, $2, $3, 'member', $4)", [leaseRenewal, firmId, maker, dana]);
    const { session, access } = await signedIn(maker, bellhaven, "Jordan Pike", JORDAN, "the makers");
    const shows = async () => {
      const seen = await home(session);
      return [words(seen).includes(LEASE), words(seen).includes(DISPUTE), seen!.clients.length > 0];
    };
    expect(await shows()).toEqual([true, true, true]);
    // Taken off the lease renewal, then the open matter is walled: nothing of the client's is open to them.
    expect(await removeFromTeam(db, { userId: dana, firmId }, leaseRenewal, maker)).toBe("ok");
    expect(await shows()).toEqual([false, true, true]);
    await pg.query("update public.matters set access = 'walled' where id = $1", [contractDispute]);
    expect(await shows()).toEqual([false, false, false]);
    expect(await person(dana, bellhaven, JORDAN)).toMatchObject({ joined: true, sees: false, stopped: "closed" });
    await pg.query("update public.matters set access = 'open' where id = $1", [contractDispute]);
    expect(await shows()).toEqual([false, true, true]);

    // They leave, with a password they may know: open matters, whole-client updates and signing links go too.
    await tell(dana, { client: bellhaven }, "Told after they left.");
    await leave(maker);
    expect(await shows()).toEqual([false, false, false]);
    const back = (await signIn(JORDAN, "the makers"))!.session;
    expect(await home(back)).toMatchObject({ clients: [], agreements: [], updates: [] });
    expect(await agreementLink(back, await hourly())).toBeNull();
    expect(await person(dana, bellhaven, JORDAN)).toMatchObject({ joined: true, sees: false, stopped: "left" });
    // Dana's link brings all of it back, for whoever has the password it's used with and not for them.
    const { token } = await newLink(dana, access);
    expect(await linkState(token, back)).toBe("password");
    const { session: now } = await take(back, token, "jordans own");
    expect(words(await home(now!))).toEqual(expect.arrayContaining([LEASE, DISPUTE, "Told after they left."]));
    expect(await person(dana, bellhaven, JORDAN)).toMatchObject({ sees: true, stopped: null });
    expect(await signIn(JORDAN, "the makers")).toBeNull();
  });
});

describe("one person, two clients", () => {
  it("shows the second only once its link is used, and says nothing of the first to whoever gives it", async () => {
    const client = await newClient("Voss Family Trust");
    const first = await signedIn(dana, ridgeway, "Elena Voss", ELENA, "elenas own");
    // Omar can't see Ridgeway. His answer is the one he'd get for anyone.
    const second = await invite(OMAR, client, "E. Voss (trustee)", ELENA);
    expect(Object.keys(second).sort()).toEqual(["access", "address", "expires_at", "token"]);
    await tell(OMAR, { client }, "The trust deed is ready.");
    const fresh = { name: "E. Voss (trustee)", seen_at: null, joined: false, sees: false, stopped: null, hidden: [] };
    expect(await person(OMAR, client, ELENA)).toMatchObject(fresh);
    // She looks at her portal, without his link: nothing of his is there, and his record doesn't say she looked.
    const seen = await home(first.session);
    await one("select public.portal_seen($1, $2, '{}') as v", [HERE, first.session]);
    expect(seen!.clients.map((c) => c.id)).toEqual([ridgeway]);
    expect(words(seen)).not.toContain("The trust deed is ready.");
    expect(await person(OMAR, client, ELENA)).toMatchObject(fresh);

    // Omar uses the link himself: nothing on screen names Ridgeway. Dana's record, and what she gave, are as they were.
    const { session: omars } = await join(second.token, ELENA, "omars guess");
    await one("select public.portal_seen($1, $2, '{}') as v", [HERE, omars]);
    const taken = await home(omars!);
    expect(taken!.clients.map((c) => c.id)).toEqual([client]);
    expect(JSON.stringify(taken)).not.toContain("Ridgeway");
    expect(await person(dana, ridgeway, ELENA)).toMatchObject({ joined: true, sees: true, stopped: null });
    expect((await home(first.session))!.clients.map((c) => c.id)).toEqual([ridgeway]);
    expect((await passwords(ELENA)).map((p) => p.hash).sort()).toEqual([hash("elenas own"), hash("omars guess")].sort());

    // Omar's next link, taken where she's signed in with her own: one new password for both, and his opens nothing.
    const { token } = await newLink(OMAR, second.access);
    expect(await linkState(token, first.session)).toBe("password");
    const { session: both } = await take(first.session, token, "elenas for both");
    expect((await home(both!))!.clients.map((c) => c.id).sort()).toEqual([client, ridgeway].sort());
    expect(await home(omars!)).toBeNull();
    expect((await passwords(ELENA)).map((p) => p.hash)).toEqual([hash("elenas for both")]);

    // Turned off for one, the other goes on; with neither, the password opens nothing and every browser is signed out.
    await turnOff(dana, second.access);
    expect((await home(both!))!.clients.map((c) => c.id)).toEqual([ridgeway]);
    await turnOff(dana, first.access);
    expect(await home(both!)).toBeNull();
    expect(await passwords(ELENA)).toEqual([]);
    const back = await invite(dana, ridgeway, "Elena Voss", ELENA);
    expect(await signIn(ELENA, "elenas for both")).toBeNull();
    expect((await join(back.token, ELENA, "elenas new")).session).toBeDefined();
  });

  it("is one press for both from the same lawyer, and one password when it's typed again", async () => {
    const [one1, two, three] = [await newClient("Pell Bakery"), await newClient("Pell Catering"), await newClient("Pell Family")];
    const ana = "ana@pell.example";
    const { session } = await signedIn(dana, one1, "Ana Pell", ana, "anas own");
    const second = await invite(dana, two, "Ana Pell", ana);
    expect(await linkState(second.token, session)).toBe("yours");
    expect(await take(session, second.token)).toEqual({ added: true });
    expect(await take(session, second.token)).toEqual({ error: "link" });
    expect((await home(session))!.clients.map((c) => c.id).sort()).toEqual([one1, two].sort());
    // Not signed in, the server finds the password she has already: Dana's link can go with it, and Omar's can't.
    const danas = await invite(dana, three, "Ana Pell", ana);
    expect((await passwordsFor(danas.token, ana)).passwords).toMatchObject([{ hash: hash("anas own"), kept: true }]);
    const omars = await newLink(OMAR, danas.access);
    expect((await passwordsFor(omars.token, ana)).passwords).toMatchObject([{ hash: hash("anas own"), kept: false }]);
  });

  it("forgotten, a new link opens its own client, and what the other password opens stays with it", async () => {
    const [bakery, studio] = [await newClient("Rowe Bakery"), await newClient("Rowe Studio")];
    const kit = "kit@rowe.example";
    const { session } = await signedIn(dana, bakery, "Kit Rowe", kit, "kits old one");
    const { access, token } = await invite(dana, studio, "Kit Rowe", kit);
    await take(session, token);
    const reset = await join((await newLink(dana, access)).token, kit, "kits new one");
    expect((await home(reset.session!))!.clients.map((c) => c.id)).toEqual([studio]);
    expect((await home(session))!.clients.map((c) => c.id)).toEqual([bakery]);
    expect((await home((await signIn(kit, "kits old one"))!.session))!.clients.map((c) => c.id)).toEqual([bakery]);
    expect((await home((await signIn(kit, "kits new one"))!.session))!.clients.map((c) => c.id)).toEqual([studio]);
  });

  it("stops for someone who joins the firm: they sign in to Spector itself, walls and all", async () => {
    const joined = "00000000-0000-4000-8000-0000000006a5";
    const client = await newClient("Tamsin Works");
    const { session, access } = await signedIn(dana, client, "Tam Ito", "tam@example.com", "tams own");
    const { token } = await newLink(dana, access);
    await createUser(pg, joined, "Tam@example.com");
    expect(await home(session)).not.toBeNull();
    await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'staff')", [firmId, joined]);
    expect(await home(session)).toBeNull();
    expect(await signIn("tam@example.com", "tams own")).toBeNull();
    expect(await join(token, "tam@example.com")).toEqual({ error: "link" });
    // The client's record says so, and makes no link that wouldn't open.
    expect(await person(dana, client, "tam@example.com")).toMatchObject({ member: true, sees: false, stopped: null, link_expires_at: null });
    expect(await refusal(newLink(dana, access))).toBe("portal_member");
    await leave(joined);
    expect(await home(session)).not.toBeNull();
  });

  it("goes with a client that's deleted, and comes back with it", async () => {
    const client = await newClient("Alder & Finch");
    const { session, access } = await signedIn(dana, client, "Ida Finch", "ida@alderfinch.example");
    const open = await newLink(dana, access);
    await pg.query("update public.clients set deleted_at = now() where id = $1", [client]);
    expect(await home(session)).toBeNull();
    expect(await passwords("ida@alderfinch.example")).toEqual([]);
    expect(await linkState(open.token)).toBeNull();
    // Its record can still be read, with nothing to do on it until it's restored.
    expect(await people(dana, client)).toMatchObject([{ name: "Ida Finch", link_expires_at: null, sees: false, stopped: null }]);
    expect(await refusal(newLink(dana, access))).toBe("portal_client_not_found");
    await pg.query("update public.clients set deleted_at = null where id = $1", [client]);
    expect((await home(session))!.clients.map((c) => c.id)).toEqual([client]);
  });
});

describe("two clients merged into one", () => {
  const merge = (keep: string, other: string) => as<{ merged: boolean }>(dana, "select public.merge_records('client', $1, $2) as v", [keep, other]);

  it("leaves everyone's portal as it was: their agreements, and what the firm told them on its matters and as a whole", async () => {
    const kept = await newClient("Bellhaven Group");
    const matter = await newMatter(bellhaven, "Bellhaven permits");
    const { session } = await signedIn(dana, bellhaven, "Marcus Hale", MARCUS);
    const told = [await tell(dana, { client: bellhaven, matter }, "The permit is in."), await tell(dana, { client: bellhaven }, "We're closed on Friday.")];
    const draft = await tell(dana, { client: bellhaven }, "Not sent yet.", { status: "draft" });
    await one("select public.portal_seen($1, $2, $3) as v", [HERE, session, told]);
    const before = (await home(session))!;
    expect(before.agreements).toHaveLength(2);
    // Sent, its words and where it is are fixed: not to another client by hand.
    expect(await refusal(as(dana, "update public.client_updates set client_id = $2 where id = $1", [told[1], kept]))).toBe("23514");

    expect(await merge(kept, bellhaven)).toMatchObject({ merged: true });
    const after = (await home(session))!;
    expect(after.clients.map((c) => c.id)).toEqual([kept]);
    const same = (h: Home) => ({ agreements: titles(h), updates: h.updates.map((u) => [u.id, u.body, u.matter?.id ?? null, u.seen]) });
    expect(same(after)).toEqual(same(before));
    const clientOf = (id: string) => one<string>("select client_id as v from public.client_updates where id = $1", [id]);
    expect(await Promise.all([...told, draft].map(clientOf))).toEqual([kept, kept, kept]);
    // A waiting one still opens.
    expect(await agreementLink(session, after.agreements.find((a) => a.state === "theirs")!.id)).toMatch(/^\/sign\//);
    expect(await refusal(as(dana, "update public.client_updates set client_id = $2 where id = $1", [told[1], ridgeway]))).toBe("23514");
  });

  it("keeps the sign-in someone uses when they had one on each", async () => {
    const [kept, merged] = [await newClient("Harborline Foods Inc."), await newClient("Harborline Foods")];
    const bo = "bo@harborline.example";
    const ona = "ona@harborline.example";
    const ty = "ty@harborline.example";
    // Bo never used the kept client's link; Ona is only on the merged one; Ty has a password for each, and was last at the kept one.
    const unused = await invite(dana, kept, "Bo Ortiz", bo);
    const bos = await signedIn(dana, merged, "Bo Ortiz", bo);
    const onas = await signedIn(dana, merged, "Ona Reed", ona);
    const tysOld = await signedIn(dana, merged, "Ty Ames", ty, "tys old one");
    const tys = await signedIn(dana, kept, "Ty Ames", ty, "tys own");
    await one("select public.portal_seen($1, $2, '{}') as v", [HERE, tys.session]);
    expect(await merge(kept, merged)).toMatchObject({ merged: true });
    expect((await people(dana, kept)).map((p) => [p.email, p.joined])).toEqual([
      [bo, true],
      [ona, true],
      [ty, true],
    ]);
    for (const { session } of [bos, onas, tys]) expect((await home(session))!.clients.map((c) => c.id)).toEqual([kept]);
    expect(await home(tysOld.session)).toBeNull();
    expect((await passwords(ty)).map((p) => p.hash)).toEqual([hash("tys own")]);
    expect(await linkState(unused.token)).toBeNull();
  });

  it("shows no more than whoever gave them either one can open", async () => {
    const [kept, merged] = [await newClient("Tide & Co"), await newClient("Tide Holdings")];
    for (const client of [kept, merged]) await newMatter(client, "Permits");
    const [keptProbe, mergedProbe] = [await newMatter(kept, "Kept probe", "walled"), await newMatter(merged, "Merged probe", "walled")];
    await tell(dana, { client: kept, matter: keptProbe }, "On the kept probe.");
    await tell(dana, { client: merged, matter: mergedProbe }, "On the merged probe.");
    for (const client of [kept, merged]) await tell(dana, { client }, `To ${client}`);
    const addresses = { lee: "lee@tide.example", mia: "mia@tide.example", noa: "noa@tide.example" };
    const theirs = (session: string) => home(session).then((h) => words(h).filter((w) => !w.startsWith("To ")));
    // Lee has the merged one from Omar and Sam, so nobody could know the password: neither is on the kept probe.
    const lee = await signedIn(OMAR, merged, "Lee", addresses.lee, "lees first");
    const { session: lees } = await take(lee.session, (await newLink(sam, lee.access)).token, "lees second");
    // Mia has the kept one from Omar and the merged one from Dana, with one password.
    const mia = await signedIn(OMAR, kept, "Mia", addresses.mia, "mias first");
    const { session: mias } = await take(mia.session, (await invite(dana, merged, "Mia", addresses.mia)).token, "mias second");
    expect(await theirs(mias!)).toEqual(["On the merged probe."]);
    // Noa has the same, with a password for each, and was last on Omar's.
    const noasOld = await signedIn(dana, merged, "Noa", addresses.noa, "noas merged");
    const noa = await signedIn(OMAR, kept, "Noa", addresses.noa, "noas kept");
    await one("select public.portal_seen($1, $2, '{}') as v", [HERE, noa.session]);

    expect(await merge(kept, merged)).toMatchObject({ merged: true });
    expect(await theirs(lees!)).toEqual([]);
    expect(await theirs(mias!)).toEqual(["On the kept probe.", "On the merged probe."]);
    expect(await theirs(noa.session)).toEqual([]);
    expect(await home(noasOld.session)).toBeNull();
    for (const session of [lees!, mias!, noa.session]) expect((await home(session))!.updates.filter((u) => u.body.startsWith("To "))).toHaveLength(2);
  });
});

it("never has a password someone at the firm could know open what another gave", async () => {
  // Every account and link the tests above left behind.
  expect(await one<number>("select count(*)::int as v from public.portal_links l join public.portal_accounts x on x.id = l.account_id where x.known_to is not null")).toBeGreaterThan(10);
  expect(await one("select count(*)::int as v from public.portal_links l join public.portal_accounts x on x.id = l.account_id where l.made_by <> x.known_to")).toBe(0);
});

it("is on the firm's audit log, behind the client's wall, with no link or other client in it", async () => {
  const link = await invite(dana, ridgeway, "Elena Voss", ELENA);
  await join(link.token, ELENA);
  await turnOff(dana, link.access);
  const log = async (who: string) =>
    asUser(pg, who, async (tx) =>
      (await tx.query<{ action: string; summary: string; detail: unknown }>("select action, summary, detail from public.audit_events where action like 'portal.%' and client_id = $1", [ridgeway])).rows,
    );
  const seen = await log(dana);
  expect(new Set(seen.map((e) => e.action))).toEqual(new Set(["portal.given", "portal.link_made", "portal.joined", "portal.turned_off"]));
  expect(JSON.stringify(seen)).not.toContain(link.token);
  expect(await log(OMAR)).toEqual([]);
});
