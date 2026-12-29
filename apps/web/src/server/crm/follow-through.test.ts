import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLocalDb, seedLocalFirm, SEED, type SpectorDb } from "@spector/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Slice 8's reads and actions against a local Postgres on disk with the seeded firm (Marrow & Lisle LLP).
 * Dana owns it, Sam is an attorney, Priya is a paralegal walled off Ridgeway.
 */

let db: SpectorDb | null = null;
const { dana, sam, priya } = SEED.people;
let me: string = dana;
const ROLES: Record<string, string> = { [dana]: "owner", [sam]: "attorney", [priya]: "paralegal" };

vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/server/viewer", () => ({
  getViewer: async () => ({ id: me, role: ROLES[me], firm: { id: SEED.firmId, name: "Marrow & Lisle LLP", timezone: "America/New_York" } }),
}));

const { matterFollowThrough, parseWaitingQuery, waitingList } = await import("./follow-through");
const actions = await import("@/app/(paper)/(app)/clients/follow-through-actions");

const MIGRATIONS = fileURLToPath(new URL("../../../../../supabase/migrations/", import.meta.url));
const { bellhaven, ridgeway } = SEED.clients;
const { contractDispute, ridgewayAcquisition } = SEED.matters;
let dir: string;

const today = () => new Date().toISOString().slice(0, 10);
const as = async <T>(who: string, fn: () => Promise<T>) => {
  me = who;
  try {
    return await fn();
  } finally {
    me = dana;
  }
};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-follow-through-"));
  db = await openLocalDb(join(dir, "db"), MIGRATIONS);
  await seedLocalFirm(db);
}, 300_000);

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("the status pane", () => {
  it("reads Unknown for last contact until a connected call or a delivered update, never for a failed one", async () => {
    const before = await matterFollowThrough(contractDispute);
    expect(before?.status.lastContact).toBeNull();

    const failed = await actions.createUpdate({ clientId: bellhaven, matterId: contractDispute, channel: "email", body: "We sent the request Tuesday.", status: "sent" });
    expect(failed.ok).toBe(true);
    expect(await actions.moveUpdate(failed.ok ? failed.id! : "", "failed", { reason: "Bounced" })).toEqual({ ok: true });
    expect((await matterFollowThrough(contractDispute))?.status.lastContact).toBeNull();

    expect(await actions.moveUpdate(failed.ok ? failed.id! : "", "sent")).toEqual({ ok: true });
    expect(await actions.moveUpdate(failed.ok ? failed.id! : "", "delivered")).toEqual({ ok: true });
    const after = await matterFollowThrough(contractDispute);
    expect(after?.status.lastContact).toMatchObject({ kind: "update", ref: failed.ok ? failed.id : "" });
    expect(after?.updates[0]?.status).toBe("delivered");
  });

  it("is null for a matter the reader can't see", async () => {
    expect(await as(priya, () => matterFollowThrough(ridgewayAcquisition))).toBeNull();
    expect(await as(sam, () => matterFollowThrough(ridgewayAcquisition))).not.toBeNull();
  });
});

describe("waiting items", () => {
  it("are listed, received, accepted only by an attorney, and partly satisfied by their parts", async () => {
    const made = await as(priya, () =>
      actions.createWaitingItem({
        matterId: contractDispute,
        expectedResult: "Shipping records and the invoice",
        counterparty: "Harbor Freight Lines",
        proofRequired: "Bills of lading for March",
        ownerId: priya,
        backupId: sam,
        reviewOn: today(),
        parts: ["Bills of lading", "Invoice"],
      }),
    );
    expect(made.ok).toBe(true);
    const id = made.ok ? made.id! : "";

    const mine = await as(sam, () => waitingList({ tab: "mine" }));
    expect(mine.items.map((i) => i.id)).toContain(id);
    const item = mine.items.find((i) => i.id === id)!;
    expect(item.parts.map((p) => p.label)).toEqual(["Bills of lading", "Invoice"]);

    const invoice = item.parts[1]!;
    expect(await as(priya, () => actions.receivePart(invoice.id, "Invoice for March"))).toEqual({ ok: true });
    expect(await as(priya, () => actions.receivePart(invoice.id, "Again"))).toMatchObject({ ok: false });
    expect(await as(priya, () => actions.reviewPart(invoice.id, "accepted", ""))).toEqual({ ok: false, message: "Only an attorney can accept or send back a part." });
    const attention = await waitingList({ tab: "attention", review: true });
    expect(attention.items.map((i) => i.id)).toContain(id);

    expect(await as(sam, () => actions.reviewPart(invoice.id, "accepted", ""))).toEqual({ ok: true });
    const pane = await matterFollowThrough(contractDispute);
    expect(pane?.waiting.find((i) => i.id === id)?.state).toBe("partly");
    expect(pane?.status.waitingPartly).toBeGreaterThanOrEqual(1);

    expect(await as(sam, () => actions.reviewPart(item.parts[0]!.id, "returned", ""))).toEqual({ ok: false, message: "Say why it's sent back." });
    expect(await actions.cancelWaitingItem(id)).toEqual({ ok: true });
    expect((await waitingList({ tab: "closed" })).items.map((i) => i.id)).toContain(id);
  });

  it("a backup who is the owner is refused in words", async () => {
    const r = await actions.createWaitingItem({ matterId: contractDispute, expectedResult: "x", counterparty: "y", ownerId: dana, backupId: dana, reviewOn: today() });
    expect(r).toEqual({ ok: false, message: "The backup is someone other than the owner." });
  });

  it("Priya sees none of Ridgeway's", async () => {
    const r = await as(sam, () =>
      actions.createWaitingItem({ matterId: ridgewayAcquisition, expectedResult: "Disclosure schedules", counterparty: "Target's counsel", ownerId: sam, reviewOn: today() }),
    );
    expect(r.ok).toBe(true);
    const priyas = await as(priya, () => waitingList({ tab: "open" }));
    expect(priyas.items.some((i) => i.matter.id === ridgewayAcquisition)).toBe(false);
    const narrowed = await as(priya, () => waitingList({ tab: "open", matter: ridgewayAcquisition }));
    expect(narrowed).toEqual({ items: [], promises: [], matter: null });
    expect(await as(priya, () => actions.cancelWaitingItem(r.ok ? r.id! : ""))).toMatchObject({ ok: false });
  });
});

