import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLocalDb, seedLocalFirm, SEED, type SpectorDb } from "@spector/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The number Create matter fills in, and the other names on a client's and a contact's own page, against a local
 * Postgres on disk with the seeded firm, which numbers its matters across its clients. The people and names are synthetic.
 */

let db: SpectorDb | null = null;
const { dana, sam } = SEED.people;
const { bellhaven, ridgeway } = SEED.clients;
const ROLES: Record<string, string> = { [dana]: "owner", [sam]: "attorney" };
let signedIn: string = dana;
/** The seed's matters are numbered by the year in UTC. */
let timezone = "UTC";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ refresh: () => {}, revalidatePath: () => {} }));
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/server/viewer", () => ({
  administers: (role: string) => role === "owner" || role === "admin",
  getViewer: async () => ({ id: signedIn, role: ROLES[signedIn], firm: { id: SEED.firmId, name: SEED.firmName, timezone } }),
}));

const { createMatter } = await import("../clients/connect-actions");
const { addAlias, nextNumberFor, removeAlias } = await import("./actions");
const { getClientRecord } = await import("@/server/crm/client-record");
const { getPersonRecord } = await import("@/server/crm/person-record");

const MIGRATIONS = fileURLToPath(new URL("../../../../../../../supabase/migrations/", import.meta.url));
let dir: string;
let marcus: string;
const q = <T,>(sql: string, params: unknown[] = []) => db!.asServer((x) => x.query<T>(sql, params)).then((r) => r.rows);
const numberOf = async (id: string) => (await q<{ number: string }>("select number from public.matters where id = $1", [id]))[0]!.number;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-numbers-and-names-"));
  db = await openLocalDb(join(dir, "db"), MIGRATIONS);
  await seedLocalFirm(db);
  marcus = (await q<{ id: string }>("insert into public.people (workspace_id, client_id, first_name, last_name, created_by) values ($1, $2, 'Marcus', 'Hale', $3) returning id", [SEED.firmId, bellhaven, dana]))[0]!.id;
}, 120_000);

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

beforeEach(() => {
  signedIn = dana;
  timezone = "UTC";
});
afterEach(() => void vi.useRealTimers());

describe("the number for a client's next matter", () => {
  // The next number goes by today's year, and the seed's matters are 2026's whatever year this runs in.
  beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-06-15T12:00:00Z") }));

  it("is one nobody has taken, where the firm numbers across its clients", async () => {
    const taken = (await q<{ number: string }>("select number from public.matters where workspace_id = $1", [SEED.firmId])).map((m) => m.number);
    expect(taken).toHaveLength(3);
    const year = (await numberOf(SEED.matters.contractDispute)).slice(0, 4);
    for (const client of [bellhaven, ridgeway]) expect(await nextNumberFor(client)).toEqual({ number: `${year}-0004`, follows: "firm" });
    const made = await createMatter({ clientId: bellhaven, name: "Fourth", number: `${year}-0004`, practiceArea: null, leadId: dana });
    expect(made).toMatchObject({ ok: true });
    expect((await nextNumberFor(ridgeway))?.number).toBe(`${year}-0005`);
  });

  it("isn't a deleted matter's: that one keeps it until it's removed for good", async () => {
    const [year] = (await numberOf(SEED.matters.contractDispute)).split("-");
    const made = await createMatter({ clientId: ridgeway, name: "Fifth", number: `${year}-0005`, practiceArea: null, leadId: dana });
    if (!made.ok) throw new Error(made.message);
    await db!.asMember(dana, (x) => x.query("update public.matters set deleted_at = now() where id = $1", [made.id]));
    expect((await nextNumberFor(ridgeway))?.number).toBe(`${year}-0006`);
  });

  it("goes by what the person may see, so it hints at nothing of a matter that's kept from them", async () => {
    const [year] = (await numberOf(SEED.matters.contractDispute)).split("-");
    // "Fourth" is Dana's alone. Sam is offered its number, and told only that it's taken.
    signedIn = sam;
    expect((await nextNumberFor(bellhaven))?.number).toBe(`${year}-0004`);
    const refused = await createMatter({ clientId: bellhaven, name: "Sam's", number: `${year}-0004`, practiceArea: null, leadId: sam });
    expect(refused).toEqual({ ok: false, field: "number", message: `Matter ${year}-0004 already exists. Use another number.` });
    signedIn = dana;
    expect((await nextNumberFor(bellhaven))?.number).toBe(`${year}-0006`);
  });

  it("is this year's where the firm is, not where it's next year already", async () => {
    const [year] = (await numberOf(SEED.matters.contractDispute)).split("-");
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${Number(year) + 1}-01-01T02:00:00Z`) });
    expect((await nextNumberFor(ridgeway))?.number).toBe(`${Number(year) + 1}-0001`);
    timezone = "America/New_York";
    expect((await nextNumberFor(ridgeway))?.number).toBe(`${year}-0006`);
  });

  it("is nothing for something that isn't a client", async () => {
    expect(await nextNumberFor("bellhaven")).toBeNull();
  });
});

describe("other names on a record's own page", () => {
  it("are a client's, the first given first, and go when they're removed", async () => {
    const names = async () => (await getClientRecord(bellhaven))!.otherNames;
    expect(await names()).toEqual([]);
    for (const alias of ["Harborlight Trading", "Bell & Haven"]) expect(await addAlias({ kind: "client", target: bellhaven, alias })).toEqual({ ok: true });
    expect((await names()).map((n) => n.alias)).toEqual(["Harborlight Trading", "Bell & Haven"]);
    expect(await addAlias({ kind: "client", target: bellhaven, alias: "HARBORLIGHT TRADING" })).toMatchObject({ ok: false, reason: "taken" });
    expect(await removeAlias((await names())[0]!.id)).toEqual({ ok: true });
    expect((await names()).map((n) => n.alias)).toEqual(["Bell & Haven"]);
  });

  it("are a contact's, and nobody else's", async () => {
    expect(await addAlias({ kind: "person", target: marcus, alias: "Marcus Delacroix" })).toEqual({ ok: true });
    expect((await getPersonRecord(marcus))!.otherNames.map((n) => n.alias)).toEqual(["Marcus Delacroix"]);
    expect((await getClientRecord(bellhaven))!.otherNames.map((n) => n.alias)).not.toContain("Marcus Delacroix");
  });
});
