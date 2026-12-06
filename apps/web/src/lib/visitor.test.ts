import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { signSession } from "./session";

const jar = new Map<string, { value: string; options?: Record<string, unknown> }>();
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)!.value } : undefined),
    set: (name: string, value: string, options?: Record<string, unknown>) => void jar.set(name, { value, options }),
    delete: (name: string) => void jar.delete(name),
  }),
}));

const { currentVisitor, readVisitor, signVisitor, startVisitor, clearVisitor, VISITOR_COOKIE, VISITOR_MAX_AGE_SECONDS } = await import("./visitor");

const SECRET = "s".repeat(40);
const VID = "0b9c6a52-3f1e-4c47-9d2a-8b7f2e1d4c3a";

beforeEach(() => {
  jar.clear();
  vi.stubEnv("SPECTOR_SESSION_SECRET", SECRET);
});
afterEach(() => vi.unstubAllEnvs());

describe("visitor cookie", () => {
  it("reads back the id it signed, for 30 days", () => {
    expect(VISITOR_MAX_AGE_SECONDS).toBe(30 * 24 * 60 * 60);
    const token = signVisitor(VID, SECRET, 1000);
    expect(readVisitor(token, SECRET, 1001)).toBe(VID);
    expect(readVisitor(token, SECRET, 1000 + VISITOR_MAX_AGE_SECONDS)).toBeNull();
  });

  it("refuses a forged, re-signed, edited or session token", () => {
    const token = signVisitor(VID, SECRET, 1000);
    expect(readVisitor(token, "t".repeat(40), 1001)).toBeNull();
    const [payload, sig] = token.split(".");
    const other = Buffer.from(Buffer.from(payload!, "base64url").toString("utf8").replace(VID, "1b9c6a52-3f1e-4c47-9d2a-8b7f2e1d4c3a")).toString("base64url");
    expect(readVisitor(`${other}.${sig}`, SECRET, 1001)).toBeNull();
    expect(readVisitor("garbage", SECRET, 1001)).toBeNull();
    expect(readVisitor(undefined, SECRET, 1001)).toBeNull();
    // A session cookie's token is not a visitor token, even though the same secret signed it.
    const session = signSession({ uid: VID, fid: VID, iat: 1000, exp: 999_999 }, SECRET);
    expect(readVisitor(session, SECRET, 1001)).toBeNull();
  });

  it("starts a visitor with an httpOnly, SameSite=Lax cookie and reads it back as an owner id", async () => {
    expect(await currentVisitor(process.env)).toBeNull();
    const owner = await startVisitor(process.env);
    expect(owner).toMatch(/^visitor:[0-9a-f-]{36}$/);
    const cookie = jar.get(VISITOR_COOKIE)!;
    expect(cookie.options).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/", maxAge: VISITOR_MAX_AGE_SECONDS });
    // The cookie carries a signed token, not the bare id.
    expect(cookie.value).not.toContain(owner.slice("visitor:".length));
    expect(await currentVisitor(process.env)).toBe(owner);
    const second = await startVisitor(process.env);
    expect(second).not.toBe(owner);
    await clearVisitor();
    expect(await currentVisitor(process.env)).toBeNull();
  });

  it("counts a forged cookie as no cookie", async () => {
    jar.set(VISITOR_COOKIE, { value: signVisitor(VID, "x".repeat(40), Math.floor(Date.now() / 1000)) });
    expect(await currentVisitor(process.env)).toBeNull();
  });
});
