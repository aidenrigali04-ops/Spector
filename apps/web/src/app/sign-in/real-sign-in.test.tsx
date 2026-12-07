import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLocalDb, seedLocalFirm, SEED, type SpectorDb } from "@spector/db";
import { renderToString } from "react-dom/server";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Real sign-in (Supabase Auth) with the hosted database: who the signed-in auth user is decides what they see.
 * Supabase Auth is stood in for (its verified user id, and its sign-in calls); the hosted database is played by a
 * local Postgres on disk. Nothing here connects to a hosted project.
 */

const auth = {
  userId: null as string | null,
  signInWithOtp: vi.fn<(params: unknown) => Promise<{ error: null | { status: number; code?: string } }>>(async () => ({ error: null })),
  verifyOtp: vi.fn<(params: unknown) => Promise<{ data: { user: null | { id: string } }; error: unknown }>>(async () => ({ data: { user: null }, error: null })),
  signOut: vi.fn(async () => ({ error: null })),
};
let db: SpectorDb | null = null;

vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined, getAll: () => [], set: () => {}, delete: () => {} }),
  headers: async () => new Headers({ host: "spector.example" }),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`);
  },
  notFound: () => {
    throw new Error("not-found");
  },
}));
vi.mock("@/lib/supabase-auth", () => ({
  supabaseAuthOn: (env: Record<string, string | undefined>) => Boolean(env.SPECTOR_DATABASE_URL),
  signedInUserId: async () => auth.userId,
  supabaseForRequest: async () => ({ auth }),
}));
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));

const { currentMember, signedIn } = await import("@/lib/member");
const { SignInGate } = await import("./screens");
const { resendSignInCode, sendSignInCode, verifySignInCode, signOut } = await import("./actions");
const copy = await import("./sign-in-copy");
const { ACCESS_COPY } = await import("@/components/shell/account-copy");

const MIGRATIONS = fileURLToPath(new URL("../../../../../supabase/migrations/", import.meta.url));
const NOBODY = "0b5e0000-0000-4000-8000-00000000b0d1";
let dir: string;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-real-sign-in-"));
  db = await openLocalDb(join(dir, "db"), MIGRATIONS);
  await seedLocalFirm(db);
  await db.asServer((q) => q.query("insert into auth.users (id, email) values ($1, 'nobody@example.com')", [NOBODY]));
  vi.stubEnv("SPECTOR_DATABASE_URL", "postgresql://user:password@db.invalid:6543/postgres");
}, 60_000);

afterEach(() => {
  auth.userId = null;
  vi.clearAllMocks();
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

const render = async () => renderToString(await SignInGate());

describe("who is signed in", () => {
  it("a member of a firm is that member", async () => {
    auth.userId = SEED.people.sam;
    expect(await signedIn()).toEqual({ kind: "member", member: expect.objectContaining({ firmId: SEED.firmId, role: "attorney" }) });
    expect((await currentMember())?.userId).toBe(SEED.people.sam);
  });

  it("someone in no firm is no member, and nobody signed in is nobody", async () => {
    auth.userId = NOBODY;
    expect(await signedIn()).toEqual({ kind: "no-firm" });
    expect(await currentMember()).toBeNull();
    auth.userId = null;
    expect(await signedIn()).toEqual({ kind: "signed-out" });
  });
});

describe("/sign-in", () => {
  it("shows the email-code form to nobody, and no local 'Sign in as' list", async () => {
    const html = await render();
    expect(html).toContain("Email me a code");
    expect(html).not.toContain("Local testing");
    expect(html).not.toContain("Create account");
    // A cold visit learns how to get access, and has a way back to the free dashboard.
    expect(html).toContain(ACCESS_COPY.replace("'", "&#x27;"));
    expect(html).toMatch(/<a[^>]*href="\/"[^>]*>Back to Spector<\/a>/);
  });

  it("says so when the emailed link didn't work, above the form", async () => {
    const html = renderToString(await SignInGate({ searchParams: Promise.resolve({ link: "failed" }) }));
    expect(html).toContain("That sign-in link didn&#x27;t work.");
    expect(html).toContain("Email me a code");
    expect(await render()).not.toContain("sign-in link didn");
  });

  it("shows someone in no firm only the note to ask their firm's owner, and sign out", async () => {
    auth.userId = NOBODY;
    const html = await render();
    expect(html).toContain("Ask your firm&#x27;s owner to add you");
    expect(html).not.toContain("Email me a code");
    expect(html).toContain("owner or an admin");
    expect(html).toContain("Sign out");
  });

  it("sends a member on to the app", async () => {
    auth.userId = SEED.people.dana;
    await expect(render()).rejects.toThrow("redirect:/");
  });
});

describe("the sign-in actions", () => {
  const form = (fields: Record<string, string>) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(fields)) f.set(k, v);
    return f;
  };

  it("asks Supabase for a code without ever making an account, and answers the same for any email", async () => {
    vi.stubEnv("SPECTOR_SITE_URL", "https://spector.example/");
    const next = await sendSignInCode({ step: "email" }, form({ email: " Sam@Example.com " }));
    expect(next).toEqual({ step: "code", email: "sam@example.com", sent: 1 });
    expect(auth.signInWithOtp).toHaveBeenCalledWith({
      email: "sam@example.com",
      options: { shouldCreateUser: false, emailRedirectTo: "https://spector.example/auth/confirm" },
    });
    auth.signInWithOtp.mockResolvedValueOnce({ error: { status: 422 } });
    expect(await sendSignInCode({ step: "email" }, form({ email: "unknown@example.com" }))).toEqual({ step: "code", email: "unknown@example.com", sent: 1 });
    expect(await sendSignInCode({ step: "email" }, form({ email: "nope" }))).toMatchObject({ step: "email", error: expect.any(String) });
    vi.stubEnv("SPECTOR_SITE_URL", "");
  });

  it("links only to SPECTOR_SITE_URL, never to the request's host; unset or unusable, Supabase's own Site URL", async () => {
    // The request claims another host (mocked headers: spector.example); the link never follows it.
    for (const [value, link] of [
      ["https://app.example", "https://app.example/auth/confirm"],
      ["", undefined],
      ["http://app.example", undefined],
      ["https://app.example/elsewhere", undefined],
      ["not a url", undefined],
    ] as const) {
      vi.stubEnv("SPECTOR_SITE_URL", value);
      auth.signInWithOtp.mockClear();
      await sendSignInCode({ step: "email" }, form({ email: "sam@example.com" }));
      expect(auth.signInWithOtp).toHaveBeenCalledWith({
        email: "sam@example.com",
        options: link ? { shouldCreateUser: false, emailRedirectTo: link } : { shouldCreateUser: false },
      });
    }
    vi.stubEnv("SPECTOR_SITE_URL", "");
  });

  it("a right code signs a member in to the app (and records it); a wrong one says so", async () => {
    auth.verifyOtp.mockResolvedValueOnce({ data: { user: null }, error: { status: 403 } });
    expect(await verifySignInCode({ step: "code", email: "sam@example.com", sent: 1 }, form({ code: "123456" }))).toMatchObject({ error: expect.any(String) });
    auth.verifyOtp.mockResolvedValueOnce({ data: { user: { id: SEED.people.sam } }, error: null });
    await expect(verifySignInCode({ step: "code", email: "sam@example.com", sent: 1 }, form({ code: "123 456" }))).rejects.toThrow("redirect:/");
    expect(auth.verifyOtp).toHaveBeenLastCalledWith({ email: "sam@example.com", token: "123456", type: "email" });
    const last = await db!.asServer((q) => q.query<{ action: string; actor: string }>("select action, actor_id::text as actor from public.audit_events order by id desc limit 1"));
    expect(last.rows[0]).toEqual({ action: "signed_in", actor: SEED.people.sam });
  });

  it("a right code for someone in no firm goes to /sign-in (its note)", async () => {
    auth.verifyOtp.mockResolvedValueOnce({ data: { user: { id: NOBODY } }, error: null });
    await expect(verifySignInCode({ step: "code", email: "nobody@example.com", sent: 1 }, form({ code: "654321" }))).rejects.toThrow("redirect:/sign-in");
  });

  it("signs out of Supabase and goes to /sign-in", async () => {
    auth.userId = SEED.people.sam;
    await expect(signOut()).rejects.toThrow("redirect:/sign-in");
    expect(auth.signOut).toHaveBeenCalledTimes(1);
  });

  it("reads Supabase's refusals without saying whether an email has an account", async () => {
    const send = (error: { status: number; code?: string } | null) => {
      auth.signInWithOtp.mockResolvedValueOnce({ error });
      return sendSignInCode({ step: "email" }, form({ email: "who@example.com" }));
    };
    const sent = { step: "code", email: "who@example.com", sent: 1 };
    // No account (422) and an account emailed too recently (only an account can be): both read as sent.
    expect(await send({ status: 422, code: "otp_disabled" })).toEqual(sent);
    expect(await send({ status: 429, code: "over_email_send_rate_limit" })).toEqual(sent);
    // Refusals that say nothing about the email: too many requests from here, or Auth down. The email stays typed.
    const failed = { step: "email", email: "who@example.com", error: copy.SEND_FAILED_COPY };
    expect(await send({ status: 429, code: "over_request_rate_limit" })).toEqual(failed);
    expect(await send({ status: 500 })).toEqual(failed);
    expect(await sendSignInCode({ step: "email" }, form({ email: "who@" }))).toEqual({ step: "email", email: "who@", error: copy.EMAIL_COPY });
  });

  it("sends a new code to the same email, and says so", async () => {
    const prev = { step: "code" as const, email: "sam@example.com", sent: 1 };
    expect(await resendSignInCode(prev)).toEqual({ step: "code", email: "sam@example.com", sent: 2, notice: copy.NEW_CODE_COPY });
    expect(auth.signInWithOtp).toHaveBeenLastCalledWith(expect.objectContaining({ email: "sam@example.com" }));
    auth.signInWithOtp.mockResolvedValueOnce({ error: { status: 503 } });
    expect(await resendSignInCode({ ...prev, notice: copy.NEW_CODE_COPY })).toEqual({ ...prev, notice: undefined, error: copy.SEND_FAILED_COPY });
    await expect(resendSignInCode({ step: "email" })).rejects.toThrow("not-found");
  });

  it("takes a 6 to 10 digit code, pasted with spaces or dashes; anything else is asked for again without a try", async () => {
    const prev = { step: "code" as const, email: "sam@example.com", sent: 1 };
    for (const code of ["12345", "12345678901", "12ab56", ""]) {
      expect(await verifySignInCode(prev, form({ code }))).toMatchObject({ error: copy.CODE_FORMAT_COPY });
    }
    expect(auth.verifyOtp).not.toHaveBeenCalled();
    for (const [code, token] of [
      ["123-456", "123456"],
      [" 1234 5678 ", "12345678"],
      ["1234567890", "1234567890"],
    ]) {
      await verifySignInCode(prev, form({ code }));
      expect(auth.verifyOtp).toHaveBeenLastCalledWith({ email: "sam@example.com", token, type: "email" });
    }
  });

  it("a wrong or expired code reads the same for any email; too many tries says to wait", async () => {
    const prev = { step: "code" as const, email: "unknown@example.com", sent: 1 };
    auth.verifyOtp.mockResolvedValueOnce({ data: { user: null }, error: { status: 403, code: "otp_expired" } });
    expect(await verifySignInCode(prev, form({ code: "123456" }))).toEqual({ ...prev, notice: undefined, error: copy.BAD_CODE_COPY });
    auth.verifyOtp.mockResolvedValueOnce({ data: { user: null }, error: { status: 429, code: "over_request_rate_limit" } });
    expect(await verifySignInCode(prev, form({ code: "123456" }))).toEqual({ ...prev, notice: undefined, error: copy.TOO_MANY_TRIES_COPY });
  });
});
