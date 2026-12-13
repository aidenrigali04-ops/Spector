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
import type { MentionResults } from "./mentions";

/**
 * Smart chips' reads (server/docs/mentions.ts) and their routes: the @ menu's search, and what a chip to a
 * document or a colleague opens in the preview. Against a local Postgres with the real migrations, the seeded
 * firm (Marrow & Lisle) and row-level security: Priya is walled off from Ridgeway, and Sam isn't on the
 * Bellhaven lease renewal's team. What a wall hides reads exactly as what isn't there, or was deleted.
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

const { GET: SEARCH } = await import("@/app/api/docs/mentions/route");
const { GET: CHIP } = await import("@/app/api/docs/mentions/[kind]/[id]/route");

const { dana, sam, priya } = SEED.people;
const { bellhaven, ridgeway } = SEED.clients;
const { contractDispute, leaseRenewal, ridgewayAcquisition } = SEED.matters;
const PRIVATE = "private, no-store";
const MISSING = "0badc0de-0000-4000-8000-000000000000";

const doc = (n: number) => `d0c00000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const DOC = {
  memo: doc(1),
  notice: doc(2),
  secret: doc(3),
  lease: doc(4),
  trashed: doc(5),
  arbol: doc(6),
  theirs: doc(7),
};
const OTHER = {
  firm: "0b5e0000-0000-4000-8000-0000000000f1",
  owner: "0b5e0000-0000-4000-8000-0000000000a1",
  client: "0b5e0000-0000-4000-8000-0000000000c1",
  matter: "0b5e0000-0000-4000-8000-0000000000d1",
};
const GONE_CLIENT = "0b5e0000-0000-4000-8000-0000000c11d1";
const GONE_MATTER = "0b5e0000-0000-4000-8000-00000000a7d1";

let dir: string;
let people: Record<"dana" | "sam" | "priya" | "olive", MemberRow>;
let numbers: Record<string, string>;

const server = async <T>(sql: string, params: unknown[] = []) =>
  (await db.asServer((q) => q.query<T>(sql, params))).rows;
const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
const paragraph = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });
const heading = (text: string) => ({
  type: "heading",
  attrs: { level: 1 },
  content: [{ type: "text", text }],
});

async function insertDoc(d: {
  id: string;
  client: string;
  matter?: string | null;
  title: string;
  owner: string;
  updatedHoursAgo: number;
  content?: unknown;
  removed?: boolean;
  firm?: string;
}) {
  const content = d.content ?? { type: "doc", content: [paragraph(`${d.title} text.`)] };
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
  dir = mkdtempSync(join(tmpdir(), "spector-docs-mentions-"));
  db = await openLocalDb(
    join(dir, "db"),
    resolve(process.cwd(), "..", "..", "supabase", "migrations"),
  );
  await seedLocalFirm(db);
  await server("delete from public.documents where workspace_id = $1", [SEED.firmId]);
  // Another firm, with a client, a matter and a document of its own.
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
  await server(
    "insert into public.matters (id, workspace_id, client_id, name, access, created_by) values ($1, $2, $3, 'Bellwether outside claim', 'open', $4)",
    [OTHER.matter, OTHER.firm, OTHER.client, OTHER.owner],
  );

  // A deleted client, and a deleted matter of Bellhaven's.
  await server(
    "insert into public.clients (id, workspace_id, name, kind, created_by, deleted_at, deleted_by) values ($1, $2, 'Bellmore Gone Ltd', 'organization', $3, now(), $3)",
    [GONE_CLIENT, SEED.firmId, dana],
  );
  await server(
    "insert into public.matters (id, workspace_id, client_id, name, access, created_by) values ($1, $2, $3, 'Bellhaven withdrawn claim', 'open', $4)",
    [GONE_MATTER, SEED.firmId, bellhaven, dana],
  );
  await server("update public.matters set deleted_at = now(), deleted_by = $2 where id = $1", [
    GONE_MATTER,
    dana,
  ]);

  await insertDoc({
    id: DOC.memo,
    client: bellhaven,
    matter: contractDispute,
    title: "Research memo: notice and cure",
    owner: sam,
    updatedHoursAgo: 5,
    content: {
      type: "doc",
      content: [
        heading("Research memo"),
        paragraph("The notice period is thirty days."),
        paragraph("Cure is possible within ten."),
      ],
    },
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
    id: DOC.lease,
    client: bellhaven,
    matter: leaseRenewal,
    title: "Lease notes",
    owner: priya,
    updatedHoursAgo: 2,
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
    id: DOC.arbol,
    client: bellhaven,
    title: "Árbol notes",
    owner: priya,
    updatedHoursAgo: 10,
  });
  await insertDoc({
    id: DOC.theirs,
    firm: OTHER.firm,
    client: OTHER.client,
    title: "Notice of theirs",
    owner: OTHER.owner,
    updatedHoursAgo: 0.1,
  });

  // The seed makes its clients and matters at one moment: these tests need an order (set past the trigger that
  // stamps every change with now()).
  await db.asServer(async (q) => {
    await q.query("set local session_replication_role = replica");
    for (const [table, id, hours] of [
      ["clients", ridgeway, 1],
      ["clients", bellhaven, 2],
      ["matters", ridgewayAcquisition, 1],
      ["matters", leaseRenewal, 2],
      ["matters", contractDispute, 3],
    ] as const)
      await q.query(`update public.${table} set updated_at = $2 where id = $1`, [id, ago(hours)]);
  });

  const got = await server<{ id: string; number: string }>(
    "select id, number from public.matters where workspace_id = $1",
    [SEED.firmId],
  );
  numbers = Object.fromEntries(got.map((m) => [m.id, m.number]));
  people = {
    dana: (await memberOf(db, dana, SEED.firmId))!,
    sam: (await memberOf(db, sam, SEED.firmId))!,
    priya: (await memberOf(db, priya, SEED.firmId))!,
    olive: (await memberOf(db, OTHER.owner, OTHER.firm))!,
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
const search = (q: string | null, headers: Record<string, string> = {}) =>
  SEARCH(
    new Request(
      `http://localhost/api/docs/mentions${q === null ? "" : `?q=${encodeURIComponent(q)}`}`,
      { headers },
    ),
  );
const found = async (q: string) => {
  const res = await search(q);
  expect(res.status).toBe(200);
  return ((await res.json()) as { results: MentionResults }).results;
};
const labels = (options: { label: string }[]) => options.map((o) => o.label);
const chip = (kind: string, id: string, headers: Record<string, string> = {}) =>
  CHIP(new Request(`http://localhost/api/docs/mentions/${kind}/${id}`, { headers }), {
    params: Promise.resolve({ kind, id }),
  } as never);

describe("the @ menu's search", () => {
  it("with nothing typed, offers the firm's members (you first, then by name) and the five most recent of each kind", async () => {
    as("dana");
    const results = await found("");
    expect(labels(results.person)).toEqual(["Dana Okafor", "Priya Natarajan", "Sam Reyes"]);
    expect(results.person[1]).toEqual({ id: priya, label: "Priya Natarajan", detail: "Paralegal" });
    expect(labels(results.client)).toEqual([
      "Ridgeway Holdings LLC",
      "Bellhaven Marine Supply Inc.",
    ]);
    expect(labels(results.matter)).toEqual([
      "Ridgeway acquisition review",
      "Bellhaven lease renewal",
      "Bellhaven contract dispute",
    ]);
    expect(results.matter[2]).toEqual({
      id: contractDispute,
      label: "Bellhaven contract dispute",
      detail: `${numbers[contractDispute]} · Bellhaven Marine Supply Inc.`,
    });
    // Last changed first; never one from the trash, never another firm's.
    expect(labels(results.document)).toEqual([
      "Ridgeway diligence notes",
      "Lease notes",
      "Notice of default",
      "Research memo: notice and cure",
      "Árbol notes",
    ]);
    expect(results.document[3]).toEqual({
      id: DOC.memo,
      label: "Research memo: notice and cure",
      detail: `${numbers[contractDispute]} · Bellhaven contract dispute`,
    });
  });

  it("finds what's typed anywhere in a record's name, case and accent blind, names that start with it first", async () => {
    as("dana");
    const results = await found("  NOTICE ");
    expect(labels(results.document)).toEqual([
      "Notice of default",
      "Research memo: notice and cure",
    ]);
    expect(labels((await found("arbol")).document)).toEqual(["Árbol notes"]);
    expect(labels((await found(numbers[ridgewayAcquisition]!)).matter)).toEqual([
      "Ridgeway acquisition review",
    ]);
    // A matter is found by its client's name too.
    expect(labels((await found("holdings")).matter)).toEqual(["Ridgeway acquisition review"]);
    expect(labels((await found("bell")).client)).toEqual(["Bellhaven Marine Supply Inc."]);
  });

  it("finds a colleague whose name, or one of its words, starts with what's typed, as notes' @ does", async () => {
    as("sam");
    expect(labels((await found("pri")).person)).toEqual(["Priya Natarajan"]);
    expect(labels((await found("natar")).person)).toEqual(["Priya Natarajan"]);
    expect(labels((await found("sam re")).person)).toEqual(["Sam Reyes"]);
    expect(labels((await found("riya")).person)).toEqual([]);
    expect(labels((await found("Olive")).person)).toEqual([]);
  });

  it("offers at most five of each kind", async () => {
    as("dana");
    const extra = Array.from({ length: 7 }, (_, i) => doc(100 + i));
    for (const [i, id] of extra.entries())
      await insertDoc({
        id,
        client: bellhaven,
        title: `Limit exhibit ${i + 1}`,
        owner: dana,
        updatedHoursAgo: 20 + i,
      });
    await server(
      `insert into public.clients (workspace_id, name, kind, created_by)
       select $1, 'Limit client ' || g, 'organization', $2 from generate_series(1, 7) g`,
      [SEED.firmId, dana],
    );
    try {
      const results = await found("limit");
      expect(labels(results.document)).toEqual([1, 2, 3, 4, 5].map((n) => `Limit exhibit ${n}`));
      expect(results.client).toHaveLength(5);
    } finally {
      await server("delete from public.documents where id = any($1::uuid[])", [extra]);
      await server("delete from public.clients where name like 'Limit client %'");
    }
  });

  it("never offers a deleted client or matter, a document in the trash, or another firm's records", async () => {
    as("dana");
    const results = await found("bel");
    expect(labels(results.client)).toEqual(["Bellhaven Marine Supply Inc."]);
    expect(labels(results.matter)).toEqual([
      "Bellhaven lease renewal",
      "Bellhaven contract dispute",
    ]);
    expect(labels((await found("withdrawn")).matter)).toEqual([]);
    expect(labels((await found("trashed")).document)).toEqual([]);
    expect(labels((await found("theirs")).document)).toEqual([]);
  });

  it("never offers Priya the walled matter, its client or its documents, by any words", async () => {
    as("priya");
    for (const q of [
      "ridgeway",
      "acquisition",
      numbers[ridgewayAcquisition]!,
      "diligence",
      "holdings",
    ]) {
      const results = await found(q);
      expect([...results.client, ...results.matter, ...results.document]).toEqual([]);
    }
    const all = await found("");
    expect(labels(all.matter)).toEqual(["Bellhaven lease renewal", "Bellhaven contract dispute"]);
    expect(labels(all.document)).not.toContain("Ridgeway diligence notes");
    // Sam isn't on the lease renewal's team: it and its document aren't his to find.
    as("sam");
    const sams = await found("lease");
    expect([...sams.matter, ...sams.document]).toEqual([]);
  });

  it("answers in private, refuses another site and a query past 80 characters, and is nothing to a visitor", async () => {
    as("dana");
    const ok = await search("bell");
    expect(ok.headers.get("cache-control")).toBe(PRIVATE);
    expect((await search(null)).status).toBe(200);
    expect((await search("x".repeat(80))).status).toBe(200);

    const tooLong = await search("x".repeat(81));
    expect(tooLong.status).toBe(400);
    expect(await tooLong.json()).toEqual({ error: "bad_request" });

    const crossSite = await search("bell", { "sec-fetch-site": "cross-site" });
    expect(crossSite.status).toBe(403);
    expect(crossSite.headers.get("cache-control")).toBe(PRIVATE);
    expect((await search("bell", { "sec-fetch-site": "same-origin" })).status).toBe(200);

    member = null;
    const visitor = await search("bell");
    expect(visitor.status).toBe(404);
    expect(await visitor.json()).toEqual({ error: "not_found" });
  });
});

describe("what a chip opens", () => {
  it("a document chip: its title, where it's filed, its owner, when it changed and its first lines", async () => {
    as("dana");
    const res = await chip("document", DOC.memo);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe(PRIVATE);
    expect(await res.json()).toMatchObject({
      id: DOC.memo,
      title: "Research memo: notice and cure",
      filing: {
        client: { id: bellhaven, name: "Bellhaven Marine Supply Inc." },
        matter: {
          id: contractDispute,
          number: numbers[contractDispute],
          title: "Bellhaven contract dispute",
        },
      },
      owner: "Sam Reyes",
      lines: [
        { heading: true, text: "Research memo" },
        { heading: false, text: "The notice period is thirty days." },
        { heading: false, text: "Cure is possible within ten." },
      ],
    });
  });

  it("a colleague's chip: their name, role and email", async () => {
    as("dana");
    const res = await chip("person", sam);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      id: sam,
      name: "Sam Reyes",
      email: "sam@example.com",
      title: null,
      role: "Attorney",
    });
  });

  it("answers a deleted, trashed, walled, another firm's or made-up record exactly as one that isn't there", async () => {
    as("priya");
    const missing = await chip("document", MISSING);
    expect(missing.status).toBe(404);
    const body = await missing.json();
    for (const [kind, id] of [
      ["document", DOC.secret],
      ["document", DOC.trashed],
      ["document", DOC.theirs],
      ["document", "not-a-document"],
      ["person", OTHER.owner],
      ["person", MISSING],
      ["matter", ridgewayAcquisition],
    ] as const) {
      const res = await chip(kind, id);
      expect(res.status, `${kind} ${id}`).toBe(404);
      expect(await res.json()).toEqual(body);
    }
    // The walled document is there for its matter's team.
    as("sam");
    expect((await chip("document", DOC.secret)).status).toBe(200);
    as("olive");
    expect((await chip("person", dana)).status).toBe(404);
  });

  it("refuses another site, and asks a visitor to sign in as the record previews do", async () => {
    as("dana");
    expect((await chip("document", DOC.memo, { "sec-fetch-site": "cross-site" })).status).toBe(403);
    member = null;
    const visitor = await chip("document", DOC.memo);
    expect(visitor.status).toBe(401);
    expect(await visitor.json()).toEqual({ error: "sign_in" });
  });
});
