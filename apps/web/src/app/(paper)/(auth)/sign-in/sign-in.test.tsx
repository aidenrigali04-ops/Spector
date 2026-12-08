import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SEED, type MemberRow } from "@spector/db";
import { renderToString } from "react-dom/server";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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
const { SignInScreen, SignUpScreen, SignInGate, SignUpGate } = await import("./screens");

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
  {
    userId: SEED.people.dana,
    name: "Dana Okafor",
    email: "dana@example.com",
    role: "owner",
    ...firm,
  },
  {
    userId: SEED.people.sam,
    name: "Sam Reyes",
    email: "sam@example.com",
    role: "attorney",
    ...firm,
  },
  {
    userId: SEED.people.priya,
    name: "Priya Natarajan",
    email: "priya@example.com",
    role: "paralegal",
    ...firm,
  },
];

const BANNER =
  "Preview: this screen shows the planned layout with sample data. It doesn&#x27;t work yet.";

/** The preview part of a screen: its banner and form, apart from the working local rows. */
const previewOf = (html: string) =>
  html.slice(html.indexOf("data-preview-form"), html.indexOf("</fieldset>"));

describe("sign-in screen", () => {
  it("has the heading, the banner above the email and password form, and a link to create an account", () => {
    const html = renderToString(<SignInScreen members={members} />);
    expect(html).toContain("Sign in</h1>");
    expect(html.indexOf(BANNER)).toBeGreaterThan(-1);
    expect(html.indexOf(BANNER)).toBeLessThan(html.indexOf(">Email</label>"));
    expect(html).toContain(">Password</label>");
    expect(previewOf(html)).toMatch(
      /<button[^>]*type="button"[^>]*aria-disabled="true"[^>]*>Sign in<\/button>/,
    );
    expect(html).toMatch(/<a[^>]*href="\/sign-up"[^>]*>Create account<\/a>/);
  });

  it("keeps the working local sign-in in its own Local testing section, under the form", () => {
    const html = renderToString(<SignInScreen members={members} />);
    expect(html).toContain("Local testing</h2>");
    expect(html.indexOf("Local testing</h2>")).toBeGreaterThan(html.indexOf(">Password</label>"));
    expect(html).toContain("Local sign-in for testing. Choose a person at Marrow &amp; Lisle LLP.");
    for (const label of ["Sign in as Dana", "Sign in as Sam", "Sign in as Priya"])
      expect(html).toContain(label);
    expect(html.match(/Sign in as /g)).toHaveLength(3);
    expect(html).toContain("Paralegal");
    expect(html).toContain("priya@example.com");
    expect(html).toContain(
      "This screen works only on this computer. Real sign-in replaces it before Spector goes live.",
    );
  });
});

describe("create-account screen", () => {
  it("has the heading, the banner above the form, its four fields and button, and a link to sign in", () => {
    const html = renderToString(<SignUpScreen />);
    expect(html).toContain("Create account</h1>");
    expect(html.indexOf(BANNER)).toBeGreaterThan(-1);
    expect(html.indexOf(BANNER)).toBeLessThan(html.indexOf(">Name</label>"));
    for (const label of ["Name", "Work email", "Password", "Firm name"])
      expect(html).toContain(`>${label}</label>`);
    expect(previewOf(html)).toMatch(
      /<button[^>]*type="button"[^>]*aria-disabled="true"[^>]*>Create account<\/button>/,
    );
    expect(html).toMatch(/<a[^>]*href="\/sign-in"[^>]*>Sign in<\/a>/);
  });
});

