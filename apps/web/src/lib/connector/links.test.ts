import { describe, expect, it } from "vitest";
import type { ConnectorLink } from "@spector/db";
import { connectorOn, connectorSettings, DEMO_DAYS, originOf, requestOrigin } from "./settings";
import { connectorLinkBucket, issueDemoLink, linkRunScope, linkState, newToken, resolveLink, tokenHash, type LinkDeps } from "./links";

const NOW = new Date("2026-12-27T12:00:00Z");
const link = (over: Partial<ConnectorLink> = {}): ConnectorLink => ({
  id: "11111111-1111-4111-8111-111111111111",
  kind: "demo",
  ownerId: null,
  firmId: null,
  issuedAt: NOW,
  expiresAt: new Date(NOW.getTime() + 7 * 86_400_000),
  revokedAt: null,
  lastUsedAt: null,
  ...over,
});

function fakeDeps(max = 3) {
  const rows = new Map<string, ConnectorLink>();
  const attempts = new Map<string, number>();
  const touched: string[] = [];
  const deps: LinkDeps = {
    links: {
      issue: async (l) => {
        const made = link({ id: `id-${rows.size}`, kind: l.kind, ownerId: l.ownerId, expiresAt: l.expiresAt, issuedAt: l.issuedAt ?? NOW });
        rows.set(l.tokenHash, made);
        return made;
      },
      byTokenHash: async (h) => rows.get(h) ?? null,
      touch: async (id) => void touched.push(id),
      logCall: async () => undefined,
      revoke: async () => undefined,
    },
    tryAttempt: async (bucket) => {
      const n = attempts.get(bucket) ?? 0;
      if (n >= max) return false;
      attempts.set(bucket, n + 1);
      return true;
    },
    address: () => "203.0.113.7",
    hash: (v) => `h(${v})`,
  };
  return { deps, rows, touched, attempts };
}

