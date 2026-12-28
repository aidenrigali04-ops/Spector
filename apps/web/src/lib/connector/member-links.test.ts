import { describe, expect, it, vi } from "vitest";
import type { ConnectorLink } from "@spector/db";
import type { LinkState } from "./links";
import { issueMemberLink, MEMBER_LINK_MAX, memberLinks, revokeMemberLink, withMembership, type MemberLinkDeps } from "./member-links";

const NOW = new Date("2026-12-28T12:00:00Z");
const ME = { userId: "u1", firmId: "f1" };

function fakeDeps() {
  const rows: (ConnectorLink & { tokenHash: string })[] = [];
  const deps: MemberLinkDeps = {
    links: {
      issue: async (l) => {
        const made = { id: `id-${rows.length}`, kind: l.kind, ownerId: l.ownerId, firmId: l.firmId ?? null, issuedAt: l.issuedAt ?? NOW, expiresAt: l.expiresAt, revokedAt: null, lastUsedAt: null, tokenHash: l.tokenHash };
        rows.push(made);
        return made;
      },
      listOwned: async (ownerId, firmId) => rows.filter((r) => r.ownerId === ownerId && r.firmId === firmId && !r.revokedAt),
      revokeOwned: async (id, ownerId, now) => {
        const row = rows.find((r) => r.id === id && r.ownerId === ownerId);
        if (row) row.revokedAt = now ?? NOW;
        return Boolean(row);
      },
    },
  };
  return { deps, rows };
}

describe("a member's connector links", () => {
  it("makes a link for the member in their firm, with no last day, keeping only the secret's hash", async () => {
    const { deps, rows } = fakeDeps();
    const made = await issueMemberLink(deps, ME, NOW);
    if (made === "full") throw new Error("expected a link");
    expect(made.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(made.link).toMatchObject({ kind: "member", ownerId: "u1", firmId: "f1", expiresAt: null });
    expect(rows[0]!.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(rows)).not.toContain(made.token);
  });

  it(`stops at ${MEMBER_LINK_MAX} links, and turning one off makes room`, async () => {
    const { deps } = fakeDeps();
    for (let i = 0; i < MEMBER_LINK_MAX; i += 1) expect(await issueMemberLink(deps, ME, NOW)).not.toBe("full");
    expect(await issueMemberLink(deps, ME, NOW)).toBe("full");
    // Another member, or the same person at another firm, has their own count.
    expect(await issueMemberLink(deps, { userId: "u2", firmId: "f1" }, NOW)).not.toBe("full");
    expect(await issueMemberLink(deps, { userId: "u1", firmId: "f2" }, NOW)).not.toBe("full");
    const [first] = await memberLinks(deps, ME);
    expect(await revokeMemberLink(deps, ME, first!.id, NOW)).toBe(true);
    expect(await issueMemberLink(deps, ME, NOW)).not.toBe("full");
  });

  it("turns off only the member's own link", async () => {
    const { deps } = fakeDeps();
    const mine = await issueMemberLink(deps, ME, NOW);
    if (mine === "full") throw new Error("expected a link");
    expect(await revokeMemberLink(deps, { userId: "u2", firmId: "f1" }, mine.link.id, NOW)).toBe(false);
    expect(await memberLinks(deps, ME)).toHaveLength(1);
  });
});

describe("withMembership", () => {
  const member: ConnectorLink = { id: "l1", kind: "member", ownerId: "u1", firmId: "f1", issuedAt: NOW, expiresAt: null, revokedAt: null, lastUsedAt: null };
  const live: LinkState = { ok: true, link: member };

  it("a member's link works while they are a member of its firm, and has ended once they are not", async () => {
    const isMember = vi.fn(async () => true);
    expect(await withMembership(live, isMember)).toBe(live);
    expect(isMember).toHaveBeenCalledWith("u1", "f1");
    expect(await withMembership(live, async () => false)).toEqual({ ok: false, why: "ended", kind: "member" });
  });

  it("turns the link off for good once its owner is not a member, so rejoining the firm never revives it", async () => {
    const end = vi.fn(async () => undefined);
    await withMembership(live, async () => true, end);
    expect(end).not.toHaveBeenCalled();
    await withMembership(live, async () => false, end);
    expect(end).toHaveBeenCalledWith("l1");
    // A link that can't be turned off right now has still ended for this call.
    expect(await withMembership(live, async () => false, async () => Promise.reject(new Error("db down")))).toEqual({ ok: false, why: "ended", kind: "member" });
  });

  it("a member's link with no firm on it has ended", async () => {
    expect(await withMembership({ ok: true, link: { ...member, firmId: null } }, async () => true)).toEqual({ ok: false, why: "ended", kind: "member" });
  });

  it("a demo link and an ended link are passed through without a lookup", async () => {
    const isMember = vi.fn(async () => false);
    const demo: LinkState = { ok: true, link: { ...member, kind: "demo", ownerId: null, firmId: null } };
    const ended: LinkState = { ok: false, why: "ended", kind: "demo" };
    expect(await withMembership(demo, isMember)).toBe(demo);
    expect(await withMembership(ended, isMember)).toBe(ended);
    expect(isMember).not.toHaveBeenCalled();
  });
});
