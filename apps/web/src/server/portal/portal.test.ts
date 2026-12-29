import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join as path, resolve } from "node:path";
import { memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { EMPTY_FORM, PORTAL_COPY, type PortalFormState } from "@/components/portal/forms";

/**
 * Client accounts (client portal, slice 3), through the actions and reads the screens use, on the seeded firm: a lawyer
 * gives someone at a client a link, they join with it and sign in, and the portal shows what's theirs. The database's
 * own rules (whose link, walls, merges, leaving) are in packages/db/test/portal-accounts.test.ts.
 */

// Each sign-in here hashes a password for real, a few of them a test.
vi.setConfig({ testTimeout: 30_000 });

let db: LocalDb;
let member: MemberRow | null = null;
/** The client's browser: its cookies, and where it's calling from (which counts only on Vercel, that sets the header). */
const jar = new Map<string, { value: string; options: Record<string, unknown> }>();
let ip = "203.0.113.7";
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/member")>()),
  currentMember: async () => member,
  requireMember: async () => member,
}));
vi.mock("@/lib/auth-limits", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/auth-limits")>()),
  AUTH_TIMING: { passwordMs: 0, sendMs: 0, codeMs: 0 },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "user-agent": "Test browser", "x-real-ip": ip }),
  cookies: async () => ({
    get: (name: string) => jar.get(name),
    set: (name: string, value: string, options: Record<string, unknown>) => (options.maxAge === 0 ? void jar.delete(name) : void jar.set(name, { value, options })),
  }),
}));

const staff = await import("@/app/(paper)/(app)/clients/portal-actions");
const portal = await import("@/app/(paper)/(portal)/portal/[address]/actions");
const { GET: openAgreement } = await import("@/app/(paper)/(portal)/portal/[address]/agreements/[id]/route");
const { portalPeople } = await import("./people");
const { portalFirm, portalHome, portalLink, portalOfLink } = await import("./client");
const { readPortalSession } = await import("./cookie");
const { PORTAL_LIMITS } = await import("./limits");

const HERE = "marrow-lisle";
const MARCUS = { name: "Marcus Hale", email: "marcus.hale@example.com" };
const { bellhaven, ridgeway } = SEED.clients;
let dir: string;
let people: Record<"dana" | "sam" | "priya", MemberRow>;
const as = (who: keyof typeof people) => {
  member = people[who];
};

/** A form as the page sends it: what was typed, and where it was sent from. */
const form = (email: string, password: string, { token = null, to = null, address = HERE }: { token?: string | null; to?: string | null; address?: string } = {}) => {
  const data = new FormData();
  data.set("address", address);
  if (token !== null) data.set("token", token);
  if (to !== null) data.set("to", to);
  data.set("email", email);
  data.set("password", password);
  return data;
};
/** Where an action sent them; or the form it came back with. */
async function outcome(answer: Promise<PortalFormState | void>): Promise<string | PortalFormState | void> {
  try {
    return await answer;
  } catch (err) {
    const digest = String((err as { digest?: unknown }).digest ?? "");
    if (!digest.startsWith("NEXT_REDIRECT")) throw err;
    return digest.split(";")[2]!;
  }
}
const join = (token: string, email: string, password: string, to: string | null = null) => outcome(portal.join(EMPTY_FORM, form(email, password, { token, to })));
const signIn = (email: string, password: string, token: string | null = null, to: string | null = null) =>
  outcome(portal.signIn(EMPTY_FORM, form(email, password, { token, to })));
const newPassword = (token: string, password: string, to: string | null = null) => outcome(portal.newPassword(EMPTY_FORM, form("", password, { token, to })));
const takeLink = (token: string, to: string | null = null) => outcome(portal.takeLink(undefined, form("", "", { token, to })));
const offered = async (token: string) => (await portalLink(HERE, token, await readPortalSession()))?.offer ?? null;
const clients = async () => (await home())?.clients.map((c) => c.id) ?? null;
const home = async () => portalHome(HERE, await readPortalSession());
/** Every password kept, and whose. */
const kept = async () => (await db.asServer((q) => q.query<{ email: string; hash: string }>("select email, password_hash as hash from public.portal_accounts order by created_at"))).rows;

