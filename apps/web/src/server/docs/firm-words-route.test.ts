import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  memberOf,
  openLocalDb,
  SEED,
  seedLocalFirm,
  type LocalDb,
  type MemberRow,
} from "@spector/db";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * The firm's dictionary for spelling: GET /api/docs/firm-words, and the actions that add and remove a
 * word. Against a local Postgres with the real migrations and the seeded firm (Marrow & Lisle): Dana is
 * its owner, Sam an attorney, Priya a paralegal. Any member adds; only owners and admins remove; another
 * firm's words never show.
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

const { GET } = await import("@/app/api/docs/firm-words/route");
const { addFirmWord, removeFirmWord } = await import("@/app/(paper)/(app)/docs/actions");

const { dana, sam, priya } = SEED.people;
const OTHER = {
  firm: "0b5e0000-0000-4000-8000-0000000004f1",
  owner: "0b5e0000-0000-4000-8000-0000000004a1",
};

let dir: string;
let people: Record<"dana" | "sam" | "priya", MemberRow>;

const server = async <T>(sql: string, params: unknown[] = []) =>
  (await db.asServer((q) => q.query<T>(sql, params))).rows;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-firm-words-"));
  db = await openLocalDb(
    join(dir, "db"),
    resolve(process.cwd(), "..", "..", "supabase", "migrations"),
  );
  await seedLocalFirm(db);
  await server(
    `insert into auth.users (id, email, raw_user_meta_data) values
       ($1, 'olive@example.com', jsonb_build_object('display_name', 'Olive Other'))`,
    [OTHER.owner],
  );
  await server(
    "insert into public.workspaces (id, kind, name, created_by) values ($1, 'org', 'Other & Co', $2)",
    [OTHER.firm, OTHER.owner],
  );
  await server("insert into public.firm_words (workspace_id, word) values ($1, 'Lindqvist')", [
    OTHER.firm,
  ]);
  people = {
    dana: (await memberOf(db, dana, SEED.firmId))!,
    sam: (await memberOf(db, sam, SEED.firmId))!,
    priya: (await memberOf(db, priya, SEED.firmId))!,
  };
}, 180_000);

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

afterEach(async () => {
  member = null;
  await server("delete from public.firm_words where workspace_id = $1", [SEED.firmId]);
});

const as = (who: keyof typeof people) => {
  member = people[who];
};
const get = (headers: Record<string, string> = {}) =>
  GET(new Request("http://localhost/api/docs/firm-words", { headers }));
const read = async () => {
  const res = await get();
  expect(res.status).toBe(200);
  expect(res.headers.get("cache-control")).toBe("private, no-store");
  return (await res.json()) as { words: string[]; removable: boolean };
};

describe("the firm's dictionary", () => {
  it("lists the firm's words alphabetically, whatever their case, and says who may remove them", async () => {
    as("sam");
    expect(await read()).toEqual({ words: [], removable: false });
    expect(await addFirmWord("okafor")).toEqual({ word: "okafor" });
    expect(await addFirmWord("Brightwater")).toEqual({ word: "Brightwater" });
    expect(await addFirmWord(" OKAFOR ")).toEqual({ word: "okafor" });
    expect(await read()).toEqual({ words: ["Brightwater", "okafor"], removable: false });
    as("dana");
    expect(await read()).toEqual({ words: ["Brightwater", "okafor"], removable: true });
  });

  it("is removed from by owners and admins only", async () => {
    as("priya");
    await addFirmWord("Brightwater");
    expect(await removeFirmWord("Brightwater")).toEqual({ error: "forbidden" });
    as("dana");
    expect(await removeFirmWord("BRIGHTWATER")).toEqual({ removed: true });
    expect(await removeFirmWord("Brightwater")).toEqual({ removed: false });
    expect((await read()).words).toEqual([]);
  });

  it("takes one word of up to 64 characters", async () => {
    as("sam");
    for (const bad of ["", "   ", "two words", "x".repeat(65)])
      expect(await addFirmWord(bad)).toEqual({ error: "invalid" });
    expect(await removeFirmWord("two words")).toEqual({ error: "invalid" });
    expect((await read()).words).toEqual([]);
  });

  it("answers in private, refuses another site, and is nothing to a visitor", async () => {
    as("dana");
    expect((await get({ "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await get({ "sec-fetch-site": "same-origin" })).status).toBe(200);
    member = null;
    const visitor = await get();
    expect(visitor.status).toBe(404);
    expect(await visitor.json()).toEqual({ error: "not_found" });
  });
});