describe("promises", () => {
  it("come due on the Promises tab and are kept by a delivered update", async () => {
    const p = await actions.createPromise({ clientId: bellhaven, matterId: contractDispute, words: "An update by Friday", dueOn: today(), ownerId: dana, source: "Call on Monday" });
    expect(p.ok).toBe(true);
    const list = await waitingList({ tab: "promises" });
    expect(list.promises.map((x) => x.words)).toContain("An update by Friday");
    const draft = await actions.createUpdate({ clientId: bellhaven, matterId: contractDispute, channel: "letter", body: "Status letter.", status: "draft" });
    expect(await actions.resolvePromise(p.ok ? p.id! : "", "kept", draft.ok ? draft.id! : null)).toEqual({
      ok: false,
      message: "A promise is kept by a delivered update to the same client.",
    });
    expect(await actions.resolvePromise(p.ok ? p.id! : "", "kept")).toEqual({ ok: true });
    expect((await waitingList({ tab: "promises" })).promises.map((x) => x.words)).not.toContain("An update by Friday");
  });

  it("Priya can't promise anything on Ridgeway", async () => {
    const r = await as(priya, () => actions.createPromise({ clientId: ridgeway, matterId: ridgewayAcquisition, words: "x", dueOn: today(), ownerId: priya }));
    expect(r.ok).toBe(false);
  });
});

describe("client updates", () => {
  it("a held update is approved only by an attorney, and a sent one can't go back", async () => {
    const u = await as(priya, () => actions.createUpdate({ clientId: bellhaven, matterId: contractDispute, channel: "email", body: "Routine logistics.", status: "held" }));
    const id = u.ok ? u.id! : "";
    expect((await matterFollowThrough(contractDispute))?.status.reviewUpdates).toBeGreaterThanOrEqual(1);
    expect(await as(priya, () => actions.moveUpdate(id, "sent"))).toEqual({ ok: false, message: "Only an attorney can approve a held update." });
    // Not by way of draft either, where anyone may change it.
    expect(await as(priya, () => actions.moveUpdate(id, "draft"))).toEqual({ ok: true });
    expect((await matterFollowThrough(contractDispute))?.updates.find((x) => x.id === id)).toMatchObject({ status: "draft", wasHeld: true });
    expect(await as(priya, () => actions.moveUpdate(id, "sent"))).toEqual({ ok: false, message: "This update was held for review, so an attorney has to approve it." });
    expect(await as(sam, () => actions.moveUpdate(id, "sent"))).toEqual({ ok: true });
    expect(await actions.moveUpdate(id, "draft")).toEqual({ ok: false, message: "An update can't go from sent to draft." });
    expect(await actions.moveUpdate(id, "failed")).toEqual({ ok: false, message: "Say why it failed." });
  });
});

describe("a matter's updates", () => {
  it("are its newest 20, and however old it is, one that's held or didn't go through", async () => {
    await db!.asServer(async (q) => {
      const old = (status: string, day: string) =>
        q.query("insert into public.client_updates (workspace_id, client_id, matter_id, channel, body, status, created_by, created_at) values ($1, $2, $3, 'email', $4, $5, $6, $7) returning id", [SEED.firmId, bellhaven, contractDispute, `Old and ${status}`, status, dana, day]);
      await old("held", "2025-02-03");
      await old("draft", "2025-02-02");
      await q.query("insert into public.client_updates (workspace_id, client_id, matter_id, channel, body, status, created_by) select $1, $2, $3, 'email', 'Newer', 'sent', $4 from generate_series(1, 20)", [SEED.firmId, bellhaven, contractDispute, dana]);
    });
    const { updates } = (await matterFollowThrough(contractDispute))!;
    expect(updates.filter((u) => u.body === "Newer")).toHaveLength(20);
    expect(updates.map((u) => u.body)).not.toContain("Old and draft");
    // Last, where its date puts it.
    expect(updates.at(-1)).toMatchObject({ body: "Old and held", status: "held" });
  });
});

describe("the address", () => {
  it("falls back for a hand-edited tab or matter", () => {
    expect(parseWaitingQuery({ tab: "secret", matter: "not-a-uuid" })).toEqual({ tab: "attention", matter: null, review: false });
    expect(parseWaitingQuery({ tab: "promises", matter: contractDispute, review: "1" })).toEqual({ tab: "promises", matter: contractDispute, review: true });
  });
});
