import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SEED, type MemberRow } from "@spector/db";
import { renderToString } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const jar = new Map<string, string>();
let host = "localhost:3000";

// `currentMember` calls connection() (A2 fix round 1); outside a request it would throw.
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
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

const { signInAs } = await import("./actions");
const { SignInList } = await import("./sign-in-list");

const dataDir = mkdtempSync(join(tmpdir(), "spector-sign-in-"));
process.env.SPECTOR_DATA_DIR = dataDir;

afterAll(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

beforeEach(() => {
  jar.clear();
  host = "localhost:3000";
});

const firm = { firmId: SEED.firmId, firmName: "Marrow & Lisle LLP" };
const members: MemberRow[] = [
  { userId: SEED.people.dana, name: "Dana Okafor", email: "dana@example.com", role: "owner", ...firm },
  { userId: SEED.people.sam, name: "Sam Reyes", email: "sam@example.com", role: "attorney", ...firm },
  { userId: SEED.people.priya, name: "Priya Natarajan", email: "priya@example.com", role: "paralegal", ...firm },
];

describe("sign-in screen", () => {
  it("lists one row per person with a sign-in button, and the footnote", () => {
    const html = renderToString(<SignInList members={members} />);
    expect(html).toContain("Sign in</h1>");
    expect(html).toContain("Local sign-in for testing. Choose a person at Marrow &amp; Lisle LLP.");
    for (const label of ["Sign in as Dana", "Sign in as Sam", "Sign in as Priya"]) expect(html).toContain(label);
    expect(html.match(/Sign in as /g)).toHaveLength(3);
    expect(html).toContain("Paralegal");
    expect(html).toContain("priya@example.com");
    expect(html).toContain("This screen works only on this computer. Real sign-in replaces it before Spector goes live.");
  });
});

describe("signInAs", () => {
  it("refuses anyone outside the seeded firm and sets no cookie", async () => {
    await expect(signInAs("00000000-0000-4000-8000-000000000001")).rejects.toThrow();
    expect(jar.size).toBe(0);
  });

  it("is not found from another host", async () => {
    host = "spector.example.com";
    await expect(signInAs(SEED.people.priya)).rejects.toThrow("not-found");
    expect(jar.size).toBe(0);
  });

  it("signs a seeded person in and goes home", async () => {
    await expect(signInAs(SEED.people.priya)).rejects.toThrow("redirect:/");
    expect(jar.get("spector_session")).toMatch(/^[\w-]+\.[\w-]+$/);
    const { currentMember } = await import("@/lib/member");
    expect((await currentMember())?.name).toBe("Priya Natarajan");
  }, 60_000);
});

describe("signInAs claims the visitor's checks", () => {
  const V1 = "11111111-1111-4111-8111-111111111111";
  const V2 = "22222222-2222-4222-8222-222222222222";
  const base = { pasted: false, mode: "quick" as const, startedAt: "2026-12-06T10:00:00.000Z" };

  async function seeded() {
    const { checkStoreFromEnv } = await import("@/lib/check-store");
    const store = checkStoreFromEnv(process.env)!;
    const tag = Math.random().toString(36).slice(2);
    const ids = { v1a: `wrun_v1a_${tag}`, v1b: `wrun_v1b_${tag}`, v2: `wrun_v2_${tag}`, sam: `wrun_sam_${tag}`, old: `wrun_old_${tag}` };
    await store.add({ ...base, id: ids.v1a, documentName: "a.pdf", ownerId: `visitor:${V1}` });
    await store.add({ ...base, id: ids.v1b, documentName: "b.pdf", ownerId: `visitor:${V1}` });
    await store.add({ ...base, id: ids.v2, documentName: "c.pdf", ownerId: `visitor:${V2}` });
    await store.add({ ...base, id: ids.sam, documentName: "d.pdf", ownerId: SEED.people.sam });
    await store.add({ ...base, id: ids.old, documentName: "e.pdf", ownerId: null });
    return { store, ids };
  }
  const secret = async () => {
    const { sessionSecret } = await import("@/lib/session");
    return sessionSecret(process.env, dataDir);
  };

  it("moves this browser's visitor checks to the member, then clears the visitor cookie", async () => {
    const { store, ids } = await seeded();
    const { signVisitor, VISITOR_COOKIE } = await import("@/lib/visitor");
    jar.set(VISITOR_COOKIE, signVisitor(V1, await secret(), Math.floor(Date.now() / 1000)));
    await expect(signInAs(SEED.people.priya)).rejects.toThrow("redirect:/");
    expect((await store.get(ids.v1a))?.ownerId).toBe(SEED.people.priya);
    expect((await store.get(ids.v1b))?.ownerId).toBe(SEED.people.priya);
    // Another visitor's, another member's and the ownerless checks stay where they were.
    expect((await store.get(ids.v2))?.ownerId).toBe(`visitor:${V2}`);
    expect((await store.get(ids.sam))?.ownerId).toBe(SEED.people.sam);
    expect((await store.get(ids.old))?.ownerId).toBeNull();
    expect(jar.has(VISITOR_COOKIE)).toBe(false);
    expect(jar.has("spector_session")).toBe(true);
  }, 60_000);

  it("claims nothing with a forged or session-shaped visitor cookie", async () => {
    const { store, ids } = await seeded();
    const { signVisitor, VISITOR_COOKIE } = await import("@/lib/visitor");
    const { signSession } = await import("@/lib/session");
    const now = Math.floor(Date.now() / 1000);
    const forged = [
      signVisitor(V2, "f".repeat(40), now),
      signSession({ uid: V2, fid: V2, iat: now, exp: now + 100 }, await secret()),
      `${signVisitor(V2, await secret(), now)}x`,
    ];
    for (const value of forged) {
      jar.clear();
      jar.set(VISITOR_COOKIE, value);
      await expect(signInAs(SEED.people.priya)).rejects.toThrow("redirect:/");
      expect((await store.get(ids.v2))?.ownerId).toBe(`visitor:${V2}`);
      expect((await store.get(ids.v1a))?.ownerId).toBe(`visitor:${V1}`);
      expect((await store.get(ids.sam))?.ownerId).toBe(SEED.people.sam);
      expect((await store.get(ids.old))?.ownerId).toBeNull();
    }
  }, 60_000);
});
