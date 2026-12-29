import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { exactTime } from "@spector/core";
import {
  parseDocsHomeQuery,
  parseStyles,
  recentGroup,
  type DocsHomeQuery,
} from "@spector/core/docs";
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
 * Docs' reads (server/docs) and the routes that serve them, against a local Postgres with the real migrations, the
 * seeded firm (Marrow & Lisle) and row-level security. Priya is walled off from Ridgeway, and Sam isn't on the
 * Bellhaven lease renewal's team: what a wall hides reads exactly as what isn't there.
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

const queries = await import("./queries");
const records = await import("./record-queries");
const { GET: RECORD_DOCS } = await import("@/app/api/docs/records/[kind]/[id]/route");
const { POST: SEARCH } = await import("@/app/api/docs/search/route");
const { GET: CLIENT_MATTERS } = await import("@/app/api/docs/clients/[id]/matters/route");

const { dana, sam, priya } = SEED.people;
const { bellhaven, ridgeway } = SEED.clients;
const { contractDispute, leaseRenewal, ridgewayAcquisition } = SEED.matters;
const ZONE = "America/New_York";

const doc = (n: number) => `d0c00000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const DOC = {
  exhibit2: doc(1),
  exhibit10: doc(2),
  arbol: doc(3),
  secret: doc(4),
  lease: doc(5),
  trashed: doc(6),
  ancient: doc(7),
  trashedSecret: doc(8),
  theirs: doc(9),
};
const NDA = "d0c57a27-0000-4000-8000-000000000001";
const ZONING = "d0c0e000-0000-4000-8000-000000000001";
const THEIR_TEMPLATE = "d0c0e000-0000-4000-8000-000000000002";
const MISSING = "0badc0de-0000-4000-8000-000000000000";
const OTHER = {
  firm: "0b5e0000-0000-4000-8000-0000000000f1",
  owner: "0b5e0000-0000-4000-8000-0000000000a1",
  client: "0b5e0000-0000-4000-8000-0000000000c1",
};
const EMPTY = {
  firm: "0b5e0000-0000-4000-8000-0000000000f2",
  owner: "0b5e0000-0000-4000-8000-0000000000a2",
};
const CLOSED_MATTER = "0b5e0000-0000-4000-8000-00000000a7c1";
const DELETED_MATTER = "0b5e0000-0000-4000-8000-00000000a7d1";
const DELETED_CLIENT = "0b5e0000-0000-4000-8000-0000000c11d1";
const BULK = "0b5e0000-0000-4000-8000-0000000c11b1";

const BELLHAVEN = "Bellhaven Marine Supply Inc.";

let dir: string;
let people: Record<"dana" | "sam" | "priya" | "olive" | "eve", MemberRow>;
let numbers: Record<string, string>;

const server = async <T>(sql: string, params: unknown[] = []) =>
  (await db.asServer((q) => q.query<T>(sql, params))).rows;
const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
/** When a document last changed, as the database has it. */
const updatedAt = async (id: string) =>
  (
    await server<{ updated_at: Date }>("select updated_at from public.documents where id = $1", [
      id,
    ])
  )[0]!.updated_at;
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
  body?: string;
  content?: unknown;
  removed?: { hoursAgo: number; by: string };
  template?: string;
  firm?: string;
}) {
  const body = d.body ?? "";
  const content = d.content ?? {
    type: "doc",
    content: body ? [paragraph(body)] : [{ type: "paragraph" }],
  };
  await server(
    `insert into public.documents (id, workspace_id, client_id, matter_id, title, owner_id, created_by, updated_by, created_at,
       updated_at, body_text, content, deleted_at, deleted_by, template_id)
     values ($1, $2, $3, $4, $5, $6, $6, $6, $7, $7, $8, $9::jsonb, $10, $11, $12)`,
    [
      d.id,
      d.firm ?? SEED.firmId,
      d.client,
      d.matter ?? null,
      d.title,
      d.owner,
      ago(d.updatedHoursAgo),
      body,
      JSON.stringify(content),
      d.removed ? ago(d.removed.hoursAgo) : null,
      d.removed?.by ?? null,
      d.template ?? null,
    ],
  );
}

const ARBOL_CONTENT = {
  type: "doc",
  content: [heading("Árbol notes"), paragraph("José signed the lease on Tuesday.")],
};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-docs-reads-"));
  db = await openLocalDb(
    join(dir, "db"),
    resolve(process.cwd(), "..", "..", "supabase", "migrations"),
  );
  await seedLocalFirm(db);
  // The local firm's own documents (seed.ts) aside: these tests read only the fixtures below.
  await server("delete from public.documents where workspace_id = $1", [SEED.firmId]);

  // Two more firms: one with a client, a template and a document of its own; one with nothing yet.
  await server(
    `insert into auth.users (id, email, raw_user_meta_data) values
       ($1, 'olive@example.com', jsonb_build_object('display_name', 'Olive Other')),
       ($2, 'eve@example.com', jsonb_build_object('display_name', 'Eve Empty'))`,
    [OTHER.owner, EMPTY.owner],
  );
  await server(
    "insert into public.workspaces (id, kind, name, created_by) values ($1, 'org', 'Other & Co', $2), ($3, 'org', 'Empty LLP', $4)",
    [OTHER.firm, OTHER.owner, EMPTY.firm, EMPTY.owner],
  );
  await server(
    "insert into public.clients (id, workspace_id, name, kind, created_by) values ($1, $2, 'Outside Client', 'organization', $3)",
    [OTHER.client, OTHER.firm, OTHER.owner],
  );

  // Bellhaven's closed matter, its withdrawn (deleted) matter, and a deleted client.
  await server(
    "insert into public.matters (id, workspace_id, client_id, name, access, status, created_by) values ($1, $2, $3, 'Bellhaven old claim', 'open', 'closed', $4)",
    [CLOSED_MATTER, SEED.firmId, bellhaven, dana],
  );
  await server(
    "insert into public.matters (id, workspace_id, client_id, name, access, created_by) values ($1, $2, $3, 'Bellhaven withdrawn', 'open', $4)",
    [DELETED_MATTER, SEED.firmId, bellhaven, dana],
  );
  await server("update public.matters set deleted_at = now(), deleted_by = $2 where id = $1", [
    DELETED_MATTER,
    dana,
  ]);
  await server(
    "insert into public.clients (id, workspace_id, name, kind, created_by) values ($1, $2, 'Gone Ltd', 'organization', $3)",
    [DELETED_CLIENT, SEED.firmId, dana],
  );
  await server("update public.clients set deleted_at = now(), deleted_by = $2 where id = $1", [
    DELETED_CLIENT,
    dana,
  ]);

  // A firm template, and another firm's.
  await server(
    `insert into public.document_templates (id, workspace_id, name, source, content, body_text) values
       ($1, $2, 'Zoning memo', 'firm', $3::jsonb, 'Zoning memo'),
       ($4, $5, 'Their template', 'firm', $3::jsonb, 'Their template')`,
    [
      ZONING,
      SEED.firmId,
      JSON.stringify({ type: "doc", content: [heading("Zoning memo")] }),
      THEIR_TEMPLATE,
      OTHER.firm,
    ],
  );

  await insertDoc({
    id: DOC.exhibit2,
    client: bellhaven,
    matter: contractDispute,
    title: "Exhibit 2",
    owner: dana,
    updatedHoursAgo: 50,
    body: "Exhibit two of the contract.",
    template: NDA,
  });
  await insertDoc({
    id: DOC.exhibit10,
    client: bellhaven,
    matter: contractDispute,
    title: "Exhibit 10",
    owner: sam,
    updatedHoursAgo: 30,
    body: "Exhibit ten, signed 100% by both.",
    template: NDA,
  });
  await insertDoc({
    id: DOC.arbol,
    client: bellhaven,
    title: "Árbol notes",
    owner: priya,
    updatedHoursAgo: 40,
    body: "Árbol notes\nJosé signed the lease on Tuesday.",
    content: ARBOL_CONTENT,
  });
  await insertDoc({
    id: DOC.secret,
    client: ridgeway,
    matter: ridgewayAcquisition,
    title: "Secret memo",
    owner: dana,
    updatedHoursAgo: 10,
    body: "The price is confidential.",
    template: ZONING,
  });
  await insertDoc({
    id: DOC.lease,
    client: bellhaven,
    matter: leaseRenewal,
    title: "Lease terms",
    owner: priya,
    updatedHoursAgo: 20,
    body: "Rent rises 3% each year.",
  });
  await insertDoc({
    id: DOC.trashed,
    client: bellhaven,
    matter: contractDispute,
    title: "Old draft",
    owner: dana,
    updatedHoursAgo: 100,
    removed: { hoursAgo: 72, by: sam },
  });
  await insertDoc({
    id: DOC.ancient,
    client: bellhaven,
    title: "Ancient draft",
    owner: dana,
    updatedHoursAgo: 2000,
    removed: { hoursAgo: 40 * 24, by: dana },
  });
  await insertDoc({
    id: DOC.trashedSecret,
    client: ridgeway,
    matter: ridgewayAcquisition,
    title: "Removed secret",
    owner: dana,
    updatedHoursAgo: 90,
    removed: { hoursAgo: 24, by: dana },
  });
  await insertDoc({
    id: DOC.theirs,
    firm: OTHER.firm,
    client: OTHER.client,
    title: "Their memo",
    owner: OTHER.owner,
    updatedHoursAgo: 1,
    body: "Exhibit of theirs.",
    template: THEIR_TEMPLATE,
  });

  // Each person's own: Dana opened Exhibit 2 an hour ago and the lease terms 15 hours ago, and starred Exhibit 10;
  // Priya opened the Árbol notes two hours ago.
  await server(
    `insert into public.document_user_state (document_id, workspace_id, user_id, last_opened_at, starred) values
       ($1, $4, $5, $6, false), ($2, $4, $5, $7, false), ($3, $4, $5, null, true), ($8, $4, $9, $10, false)`,
    [
      DOC.exhibit2,
      DOC.lease,
      DOC.exhibit10,
      SEED.firmId,
      dana,
      ago(1),
      ago(15),
      DOC.arbol,
      priya,
      ago(2),
    ],
  );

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
    eve: (await memberOf(db, EMPTY.owner, EMPTY.firm))!,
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
const home = (q: Partial<DocsHomeQuery> = {}): DocsHomeQuery => ({
  ...parseDocsHomeQuery(new URLSearchParams()),
  ...q,
});
const ids = (docs: { id: string }[]) => docs.map((d) => d.id);
const params = <T>(p: T) => ({ params: Promise.resolve(p) }) as never;
const PRIVATE = "private, no-store";

describe("a document, as the editor opens it", () => {
  it("has its text, revision, page setup, filing and the reader's own star", async () => {
    as("dana");
    await expect(queries.getDocument(DOC.exhibit10)).resolves.toEqual({
      id: DOC.exhibit10,
      title: "Exhibit 10",
      content: { type: "doc", content: [paragraph("Exhibit ten, signed 100% by both.")] },
      revision: 0,
      saveId: null,
      pageSetup: {
        size: "letter",
        orientation: "portrait",
        margins: { top: 1, right: 1, bottom: 1, left: 1 },
        pageless: false,
      },
      client: { id: bellhaven, name: BELLHAVEN },
      matter: {
        id: contractDispute,
        number: numbers[contractDispute],
        title: "Bellhaven contract dispute",
      },
      starred: true,
      removed: false,
      firmStyles: { styles: null, editable: true },
      role: "editor",
    });
    // The star is Dana's: Sam's own state has none.
    as("sam");
    expect((await queries.getDocument(DOC.exhibit10))?.starred).toBe(false);
  });

  it("has the firm's default styles, which only owners and admins may save", async () => {
    const styles = parseStyles(null);
    styles.heading1 = { font: "Georgia", size: 22, bold: true, italic: false, color: "#1155cc" };
    await server(
      "insert into public.document_style_defaults (workspace_id, styles) values ($1, $2::jsonb)",
      [SEED.firmId, JSON.stringify(styles)],
    );
    try {
      as("dana");
      expect((await queries.getDocument(DOC.exhibit10))?.firmStyles).toEqual({
        styles,
        editable: true,
      });
      as("sam");
      expect((await queries.getDocument(DOC.exhibit10))?.firmStyles).toEqual({
        styles,
        editable: false,
      });
    } finally {
      await server("delete from public.document_style_defaults where workspace_id = $1", [
        SEED.firmId,
      ]);
    }
  });

  it("filed under a client alone has no matter; one in the trash opens as removed", async () => {
    as("dana");
    expect(await queries.getDocument(DOC.arbol)).toMatchObject({
      client: { id: bellhaven, name: BELLHAVEN },
      matter: null,
      removed: false,
    });
    expect(await queries.getDocument(DOC.trashed)).toMatchObject({
      title: "Old draft",
      removed: true,
    });
  });

  it("is null for an address that isn't one, one that never existed, another firm's, one removed over 30 days ago, and one behind a wall", async () => {
    as("dana");
    expect(await queries.getDocument("not-a-document")).toBeNull();
    expect(await queries.getDocument(MISSING)).toBeNull();
    expect(await queries.getDocument(DOC.theirs)).toBeNull();
    expect(await queries.getDocument(DOC.ancient)).toBeNull();
    as("priya");
    expect(await queries.getDocument(DOC.secret)).toBeNull();
    expect(await queries.getDocument(DOC.trashedSecret)).toBeNull();
    as("sam");
    expect(await queries.getDocument(DOC.lease)).toBeNull();
    // The walled document is there for its matter's team.
    expect((await queries.getDocument(DOC.secret))?.title).toBe("Secret memo");
  });
});

describe("the home's recents", () => {
  it("go by when I last opened each, or for one I never have, when it last changed; the trash isn't listed", async () => {
    as("dana");
    const { docs, more } = await queries.listRecentDocuments(home());
    expect(more).toBe(false);
    // Opened 1h, changed 10h (never opened), opened 15h, changed 30h, changed 40h: one list by that moment.
    expect(ids(docs)).toEqual([DOC.exhibit2, DOC.secret, DOC.lease, DOC.exhibit10, DOC.arbol]);
    expect(docs.map((d) => d.modifiedInstead)).toEqual([false, true, false, true, true]);
    expect(docs.every((d) => d.group !== null && d.snippet === null && d.preview === null)).toBe(
      true,
    );
    const at = await updatedAt(DOC.exhibit10);
    expect(docs[3]).toEqual({
      id: DOC.exhibit10,
      title: "Exhibit 10",
      filing: {
        client: { id: bellhaven, name: BELLHAVEN },
        matter: {
          id: contractDispute,
          number: numbers[contractDispute],
          title: "Bellhaven contract dispute",
        },
      },
      owner: { name: "Sam Reyes", me: false },
      starred: true,
      readOnly: false,
      at: at.toISOString(),
      modifiedInstead: true,
      group: recentGroup(at, new Date(), ZONE),
      when: queries.docTime(at, new Date(), ZONE),
      exact: exactTime(at, ZONE),
      snippet: null,
      preview: null,
    });
    // Exhibit 2 goes by when Dana opened it, not when it changed.
    expect(Math.abs(new Date(docs[0]!.at).getTime() - (Date.now() - 3_600_000))).toBeLessThan(
      60_000,
    );
    expect(docs[0]!.owner).toEqual({ name: "Dana Okafor", me: true });
  });

  it("are each person's own, behind the walls", async () => {
    as("priya");
    // Opened 2h; changed 20h, 30h, 50h. No Secret memo.
    expect(ids((await queries.listRecentDocuments(home())).docs)).toEqual([
      DOC.arbol,
      DOC.lease,
      DOC.exhibit10,
      DOC.exhibit2,
    ]);
    as("sam");
    // No lease terms: Sam isn't on that matter's team.
    expect(ids((await queries.listRecentDocuments(home())).docs)).toEqual([
      DOC.secret,
      DOC.exhibit10,
      DOC.arbol,
      DOC.exhibit2,
    ]);
    as("olive");
    expect(ids((await queries.listRecentDocuments(home())).docs)).toEqual([DOC.theirs]);
  });

  it("sort by when they last changed, or by title as people read titles (case, accents and numbers by value)", async () => {
    as("dana");
    const modified = (await queries.listRecentDocuments(home({ sort: "modified" }))).docs;
    expect(ids(modified)).toEqual([DOC.secret, DOC.lease, DOC.exhibit10, DOC.arbol, DOC.exhibit2]);
    expect(modified.every((d) => !d.modifiedInstead && d.group !== null)).toBe(true);
    const titles = (await queries.listRecentDocuments(home({ sort: "title" }))).docs;
    expect(titles.map((d) => d.title)).toEqual([
      "Árbol notes",
      "Exhibit 2",
      "Exhibit 10",
      "Lease terms",
      "Secret memo",
    ]);
    expect(titles.every((d) => d.group === null)).toBe(true);
  });

  it("filter by client, matter and owner", async () => {
    as("dana");
    const list = async (q: Partial<DocsHomeQuery>) =>
      ids((await queries.listRecentDocuments(home(q))).docs);
    expect(await list({ client: bellhaven })).toEqual([
      DOC.exhibit2,
      DOC.lease,
      DOC.exhibit10,
      DOC.arbol,
    ]);
    expect(await list({ matter: contractDispute })).toEqual([DOC.exhibit2, DOC.exhibit10]);
    expect(await list({ client: bellhaven, matter: leaseRenewal })).toEqual([DOC.lease]);
    expect(await list({ owner: "me" })).toEqual([DOC.exhibit2, DOC.secret]);
    expect(await list({ owner: "not-me" })).toEqual([DOC.lease, DOC.exhibit10, DOC.arbol]);
    as("priya");
    expect(await list({ matter: ridgewayAcquisition })).toEqual([]);
    expect(await list({ client: ridgeway })).toEqual([]);
  });

  it("show only the reader's own starred ones, and mark them wherever they're listed", async () => {
    const stars = async (q: Partial<DocsHomeQuery>) =>
      (await queries.listRecentDocuments(home(q))).docs.filter((d) => d.starred).map((d) => d.id);
    as("dana");
    expect(ids((await queries.listRecentDocuments(home({ starred: true }))).docs)).toEqual([DOC.exhibit10]);
    expect(await stars({})).toEqual([DOC.exhibit10]);
    expect(await stars({ q: "exhibit" })).toEqual([DOC.exhibit10]);
    expect(ids((await queries.listRecentDocuments(home({ starred: true, matter: leaseRenewal }))).docs)).toEqual([]);
    as("sam");
    expect(ids((await queries.listRecentDocuments(home({ starred: true }))).docs)).toEqual([]);
    expect(await stars({})).toEqual([]);
  });

  it("search the title and text folded, the client's name, and the matter's number and name, with the words around the match", async () => {
    as("dana");
    const search = async (q: string) => (await queries.listRecentDocuments(home({ q }))).docs;
    const jose = await search("jose");
    expect(ids(jose)).toEqual([DOC.arbol]);
    expect(jose[0]!.snippet).toContain("José signed the lease");
    expect(jose[0]!.group).toBeNull();
    expect(ids(await search("  JOSÉ  "))).toEqual([DOC.arbol]);
    expect(ids(await search("holdings"))).toEqual([DOC.secret]);
    expect(ids(await search("lease renewal"))).toEqual([DOC.lease]);
    expect(ids(await search(numbers[contractDispute]!))).toEqual([DOC.exhibit2, DOC.exhibit10]);
    // % and _ are the characters themselves, never wildcards.
    expect(ids(await search("%"))).toEqual([DOC.lease, DOC.exhibit10]);
    expect(ids(await search("_"))).toEqual([]);
    expect(ids(await search("old draft"))).toEqual([]);
    as("priya");
    expect(ids(await search("confidential"))).toEqual([]);
    expect(ids(await search("holdings"))).toEqual([]);
  });

  it("search finds a client or matter by its accented name, as the CRM's search does (folded on both sides)", async () => {
    const client = "d0c00000-0000-4000-8000-0000000cafe1";
    const matter = "d0c00000-0000-4000-8000-0000000cafe2";
    const accented = "d0c00000-0000-4000-8000-0000000cafe3";
    await server(
      "insert into public.clients (id, workspace_id, name, kind, created_by) values ($1, $2, 'Société Générale', 'organization', $3)",
      [client, SEED.firmId, dana],
    );
    await server(
      "insert into public.matters (id, workspace_id, client_id, name, status, created_by) values ($1, $2, $3, 'Réorganisation Älvdalen', 'intake', $4)",
      [matter, SEED.firmId, client, dana],
    );
    await insertDoc({
      id: accented,
      client,
      matter,
      title: "Memo",
      owner: dana,
      updatedHoursAgo: 1,
    });
    try {
      as("dana");
      const search = async (q: string) =>
        ids((await queries.listRecentDocuments(home({ q }))).docs);
      expect(await search("societe")).toEqual([accented]);
      expect(await search("Société Générale")).toEqual([accented]);
      expect(await search("GENERALE")).toEqual([accented]);
      expect(await search("reorganisation alvdalen")).toEqual([accented]);
      expect(await search("Älvdalen")).toEqual([accented]);
    } finally {
      await server("delete from public.documents where id = $1", [accented]);
      await server("delete from public.matters where id = $1", [matter]);
      await server("delete from public.clients where id = $1", [client]);
    }
  });

  it("show the top of each page in the grid", async () => {
    as("dana");
    const grid = (
      await queries.listRecentDocuments(
        home({ client: bellhaven, matter: null, layout: "grid", sort: "title" }),
      )
    ).docs;
    expect(grid.map((d) => [d.title, d.preview])).toEqual([
      [
        "Árbol notes",
        [
          { heading: true, text: "Árbol notes" },
          { heading: false, text: "José signed the lease on Tuesday." },
        ],
      ],
      ["Exhibit 2", [{ heading: false, text: "Exhibit two of the contract." }]],
      ["Exhibit 10", [{ heading: false, text: "Exhibit ten, signed 100% by both." }]],
      ["Lease terms", [{ heading: false, text: "Rent rises 3% each year." }]],
    ]);
  });
});

describe("templates", () => {
  it("are the firm's own and Spector's starters, those the firm used most first, then by name, each with the top of its page", async () => {
    as("dana");
    const templates = await queries.listTemplates();
    // Mutual NDA started two documents, Zoning memo one; the rest none. Another firm's template isn't offered.
    expect(templates.map((t) => [t.name, t.source])).toEqual([
      ["Mutual NDA", "spector"],
      ["Zoning memo", "firm"],
      ["Demand letter", "spector"],
      ["Engagement letter", "spector"],
      ["Lease amendment", "spector"],
      ["Motion to dismiss", "spector"],
    ]);
    expect(templates[0]!.id).toBe(NDA);
    expect(templates[0]!.preview[0]).toEqual({ heading: true, text: "Mutual NDA" });
    expect(templates[0]!.preview.length).toBeGreaterThan(1);
    expect(templates[1]!.preview).toEqual([{ heading: true, text: "Zoning memo" }]);
  });

  it("count only the documents the reader can see", async () => {
    as("priya");
    expect((await queries.listTemplates()).map((t) => t.name)).toEqual([
      "Mutual NDA",
      "Demand letter",
      "Engagement letter",
      "Lease amendment",
      "Motion to dismiss",
      "Zoning memo",
    ]);
  });
});

describe("the home's filter labels", () => {
  it("name the client and the matter in the address, or nothing when the reader can't see them", async () => {
    as("dana");
    await expect(
      queries.docsFilterLabels(home({ client: bellhaven, matter: contractDispute })),
    ).resolves.toEqual({
      client: BELLHAVEN,
      matter: `${numbers[contractDispute]} · Bellhaven contract dispute`,
    });
    await expect(queries.docsFilterLabels(home())).resolves.toEqual({ client: null, matter: null });
    as("priya");
    await expect(
      queries.docsFilterLabels(home({ client: ridgeway, matter: ridgewayAcquisition })),
    ).resolves.toEqual({ client: null, matter: null });
  });
});

describe("a client's matters, to file a document on", () => {
  it("are its live matters by number, the closed ones last", async () => {
    as("dana");
    const found = await queries.clientMatters(bellhaven);
    const live = [contractDispute, leaseRenewal].sort((a, b) =>
      numbers[a]!.localeCompare(numbers[b]!),
    );
    expect(found).toEqual({
      client: { id: bellhaven, name: BELLHAVEN },
      matters: [
        ...live.map((id) => ({
          id,
          number: numbers[id],
          title: id === contractDispute ? "Bellhaven contract dispute" : "Bellhaven lease renewal",
          closed: false,
        })),
        {
          id: CLOSED_MATTER,
          number: numbers[CLOSED_MATTER],
          title: "Bellhaven old claim",
          closed: true,
        },
      ],
    });
  });

  it("leave out the matters a wall hides, and are null for a client the reader can't see, a deleted one, another firm's or none", async () => {
    as("sam");
    expect((await queries.clientMatters(bellhaven))?.matters.map((m) => m.id)).not.toContain(
      leaseRenewal,
    );
    as("priya");
    expect(await queries.clientMatters(ridgeway)).toBeNull();
    as("dana");
    expect(await queries.clientMatters(DELETED_CLIENT)).toBeNull();
    expect(await queries.clientMatters(OTHER.client)).toBeNull();
    expect(await queries.clientMatters(MISSING)).toBeNull();
    expect(await queries.clientMatters("bellhaven")).toBeNull();
  });
});

describe("whether a firm has a client yet", () => {
  it("is true once it has one, false before", async () => {
    as("dana");
    expect(await queries.firmHasClients()).toBe(true);
    as("eve");
    expect(await queries.firmHasClients()).toBe(false);
  });
});

describe("the trash", () => {
  it("lists what was removed in the last 30 days, newest first, with who removed it and when it goes for good", async () => {
    as("dana");
    const trash = await queries.listTrash();
    expect(ids(trash)).toEqual([DOC.trashedSecret, DOC.trashed]);
    const old = trash[1]!;
    expect(old).toEqual({
      id: DOC.trashed,
      title: "Old draft",
      filing: {
        client: { id: bellhaven, name: BELLHAVEN },
        matter: {
          id: contractDispute,
          number: numbers[contractDispute],
          title: "Bellhaven contract dispute",
        },
      },
      removedAt: old.removedAt,
      removedByName: "Sam Reyes",
      purgeAt: new Date(new Date(old.removedAt).getTime() + 30 * 24 * 3_600_000).toISOString(),
    });
    expect(
      Math.abs(new Date(old.removedAt).getTime() - (Date.now() - 72 * 3_600_000)),
    ).toBeLessThan(60_000);
    expect(queries.TRASH_LIMIT).toBe(500);
  });

  it("is behind the walls", async () => {
    as("priya");
    expect(ids(await queries.listTrash())).toEqual([DOC.trashed]);
  });
});

describe("a record's documents", () => {
  it("under a client (its matters' included): how many, the five last changed, and the client a new one is filed under", async () => {
    as("dana");
    const found = await records.recordDocuments("client", bellhaven);
    expect(found.clientId).toBe(bellhaven);
    expect(found.count).toBe(4);
    expect(ids(found.docs)).toEqual([DOC.lease, DOC.exhibit10, DOC.arbol, DOC.exhibit2]);
    const at = await updatedAt(DOC.lease);
    expect(found.docs[0]).toEqual({
      id: DOC.lease,
      title: "Lease terms",
      owner: "Priya Natarajan",
      when: queries.docTime(at, new Date(), ZONE),
      exact: exactTime(at, ZONE),
    });
  });

  it("on a matter, filed under the matter's client", async () => {
    as("dana");
    await expect(records.recordDocuments("matter", contractDispute)).resolves.toMatchObject({
      clientId: bellhaven,
      count: 2,
      docs: [{ id: DOC.exhibit10 }, { id: DOC.exhibit2 }],
    });
    // Nothing new is filed on a deleted matter.
    expect((await records.recordDocuments("matter", DELETED_MATTER)).clientId).toBeNull();
  });

  it("are nothing for a record the reader can't see, or an id that isn't one", async () => {
    const none = { clientId: null, count: 0, docs: [] };
    as("priya");
    await expect(records.recordDocuments("matter", ridgewayAcquisition)).resolves.toEqual(none);
    await expect(records.recordDocuments("client", ridgeway)).resolves.toEqual(none);
    as("sam");
    await expect(records.recordDocuments("matter", leaseRenewal)).resolves.toEqual(none);
    as("dana");
    await expect(records.recordDocuments("client", "bellhaven")).resolves.toEqual(none);
    await expect(records.recordDocuments("client", OTHER.client)).resolves.toEqual(none);
  });
});

describe("the palette's documents", () => {
  it("are the live ones whose title or text holds what was typed, last changed first, with where each is filed", async () => {
    as("dana");
    await expect(records.searchDocuments("exhibit")).resolves.toEqual([
      {
        id: DOC.exhibit10,
        title: "Exhibit 10",
        filing: `${numbers[contractDispute]} · Bellhaven contract dispute`,
      },
      {
        id: DOC.exhibit2,
        title: "Exhibit 2",
        filing: `${numbers[contractDispute]} · Bellhaven contract dispute`,
      },
    ]);
    await expect(records.searchDocuments("JOSE")).resolves.toEqual([
      { id: DOC.arbol, title: "Árbol notes", filing: BELLHAVEN },
    ]);
    expect(ids(await records.searchDocuments("%"))).toEqual([DOC.lease, DOC.exhibit10]);
    expect(await records.searchDocuments("old draft")).toEqual([]);
    expect(await records.searchDocuments("   ")).toEqual([]);
  });

  it("are behind the walls", async () => {
    as("priya");
    expect(await records.searchDocuments("confidential")).toEqual([]);
    as("dana");
    expect(ids(await records.searchDocuments("confidential"))).toEqual([DOC.secret]);
  });
});

describe("past what a list shows", () => {
  it("the recents say there are more, and a record counts them all", async () => {
    await server(
      "insert into public.clients (id, workspace_id, name, kind, created_by) values ($1, $2, 'Bulk Holdings', 'organization', $3)",
      [BULK, SEED.firmId, dana],
    );
    await server(
      `insert into public.documents (workspace_id, client_id, title, owner_id, created_by, updated_by)
       select $1, $2, 'Bulk ' || n, $3, $3, $3 from generate_series(1, 101) n`,
      [SEED.firmId, BULK, dana],
    );
    try {
      as("dana");
      const full = await queries.listRecentDocuments(home({ client: BULK }));
      expect(full.docs.length).toBe(queries.RECENT_LIMIT);
      expect(full.more).toBe(true);
      await expect(records.recordDocuments("client", BULK)).resolves.toMatchObject({
        clientId: BULK,
        count: 101,
      });
      expect((await records.recordDocuments("client", BULK)).docs.length).toBe(
        records.RECORD_DOC_LIMIT,
      );
      expect((await records.searchDocuments("bulk")).length).toBe(records.RECORD_DOC_LIMIT);
      await server("delete from public.documents where client_id = $1 and title = 'Bulk 101'", [
        BULK,
      ]);
      const exact = await queries.listRecentDocuments(home({ client: BULK }));
      expect([exact.docs.length, exact.more]).toEqual([100, false]);
    } finally {
      await server("delete from public.documents where client_id = $1", [BULK]);
    }
  });
});

describe("each read runs on any connection the caller holds", () => {
  it("as the member it's given, with the walls", async () => {
    const reader = { id: priya, firm: { id: SEED.firmId, timezone: ZONE } };
    const trash = await db.asMember(priya, (q) => queries.listTrashOn(q, reader));
    expect(ids(trash)).toEqual([DOC.trashed]);
    const found = await db.asMember(dana, (q) =>
      records.searchDocumentsOn(q, { ...reader, id: dana }, "confidential"),
    );
    expect(ids(found)).toEqual([DOC.secret]);
  });
});

describe("the routes", () => {
  it("a record's documents: as the reader sees them, private, and 404 for a kind that isn't one", async () => {
    as("dana");
    const res = await RECORD_DOCS(
      new Request("http://localhost/api/docs/records/matter/x"),
      params({ kind: "matter", id: contractDispute }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe(PRIVATE);
    expect(await res.json()).toMatchObject({ clientId: bellhaven, count: 2 });
    const bad = await RECORD_DOCS(
      new Request("http://localhost/api/docs/records/person/x"),
      params({ kind: "person", id: contractDispute }),
    );
    expect(bad.status).toBe(404);
    expect(bad.headers.get("cache-control")).toBe(PRIVATE);
    as("priya");
    const walled = await RECORD_DOCS(
      new Request("http://localhost/"),
      params({ kind: "matter", id: ridgewayAcquisition }),
    );
    expect(await walled.json()).toEqual({ clientId: null, count: 0, docs: [] });
  });

  it("the palette's search: { q } in, { docs } out, private; anything else is a bad request", async () => {
    as("dana");
    const post = (body: string) =>
      SEARCH(
        new Request("http://localhost/api/docs/search", {
          method: "POST",
          body,
          headers: { "content-type": "application/json" },
        }),
      );
    const res = await post(JSON.stringify({ q: "exhibit" }));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe(PRIVATE);
    expect(ids(((await res.json()) as { docs: { id: string }[] }).docs)).toEqual([
      DOC.exhibit10,
      DOC.exhibit2,
    ]);
    expect((await post("not json")).status).toBe(400);
    expect((await post(JSON.stringify({ q: 3 }))).status).toBe(400);
  });

  it("a client's matters: private, and a plain 404 for one the reader can't see", async () => {
    as("dana");
    const res = await CLIENT_MATTERS(new Request("http://localhost/"), params({ id: bellhaven }));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe(PRIVATE);
    expect(((await res.json()) as { client: { name: string } }).client.name).toBe(BELLHAVEN);
    as("priya");
    const walled = await CLIENT_MATTERS(new Request("http://localhost/"), params({ id: ridgeway }));
    expect(walled.status).toBe(404);
    expect(await walled.json()).toEqual({ error: "not_found" });
  });

  it("answer 500, private and logged, when the database fails", async () => {
    as("dana");
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const real = db;
    db = {
      ...real,
      asMember: async () => Promise.reject(new Error("the firm database is locked")),
    } as LocalDb;
    try {
      for (const res of [
        await RECORD_DOCS(
          new Request("http://localhost/"),
          params({ kind: "client", id: bellhaven }),
        ),
        await SEARCH(
          new Request("http://localhost/", { method: "POST", body: JSON.stringify({ q: "x" }) }),
        ),
        await CLIENT_MATTERS(new Request("http://localhost/"), params({ id: bellhaven })),
      ]) {
        expect(res.status).toBe(500);
        expect(res.headers.get("cache-control")).toBe(PRIVATE);
        expect(await res.json()).toEqual({ error: "unavailable" });
      }
    } finally {
      db = real;
    }
    expect(errors.mock.calls.map((c) => String(c[0]))).toEqual([
      "[spector] Could not read a record's documents",
      "[spector] The palette's document search failed",
      "[spector] Could not read a client's matters for filing",
    ]);
  });
});
