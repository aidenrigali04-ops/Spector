import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLocalDb, seedLocalFirm, SEED, type SpectorDb } from "@spector/db";
import { renderToString } from "react-dom/server";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Real sign-in (Supabase Auth) with the hosted database: email and password, then an emailed code; setting or
 * resetting a password with a code. Supabase Auth is stood in for (the keep-nothing client each step calls, and the
 * cookie client that holds the browser's session); the hosted database, with Spector's attempt limits, is played by
 * a local Postgres on disk. Nothing here connects to a hosted project.
 */

type Err = { status: number; code?: string } | null;
const SESSION = (id: string) => ({
  access_token: `at-${id}`,
  refresh_token: `rt-${id}`,
  user: { id },
});
/** The keep-nothing client a step calls (`supabaseAuthCall`). */
const call = {
  signInWithPassword: vi.fn<(p: unknown) => Promise<{ data: { session: unknown }; error: Err }>>(
    async () => ({ data: { session: null }, error: { status: 400, code: "invalid_credentials" } }),
  ),
  signOut: vi.fn<(p: unknown) => Promise<{ error: Err }>>(async () => ({ error: null })),
  signInWithOtp: vi.fn<(p: unknown) => Promise<{ error: Err }>>(async () => ({ error: null })),
  verifyOtp: vi.fn<(p: unknown) => Promise<{ data: { session: unknown }; error: Err }>>(
    async () => ({ data: { session: null }, error: { status: 403, code: "otp_expired" } }),
  ),
  updateUser: vi.fn<(p: unknown) => Promise<{ error: Err }>>(async () => ({ error: null })),
  getSession: vi.fn(async () => ({ data: { session: null } })),
};
/** The browser's session (`supabaseForRequest`): signed in only by `setSession`. */
const browser = {
  userId: null as string | null,
  setSession: vi.fn<(p: unknown) => Promise<{ error: Err }>>(async () => ({ error: null })),
  signOut: vi.fn(async () => ({ error: null })),
};
const jar = new Map<string, string>();
const requestHeaders = new Headers({ host: "spector.example" });
let db: SpectorDb | null = null;
let dbOn = true;

vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  }),
  headers: async () => requestHeaders,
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
  signedInUserId: async () => browser.userId,
  supabaseForRequest: async () => ({ auth: browser }),
  supabaseAuthCall: () => ({ auth: call }),
}));
vi.mock("@/lib/db", () => ({
  firmDbOn: () => true,
  firmDbFromEnv: async () => (dbOn ? db : null),
}));

const { currentMember, signedIn } = await import("@/lib/member");
const { SignInGate, PasswordGate } = await import("./screens");
const { signOut } = await import("./actions");
const actions = await import("./real-actions");
const copy = await import("./sign-in-copy");
const { ACCESS_COPY } = await import("@/components/shell/account-copy");
const { SignUpGate } = await import("../sign-up/screens");
const { finishOnboarding } = await import("../../(onboarding)/onboarding/actions");
const { onboardingState } = await import("@/lib/onboarding");
const { AUTH_LIMITS, AUTH_TIMING } = await import("@/lib/auth-limits");

const MIGRATIONS = fileURLToPath(
  new URL("../../../../../../../supabase/migrations/", import.meta.url),
);
const NOBODY = "0b5e0000-0000-4000-8000-00000000b0d1";
const PASSED = "spector_password_ok";
let dir: string;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-real-sign-in-"));
  db = await openLocalDb(join(dir, "db"), MIGRATIONS);
  await seedLocalFirm(db);
  await db.asServer((q) =>
    q.query("insert into auth.users (id, email) values ($1, 'nobody@example.com')", [NOBODY]),
  );
  vi.stubEnv("SPECTOR_DATABASE_URL", "postgresql://db.invalid:6543/postgres");
  vi.stubEnv("SPECTOR_SESSION_SECRET", "s".repeat(40));
}, 60_000);

beforeEach(() => {
  AUTH_TIMING.passwordMs = 0;
  AUTH_TIMING.sendMs = 0;
  AUTH_TIMING.codeMs = 0;
});

