import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { memberOf, openLocalDb, seedLocalFirm, SEED, type SpectorDb } from "@spector/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The team actions against a local Postgres on disk with the seeded firm. Supabase Auth's admin API is stood in for:
 * an invite makes the account as Supabase would, and no email is ever sent.
 */

type Err = { message: string; code?: string } | null;
const sent: string[] = [];
const admin = {
  inviteUserByEmail: vi.fn<(email: string) => Promise<{ data: { user: { id: string } | null }; error: Err }>>(),
  deleteUser: vi.fn<(id: string) => Promise<{ error: Err }>>(async () => ({ error: null })),
};
let db: SpectorDb | null = null;
let authOn = true;
let hasSecret = true;
let viewer: { id: string; role: string } = { id: SEED.people.dana, role: "owner" };

vi.mock("next/cache", () => ({ refresh: () => {} }));
const ended = vi.hoisted(() => vi.fn<(member: { userId: string; firmId: string }) => Promise<void>>(async () => undefined));
vi.mock("next/server", () => ({ after: (then: () => unknown) => void then() }));
vi.mock("@/lib/integrations/leaving", () => ({ endAllConnections: ended }));
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/supabase-auth", () => ({
  supabaseAuthOn: () => authOn,
  supabaseAdmin: () => (authOn && hasSecret ? { auth: { admin } } : null),
}));
vi.mock("@/server/viewer", () => ({
  administers: (role: string) => role === "owner" || role === "admin",
  getViewer: async () => ({ id: viewer.id, role: viewer.role, firm: { id: SEED.firmId, name: "Marrow & Lisle LLP", timezone: "America/New_York" } }),
}));

const actions = await import("./actions");
const { TEAM_ACTION_COPY: COPY } = await import("./team-copy");
const { TEAM_LIMITS } = await import("@/lib/auth-limits");

const MIGRATIONS = fileURLToPath(new URL("../../../../../../../../supabase/migrations/", import.meta.url));
const OUTSIDE = "0b5e0000-0000-4000-8000-00000000c0de";
let dir: string;

const q = <T,>(sql: string, params: unknown[] = []) => db!.asServer((x) => x.query<T>(sql, params)).then((r) => r.rows);
const roleOf = async (user: string) =>
  (await q<{ role: string }>("select role::text as role from public.workspace_members where workspace_id = $1 and user_id = $2", [SEED.firmId, user]))[0]?.role ?? null;
const invitedAs = async (user: string) =>
  (await q<{ role: string }>("select role::text as role from public.member_invites where workspace_id = $1 and user_id = $2", [SEED.firmId, user]))[0]?.role ?? null;
const lastAction = async () => (await q<{ action: string }>("select action from public.audit_events where workspace_id = $1 order by id desc limit 1", [SEED.firmId]))[0]?.action;
const idOf = async (email: string) => (await q<{ id: string }>("select id::text as id from auth.users where email = $1", [email]))[0]?.id;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-team-"));
  db = await openLocalDb(join(dir, "db"), MIGRATIONS);
  await seedLocalFirm(db);
  // Supabase's auth.users has a sign-in time; the local stand-in doesn't. Add it, with the seeded people signed in.
  await q("alter table auth.users add column if not exists last_sign_in_at timestamptz");
  await q("update auth.users set last_sign_in_at = now()");
  await q("insert into auth.users (id, email, last_sign_in_at) values ($1, 'outside@example.com', now())", [OUTSIDE]);
  vi.stubEnv("SPECTOR_SESSION_SECRET", "s".repeat(40));
}, 60_000);

afterEach(async () => {
  authOn = true;
  hasSecret = true;
  viewer = { id: SEED.people.dana, role: "owner" };
  sent.length = 0;
  vi.clearAllMocks();
  await q("delete from public.auth_attempt_counts");
});

