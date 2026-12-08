import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLocalDb, seedLocalFirm, SEED, type SpectorDb } from "@spector/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Notifications as the rail reads and marks them: against a local Postgres on disk with the seeded firm
 * (Marrow & Lisle LLP). Sam mentions and assigns; Dana and Priya read. Priya is walled off Ridgeway.
 */

let db: SpectorDb | null = null;
const { dana, sam, priya } = SEED.people;
let me: string = dana;

vi.mock("next/cache", () => ({ refresh: () => {} }));
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/server/viewer", () => ({
  administers: (role: string) => role === "owner" || role === "admin",
  getViewer: async () => ({ id: me, role: me === dana ? "owner" : "attorney", firm: { id: SEED.firmId, name: "Marrow & Lisle LLP", timezone: "America/New_York" } }),
}));

const { inbox, notificationPreferences, unreadCount } = await import("./notifications");
const actions = await import("@/app/(paper)/(app)/notification-actions");
const preferences = await import("@/app/(paper)/(app)/settings/notifications/actions");
const { GET } = await import("@/app/api/notifications/route");

const MIGRATIONS = fileURLToPath(new URL("../../../../supabase/migrations/", import.meta.url));
const { bellhaven, ridgeway } = SEED.clients;
const { contractDispute, ridgewayAcquisition } = SEED.matters;
let dir: string;

/** A note someone logs, as they would from the record. */
const note = (by: string, on: { client?: string; matter?: string }, body: string, mentions: string[]) =>
  db!.asMember(by, (q) =>
    q.query("insert into public.activities (workspace_id, kind, client_id, matter_id, body, mentions) values ($1, 'note', $2, $3, $4, $5::uuid[])", [
      SEED.firmId,
      on.client ?? null,
      on.matter ?? null,
      body,
      mentions,
    ]),
  );
const as = async <T,>(who: string, fn: () => Promise<T>) => {
  me = who;
  try {
    return await fn();
  } finally {
    me = dana;
  }
};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-notifications-"));
  db = await openLocalDb(join(dir, "db"), MIGRATIONS);
  await seedLocalFirm(db);
}, 60_000);

beforeEach(async () => {
  await db!.asServer((q) => q.query("delete from public.notifications"));
});

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("notifications", () => {
  it("a mention says who, where and what, and opening it reads it", async () => {
    await note(sam, { client: bellhaven, matter: contractDispute }, "@Dana Okafor can you review the draft before Friday?\nThe redline is attached.", [dana]);

    expect(await unreadCount()).toBe(1);
    const [notice, ...rest] = await inbox({ unread: true });
    expect(rest).toEqual([]);
    expect(notice).toMatchObject({
      kind: "mention",
      count: 1,
      actorName: "Sam Reyes",
      object: "matter",
      recordName: "Bellhaven contract dispute",
      href: `/matters/${contractDispute}`,
      activity: { kind: "note", excerpt: "@Dana Okafor can you review the draft before Friday?" },
      read: false,
    });

    await expect(actions.markRead(notice!.ids)).resolves.toEqual({ ok: true });
    expect(await unreadCount()).toBe(0);
    expect(await inbox({ unread: true })).toEqual([]);
    expect(await inbox({ unread: false })).toEqual([expect.objectContaining({ kind: "mention", read: true })]);

    await expect(actions.markUnread(notice!.ids)).resolves.toEqual({ ok: true });
    expect(await unreadCount()).toBe(1);
    // Sam's own note tells Sam nothing.
    expect(await as(sam, () => inbox({ unread: false }))).toEqual([]);
  });

  it("a bulk assignment reads as one notice, and reading it reads them all", async () => {
    await db!.asMember(dana, (q) =>
      q.query("select public.bulk_update('client', $1::uuid[], 'responsible_id', to_jsonb($2::text))", [[bellhaven, ridgeway], sam]),
    );
    const got = await as(sam, async () => ({ unread: await unreadCount(), notices: await inbox({ unread: false }) }));
    expect(got.unread).toBe(1);
    expect(got.notices).toEqual([
      expect.objectContaining({ kind: "assigned", count: 2, object: "client", recordName: null, actorName: "Dana Okafor", href: "/clients?view=mine" }),
    ]);
    expect(got.notices[0]!.ids).toHaveLength(2);
    await as(sam, () => actions.markRead(got.notices[0]!.ids));
    expect(await as(sam, unreadCount)).toBe(0);
  });

  it("a walled matter's notices stay out of the inbox of someone off its team", async () => {
    await note(sam, { matter: ridgewayAcquisition }, "@Priya Natarajan the data room opens Monday.", [priya]);
    const got = await as(priya, async () => {
      const response = await GET(new Request("http://localhost/api/notifications?tab=all"));
      return { unread: await unreadCount(), notices: await inbox({ unread: false }), body: await response.json(), cache: response.headers.get("cache-control") };
    });
    expect(got.unread).toBe(0);
    expect(got.notices).toEqual([]);
    expect(got.body).toMatchObject({ notices: [], unread: 0 });
    expect(got.cache).toBe("private, no-store");
  });

  it("Mark all as read reads what was shown, not what arrived since", async () => {
    await note(sam, { client: bellhaven }, "@Dana Okafor the client called back.", [dana]);
    const response = await GET(new Request("http://localhost/api/notifications?tab=unread"));
    const shown = (await response.json()) as { notices: { at: string }[]; unread: number };
    expect(shown.unread).toBe(1);
    await note(sam, { client: bellhaven }, "@Dana Okafor and they signed.", [dana]);

    await expect(actions.markAllRead({ through: shown.notices[0]!.at })).resolves.toEqual({ ok: true });
    expect((await inbox({ unread: true })).map((n) => n.activity?.excerpt)).toEqual(["@Dana Okafor and they signed."]);
  });

  it("refuses ids that aren't ids, and a time that isn't one", async () => {
    await expect(actions.markRead(["nope"])).resolves.toEqual({ ok: false });
    await expect(actions.markAllRead({ through: "yesterday" })).resolves.toEqual({ ok: false });
  });
});

describe("notification preferences", () => {
  const ALL_ON = { mentions: true, assignments: true, follows: true };

  it("are all on until a person turns one off, are theirs alone, and are kept", async () => {
    expect(await notificationPreferences()).toEqual(ALL_ON);
    await expect(preferences.savePreference({ kind: "mentions", on: false })).resolves.toEqual({ ok: true });
    expect(await notificationPreferences()).toEqual({ ...ALL_ON, mentions: false });
    expect(await as(sam, () => notificationPreferences())).toEqual(ALL_ON);

    // Off, a mention tells Dana nothing; on again, it does.
    await note(sam, { client: bellhaven }, "@Dana Okafor quick question.", [dana]);
    expect(await unreadCount()).toBe(0);
    await expect(preferences.savePreference({ kind: "mentions", on: true })).resolves.toEqual({ ok: true });
    await preferences.savePreference({ kind: "follows", on: false });
    await note(sam, { client: bellhaven }, "@Dana Okafor another one.", [dana]);
    expect(await unreadCount()).toBe(1);
    expect(await notificationPreferences()).toEqual({ ...ALL_ON, follows: false });
    await preferences.savePreference({ kind: "follows", on: true });
  });

  it("refuses a kind that isn't one, and a setting that isn't on or off", async () => {
    await expect(preferences.savePreference({ kind: "everything" as never, on: false })).resolves.toEqual({ ok: false });
    await expect(preferences.savePreference({ kind: "mentions", on: "no" as never })).resolves.toEqual({ ok: false });
    expect(await notificationPreferences()).toEqual(ALL_ON);
  });
});
