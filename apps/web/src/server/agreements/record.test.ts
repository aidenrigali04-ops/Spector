import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { memberOf, openLocalDb, SEED, SEED_AGREEMENTS, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Signed agreements land in Clients (Agreements, slice 7): a client's or a matter's record lists the signed ones and
 * counts the rest, and the timeline has an "Agreement signed" item, both as the reader sees them, behind the walls.
 * Against a local Postgres with the real migrations and the demo firm: Bellhaven's engagement letter is signed;
 * its lease renewal (Dana and Priya's team only) has one out for signature and a draft.
 */

let db: LocalDb;
let member: MemberRow | null = null;
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/member")>();
  return {
    ...actual,
    currentMember: async () => member,
    requireMember: async () => {
      if (!member) throw new Error("redirect:/sign-in");
      return member;
    },
  };
});

const { recordAgreements } = await import("./record");
const { getTimeline } = await import("@/server/crm/timeline");

const { dana, sam } = SEED.people;
const { bellhaven } = SEED.clients;
const { contractDispute, leaseRenewal } = SEED.matters;
let dir: string;
let people: Record<"dana" | "sam", MemberRow>;
const as = (who: keyof typeof people) => {
  member = people[who];
};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-agreements-record-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  people = { dana: (await memberOf(db, dana, SEED.firmId))!, sam: (await memberOf(db, sam, SEED.firmId))! };
}, 180_000);

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

afterEach(() => {
  member = null;
});

describe("a record's agreements", () => {
  it("lists the signed ones, with who signed and the value, and counts the rest", async () => {
    as("dana");
    const client = await recordAgreements("client", bellhaven);
    expect(client).toMatchObject({ client: { id: bellhaven, name: "Bellhaven Marine Supply Inc." }, signedCount: 1, out: 2, drafts: 1 });
    expect(client.signed).toEqual([
      expect.objectContaining({
        id: SEED_AGREEMENTS.engagementCompleted,
        title: "Engagement letter · Bellhaven contract dispute",
        signers: "Marcus Hale and Dana Okafor",
        value: "$5,000",
      }),
    ]);
    expect(await recordAgreements("matter", contractDispute)).toMatchObject({ client: { id: bellhaven }, signedCount: 1, out: 1, drafts: 0 });
    expect(await recordAgreements("matter", leaseRenewal)).toMatchObject({ signed: [], signedCount: 0, out: 1, drafts: 1 });
  });

  it("stays behind the walls, and is empty for anything that isn't a record", async () => {
    as("sam");
    expect(await recordAgreements("client", bellhaven)).toMatchObject({ signedCount: 1, out: 1, drafts: 0 });
    expect(await recordAgreements("matter", leaseRenewal)).toMatchObject({ client: null, signed: [], signedCount: 0, out: 0, drafts: 0 });
    expect(await recordAgreements("client", "not-an-id")).toEqual({ client: null, signed: [], signedCount: 0, out: 0, drafts: 0 });
  });
});

describe("the timeline", () => {
  it("has the signed agreement on its client, its matter and the person who signed, and filters to it", async () => {
    as("sam");
    const page = await getTimeline({ object: "client", id: bellhaven }, { kind: "agreement" });
    expect(page.items).toEqual([
      expect.objectContaining({
        kind: "agreement",
        id: SEED_AGREEMENTS.engagementCompleted,
        title: "Engagement letter · Bellhaven contract dispute",
        by: "Dana Okafor",
        signers: ["Marcus Hale", "Dana Okafor"],
        valueCents: 500000,
        currency: "USD",
        matterId: contractDispute,
        personName: "Marcus Hale",
      }),
    ]);
    const matter = await getTimeline({ object: "matter", id: contractDispute });
    expect(matter.items.some((i) => i.kind === "agreement")).toBe(true);
    const marcus = page.items[0]!.personId!;
    expect((await getTimeline({ object: "person", id: marcus }, { kind: "agreement" })).items).toHaveLength(1);
  });
});
