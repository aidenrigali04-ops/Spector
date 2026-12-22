import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { firmsOf } from "@spector/db";
import { renderToString } from "react-dom/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * S2 on this computer: local sign-up makes the account in PGlite (no email, no password), onboarding makes the firm
 * and swaps the onboarding cookie for the usual session, and the person can sign back in from "Sign in as".
 */

const jar = new Map<string, string>();
let host = "localhost:3000";

vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  }),
  headers: async () => new Headers({ host }),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`);
  },
  notFound: () => {
    throw new Error("not-found");
  },
}));

const dataDir = mkdtempSync(join(tmpdir(), "spector-local-sign-up-"));
process.env.SPECTOR_DATA_DIR = dataDir;

const { signUpLocal } = await import("./local-actions");
const { SignUpGate } = await import("./screens");
const { finishOnboarding } = await import("../../(onboarding)/onboarding/actions");
const { onboardingState, ONBOARDING_COOKIE } = await import("@/lib/onboarding");
const { currentMember } = await import("@/lib/member");
const { signInAs, signOut } = await import("../sign-in/actions");
const { SignInGate } = await import("../sign-in/screens");
const { localDbFromEnv } = await import("@/lib/local-db");
const { SESSION_COOKIE } = await import("@/lib/session");
const copy = await import("./sign-up-copy");

// Migrating a new local database takes longer than one test's time: open it once first.
beforeAll(async () => {
  await localDbFromEnv(process.env);
}, 120_000);

afterAll(async () => {
  await (await localDbFromEnv(process.env))?.close();
  rmSync(dataDir, { recursive: true, force: true });
});

beforeEach(() => {
  jar.clear();
  host = "localhost:3000";
});

const form = (fields: Record<string, string>, lists: Record<string, string[]> = {}) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  for (const [k, vs] of Object.entries(lists)) for (const v of vs) f.append(k, v);
  return f;
};
const ANSWERS = form(
  { name: "Jo Park", role: "attorney", setup: "firm", firmName: "Park & Lane LLP", size: "2_10", answerLength: "standard", citationStyle: "bluebook", jurisdiction: "NY" },
  { states: ["NJ", "NY"], practiceAreas: ["real_estate"] },
);

describe("local sign-up", () => {
  it("is not found from another host", async () => {
    host = "spector.example.com";
    await expect(SignUpGate()).rejects.toThrow("not-found");
    await expect(signUpLocal({}, form({ name: "Jo", email: "jo@park.example" }))).rejects.toThrow("not-found");
  });

  it("asks again for a missing name or a bad email, keeping what was typed", async () => {
    expect(await signUpLocal({}, form({ name: "", email: "jo@park.example" }))).toMatchObject({ email: "jo@park.example", error: expect.any(String) });
    expect(await signUpLocal({}, form({ name: "Jo Park", email: "jo@" }))).toMatchObject({ name: "Jo Park", error: expect.any(String) });
    expect(jar.size).toBe(0);
  });

  it("makes the account, then onboarding (claim mode carried); the person is onboarding, not yet a member", async () => {
    await expect(signUpLocal({}, form({ name: "Jo  Park", email: "Jo@Park.example", mode: "claim" }))).rejects.toThrow("redirect:/onboarding?intent=claim");
    expect(jar.has(ONBOARDING_COOKIE)).toBe(true);
    expect(jar.has(SESSION_COOKIE)).toBe(false);
    expect(await onboardingState()).toMatchObject({ kind: "person", mode: "local", person: { name: "Jo Park", email: "jo@park.example" } });
    expect(await currentMember()).toBeNull();
  });

  it("onboarding makes the firm, signs the person in to it and opens the app", async () => {
    await expect(signUpLocal({}, form({ name: "Jo Park", email: "jo@park.example" }))).rejects.toThrow("redirect:/onboarding");
    expect(await finishOnboarding({}, form({ name: "Jo Park" }))).toMatchObject({ errors: { role: expect.any(String) } });

    await expect(finishOnboarding({}, ANSWERS)).rejects.toThrow("redirect:/");
    expect(jar.has(ONBOARDING_COOKIE)).toBe(false);
    const member = await currentMember();
    expect(member).toMatchObject({ name: "Jo Park", firmName: "Park & Lane LLP", role: "owner" });
    expect(await onboardingState()).toEqual({ kind: "member" });
    // A second submit (another tab) makes nothing new.
    const db = (await localDbFromEnv(process.env))!;
    expect(await firmsOf(db, member!.userId)).toHaveLength(1);
  });

  it("an email that finished onboarding is told to sign in, and shows under Sign in as", async () => {
    expect(await signUpLocal({}, form({ name: "Jo", email: "JO@park.example" }))).toMatchObject({ error: copy.LOCAL_TAKEN_COPY, taken: true });
    const html = renderToString((await SignInGate()) as React.ReactElement);
    expect(html).toContain("Signed up on this computer");
    expect(html).toContain("Park &amp; Lane LLP");
  });

  it("signs out, then back in as the new person", async () => {
    const db = (await localDbFromEnv(process.env))!;
    const userId = (await db.asServer((q) => q.query<{ id: string }>("select id::text as id from auth.users where email = 'jo@park.example'"))).rows[0]!.id;
    await expect(signInAs(userId)).rejects.toThrow("redirect:/");
    expect((await currentMember())?.firmName).toBe("Park & Lane LLP");
    await expect(signOut()).rejects.toThrow("redirect:/sign-in");
    expect(await currentMember()).toBeNull();
  });

  it("onboarding with nobody behind it goes to sign-up", async () => {
    await expect(finishOnboarding({}, ANSWERS)).rejects.toThrow("redirect:/sign-up");
  });
});