afterEach(async () => {
  browser.userId = null;
  dbOn = true;
  jar.clear();
  requestHeaders.delete("x-real-ip");
  vi.unstubAllEnvs();
  vi.stubEnv("SPECTOR_DATABASE_URL", "postgresql://db.invalid:6543/postgres");
  vi.stubEnv("SPECTOR_SESSION_SECRET", "s".repeat(40));
  vi.clearAllMocks();
  await db!.asServer((q) => q.query("delete from public.auth_attempt_counts"));
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

const render = async () => renderToString(await SignInGate());
const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
const rightPassword = () =>
  call.signInWithPassword.mockResolvedValueOnce({
    data: { session: SESSION(SEED.people.sam) },
    error: null,
  });
const signInFor = (email: string, password = "correct horse battery") =>
  actions.checkPassword({ step: "password" }, form({ email, password }));
const codeStep = (email = "sam@example.com") => ({ step: "code" as const, email, sent: 1 });

describe("who is signed in", () => {
  it("a member of a firm is that member", async () => {
    browser.userId = SEED.people.sam;
    expect(await signedIn()).toEqual({
      kind: "member",
      member: expect.objectContaining({ firmId: SEED.firmId, role: "attorney" }),
    });
    expect((await currentMember())?.userId).toBe(SEED.people.sam);
  });

  it("someone in no firm is no member, and nobody signed in is nobody", async () => {
    browser.userId = NOBODY;
    expect(await signedIn()).toEqual({ kind: "no-firm" });
    expect(await currentMember()).toBeNull();
    browser.userId = null;
    expect(await signedIn()).toEqual({ kind: "signed-out" });
  });
});

describe("/sign-in and /sign-in/password", () => {
  it("shows the email and password form to nobody, with the way to set a password, and no local list", async () => {
    const html = await render();
    expect(html).toContain('autoComplete="current-password"');
    expect(html).toMatch(/type="password"/);
    expect(html).toContain("Continue");
    expect(html).toMatch(/<a[^>]*href="\/sign-in\/password"[^>]*>Set or reset password<\/a>/);
    expect(html).not.toContain("Local testing");
    expect(html).not.toContain("/sign-up");
    expect(html).toContain(ACCESS_COPY.replace("'", "&#x27;"));
    expect(html).toMatch(/<a[^>]*href="\/"[^>]*>Back to Spector<\/a>/);
  });

  it("an old emailed link's visit says how to sign in now", async () => {
    const html = renderToString(
      await SignInGate({ searchParams: Promise.resolve({ link: "retired" }) }),
    );
    expect(html).toContain("Sign-in links aren&#x27;t used any more.");
    expect(await render()).not.toContain("Sign-in links");
  });

  it("the password page asks for an email and shows the rule up front; not found without real sign-in", async () => {
    const html = renderToString(await PasswordGate());
    expect(html).toContain("Set or reset your password");
    expect(html).toContain("At least 12 characters.");
    expect(html).toContain("Email me a code");
    vi.stubEnv("SPECTOR_DATABASE_URL", "");
    await expect(PasswordGate()).rejects.toThrow("not-found");
  });

  it("sends someone signed in with no firm on to onboarding once sign-up is open; until then says who can add them (S2)", async () => {
    browser.userId = NOBODY;
    const html = await render();
    expect(html).toContain("Ask your firm&#x27;s owner to add you</h1>");
    expect(html).toContain("Sign out");
    vi.stubEnv("SPECTOR_SIGN_UP", "open");
    await expect(render()).rejects.toThrow("redirect:/onboarding");
  });

  it("sends a member on to the app", async () => {
    browser.userId = SEED.people.dana;
    await expect(render()).rejects.toThrow("redirect:/");
  });
});

describe("signing in: the password step", () => {
  it("a wrong password, an unknown email and a person with no password get the same answer, and nothing is sent or kept", async () => {
    // Supabase answers all three with the same 400.
    const answers = [];
    for (const email of ["sam@example.com", "unknown@example.com", "nopassword@example.com"])
      answers.push(await signInFor(email, "wrong password here"));
    expect(answers).toEqual([
      { step: "password", email: "sam@example.com", error: copy.WRONG_PASSWORD_COPY },
      { step: "password", email: "unknown@example.com", error: copy.WRONG_PASSWORD_COPY },
      { step: "password", email: "nopassword@example.com", error: copy.WRONG_PASSWORD_COPY },
    ]);
    expect(call.signInWithOtp).not.toHaveBeenCalled();
    expect(browser.setSession).not.toHaveBeenCalled();
    expect(jar.size).toBe(0);
  });

  it("answers no sooner than the minimum time, whatever the answer", async () => {
    AUTH_TIMING.passwordMs = 60;
    for (const email of ["sam@example.com", "unknown@example.com"]) {
      const start = Date.now();
      await signInFor(email);
      expect(Date.now() - start, email).toBeGreaterThanOrEqual(55);
    }
  });

  it("a right password: its session is revoked at once (never the browser's), a code is emailed, and the code step opens", async () => {
    rightPassword();
    expect(await signInFor(" Sam@Example.com ")).toEqual(codeStep());
    expect(call.signInWithPassword).toHaveBeenCalledWith({
      email: "sam@example.com",
      password: "correct horse battery",
    });
    expect(call.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(call.signOut.mock.invocationCallOrder[0]!).toBeLessThan(
      call.signInWithOtp.mock.invocationCallOrder[0]!,
    );
    expect(call.signInWithOtp).toHaveBeenCalledWith({
      email: "sam@example.com",
      options: { shouldCreateUser: false },
    });
    expect(browser.setSession).not.toHaveBeenCalled();
    // Only the signed proof for the code step: no session cookie.
    expect([...jar.keys()]).toEqual([PASSED]);
  });

  it("if the check's session can't be revoked, nothing goes further", async () => {
    rightPassword();
    call.signOut.mockResolvedValueOnce({ error: { status: 500 } });
    expect(await signInFor("sam@example.com")).toEqual({
      step: "password",
      email: "sam@example.com",
      error: copy.UNAVAILABLE_COPY,
    });
    expect(call.signInWithOtp).not.toHaveBeenCalled();
    expect(jar.size).toBe(0);
  });

  it("a right password whose code can't be sent says so (the person has shown they hold the account)", async () => {
    rightPassword();
    call.signInWithOtp.mockResolvedValueOnce({
      error: { status: 429, code: "over_email_send_rate_limit" },
    });
    expect(await signInFor("sam@example.com")).toEqual({
      ...codeStep(),
      error: copy.SEND_FAILED_COPY,
    });
  });

  it("checks the email and that a password was typed before asking anyone", async () => {
    expect(await signInFor("sam@")).toEqual({
      step: "password",
      email: "sam@",
      error: copy.EMAIL_COPY,
    });
    expect(await signInFor("sam@example.com", "")).toEqual({
      step: "password",
      email: "sam@example.com",
      error: copy.PASSWORD_MISSING_COPY,
    });
    expect(call.signInWithPassword).not.toHaveBeenCalled();
  });
});

describe("signing in: the code step", () => {
  async function passed(email = "sam@example.com") {
    rightPassword();
    await signInFor(email);
    vi.clearAllMocks();
  }

  it("is refused without this browser's password step for that email, before any code is tried", async () => {
    expect(await actions.verifySignInCode(codeStep(), form({ code: "123456" }))).toEqual({
      step: "password",
      email: "sam@example.com",
      error: copy.SIGN_IN_EXPIRED_COPY,
    });
    await passed("dana@example.com");
    expect(
      await actions.verifySignInCode(codeStep("sam@example.com"), form({ code: "123456" })),
    ).toMatchObject({ step: "password", error: copy.SIGN_IN_EXPIRED_COPY });
    expect(call.verifyOtp).not.toHaveBeenCalled();
  });

  it("takes a 6 to 10 digit code, pasted with spaces or dashes; anything else is asked for again without a try", async () => {
    await passed();
    for (const code of ["12345", "12345678901", "12ab56", ""]) {
      expect(await actions.verifySignInCode(codeStep(), form({ code }))).toMatchObject({
        error: copy.CODE_FORMAT_COPY,
      });
    }
    expect(call.verifyOtp).not.toHaveBeenCalled();
    for (const [code, token] of [
      ["123-456", "123456"],
      [" 1234 5678 ", "12345678"],
      ["1234567890", "1234567890"],
    ]) {
      await actions.verifySignInCode(codeStep(), form({ code }));
      expect(call.verifyOtp).toHaveBeenLastCalledWith({
        email: "sam@example.com",
        token,
        type: "email",
      });
    }
  });

  it("a wrong or expired code says so; too many tries at Supabase says to wait", async () => {
    await passed();
    expect(await actions.verifySignInCode(codeStep(), form({ code: "123456" }))).toEqual({
      ...codeStep(),
      notice: undefined,
      error: copy.BAD_CODE_COPY,
    });
    call.verifyOtp.mockResolvedValueOnce({
      data: { session: null },
      error: { status: 429, code: "over_request_rate_limit" },
    });
    expect(await actions.verifySignInCode(codeStep(), form({ code: "123456" }))).toEqual({
      ...codeStep(),
      notice: undefined,
      error: copy.TOO_MANY_COPY,
    });
    expect(browser.setSession).not.toHaveBeenCalled();
  });

  it("a right code makes the browser's session (only now), records the sign-in and goes to the app", async () => {
    await passed();
    call.verifyOtp.mockResolvedValueOnce({
      data: { session: SESSION(SEED.people.sam) },
      error: null,
    });
    await expect(actions.verifySignInCode(codeStep(), form({ code: "123 456" }))).rejects.toThrow(
      "redirect:/",
    );
    expect(browser.setSession).toHaveBeenCalledWith({
      access_token: `at-${SEED.people.sam}`,
      refresh_token: `rt-${SEED.people.sam}`,
    });
    expect(jar.has(PASSED)).toBe(false);
    const last = await db!.asServer((q) =>
      q.query<{ action: string; actor: string }>(
        "select action, actor_id::text as actor from public.audit_events order by id desc limit 1",
      ),
    );
    expect(last.rows[0]).toEqual({ action: "signed_in", actor: SEED.people.sam });
  });

  it.each([
    ["open", /^redirect:\/onboarding$/],
    ["", /^redirect:\/sign-in$/],
  ])("a right code for someone in no firm goes on to onboarding, or back to be told who can add them (SPECTOR_SIGN_UP=%j)", async (open, to) => {
    vi.stubEnv("SPECTOR_SIGN_UP", open);
    await passed("nobody@example.com");
    call.verifyOtp.mockResolvedValueOnce({ data: { session: SESSION(NOBODY) }, error: null });
    await expect(
      actions.verifySignInCode(codeStep("nobody@example.com"), form({ code: "654321" })),
    ).rejects.toThrow(to);
  });

  it("sends a new code only after the password step, and says truly whether it went", async () => {
    expect(await actions.resendSignInCode(codeStep())).toMatchObject({
      step: "password",
      error: copy.SIGN_IN_EXPIRED_COPY,
    });
    await passed();
    expect(await actions.resendSignInCode(codeStep())).toEqual({
      ...codeStep(),
      sent: 2,
      notice: copy.NEW_CODE_COPY,
    });
    call.signInWithOtp.mockResolvedValueOnce({
      error: { status: 429, code: "over_email_send_rate_limit" },
    });
    expect(await actions.resendSignInCode({ ...codeStep(), notice: copy.NEW_CODE_COPY })).toEqual({
      ...codeStep(),
      notice: undefined,
      error: copy.SEND_FAILED_COPY,
    });
    await expect(actions.resendSignInCode({ step: "password" })).rejects.toThrow("not-found");
  });
});

describe("Spector's attempt limits (review I1: no lockout by strangers)", () => {
  // Attempts are counted in windows of the clock. The date stands still, so none begins in the middle of a test.
  beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"] }));
  afterEach(() => void vi.useRealTimers());

  const at = (ip: string) => {
    vi.stubEnv("VERCEL", "1");
    requestHeaders.set("x-real-ip", ip);
  };

  it("passwords count per email with address: a stranger's wrong guesses lock out only the stranger, never the person", async () => {
    at("203.0.113.7");
    for (let i = 0; i < AUTH_LIMITS.passwordEmailIp.max; i++)
      await signInFor("sam@example.com", "wrong password here");
    expect(await signInFor("sam@example.com", "wrong password here")).toMatchObject({
      error: copy.TOO_MANY_COPY,
    });
    // The stranger, on another email, is still answered (the per-address limit is looser).
    expect(await signInFor("unknown@example.com", "wrong password here")).toMatchObject({
      error: copy.WRONG_PASSWORD_COPY,
    });
    // Sam, from Sam's own address, signs in.
    at("198.51.100.9");
    rightPassword();
    expect(await signInFor("sam@example.com")).toEqual(codeStep());
  });

  it("the limit copy is the same for an email with or without an account, and Supabase isn't asked past it", async () => {
    at("203.0.113.7");
    for (const email of ["sam@example.com", "unknown@example.com"]) {
      for (let i = 0; i < AUTH_LIMITS.passwordEmailIp.max; i++)
        await signInFor(email, "wrong password here");
    }
    vi.clearAllMocks();
    expect(await signInFor("sam@example.com")).toEqual({
      step: "password",
      email: "sam@example.com",
      error: copy.TOO_MANY_COPY,
    });
    expect(await signInFor("unknown@example.com")).toEqual({
      step: "password",
      email: "unknown@example.com",
      error: copy.TOO_MANY_COPY,
    });
    expect(call.signInWithPassword).not.toHaveBeenCalled();
  });

  it("per address: one visitor can't spread guesses over many emails; IPv6 counts by /64", async () => {
    at("2001:db8:1:2::10");
    for (let i = 0; i < AUTH_LIMITS.passwordIp.max; i++) {
      // A new address in the same /64 for every try.
      at(`2001:db8:1:2::${(i + 16).toString(16)}`);
      await signInFor(`guess${i}@example.com`, "wrong password here");
    }
    at("2001:db8:1:2:ffff:ffff:ffff:fffe");
    expect(await signInFor("another@example.com")).toMatchObject({ error: copy.TOO_MANY_COPY });
    at("2001:db8:1:3::1");
    expect(await signInFor("another@example.com")).toMatchObject({
      error: copy.WRONG_PASSWORD_COPY,
    });
  });

  it("the code after a right password has its own budget: strangers' reset requests can't stop it", async () => {
    at("203.0.113.7");
    for (let i = 0; i < AUTH_LIMITS.resetSendEmail.max; i++)
      await actions.sendPasswordCode({ step: "email" }, form({ email: "sam@example.com" }));
    expect(
      await actions.sendPasswordCode({ step: "email" }, form({ email: "sam@example.com" })),
    ).toMatchObject({ error: copy.TOO_MANY_SENDS_COPY });
    call.signInWithOtp.mockClear();
    at("198.51.100.9");
    rightPassword();
    expect(await signInFor("sam@example.com")).toEqual(codeStep());
    expect(call.signInWithOtp).toHaveBeenCalledTimes(1);
  });

  it("the sign-in code step counts wrong codes only; a refusal that isn't about the code gives the try back", async () => {
    rightPassword();
    await signInFor("sam@example.com");
    call.verifyOtp.mockResolvedValue({ data: { session: null }, error: { status: 500 } });
    for (let i = 0; i < AUTH_LIMITS.signinCodeEmail.max + 2; i++) {
      expect(await actions.verifySignInCode(codeStep(), form({ code: "111111" }))).toMatchObject({
        error: copy.UNAVAILABLE_COPY,
      });
    }
    call.verifyOtp.mockResolvedValue({
      data: { session: null },
      error: { status: 403, code: "otp_expired" },
    });
    for (let i = 0; i < AUTH_LIMITS.signinCodeEmail.max; i++) {
      expect(await actions.verifySignInCode(codeStep(), form({ code: "111111" }))).toMatchObject({
        error: copy.BAD_CODE_COPY,
      });
    }
    call.verifyOtp.mockClear();
    expect(await actions.verifySignInCode(codeStep(), form({ code: "222222" }))).toMatchObject({
      error: copy.TOO_MANY_COPY,
    });
    expect(call.verifyOtp).not.toHaveBeenCalled();
    call.verifyOtp.mockReset();
    call.verifyOtp.mockResolvedValue({
      data: { session: null },
      error: { status: 403, code: "otp_expired" },
    });
  });

  it("a store that can't be reached refuses the attempt (never lets it through)", async () => {
    dbOn = false;
    expect(await signInFor("sam@example.com")).toMatchObject({ error: copy.UNAVAILABLE_COPY });
    expect(call.signInWithPassword).not.toHaveBeenCalled();
  });
});

describe("guessing a code through the reset page (review I2)", () => {
  const NEW = "a long new pass phrase";
  const guess = (email = "sam@example.com") =>
    actions.setPasswordWithCode(codeStep(email), form({ code: "111111", password: NEW }));
  const send = (email = "sam@example.com") =>
    actions.sendPasswordCode({ step: "email" }, form({ email }));

  it("after 5 wrong codes for an email, no code is tried until a new one is sent", async () => {
    await send();
    for (let i = 0; i < AUTH_LIMITS.resetCodeSinceSend.max; i++)
      expect(await guess()).toMatchObject({ error: copy.BAD_CODE_COPY });
    call.verifyOtp.mockClear();
    expect(await guess()).toMatchObject({ error: copy.CODES_SINCE_SEND_COPY });
    expect(call.verifyOtp).not.toHaveBeenCalled();
    // The same for an email with no account (Supabase answers both alike): the limit says nothing about accounts.
    for (let i = 0; i < AUTH_LIMITS.resetCodeSinceSend.max; i++) await guess("unknown@example.com");
    expect(await guess("unknown@example.com")).toMatchObject({ error: copy.CODES_SINCE_SEND_COPY });
    await send();
    expect(await guess()).toMatchObject({ error: copy.BAD_CODE_COPY });
    expect(call.verifyOtp).toHaveBeenCalled();
  });

  it("case variants of an email carried in the form's state share one set of limits (review F1)", async () => {
    await send();
    const variants = [
      "Sam@Example.com",
      " SAM@EXAMPLE.COM ",
      "sam@EXAMPLE.com",
      "sAm@example.com",
      "SAM@example.COM",
    ];
    for (const v of variants) expect(await guess(v)).toMatchObject({ error: copy.BAD_CODE_COPY });
    call.verifyOtp.mockClear();
    expect(await guess("Sam@example.com")).toMatchObject({ error: copy.CODES_SINCE_SEND_COPY });
    expect(call.verifyOtp).not.toHaveBeenCalled();
    // Supabase is asked with the one form of the email, and a resend from a variant counts as Sam's send.
    call.signInWithOtp.mockClear();
    await actions.resendPasswordCode(codeStep("SAM@Example.com"));
    expect(call.signInWithOtp).toHaveBeenCalledWith(
      expect.objectContaining({ email: "sam@example.com" }),
    );
    expect(await guess("Sam@Example.com")).toMatchObject({ error: copy.BAD_CODE_COPY });
    expect(call.verifyOtp).toHaveBeenCalledWith(
      expect.objectContaining({ email: "sam@example.com" }),
    );
  });

  it("a send Spector accepts starts the count again whatever Supabase answers, so an account in its cooldown reads like no account (review F2)", async () => {
    for (const email of ["sam@example.com", "unknown@example.com"]) {
      await send(email);
      for (let i = 0; i < AUTH_LIMITS.resetCodeSinceSend.max; i++) await guess(email);
      expect(await guess(email)).toMatchObject({ error: copy.CODES_SINCE_SEND_COPY });
    }
    // Sam's account is in Supabase's cooldown (429); the unknown email has no account (422).
    call.signInWithOtp.mockResolvedValueOnce({
      error: { status: 429, code: "over_email_send_rate_limit" },
    });
    expect(await send("sam@example.com")).toEqual(codeStep("sam@example.com"));
    call.signInWithOtp.mockResolvedValueOnce({ error: { status: 422, code: "otp_disabled" } });
    expect(await send("unknown@example.com")).toEqual(codeStep("unknown@example.com"));
    expect(await guess("sam@example.com")).toMatchObject({ error: copy.BAD_CODE_COPY });
    expect(await guess("unknown@example.com")).toMatchObject({ error: copy.BAD_CODE_COPY });
  });

  it("caps wrong codes per email per day, whatever new codes are sent", async () => {
    let wrong = 0;
    while (wrong < AUTH_LIMITS.resetCodeDay.max) {
      await send();
      for (
        let i = 0;
        i < AUTH_LIMITS.resetCodeSinceSend.max && wrong < AUTH_LIMITS.resetCodeDay.max;
        i++, wrong++
      )
        await guess();
      // Sends are limited per hour too; this test's sends fit in one hour's budget.
      if (wrong >= AUTH_LIMITS.resetCodeSinceSend.max * (AUTH_LIMITS.resetSendEmail.max - 1)) break;
    }
    expect(wrong).toBe(AUTH_LIMITS.resetCodeDay.max);
    await send();
    call.verifyOtp.mockClear();
    expect(await guess()).toMatchObject({ error: copy.CODES_TODAY_COPY });
    expect(call.verifyOtp).not.toHaveBeenCalled();
  });

  it("the reset page's wrong codes don't stop the person signing in with their password and code", async () => {
    await send();
    for (let i = 0; i < AUTH_LIMITS.resetCodeSinceSend.max; i++) await guess();
    rightPassword();
    await signInFor("sam@example.com");
    call.verifyOtp.mockResolvedValueOnce({
      data: { session: SESSION(SEED.people.sam) },
      error: null,
    });
    await expect(actions.verifySignInCode(codeStep(), form({ code: "123456" }))).rejects.toThrow(
      "redirect:/",
    );
  });
});

describe("failures that aren't about the person (review minors)", () => {
  it("a network failure at the password step says sign-in isn't working, never \"don't match\"", async () => {
    call.signInWithPassword.mockResolvedValueOnce({
      data: { session: null },
      error: { status: 0, code: "fetch_failed" },
    });
    expect(await signInFor("sam@example.com")).toMatchObject({ error: copy.UNAVAILABLE_COPY });
    call.signInWithPassword.mockRejectedValueOnce(new Error("socket hang up"));
    expect(await signInFor("sam@example.com")).toMatchObject({ error: copy.UNAVAILABLE_COPY });
    call.signInWithPassword.mockResolvedValueOnce({
      data: { session: null },
      error: { status: 429 },
    });
    expect(await signInFor("sam@example.com")).toMatchObject({ error: copy.UNAVAILABLE_COPY });
  });

  it("if the browser's session can't be written, the checked session is revoked and nothing is kept", async () => {
    rightPassword();
    await signInFor("sam@example.com");
    call.signOut.mockClear();
    call.verifyOtp.mockResolvedValueOnce({
      data: { session: SESSION(SEED.people.sam) },
      error: null,
    });
    browser.setSession.mockResolvedValueOnce({ error: { status: 500 } });
    expect(await actions.verifySignInCode(codeStep(), form({ code: "123456" }))).toMatchObject({
      error: copy.UNAVAILABLE_COPY,
    });
    expect(call.signOut).toHaveBeenCalledWith({ scope: "local" });
    // The same after a new password is set.
    call.verifyOtp.mockResolvedValueOnce({
      data: { session: SESSION(SEED.people.priya) },
      error: null,
    });
    browser.setSession.mockRejectedValueOnce(new Error("cookies are read-only here"));
    call.signOut.mockClear();
    expect(
      await actions.setPasswordWithCode(
        codeStep("priya@example.com"),
        form({ code: "123456", password: "a long new pass phrase" }),
      ),
    ).toMatchObject({
      error: copy.UNAVAILABLE_COPY,
    });
    expect(call.signOut).toHaveBeenCalledWith({ scope: "local" });
  });
});

describe("setting or resetting a password", () => {
  const sendFor = (email: string) => actions.sendPasswordCode({ step: "email" }, form({ email }));
  const withCode = (fields: Record<string, string>, email = "sam@example.com") =>
    actions.setPasswordWithCode(codeStep(email), form(fields));
  const NEW = "a long new pass phrase";

  it("asks for a code without a password, and answers the same whatever Supabase says, after the minimum time", async () => {
    AUTH_TIMING.sendMs = 40;
    call.signInWithOtp
      .mockResolvedValueOnce({ error: { status: 422, code: "otp_disabled" } })
      .mockResolvedValueOnce({ error: { status: 500 } });
    for (const email of ["sam@example.com", "unknown@example.com", "broken@example.com"]) {
      const start = Date.now();
      expect(await sendFor(email)).toEqual(codeStep(email));
      expect(Date.now() - start).toBeGreaterThanOrEqual(35);
    }
    expect(call.signInWithOtp).toHaveBeenCalledWith({
      email: "sam@example.com",
      options: { shouldCreateUser: false },
    });
    expect(call.signInWithPassword).not.toHaveBeenCalled();
    expect(await sendFor("who@")).toEqual({ step: "email", email: "who@", error: copy.EMAIL_COPY });
  });

  it("a new code is confirmed without saying whether the email has an account", async () => {
    call.signInWithOtp.mockResolvedValueOnce({ error: { status: 422, code: "otp_disabled" } });
    expect(await actions.resendPasswordCode(codeStep("unknown@example.com"))).toEqual({
      ...codeStep("unknown@example.com"),
      sent: 2,
      notice: copy.RESET_NEW_CODE_COPY,
    });
  });

  it("refuses a password under 12 or over 72 characters before the code is used", async () => {
    expect(await withCode({ code: "123456", password: "short pass" })).toMatchObject({
      error: copy.PASSWORD_SHORT_COPY,
    });
    expect(await withCode({ code: "123456", password: "x".repeat(73) })).toMatchObject({
      error: copy.PASSWORD_LONG_COPY,
    });
    expect(call.verifyOtp).not.toHaveBeenCalled();
  });

  it("a right code sets the password on the checked session, then signs the browser in", async () => {
    call.verifyOtp.mockResolvedValueOnce({
      data: { session: SESSION(SEED.people.priya) },
      error: null,
    });
    await expect(withCode({ code: "123456", password: NEW }, "priya@example.com")).rejects.toThrow(
      "redirect:/",
    );
    expect(call.updateUser).toHaveBeenCalledWith({ password: NEW });
    expect(call.updateUser.mock.invocationCallOrder[0]!).toBeLessThan(
      browser.setSession.mock.invocationCallOrder[0]!,
    );
    expect(browser.setSession).toHaveBeenCalledWith({
      access_token: `at-${SEED.people.priya}`,
      refresh_token: `rt-${SEED.people.priya}`,
    });
  });

  it("a password Supabase refuses revokes the checked session and asks for a new code; nothing reaches the browser", async () => {
    call.verifyOtp.mockResolvedValueOnce({
      data: { session: SESSION(SEED.people.priya) },
      error: null,
    });
    call.updateUser.mockResolvedValueOnce({ error: { status: 422, code: "weak_password" } });
    expect(await withCode({ code: "123456", password: NEW })).toMatchObject({
      error: copy.WEAK_PASSWORD_COPY,
    });
    expect(call.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(browser.setSession).not.toHaveBeenCalled();
  });

  it("the same password again still signs in; a wrong code changes nothing", async () => {
    expect(await withCode({ code: "123456", password: NEW })).toMatchObject({
      error: copy.BAD_CODE_COPY,
    });
    expect(call.updateUser).not.toHaveBeenCalled();
    call.verifyOtp.mockResolvedValueOnce({
      data: { session: SESSION(SEED.people.priya) },
      error: null,
    });
    call.updateUser.mockResolvedValueOnce({ error: { status: 422, code: "same_password" } });
    await expect(withCode({ code: "123456", password: NEW })).rejects.toThrow("redirect:/");
  });
});

describe("signing out", () => {
  it("signs out of Supabase and goes to /sign-in", async () => {
    browser.userId = SEED.people.sam;
    await expect(signOut()).rejects.toThrow("redirect:/sign-in");
    expect(browser.signOut).toHaveBeenCalledTimes(1);
  });
});

describe("open sign-up (S2)", () => {
  const NEWBIE = "0b5e0000-0000-4000-8000-00000000b0d2";
  const details = (fields: Record<string, string>) => actions.startSignUp({ step: "details" }, form(fields));
  const signUpCode = (email: string, intent?: "claim") => ({ step: "code" as const, name: "Robin Vale", email, sent: 1, intent });
  const NEW = "a long new pass phrase";

  beforeEach(() => {
    vi.stubEnv("SPECTOR_SIGN_UP", "open");
  });

  it("/sign-up says it isn't open until the owner opens it, then shows the form", async () => {
    vi.stubEnv("SPECTOR_SIGN_UP", "");
    const closed = renderToString(await SignUpGate());
    expect(closed).toContain("Sign-up isn’t open yet</h1>");
    expect(closed).toContain("Tell me when it opens");
    // Only an email to write to: nothing here asks for a code or a password, or makes an account.
    expect(closed).not.toMatch(/name="(code|password)"/);
    expect(closed).toContain('href="/try"');
    const closedIntern = renderToString(await SignUpGate({ searchParams: Promise.resolve({ intent: "intern" }) }));
    expect(closedIntern).toContain("when you can create your intern profile");
    expect(closedIntern).toContain('href="/sign-in?intent=intern"');
    vi.stubEnv("SPECTOR_SIGN_UP", "open");
    const html = renderToString(await SignUpGate());
    expect(html).toContain("Start your free trial</h1>");
    expect(html).toMatch(/<input[^>]*name="name"/);
    const claim = renderToString(await SignUpGate({ searchParams: Promise.resolve({ intent: "claim" }) }));
    expect(claim).toContain("Create your free profile</h1>");
    expect(claim).toMatch(/<input[^>]*type="hidden"[^>]*name="mode"[^>]*value="claim"/);
  });

  it("/sign-up sends a member to the app and someone with no firm to onboarding", async () => {
    browser.userId = SEED.people.dana;
    await expect(SignUpGate()).rejects.toThrow("redirect:/");
    browser.userId = NOBODY;
    await expect(SignUpGate({ searchParams: Promise.resolve({ intent: "claim" }) })).rejects.toThrow("redirect:/onboarding?intent=claim");
  });

  it("while closed, no step of sign-up answers, whatever the page shows", async () => {
    vi.stubEnv("SPECTOR_SIGN_UP", "");
    await expect(details({ name: "Robin Vale", email: "robin@vale.example" })).rejects.toThrow("not-found");
    await expect(details({ name: "", email: "" })).rejects.toThrow("not-found");
    await expect(actions.resendSignUpCode(signUpCode("robin@vale.example"))).rejects.toThrow("not-found");
    await expect(actions.finishSignUp(signUpCode("robin@vale.example"), form({ code: "123456", password: NEW }))).rejects.toThrow("not-found");
    expect(call.signInWithOtp).not.toHaveBeenCalled();
    expect(call.verifyOtp).not.toHaveBeenCalled();
  });

  it("while closed, an account with no firm can't make a workspace: it's told who can add it, and members still get in", async () => {
    vi.stubEnv("SPECTOR_SIGN_UP", "");
    browser.userId = SEED.people.dana;
    await expect(SignUpGate()).rejects.toThrow("redirect:/");
    expect(await onboardingState()).toEqual({ kind: "member" });
    browser.userId = NOBODY;
    // Onboarding sends them to /sign-up, which must not send them back.
    expect(await onboardingState()).toEqual({ kind: "closed" });
    expect(renderToString(await SignUpGate({ searchParams: Promise.resolve({ intent: "claim" }) }))).toContain("owner to add you</h1>");
    const firms = () => db!.asServer((q) => q.query<{ n: number }>("select count(*)::int as n from public.workspaces")).then((r) => r.rows[0]!.n);
    const before = await firms();
    const answers = form({ name: "No Body", role: "attorney", setup: "solo", firmName: "Body Law", answerLength: "short", citationStyle: "plain", timezone: "America/Denver" });
    answers.append("states", "CO");
    answers.append("practiceAreas", "employment");
    await expect(finishOnboarding({}, answers)).rejects.toThrow("redirect:/sign-up");
    expect(await firms()).toBe(before);
  });

  it("checks the name and email before asking Supabase anything", async () => {
    expect(await details({ name: " ", email: "robin@vale.example" })).toMatchObject({ step: "details", error: copy.NAME_MISSING_COPY });
    expect(await details({ name: "x".repeat(121), email: "robin@vale.example" })).toMatchObject({ error: copy.NAME_LONG_COPY });
    expect(await details({ name: "Robin Vale", email: "robin@" })).toMatchObject({ error: copy.EMAIL_COPY });
    expect(call.signInWithOtp).not.toHaveBeenCalled();
  });

  it("emails a code that makes the account with its name, and answers the same for an email that has one", async () => {
    call.signInWithOtp.mockResolvedValueOnce({ error: { status: 422, code: "otp_disabled" } });
    for (const email of ["sam@example.com", "robin@vale.example"]) {
      expect(await details({ name: "  Robin   Vale ", email: email.toUpperCase(), mode: "claim" })).toEqual(signUpCode(email, "claim"));
    }
    expect(call.signInWithOtp).toHaveBeenCalledWith({
      email: "robin@vale.example",
      options: { shouldCreateUser: true, data: { display_name: "Robin Vale" } },
    });
  });

  it("shares the set-a-password send limit, so sign-up is never a way around it", async () => {
    for (let i = 0; i < AUTH_LIMITS.resetSendEmail.max; i++) await actions.sendPasswordCode({ step: "email" }, form({ email: "robin@vale.example" }));
    expect(await details({ name: "Robin Vale", email: "robin@vale.example" })).toMatchObject({ step: "details", error: copy.TOO_MANY_SENDS_COPY });
  });

  it("a right code with a password signs the new person in and goes to onboarding, in claim mode when they came to claim", async () => {
    await db!.asServer((q) => q.query("insert into auth.users (id, email) values ($1, 'robin@vale.example') on conflict do nothing", [NEWBIE]));
    call.verifyOtp.mockResolvedValueOnce({ data: { session: SESSION(NEWBIE) }, error: null });
    await expect(actions.finishSignUp(signUpCode("robin@vale.example", "claim"), form({ code: "123456", password: NEW }))).rejects.toThrow(
      "redirect:/onboarding?intent=claim",
    );
    expect(call.verifyOtp).toHaveBeenCalledWith({ email: "robin@vale.example", token: "123456", type: "email" });
    expect(call.updateUser).toHaveBeenCalledWith({ password: NEW });
    expect(browser.setSession).toHaveBeenCalledWith({ access_token: `at-${NEWBIE}`, refresh_token: `rt-${NEWBIE}` });
  });

  it("refuses a short password before the code is used, and a member who signs up again just goes to the app", async () => {
    expect(await actions.finishSignUp(signUpCode("sam@example.com"), form({ code: "123456", password: "short" }))).toMatchObject({
      error: copy.PASSWORD_SHORT_COPY,
    });
    expect(call.verifyOtp).not.toHaveBeenCalled();
    call.verifyOtp.mockResolvedValueOnce({ data: { session: SESSION(SEED.people.sam) }, error: null });
    await expect(actions.finishSignUp(signUpCode("sam@example.com"), form({ code: "123456", password: NEW }))).rejects.toThrow("redirect:/");
  });

  it("a code step that didn't come from the form is not found", async () => {
    await expect(actions.finishSignUp({ step: "details" }, form({ code: "123456", password: NEW }))).rejects.toThrow("not-found");
    await expect(actions.resendSignUpCode({ ...signUpCode("robin@vale.example"), name: "" })).rejects.toThrow("not-found");
  });

  it("onboarding makes the firm for the signed-in person (never one named by the form) and opens the app", async () => {
    browser.userId = NEWBIE;
    const state = await onboardingState();
    expect(state).toMatchObject({ kind: "person", mode: "hosted", person: { userId: NEWBIE, email: "robin@vale.example" } });

    expect(await finishOnboarding({}, form({ name: "Robin Vale" }))).toMatchObject({ errors: { role: expect.any(String), setup: expect.any(String) } });

    const done = form({ name: "Robin Vale", role: "attorney", setup: "solo", firmName: "Vale Law", answerLength: "short", citationStyle: "plain", timezone: "America/Denver", userId: SEED.people.dana });
    done.append("states", "CO");
    done.append("practiceAreas", "employment");
    await expect(finishOnboarding({}, done)).rejects.toThrow("redirect:/");
    const [member] = await (await import("@spector/db")).firmsOf(db!, NEWBIE);
    expect(member).toMatchObject({ firmName: "Vale Law", role: "owner" });
    expect(await (await import("@spector/db")).firmsOf(db!, SEED.people.dana)).toHaveLength(1);
    expect(await onboardingState()).toEqual({ kind: "member" });
  });
});