describe("the email and password forms submit nothing and keep nothing typed", () => {
  it.each([
    ["sign in", () => renderToString(<SignInScreen members={members} />), 2],
    ["create account", () => renderToString(<SignUpScreen />), 4],
  ] as const)("%s", (_name, render, fields) => {
    const preview = previewOf(render());
    expect(preview.length).toBeGreaterThan(0);
    // No form to submit, no field a form could send, every field read-only, the one button inert.
    expect(preview).not.toContain("<form");
    expect(preview).not.toMatch(/\sname="/);
    expect(preview).not.toMatch(/\saction="/);
    const inputs = preview.match(/<input[^>]*>/g) ?? [];
    expect(inputs).toHaveLength(fields);
    for (const input of inputs) {
      expect(input).toContain('readOnly=""');
      expect(input).not.toContain("value=");
    }
    const buttons = preview.match(/<button[^>]*>/g) ?? [];
    expect(buttons).toHaveLength(1);
    expect(buttons[0]).toContain('type="button"');
    expect(buttons[0]).not.toContain('type="submit"');
  });
});

describe("where sign-in and create account open", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("both are not found from another host", async () => {
    host = "spector.example.com";
    await expect(SignInGate()).rejects.toThrow("not-found");
    await expect(SignUpGate()).rejects.toThrow("not-found");
  });

  it("both are not found in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    await expect(SignInGate()).rejects.toThrow("not-found");
    await expect(SignUpGate()).rejects.toThrow("not-found");
  });

  it("create account opens on this computer", async () => {
    expect(renderToString((await SignUpGate()) as React.ReactElement)).toContain(
      "Create account</h1>",
    );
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
    const ids = {
      v1a: `wrun_v1a_${tag}`,
      v1b: `wrun_v1b_${tag}`,
      v2: `wrun_v2_${tag}`,
      sam: `wrun_sam_${tag}`,
      old: `wrun_old_${tag}`,
    };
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

  const firmStoreOf = async (userId: string) => {
    const { checkStoreFor } = await import("@/lib/check-store");
    return (await checkStoreFor(process.env, { userId, firmId: SEED.firmId }))!;
  };

  it("moves this browser's visitor checks into the member's firm history, once, then clears the visitor cookie", async () => {
    const { store, ids } = await seeded();
    await store.settle(ids.v1b, {
      state: "finished",
      finishedAt: "2026-12-06T10:05:00.000Z",
      counts: {
        Verified: 1,
        "Needs review": 0,
        "Not found": 0,
        Mismatch: 0,
        Unchecked: 0,
        "Not finished": 0,
      },
      summary: "1 citation: 1 verified",
    });
    // The firm database's first open imports the old local rows once: a member's to that member, an
    // ownerless one to the firm's owner (Dana), unfiled; they leave the local file. A visitor's stay.
    expect(await (await firmStoreOf(SEED.people.sam)).get(ids.sam)).toMatchObject({
      ownerId: SEED.people.sam,
      matter: null,
    });
    expect(await (await firmStoreOf(SEED.people.dana)).get(ids.old)).toMatchObject({
      ownerId: SEED.people.dana,
      matter: null,
    });
    expect(await store.get(ids.sam)).toBeNull();
    expect(await store.get(ids.old)).toBeNull();
    expect((await store.get(ids.v1a))?.ownerId).toBe(`visitor:${V1}`);

    const { signVisitor, VISITOR_COOKIE } = await import("@/lib/visitor");
    const cookie = signVisitor(V1, await secret(), Math.floor(Date.now() / 1000));
    jar.set(VISITOR_COOKIE, cookie);
    await expect(signInAs(SEED.people.priya)).rejects.toThrow("redirect:/");

    // In Priya's firm history, unfiled, as they stood; gone from the visitor's store.
    const priya = await firmStoreOf(SEED.people.priya);
    expect(await priya.get(ids.v1a)).toMatchObject({
      state: "running",
      ownerId: SEED.people.priya,
      matter: null,
    });
    expect(await priya.get(ids.v1b)).toMatchObject({
      state: "finished",
      summary: "1 citation: 1 verified",
      ownerId: SEED.people.priya,
    });
    expect(await store.get(ids.v1a)).toBeNull();
    expect(await store.get(ids.v1b)).toBeNull();
    // Another visitor's check stays theirs, and never reaches the firm.
    expect((await store.get(ids.v2))?.ownerId).toBe(`visitor:${V2}`);
    expect(await priya.get(ids.v2)).toBeNull();
    expect(await priya.get(ids.sam)).toBeNull();
    expect(jar.has(VISITOR_COOKIE)).toBe(false);
    expect(jar.has("spector_session")).toBe(true);

    // Signing in again with the same cookie claims nothing twice.
    jar.set(VISITOR_COOKIE, cookie);
    await expect(signInAs(SEED.people.priya)).rejects.toThrow("redirect:/");
    const listed = (await priya.list({ limit: 200 }))
      .map((r) => r.id)
      .filter((id) => id === ids.v1a || id === ids.v1b);
    expect(listed.sort()).toEqual([ids.v1a, ids.v1b].sort());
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
