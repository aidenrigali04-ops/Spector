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
import type { OpenDoc } from "@/app/api/docs/recents/route";

/**
 * File > Open's list (POST /api/docs/recents): the documents the person can open, the ones they
 * opened last first, as the Docs home lists them. Against a local Postgres with the real migrations,
 * the seeded firm (Marrow & Lisle) and row-level security: Priya is walled off from Ridgeway. Nothing
 * from the trash or another firm, and a walled document is as absent as one that isn't there.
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

const { POST } = await import("@/app/api/docs/recents/route");

const { dana, sam, priya } = SEED.people;
const { bellhaven, ridgeway } = SEED.clients;
const { contractDispute, ridgewayAcquisition } = SEED.matters;
const PRIVATE = "private, no-store";

const doc = (n: number) => `d0c00000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const DOC = {
  memo: doc(1),
  notice: doc(2),
  secret: doc(3),
  trashed: doc(4),
  theirs: doc(5),
};
const OTHER = {
  firm: "0b5e0000-0000-4000-8000-0000000000f1",
  owner: "0b5e0000-0000-4000-8000-0000000000a1",
  client: "0b5e0000-0000-4000-8000-0000000000c1",
};

let dir: string;
let people: Record<"dana" | "priya", MemberRow>;
let names: { bellhaven: string; contractDispute: { number: string; name: string } };

const server = async <T>(sql: string, params: unknown[] = []) =>
  (await db.asServer((q) => q.query<T>(sql, params))).rows;
const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();

async function insertDoc(d: {
  id: string;
  client: string;
  matter?: string | null;
  title: string;
  owner: string;
  updatedHoursAgo: number;
  removed?: boolean;
  firm?: string;
}) {
  const content = {
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "text", text: `${d.title} text.` }] }],
  };
  await server(
    `insert into public.documents (id, workspace_id, client_id, matter_id, title, owner_id, created_by, updated_by,
       created_at, updated_at, body_text, content, deleted_at, deleted_by)
     values ($1, $2, $3, $4, $5, $6, $6, $6, $7, $7, $5, $8::jsonb, case when $9 then now() end, case when $9 then $6::uuid end)`,
    [
      d.id,
      d.firm ?? SEED.firmId,
      d.client,
      d.matter ?? null,
      d.title,
      d.owner,
      ago(d.updatedHoursAgo),
      JSON.stringify(content),
      d.removed === true,
    ],
  );
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-docs-recents-"));
  db = await openLocalDb(
    join(dir, "db"),
    resolve(process.cwd(), "..", "..", "supabase", "migrations"),
  );
  await seedLocalFirm(db);
  await server("delete from public.documents where workspace_id = $1", [SEED.firmId]);
  // Another firm, with a client and a document of its own.
  await server(
    `insert into auth.users (id, email, raw_user_meta_data) values
       ($1, 'olive@example.com', jsonb_build_object('display_name', 'Olive Other'))`,
    [OTHER.owner],
  );
  await server(
    "insert into public.workspaces (id, kind, name, created_by) values ($1, 'org', 'Other & Co', $2)",
    [OTHER.firm, OTHER.owner],
  );
  await server(
    "insert into public.clients (id, workspace_id, name, kind, created_by) values ($1, $2, 'Bellwether Outside Ltd', 'organization', $3)",
    [OTHER.client, OTHER.firm, OTHER.owner],
  );

  await insertDoc({
    id: DOC.memo,
    client: bellhaven,
    matter: contractDispute,
    title: "Research memo: notice and cure",
    owner: sam,
    updatedHoursAgo: 5,
  });
  await insertDoc({
    id: DOC.notice,
    client: bellhaven,
    title: "Notice of default",
    owner: dana,
    updatedHoursAgo: 3,
  });
  await insertDoc({
    id: DOC.secret,
    client: ridgeway,
    matter: ridgewayAcquisition,
    title: "Ridgeway diligence notes",
    owner: dana,
    updatedHoursAgo: 1,
  });
  await insertDoc({
    id: DOC.trashed,
    client: bellhaven,
    title: "Notice draft (trashed)",
    owner: dana,
    updatedHoursAgo: 0.5,
    removed: true,
  });
  await insertDoc({
    id: DOC.theirs,
    firm: OTHER.firm,
    client: OTHER.client,
    title: "Notice of theirs",
    owner: OTHER.owner,
    updatedHoursAgo: 0.1,
  });
  // Dana opened the memo a moment ago: it's first for her, though it changed longest ago.
  await server(
    `insert into public.document_user_state (document_id, workspace_id, user_id, last_opened_at)
     values ($1, $2, $3, $4)`,
    [DOC.memo, SEED.firmId, dana, ago(0.05)],
  );

  const [client] = await server<{ name: string }>("select name from public.clients where id = $1", [
    bellhaven,
  ]);
  const [matter] = await server<{ number: string; name: string }>(
    "select number, name from public.matters where id = $1",
    [contractDispute],
  );
  names = { bellhaven: client!.name, contractDispute: matter! };
  people = {
    dana: (await memberOf(db, dana, SEED.firmId))!,
    priya: (await memberOf(db, priya, SEED.firmId))!,
  };
}, 180_000);

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

afterEach(() => {
  member = null;
  vi.restoreAllMocks();
});

const as = (who: keyof typeof people) => {
  member = people[who];
};
const post = (body: unknown, headers: Record<string, string> = {}) =>
  POST(
    new Request("http://localhost/api/docs/recents", {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
const listed = async (q: string) => {
  const res = await post({ q });
  expect(res.status).toBe(200);
  return ((await res.json()) as { docs: OpenDoc[] }).docs;
};

describe("File > Open's list", () => {
  it("lists what the person can open, the one they opened last first, then by when it changed", async () => {
    as("dana");
    const docs = await listed("");
    expect(docs.map((d) => d.id)).toEqual([DOC.memo, DOC.secret, DOC.notice]);
    const memo = docs[0]!;
    expect(memo).toEqual({
      id: DOC.memo,
      title: "Research memo: notice and cure",
      filing: `${names.contractDispute.number} · ${names.contractDispute.name}`,
      when: expect.any(String),
    });
    expect(docs.find((d) => d.id === DOC.notice)?.filing).toBe(names.bellhaven);
  });

  it("finds what's typed in a title, and never lists the trash or another firm's", async () => {
    as("dana");
    expect((await listed("notice")).map((d) => d.id)).toEqual([DOC.memo, DOC.notice]);
    expect(await listed("trashed")).toEqual([]);
    expect(await listed("theirs")).toEqual([]);
  });

  it("never lists Priya the walled matter's documents, by any words", async () => {
    as("priya");
    const ids = (await listed("")).map((d) => d.id);
    expect(ids).not.toContain(DOC.secret);
    expect(ids).toEqual(expect.arrayContaining([DOC.memo, DOC.notice]));
    expect(await listed("Ridgeway")).toEqual([]);
    expect(await listed("diligence")).toEqual([]);
  });

  it("answers in private, refuses another site and bad input, and is nothing to a visitor", async () => {
    as("dana");
    const ok = await post({ q: "" });
    expect(ok.headers.get("cache-control")).toBe(PRIVATE);

    const crossSite = await post({ q: "" }, { "sec-fetch-site": "cross-site" });
    expect(crossSite.status).toBe(403);
    expect(crossSite.headers.get("cache-control")).toBe(PRIVATE);
    expect((await post({ q: "" }, { "sec-fetch-site": "same-origin" })).status).toBe(200);

    for (const bad of ["not json", {}, { q: 7 }, { q: "x".repeat(201) }]) {
      const res = await post(bad);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "bad_request" });
    }
    expect((await post({ q: "x".repeat(200) })).status).toBe(200);

    member = null;
    const visitor = await post({ q: "" });
    expect(visitor.status).toBe(404);
    expect(await visitor.json()).toEqual({ error: "not_found" });
  });

  it("lists at most twenty", async () => {
    for (let n = 0; n < 22; n++)
      await insertDoc({
        id: doc(100 + n),
        client: bellhaven,
        title: `Bulk note ${n}`,
        owner: dana,
        updatedHoursAgo: 20 + n,
      });
    as("dana");
    expect(await listed("")).toHaveLength(20);
  });
});
