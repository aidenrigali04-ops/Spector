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