/** A lawyer's link for someone: its token. */
async function linkFor(who: keyof typeof people, client: string, person: { name: string; email: string }): Promise<{ access: string; token: string }> {
  as(who);
  const r = await staff.givePortal(client, person);
  if (!r.ok) throw new Error(r.message);
  expect(r.link.path).toMatch(/^\/portal\/marrow-lisle\/join\/[0-9a-f]{64}$/);
  return { access: r.link.access, token: r.link.path.split("/").at(-1)! };
}

beforeAll(async () => {
  dir = mkdtempSync(path(tmpdir(), "spector-portal-"));
  db = await openLocalDb(path(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  const of = async (id: string) => (await memberOf(db, id, SEED.firmId))!;
  people = { dana: await of(SEED.people.dana), sam: await of(SEED.people.sam), priya: await of(SEED.people.priya) };
}, 180_000);
afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => jar.clear());

describe("giving someone the portal", () => {
  it("waits for the firm's address, and says who can give it one", async () => {
    as("dana");
    expect(await portalPeople(bellhaven)).toEqual({ firm: expect.any(String), people: [], address: null, canInvite: true, canPublish: true });
    expect(await staff.givePortal(bellhaven, MARCUS)).toEqual({ ok: false, message: "Publish your firm's brand first: it gives the portal its address." });
    expect(await portalFirm(HERE)).toBeNull();
    await db.asServer((q) =>
      q.query(
        `insert into public.brand_kits (workspace_id, stage, color, font, portal_address, sender_name, updated_by)
         values ($1, 'published', '#2457f5', 'inter', $2, 'Marrow & Lisle LLP', $3)`,
        [SEED.firmId, HERE, SEED.people.dana],
      ),
    );
    expect(await portalPeople(bellhaven)).toMatchObject({ address: HERE });
    expect(await portalFirm(HERE)).toMatchObject({ time_zone: "America/New_York" });
  });

  it("is refused in words written for the person, for a paralegal, a bad address and a client they can't see", async () => {
    as("priya");
    expect(await portalPeople(bellhaven)).toMatchObject({ canInvite: false, canPublish: false });
    expect(await staff.givePortal(bellhaven, MARCUS)).toEqual({ ok: false, message: "Only a lawyer can give a client a sign-in." });
    as("sam");
    expect(await staff.givePortal(bellhaven, { name: "Marcus Hale", email: "marcus.hale" })).toEqual({ ok: false, message: "Check the email address." });
    expect(await staff.givePortal("not an id", MARCUS)).toEqual({ ok: false, message: "That isn't there any more. Refresh the page." });
    expect(await staff.endPortal("not an id")).toEqual({ ok: false, message: "That isn't there any more. Refresh the page." });
    as("priya");
    expect((await portalPeople(ridgeway)).people).toEqual([]);
  });
});

describe("a client's own sign-in", () => {
  it("starts from the link: their address, and a password they choose", async () => {
    const { token } = await linkFor("dana", bellhaven, MARCUS);
    expect(await portalLink(HERE, token, null)).toEqual({ offer: "open" });
    expect(await join(token, "marcus", "a long enough one")).toEqual({ email: "marcus", error: { field: "email", message: PORTAL_COPY.email } });
    expect(await join(token, MARCUS.email, "short")).toMatchObject({ error: { field: "password", message: PORTAL_COPY.passwordShort } });
    expect(await join(token, MARCUS.email, "Marcus.Hale@example.com")).toMatchObject({ error: { field: "password", message: PORTAL_COPY.passwordIsEmail } });
    // Someone it was forwarded to doesn't know whose it is, and isn't told.
    expect(await join(token, "someone.else@example.com", "a long enough one")).toEqual({
      email: "someone.else@example.com",
      error: { field: "email", message: PORTAL_COPY.otherEmail },
    });
    expect(jar.size).toBe(0);

    expect(await join(token, " Marcus.Hale@Example.com ", "a long enough one")).toBe(`/portal/${HERE}`);
    // Theirs alone: no script reads it, no other page is sent it.
    expect(jar.get("spector_portal")).toMatchObject({ value: expect.stringMatching(/^[0-9a-f]{64}$/), options: { httpOnly: true, sameSite: "lax", path: `/portal/${HERE}` } });
    expect(await home()).toMatchObject({ email: MARCUS.email, clients: [{ id: bellhaven, as: "Marcus Hale" }] });
    expect(await join(token, MARCUS.email, "a long enough one")).toEqual({ ...EMPTY_FORM, closed: true });
  });

  it("signs in with that password, at that firm, until they sign out", async () => {
    const wrong = { email: MARCUS.email, error: { field: "password", message: PORTAL_COPY.wrong } };
    expect(await signIn(MARCUS.email, "")).toMatchObject({ error: { message: PORTAL_COPY.passwordMissing } });
    expect(await signIn(MARCUS.email, "not the one")).toEqual(wrong);
    // An address with no account is answered the same.
    expect(await signIn("nobody@example.com", "not the one")).toEqual({ ...wrong, email: "nobody@example.com" });
    expect(await outcome(portal.signIn(EMPTY_FORM, form(MARCUS.email, "a long enough one", { address: "another-firm" })))).toEqual(wrong);
    expect(await home()).toBeNull();

    expect(await signIn("MARCUS.HALE@example.com", "a long enough one")).toBe(`/portal/${HERE}`);
    const session = await readPortalSession();
    expect(await portalHome(HERE, session)).toMatchObject({ email: MARCUS.email });
    expect(await outcome(portal.signOut(HERE))).toBe(`/portal/${HERE}`);
    expect(jar.size).toBe(0);
    // Ended for good, not only forgotten by this browser.
    expect(await portalHome(HERE, session)).toBeNull();
  });

  it("stops wrong guesses from one place, and lets the person in from another", async () => {
    // Guesses are counted by the quarter hour. The date stands still here, so a new one can't begin between two of them.
    vi.useFakeTimers({ toFake: ["Date"] });
    onTestFinished(() => {
      vi.useRealTimers();
      vi.unstubAllEnvs();
    });
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("SPECTOR_SESSION_SECRET", "a secret for this test alone, 32 or more");
    ip = "203.0.113.50";
    for (let i = 0; i < PORTAL_LIMITS.passwordEmailIp.max; i++) await signIn(MARCUS.email, "a guess");
    expect(await signIn(MARCUS.email, "a long enough one")).toEqual({ email: MARCUS.email, error: { field: null, message: PORTAL_COPY.limited } });
    ip = "203.0.113.7";
    expect(await signIn(MARCUS.email, "a long enough one")).toBe(`/portal/${HERE}`);
  });

  it("keeps the password only as a hash", async () => {
    expect((await kept()).map((r) => r.hash)).toEqual([expect.stringMatching(/^scrypt\$32768\$8\$3\$[\w-]{22}\$[\w-]{43}$/)]);
  });
});

describe("what's in it", () => {
  it("opens an agreement by their own link to it, with the way back, and nobody else's", async () => {
    await signIn(MARCUS.email, "a long enough one");
    const { agreements } = (await home())!;
    expect(agreements.length).toBeGreaterThan(0);
    const open = async (id: string) => {
      const res = await openAgreement(new Request(`http://localhost/portal/${HERE}/agreements/${id}`), { params: Promise.resolve({ address: HERE, id }) });
      expect([res.status, res.headers.get("cache-control"), res.headers.get("referrer-policy")]).toEqual([303, "private, no-store", "no-referrer"]);
      return res.headers.get("location")!;
    };
    for (const a of agreements) {
      const to = await open(a.id);
      expect(to).toMatch(/^\/(sign|copy)\/[0-9a-f]{64}\?from=portal$/);
      expect(await portalOfLink(/[0-9a-f]{64}/.exec(to)![0])).toBe(HERE);
    }
    const { rows } = await db.asServer((q) => q.query<{ id: string }>("select id from public.agreement_recipients where email <> $1 limit 1", [MARCUS.email]));
    expect(await open(rows[0]!.id)).toBe(`/portal/${HERE}?agreement=gone`);
    jar.clear();
    expect(await open(agreements[0]!.id)).toBe(`/portal/${HERE}?agreement=gone`);
  });

  it("tells the firm an update reached them once it was on their screen", async () => {
    const { rows } = await db.asServer((q) =>
      q.query<{ id: string }>(
        `insert into public.client_updates (workspace_id, client_id, matter_id, channel, body, status, created_by)
         values ($1, $2, $3, 'portal', 'The hearing is on March 3.', 'sent', $4) returning id`,
        [SEED.firmId, bellhaven, SEED.matters.contractDispute, SEED.people.sam],
      ),
    );
    const status = async () =>
      (await db.asServer((q) => q.query<{ status: string }>("select status from public.client_updates where id = $1", [rows[0]!.id]))).rows[0]!.status;
    await signIn(MARCUS.email, "a long enough one");
    expect((await home())!.updates).toMatchObject([{ body: "The hearing is on March 3.", matter: { id: SEED.matters.contractDispute }, seen: false }]);
    // Reading the page isn't having seen it.
    expect(await status()).toBe("sent");
    await portal.seen(HERE, [rows[0]!.id, "not an id"]);
    expect(await status()).toBe("delivered");
    as("dana");
    expect((await portalPeople(bellhaven, SEED.matters.contractDispute)).people).toMatchObject([{ email: MARCUS.email, joined: true, sees: true, seen_at: expect.any(String) }]);
  });
});

describe("a link for someone who has a password", () => {
  const ELENA = { name: "Elena Voss", email: "elena.voss@example.com" };

  it("is taken as they sign in when the same lawyer made it, and one made for someone else adds nothing", async () => {
    const again = await linkFor("dana", bellhaven, MARCUS);
    expect(await signIn(MARCUS.email, "a long enough one", again.token)).toBe(`/portal/${HERE}`);
    expect(await offered(again.token)).toBeNull();

    const elenas = await linkFor("dana", ridgeway, ELENA);
    expect(await offered(elenas.token)).toBe("open");
    expect(await takeLink(elenas.token)).toBe(`/portal/${HERE}?link=other`);
    expect(await newPassword(elenas.token, "marcus tries this")).toEqual({ ...EMPTY_FORM, closed: true });
    expect(await clients()).toEqual([bellhaven]);
  });

  it("takes a new password when another lawyer made it, for all they see: the old one opens nothing", async () => {
    const sams = await linkFor("sam", bellhaven, MARCUS);
    const page = `/portal/${HERE}/join/${sams.token}`;
    // Signing in on the link's page brings them back to it, which now asks for the password.
    expect(await signIn(MARCUS.email, "a long enough one", sams.token)).toBe(page);
    expect(await portalLink(HERE, sams.token, await readPortalSession())).toEqual({ offer: "password", email: MARCUS.email });
    expect(await takeLink(sams.token)).toBe(page);
    const before = await readPortalSession();
    const refused = (message: string) => ({ email: "", error: { field: "password", message } });
    expect(await newPassword(sams.token, "short")).toEqual(refused(PORTAL_COPY.passwordShort));
    expect(await newPassword(sams.token, "Marcus.Hale@example.com")).toEqual(refused(PORTAL_COPY.passwordIsEmail));
    expect(await newPassword(sams.token, "a long enough one")).toEqual(refused(PORTAL_COPY.used));
    expect(await newPassword(sams.token, "marcuss second one")).toBe(`/portal/${HERE}`);
    expect(await clients()).toEqual([bellhaven]);
    expect(await portalHome(HERE, before)).toBeNull();
    expect(await signIn(MARCUS.email, "a long enough one")).toMatchObject({ error: { message: PORTAL_COPY.wrong } });
    // Signed out meanwhile, the page asks who they are.
    jar.clear();
    const next = await linkFor("dana", bellhaven, MARCUS);
    for (const answer of [takeLink(next.token), newPassword(next.token, "a third long one")])
      expect(await answer).toBe(`/portal/${HERE}/join/${next.token}`);
  });

  it("goes on to what the firm asked for, when that's where it leads, and nowhere else", async () => {
    const RAE = { name: "Rae Lind", email: "rae.lind@example.com" };
    const word = "raes long password";
    const to = "0b9c6a52-6f0e-4c1d-9a53-2f6f1f8f7a01";
    const there = `/portal/${HERE}/requests/${to}`;
    const first = await linkFor("dana", bellhaven, RAE);
    expect(await join(first.token, RAE.email, word, to)).toBe(there);
    // Used already: what they were going to says for itself whether it's theirs.
    expect(await takeLink(first.token, to)).toBe(there);
    jar.clear();
    expect(await signIn(RAE.email, word, null, to)).toBe(there);
    expect(await signIn(RAE.email, word, null, "../../sign-in")).toBe(`/portal/${HERE}`);
    jar.clear();
    const next = await linkFor("dana", bellhaven, RAE);
    expect(await takeLink(next.token, to)).toBe(`/portal/${HERE}/join/${next.token}?to=${to}`);
    expect(await signIn(RAE.email, word, next.token, to)).toBe(there);
    jar.clear();
  });

  it("is added to the password they type again without signing in, unless it needs a new one", async () => {
    const elenas = await linkFor("dana", ridgeway, ELENA);
    expect(await join(elenas.token, ELENA.email, "elenas long one")).toBe(`/portal/${HERE}`);
    jar.clear();
    // Sam gives her another client: her password could be known to Dana, who can't open everything he can.
    const sams = await linkFor("sam", bellhaven, ELENA);
    expect(await join(sams.token, ELENA.email, "elenas long one")).toEqual({ email: ELENA.email, error: { field: "password", message: PORTAL_COPY.used } });
    expect(jar.size).toBe(0);
    // From Dana, it goes with the one she has, and she's signed in to both.
    as("dana");
    const danas = await staff.renewPortalLink(sams.access);
    const token = (danas as { link: { path: string } }).link.path.split("/").at(-1)!;
    expect(await join(token, ELENA.email, "elenas long one")).toBe(`/portal/${HERE}`);
    expect((await clients())!.sort()).toEqual([bellhaven, ridgeway].sort());
  });

  it("opens only its own client with a new password, and each password goes on opening what it did", async () => {
    // Elena forgot hers, and asks about Bellhaven only.
    const reset = await linkFor("dana", bellhaven, ELENA);
    jar.clear();
    expect(await join(reset.token, ELENA.email, "elenas other one")).toBe(`/portal/${HERE}`);
    expect(await clients()).toEqual([bellhaven]);
    expect(await signIn(ELENA.email, "elenas long one")).toBe(`/portal/${HERE}`);
    expect(await clients()).toEqual([ridgeway]);
  });

  it("lets them choose a new password after forgetting, and turned off, nothing opens", async () => {
    as("dana");
    const marcus = (await portalPeople(bellhaven)).people.find((p) => p.email === MARCUS.email)!;
    const made = await staff.renewPortalLink(marcus.id);
    const token = (made as { link: { path: string } }).link.path.split("/").at(-1)!;
    expect(await join(token, MARCUS.email, "another long one")).toBe(`/portal/${HERE}`);
    expect(await signIn(MARCUS.email, "marcuss second one")).toMatchObject({ error: { message: PORTAL_COPY.wrong } });

    expect(await signIn(MARCUS.email, "another long one")).toBe(`/portal/${HERE}`);
    expect(await staff.endPortal(marcus.id)).toEqual({ ok: true });
    expect(await home()).toBeNull();
    expect(await signIn(MARCUS.email, "another long one")).toMatchObject({ error: { message: PORTAL_COPY.wrong } });
    expect((await portalPeople(bellhaven)).people.map((p) => p.email)).not.toContain(MARCUS.email);
  });

  it("takes no password they've had before, and checks them all at once", async () => {
    const again = await linkFor("dana", bellhaven, MARCUS);
    for (const old of ["another long one", "marcuss second one", "a long enough one"])
      expect(await join(again.token, MARCUS.email, old)).toEqual({ email: MARCUS.email, error: { field: "password", message: PORTAL_COPY.used } });
    expect(await join(again.token, MARCUS.email, "a fourth long one")).toBe(`/portal/${HERE}`);
    // One salt for all of one person's, so one hash checks every one of them; and nobody else's.
    const all = await kept();
    const salts = (email: string) => new Set(all.filter((k) => k.email === email).map((k) => k.hash.split("$")[4]));
    expect(all.filter((k) => k.email === MARCUS.email)).toHaveLength(4);
    expect([salts(MARCUS.email).size, salts(ELENA.email).size]).toEqual([1, 1]);
    expect(new Set(all.map((k) => k.hash.split("$")[4])).size).toBe(new Set(all.map((k) => k.email)).size);
    expect(new Set(all.map((k) => k.hash)).size).toBe(all.length);
  });
});
