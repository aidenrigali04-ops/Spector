import { describe, expect, it, vi } from "vitest";
import { scopeBody, scopeFromRefs, scopeHref, UNFILED, type AgreementScope, type ChatScope } from "./chat-scope";
import { startChat } from "./use-chat";

const BELLHAVEN = { id: "5eed0000-0000-4000-8000-0000000c11e1", name: "Bellhaven Marine Supply Inc." };
const LEASE = { id: "5eed0000-0000-4000-8000-00000000a772", name: "Bellhaven lease renewal" };

describe("a chat's scope (D1)", () => {
  it("a client record's Chat seeds its client; a matter's, its matter with its client; nothing, unfiled", () => {
    expect(scopeFromRefs([{ kind: "client", id: BELLHAVEN.id, label: BELLHAVEN.name }])).toEqual({ kind: "client", client: BELLHAVEN });
    expect(scopeFromRefs([{ kind: "matter", id: LEASE.id, label: LEASE.name, clientId: BELLHAVEN.id }])).toEqual({
      kind: "matter",
      matter: LEASE,
      clientId: BELLHAVEN.id,
    });
    expect(scopeFromRefs([{ kind: "person", id: "p1", label: "Marcus Hale" }])).toEqual(UNFILED);
  });

  it("goes in Home's address by id, so a reload or Back keeps it", () => {
    expect(scopeHref({ kind: "client", client: BELLHAVEN })).toBe(`/dashboard?client=${BELLHAVEN.id}`);
    expect(scopeHref({ kind: "matter", matter: LEASE, clientId: BELLHAVEN.id })).toBe(`/dashboard?matter=${LEASE.id}`);
    expect(scopeHref(UNFILED)).toBe("/dashboard");
  });

  it("is sent to POST /api/chats as one strict scope; a matter whose client isn't known goes as the old request", async () => {
    const cases: [ChatScope | AgreementScope, unknown][] = [
      [UNFILED, { scope: { kind: "unfiled" } }],
      [{ kind: "client", client: BELLHAVEN }, { scope: { kind: "client", clientId: BELLHAVEN.id } }],
      [{ kind: "matter", matter: LEASE, clientId: BELLHAVEN.id }, { scope: { kind: "matter", matterId: LEASE.id, clientId: BELLHAVEN.id } }],
      [{ kind: "matter", matter: LEASE, clientId: null }, { matterId: LEASE.id }],
      // Beside an agreement, only the agreement: the server files the chat where it is.
      [{ kind: "agreement", agreementId: "a1" }, { scope: { kind: "agreement", agreementId: "a1" } }],
    ];
    for (const [scope, body] of cases) {
      expect(scopeBody(scope)).toEqual(body);
      const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ id: "c1" }), { status: 200 }));
      expect(await startChat(scope, fetchImpl)).toEqual({ ok: true, id: "c1" });
      expect(JSON.parse((fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)).toEqual(body);
    }
  });
});