describe("connector link tokens", () => {
  it("makes a 43-character url-safe token, different every time, and hashes it to 64 hex characters", () => {
    const a = newToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(newToken()).not.toBe(a);
    expect(tokenHash(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(tokenHash(a)).toBe(tokenHash(a));
  });
});

describe("linkState", () => {
  it("unknown, ended (revoked or past its last second) or ok", () => {
    expect(linkState(null, NOW)).toEqual({ ok: false, why: "unknown" });
    expect(linkState(link({ revokedAt: NOW }), NOW)).toEqual({ ok: false, why: "ended", kind: "demo" });
    expect(linkState(link({ expiresAt: new Date(NOW.getTime() - 1000) }), NOW)).toEqual({ ok: false, why: "ended", kind: "demo" });
    expect(linkState(link({ expiresAt: NOW }), NOW)).toEqual({ ok: false, why: "ended", kind: "demo" });
    expect(linkState(link({ expiresAt: new Date(NOW.getTime() + 1000) }), NOW).ok).toBe(true);
    expect(linkState(link({ kind: "member", ownerId: "u", expiresAt: null }), NOW).ok).toBe(true);
  });
});

describe("issueDemoLink", () => {
  it("lasts exactly 7 days and stores only the token's hash", async () => {
    const { deps, rows } = fakeDeps();
    const made = await issueDemoLink(deps, new Headers(), NOW);
    if (typeof made === "string") throw new Error(made);
    expect(DEMO_DAYS).toBe(7);
    expect(made.expiresAt.toISOString()).toBe("2027-01-03T12:00:00.000Z");
    expect([...rows.keys()]).toEqual([tokenHash(made.token)]);
    expect(JSON.stringify([...rows.entries()])).not.toContain(made.token);
  });

  it("allows three links a day from one address, then answers limited", async () => {
    const { deps, attempts } = fakeDeps(3);
    const answers = [];
    for (let i = 0; i < 4; i++) answers.push(typeof (await issueDemoLink(deps, new Headers(), NOW)));
    expect(answers).toEqual(["object", "object", "object", "string"]);
    expect(await issueDemoLink(deps, new Headers(), NOW)).toBe("limited");
    // The bucket is a hashed address in the limiter's own key form, never the address itself.
    expect([...attempts.keys()]).toEqual([connectorLinkBucket(deps, "203.0.113.7")]);
    expect([...attempts.keys()][0]).not.toContain("203.0.113.7:");
  });

  it("answers unavailable when the store or the limiter fails", async () => {
    const { deps } = fakeDeps();
    expect(await issueDemoLink({ ...deps, tryAttempt: async () => Promise.reject(new Error("down")) }, new Headers(), NOW)).toBe("unavailable");
    expect(await issueDemoLink({ ...deps, links: { ...deps.links, issue: async () => Promise.reject(new Error("down")) } }, new Headers(), NOW)).toBe("unavailable");
  });
});

describe("resolveLink", () => {
  it("finds a live link by its token and records the use; a wrong token is unknown", async () => {
    const { deps, touched } = fakeDeps();
    const made = await issueDemoLink(deps, new Headers(), NOW);
    if (typeof made === "string") throw new Error(made);
    const state = await resolveLink(deps, made.token, NOW);
    expect(state.ok).toBe(true);
    expect(touched).toHaveLength(1);
    expect(await resolveLink(deps, newToken(), NOW)).toEqual({ ok: false, why: "unknown" });
    expect(await resolveLink(deps, "not a token", NOW)).toEqual({ ok: false, why: "unknown" });
  });

  it("an ended link is ended and its use is not recorded", async () => {
    const { deps, touched } = fakeDeps();
    const made = await issueDemoLink(deps, new Headers(), NOW);
    if (typeof made === "string") throw new Error(made);
    const later = new Date(NOW.getTime() + 7 * 86_400_000);
    expect(await resolveLink(deps, made.token, later)).toEqual({ ok: false, why: "ended", kind: "demo" });
    expect(touched).toHaveLength(0);
  });
});

describe("connector settings", () => {
  it("is on only with its own flag and checks on", () => {
    expect(connectorOn({ SPECTOR_CONNECTOR: "true", SPECTOR_CHECKS_ENABLED: "true" })).toBe(true);
    expect(connectorOn({ SPECTOR_CONNECTOR: "true" })).toBe(false);
    expect(connectorOn({ SPECTOR_CHECKS_ENABLED: "true" })).toBe(false);
    expect(connectorOn({ SPECTOR_CONNECTOR: "yes", SPECTOR_CHECKS_ENABLED: "true" })).toBe(false);
  });

  it("a server action's origin is the site's address, else the host the browser asked for", () => {
    expect(originOf(new Headers({ host: "internal:3000" }), { SPECTOR_SITE_URL: "https://spector.example/" })).toBe("https://spector.example");
    expect(originOf(new Headers({ host: "app.spector.example" }), {})).toBe("https://app.spector.example");
    expect(originOf(new Headers({ host: "internal", "x-forwarded-host": "app.spector.example", "x-forwarded-proto": "https" }), {})).toBe("https://app.spector.example");
    expect(originOf(new Headers({ host: "127.0.0.1:3310" }), {})).toBe("http://127.0.0.1:3310");
  });

  it("has conservative defaults and bounded values", () => {
    expect(connectorSettings({})).toEqual({ demoDailyRuns: 5, memberDailyRuns: 50, demoTotalDailyRuns: 20, waitSeconds: 40 });
    expect(connectorSettings({ SPECTOR_CONNECTOR_DEMO_DAILY_RUNS: "2", SPECTOR_CONNECTOR_WAIT_SECONDS: "10" })).toEqual({ demoDailyRuns: 2, memberDailyRuns: 50, demoTotalDailyRuns: 20, waitSeconds: 10 });
    // The wait stays well inside the route's 60 seconds.
    expect(connectorSettings({ SPECTOR_CONNECTOR_WAIT_SECONDS: "50" }).waitSeconds).toBe(40);
    // An odd value falls back, as every other count in env.ts does: it never breaks the server.
    expect(connectorSettings({ SPECTOR_CONNECTOR_WAIT_SECONDS: "300" }).waitSeconds).toBe(40);
  });

  it("names the site by SPECTOR_SITE_URL, else by the request's Host header", () => {
    const request = new Request("http://localhost:3000/api/connector/link", { headers: { host: "127.0.0.1:3000" } });
    expect(requestOrigin(request, {})).toBe("http://127.0.0.1:3000");
    expect(requestOrigin(request, { SPECTOR_SITE_URL: "https://spector.example/" })).toBe("https://spector.example");
    expect(requestOrigin(new Request("https://spector.example/x"), {})).toBe("https://spector.example");
  });

  it("counts a link's runs in its own scope", () => {
    expect(linkRunScope("abc")).toBe("connector:abc");
  });
});