beforeEach(() => {
  admin.inviteUserByEmail.mockImplementation(async (email: string) => {
    sent.push(email);
    const existing = await idOf(email);
    if (existing) return { data: { user: { id: existing } }, error: null };
    const id = randomUUID();
    await q("insert into auth.users (id, email) values ($1, $2)", [id, email]);
    return { data: { user: { id } }, error: null };
  });
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("inviting", () => {
  it("an owner invites a new email: Supabase makes the account and sends the email; they're invited, not yet a member", async () => {
    await expect(actions.inviteMember({ email: " New.Person@Example.com ", role: "paralegal" })).resolves.toEqual({
      ok: true,
      message: COPY.invited("new.person@example.com"),
    });
    expect(sent).toEqual(["new.person@example.com"]);
    const id = (await idOf("new.person@example.com"))!;
    expect(await invitedAs(id)).toBe("paralegal");
    expect(await roleOf(id)).toBeNull();
    expect(await lastAction()).toBe("member.invited");
  });

  it("someone with an account gets the same answer and the same invite (no email can be sent them), and doesn't join by signing in", async () => {
    await expect(actions.inviteMember({ email: "outside@example.com", role: "staff" })).resolves.toEqual({ ok: true, message: COPY.invited("outside@example.com") });
    expect(sent).toEqual([]);
    expect(await lastAction()).toBe("member.invited");
    expect(await invitedAs(OUTSIDE)).toBe("staff");
    expect(await roleOf(OUTSIDE)).toBeNull();
    await expect(actions.inviteMember({ email: "Outside@example.com", role: "staff" })).resolves.toEqual({ ok: false, error: COPY.alreadyInFirm, field: "email" });
    await expect(actions.inviteMember({ email: "SAM@example.com", role: "staff" })).resolves.toEqual({ ok: false, error: COPY.alreadyInFirm, field: "email" });
    // Resending to them answers as for anyone (Supabase can't invite an existing account).
    admin.inviteUserByEmail.mockResolvedValueOnce({ data: { user: null }, error: { message: "A user with this email address has already been registered", code: "email_exists" } });
    await expect(actions.resendInvite(OUTSIDE)).resolves.toEqual({ ok: true, message: COPY.resent("outside@example.com") });
    await q("update auth.users set last_sign_in_at = clock_timestamp() where id = $1", [OUTSIDE]);
    expect(await roleOf(OUTSIDE)).toBeNull();
    expect(await invitedAs(OUTSIDE)).toBe("staff");
    await q("delete from public.member_invites where workspace_id = $1 and user_id = $2", [SEED.firmId, OUTSIDE]);
  });

  it("checks the email and the role, and only an owner invites an owner", async () => {
    await expect(actions.inviteMember({ email: "not an email", role: "staff" })).resolves.toEqual({ ok: false, error: COPY.badEmail, field: "email" });
    await expect(actions.inviteMember({ email: "a@example.com", role: "member" })).resolves.toEqual({ ok: false, error: COPY.badRole });
    viewer = { id: SEED.people.sam, role: "admin" };
    await expect(actions.inviteMember({ email: "a@example.com", role: "owner" })).resolves.toEqual({ ok: false, error: COPY.badRole });
    expect(sent).toEqual([]);
  });

  it("a member can't invite; if the database refuses after the email went out, the new account is taken back", async () => {
    viewer = { id: SEED.people.sam, role: "attorney" };
    await expect(actions.inviteMember({ email: "b@example.com", role: "staff" })).resolves.toEqual({ ok: false, error: COPY.notAllowed });
    // The screen thinks Sam is an admin; the database knows better.
    viewer = { id: SEED.people.sam, role: "admin" };
    const result = await actions.inviteMember({ email: "b@example.com", role: "staff" });
    expect(result).toEqual({ ok: false, error: expect.stringMatching(/^Only owners and admins/) });
    expect(admin.deleteUser).toHaveBeenCalledWith(await idOf("b@example.com"));
  });

  it("without Supabase Auth (local development), or without the secret key, any invite is refused plainly", async () => {
    authOn = false;
    await expect(actions.inviteMember({ email: "c@example.com", role: "staff" })).resolves.toEqual({ ok: false, error: COPY.localInvite });
    await expect(actions.inviteMember({ email: "outside@example.com", role: "staff" })).resolves.toEqual({ ok: false, error: COPY.localInvite });
    authOn = true;
    hasSecret = false;
    await expect(actions.inviteMember({ email: "c@example.com", role: "staff" })).resolves.toEqual({ ok: false, error: COPY.notSetUp });
    expect(sent).toEqual([]);
  });

  it("a Supabase refusal says nothing about the account", async () => {
    admin.inviteUserByEmail.mockResolvedValueOnce({ data: { user: null }, error: { message: "Error sending invite email", code: "unexpected_failure" } });
    await expect(actions.inviteMember({ email: "d@example.com", role: "staff" })).resolves.toEqual({ ok: false, error: COPY.inviteFailed });
  });

  it("an inviter sends at most their hourly limit", async () => {
    const max = TEAM_LIMITS.inviteMember.max;
    TEAM_LIMITS.inviteMember.max = 1;
    try {
      await expect(actions.inviteMember({ email: "e@example.com", role: "staff" })).resolves.toMatchObject({ ok: true });
      await expect(actions.inviteMember({ email: "f@example.com", role: "staff" })).resolves.toEqual({ ok: false, error: COPY.tooManyInvites });
      expect(sent).toEqual(["e@example.com"]);
    } finally {
      TEAM_LIMITS.inviteMember.max = max;
    }
  });
});

describe("resending and cancelling", () => {
  it("resends an invite at most 3 times a day, and logs each", async () => {
    await actions.inviteMember({ email: "g@example.com", role: "staff" });
    const id = (await idOf("g@example.com"))!;
    for (let i = 0; i < 3; i++) await expect(actions.resendInvite(id)).resolves.toEqual({ ok: true, message: COPY.resent("g@example.com") });
    expect(await lastAction()).toBe("member.invite_resent");
    await expect(actions.resendInvite(id)).resolves.toEqual({ ok: false, error: COPY.tooManyResends });
    expect(sent).toEqual(Array(4).fill("g@example.com"));
  });

  it("won't resend to someone who has joined", async () => {
    await expect(actions.resendInvite(SEED.people.sam)).resolves.toEqual({ ok: false, error: COPY.joined });
  });

  it("cancels an invite: off the team, and the account made for it is deleted", async () => {
    await actions.inviteMember({ email: "h@example.com", role: "staff" });
    const id = (await idOf("h@example.com"))!;
    await expect(actions.cancelInvite(id)).resolves.toEqual({ ok: true, message: COPY.cancelled });
    expect(await roleOf(id)).toBeNull();
    expect(await lastAction()).toBe("member.invite_cancelled");
    expect(admin.deleteUser).toHaveBeenCalledWith(id);
    await expect(actions.cancelInvite(SEED.people.sam)).resolves.toEqual({ ok: false, error: COPY.joined });
  });
});

describe("roles and removal", () => {
  it("changes someone's role, never your own", async () => {
    await expect(actions.changeRole(SEED.people.sam, "staff")).resolves.toEqual({ ok: true, message: COPY.roleChanged });
    expect(await roleOf(SEED.people.sam)).toBe("staff");
    expect(await lastAction()).toBe("member.role_changed");
    await actions.changeRole(SEED.people.sam, "attorney");
    await expect(actions.changeRole(SEED.people.dana, "admin")).resolves.toEqual({ ok: false, error: "You can't change your own role." });
  });

  it("removes someone, who loses access at once", async () => {
    const id = randomUUID();
    await q("insert into auth.users (id, email, last_sign_in_at) values ($1, 'leaving@example.com', now())", [id]);
    await q("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'staff')", [SEED.firmId, id]);
    await expect(actions.removeMember(id)).resolves.toEqual({ ok: true, message: COPY.removed });
    expect(await roleOf(id)).toBeNull();
    // Every signed-in request looks the member up (requireMember): the next one finds no one.
    expect(await memberOf(db!, id, SEED.firmId)).toBeNull();
    expect(await lastAction()).toBe("member.removed");
    await expect(actions.removeMember(SEED.people.dana)).resolves.toEqual({ ok: false, error: "You can't remove yourself." });
    // Only the person who left loses their connected tools.
    expect(ended.mock.calls).toEqual([[{ userId: id, firmId: SEED.firmId }]]);
  });

  it("a member changes nothing", async () => {
    viewer = { id: SEED.people.priya, role: "paralegal" };
    await expect(actions.removeMember(SEED.people.sam)).resolves.toEqual({ ok: false, error: COPY.notAllowed });
    await expect(actions.changeRole(SEED.people.sam, "staff")).resolves.toEqual({ ok: false, error: COPY.notAllowed });
    expect(await roleOf(SEED.people.sam)).toBe("attorney");
  });
});
