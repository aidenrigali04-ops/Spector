import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type { ConnectorLink } from "@spector/db";
import { ASSISTANTS, AUTOMATIC_INSTRUCTION, TRY_PROMPT } from "./assistants";
import { tokenHash, type LinkDeps } from "./links";
import { daysLeft, ensureSetupLink, setupLink } from "./setup";

vi.mock("server-only", () => ({}));

const NOW = new Date("2026-12-27T12:00:00Z");
const DAY = 86_400_000;
const ORIGIN = "https://spector.example";

function fakeDeps() {
  const rows = new Map<string, ConnectorLink>();
  const deps: LinkDeps = {
    links: {
      issue: async (l) => {
        const made: ConnectorLink = { id: `id-${rows.size}`, kind: l.kind, ownerId: l.ownerId, firmId: null, issuedAt: NOW, expiresAt: l.expiresAt, revokedAt: null, lastUsedAt: null };
        rows.set(l.tokenHash, made);
        return made;
      },
      byTokenHash: async (h) => rows.get(h) ?? null,
      touch: async () => undefined,
      logCall: async () => undefined,
      revoke: async () => undefined,
    },
    tryAttempt: async () => true,
    address: () => "203.0.113.7",
    hash: (v) => v,
  };
  return { deps, rows };
}

describe("the setup page's link", () => {
  it("makes a link once and shows the same one again", async () => {
    const { deps, rows } = fakeDeps();
    const first = await ensureSetupLink(deps, undefined, new Headers(), ORIGIN, NOW);
    if (typeof first === "string" || !first.made) throw new Error("expected a new link");
    expect(first.link).toEqual({ state: "live", url: `${ORIGIN}/mcp/${first.made.token}`, daysLeft: 7, connected: false });
    const again = await ensureSetupLink(deps, first.made.token, new Headers(), ORIGIN, NOW);
    if (typeof again === "string") throw new Error(again);
    expect(again.made).toBeUndefined();
    expect(again.link).toEqual(first.link);
    expect(rows.size).toBe(1);
  });

  it("turns to connected once the link has been used", async () => {
    const { deps, rows } = fakeDeps();
    const first = await ensureSetupLink(deps, undefined, new Headers(), ORIGIN, NOW);
    if (typeof first === "string" || !first.made) throw new Error("expected a new link");
    rows.get(tokenHash(first.made.token))!.lastUsedAt = NOW;
    expect(await setupLink(deps, first.made.token, ORIGIN, NOW)).toMatchObject({ state: "live", connected: true });
  });

  it("an ended link is ended, and the browser is not given another", async () => {
    const { deps, rows } = fakeDeps();
    const first = await ensureSetupLink(deps, undefined, new Headers(), ORIGIN, NOW);
    if (typeof first === "string" || !first.made) throw new Error("expected a new link");
    const later = new Date(NOW.getTime() + 7 * DAY);
    expect(await setupLink(deps, first.made.token, ORIGIN, later)).toEqual({ state: "ended" });
    expect(await ensureSetupLink(deps, first.made.token, new Headers(), ORIGIN, later)).toEqual({ link: { state: "ended" } });
    expect(rows.size).toBe(1);
  });

  it("no cookie, or a cookie that names nothing, is no link", async () => {
    const { deps } = fakeDeps();
    expect(await setupLink(deps, undefined, ORIGIN, NOW)).toEqual({ state: "none" });
    expect(await setupLink(deps, "nonsense", ORIGIN, NOW)).toEqual({ state: "none" });
  });

  it("passes on limited and unavailable", async () => {
    const { deps } = fakeDeps();
    expect(await ensureSetupLink({ ...deps, tryAttempt: async () => false }, undefined, new Headers(), ORIGIN, NOW)).toBe("limited");
    expect(await ensureSetupLink({ ...deps, links: { ...deps.links, byTokenHash: async () => Promise.reject(new Error("down")) } }, "x".repeat(43), new Headers(), ORIGIN, NOW)).toBe("unavailable");
  });

  it("counts days left: 7 when made, 1 in the last day, 0 at the end", () => {
    const expires = new Date(NOW.getTime() + 7 * DAY);
    expect(daysLeft(expires, NOW)).toBe(7);
    expect(daysLeft(expires, new Date(expires.getTime() - 1000))).toBe(1);
    expect(daysLeft(expires, expires)).toBe(0);
  });
});

describe("the setup words", () => {
  /** An assistant's own menu label, quoted as it appears there, may say anything; Spector's words may not. */
  const ownWords = (s: string) => s.replace(/“[^”]*”/g, "");
  const FORBIDDEN = /\b(MCP|tokens?|endpoints?|servers?)\b/i;

  it("every assistant has two to five short steps, checked on a date", () => {
    expect(ASSISTANTS.map((a) => a.id).sort()).toEqual(["chatgpt", "claude", "cursor"]);
    for (const a of ASSISTANTS) {
      expect(a.steps.length).toBeGreaterThanOrEqual(2);
      expect(a.steps.length).toBeLessThanOrEqual(5);
      for (const step of a.steps) expect(step.length).toBeLessThanOrEqual(90);
      expect(a.ifNothingHappens.length).toBeGreaterThanOrEqual(2);
      expect(a.verifiedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it("Spector's own words never say MCP, token, endpoint or server", () => {
    for (const a of ASSISTANTS) {
      for (const s of [a.name, a.needs ?? "", a.oneClickLabel ?? "", ...a.steps, ...a.ifNothingHappens]) expect(ownWords(s)).not.toMatch(FORBIDDEN);
    }
    expect(TRY_PROMPT).not.toMatch(FORBIDDEN);
    expect(AUTOMATIC_INSTRUCTION).not.toMatch(FORBIDDEN);
    // The page's own text: every string a reader sees.
    const page = readFileSync(new URL("../../components/site/connect/connect-setup.tsx", import.meta.url), "utf8");
    const seen = [...page.matchAll(/>([^<>{}]+)</g), ...page.matchAll(/"([^"\n]{12,})"/g)].map((m) => m[1]!).filter((s) => !s.includes("/") && !s.includes("className"));
    expect(seen.length).toBeGreaterThan(10);
    for (const s of seen) expect(ownWords(s)).not.toMatch(FORBIDDEN);
  });

  it("the Cursor button carries the link in Cursor's install-link form", () => {
    const cursor = ASSISTANTS.find((a) => a.id === "cursor")!;
    const href = cursor.oneClick!("https://spector.example/mcp/abc");
    const url = new URL(href);
    expect(href.startsWith("cursor://anysphere.cursor-deeplink/mcp/install?")).toBe(true);
    expect(url.searchParams.get("name")).toBe("Spector");
    expect(JSON.parse(Buffer.from(url.searchParams.get("config")!, "base64").toString("utf8"))).toEqual({ url: "https://spector.example/mcp/abc" });
  });

  it("the try-it words start with the ask and hold two citations", () => {
    expect(TRY_PROMPT.startsWith("Check this with Spector:")).toBe(true);
    expect(TRY_PROMPT).toContain("347 U.S. 483");
    expect(TRY_PROMPT).toContain("925 F.3d 1339");
  });
});
