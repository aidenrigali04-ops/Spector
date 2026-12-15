import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * While a page is prerendered there is no request: `connection()` never settles. Who is signed in must wait for the
 * request, never answer "nobody" from the build's settings, or the page is built as a fixed redirect to /sign-in that
 * the CDN serves to everyone (production /matters and /clients, 2026-12-14).
 */
let requested = false;
vi.mock("next/server", () => ({ connection: () => (requested ? Promise.resolve() : new Promise<void>(() => {})) }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, getAll: () => [] }) }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
}));

const { currentMember, requireMember, signedIn } = await import("./member");

const settled = async (p: Promise<unknown>) => {
  let done = false;
  void p.then(
    () => (done = true),
    () => (done = true),
  );
  await new Promise((r) => setTimeout(r, 20));
  return done;
};

afterEach(() => {
  requested = false;
  vi.unstubAllEnvs();
});

describe("who is signed in, while prerendering", () => {
  it("waits for the request, even with no database settings in the build", async () => {
    vi.stubEnv("SPECTOR_DATABASE_URL", "");
    vi.stubEnv("SPECTOR_LOCAL_DB", "");
    expect(await settled(currentMember())).toBe(false);
    expect(await settled(requireMember())).toBe(false);
    expect(await settled(signedIn({}))).toBe(false);
  });

  it("answers at request time: nobody, and the sign-in redirect", async () => {
    requested = true;
    vi.stubEnv("SPECTOR_DATABASE_URL", "");
    vi.stubEnv("SPECTOR_LOCAL_DB", "");
    expect(await currentMember()).toBeNull();
    await expect(requireMember()).rejects.toThrow("REDIRECT /sign-in");
    expect(await signedIn({})).toEqual({ kind: "signed-out" });
  });
});
