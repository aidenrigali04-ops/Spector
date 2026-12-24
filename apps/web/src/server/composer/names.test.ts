import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { ComposerDocument, ComposerNames } from "@/lib/smart/load";
import type { NameEntry } from "@/lib/smart/names";

/**
 * What the chat box may name (GET /api/composer/names) and read (GET /api/composer/documents/[id]), against a local
 * Postgres with the real migrations, the seeded firm and row-level security: Priya is walled off from Ridgeway's
 * acquisition. What a wall hides reads exactly as what isn't there.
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

const { GET: NAMES } = await import("@/app/api/composer/names/route");
const { GET: DOCUMENT } = await import("@/app/api/composer/documents/[id]/route");
const { saysPrivileged } = await import("./names");
const { readParts } = await import("./document");

const { dana, sam, priya } = SEED.people;
const { bellhaven, ridgeway } = SEED.clients;
const { contractDispute, ridgewayAcquisition } = SEED.matters;
const CLIENT_NAME = "Bellhaven Marine Supply Inc.";
const MATTER = "Bellhaven contract dispute";
const SECRET_MATTER = "Ridgeway acquisition review";
const id = (n: number) => `c0c00000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [AIDEN, MARK, SECRET_WITNESS, MEMO, TRASHED, SECRET] = [1, 2, 3, 4, 5, 6].map(id) as [string, string, string, string, string, string];

let dir: string;
let people: Record<"dana" | "sam" | "priya", MemberRow>;
const server = async (sql: string, params: unknown[] = []) => db.asServer((q) => q.query(sql, params));
const paragraph = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });
const heading = (level: number, text: string) => ({ type: "heading", attrs: { level }, content: [{ type: "text", text }] });
const MEMO_BODY = { type: "doc", content: [paragraph("Privileged and confidential"), heading(1, "Notice"), paragraph("Ten days."), heading(2, "How"), paragraph("In writing."), heading(1, "Cure"), paragraph("Thirty days.")] };

async function insertDoc(d: { id: string; client: string; matter: string; title: string; content: unknown; body: string; removed?: boolean }) {
  await server(
    `insert into public.documents (id, workspace_id, client_id, matter_id, title, owner_id, created_by, updated_by, body_text, content, deleted_at, deleted_by)
     values ($1, $2, $3, $4, $5, $6, $6, $6, $7, $8::jsonb, case when $9 then now() end, case when $9 then $6::uuid end)`,
    [d.id, SEED.firmId, d.client, d.matter, d.title, dana, d.body, JSON.stringify(d.content), d.removed === true],
  );
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-composer-names-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  const person = (pid: string, first: string, last: string, title: string | null, client: string | null) =>
    server("insert into public.people (id, workspace_id, first_name, last_name, title, client_id, created_by) values ($1, $2, $3, $4, $5, $6, $7)", [pid, SEED.firmId, first, last, title, client, dana]);
  await person(AIDEN, "Aiden", "Rigali", "Operations director", bellhaven);
  await person(MARK, "Mark", "Whitfield", null, null);
  await person(SECRET_WITNESS, "Wren", "Castellanos", null, null);
  const party = (matter: string, role: string, pid: string) => server("insert into public.matter_parties (workspace_id, matter_id, role, person_id, created_by) values ($1, $2, $3, $4, $5)", [SEED.firmId, matter, role, pid, dana]);
  await party(contractDispute, "opposing_counsel", MARK);
  await party(ridgewayAcquisition, "adverse_party", SECRET_WITNESS);
  await insertDoc({ id: MEMO, client: bellhaven, matter: contractDispute, title: "Notice memo", content: MEMO_BODY, body: "Privileged and confidential\nNotice\nTen days." });
  await insertDoc({ id: TRASHED, client: bellhaven, matter: contractDispute, title: "Old notice", content: MEMO_BODY, body: "Old", removed: true });
  await insertDoc({ id: SECRET, client: ridgeway, matter: ridgewayAcquisition, title: "Closing checklist", content: MEMO_BODY, body: "Not privileged" });
  const of = async (who: string) => (await memberOf(db, who, SEED.firmId))!;
  people = { dana: await of(dana), sam: await of(sam), priya: await of(priya) };
}, 60_000);
afterAll(async () => {
  await db?.close();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

const names = async (as: MemberRow | null, query = "", headers: HeadersInit = {}) => {
  member = as;
  return NAMES(new Request(`http://localhost/api/composer/names${query}`, { headers }));
};
const entries = async (as: MemberRow, query = "") => ((await (await names(as, query)).json()) as ComposerNames).entries;
const document = async (as: MemberRow | null, which: string) => {
  member = as;
  return DOCUMENT(new Request(`http://localhost/api/composer/documents/${which}`), { params: Promise.resolve({ id: which }) });
};
const find = (list: NameEntry[], which: string) => list.find((e) => e.id === which);

describe("the names the chat box knows", () => {
  it("are the member's own: colleagues, contacts, clients, matters and documents, and what each is", async () => {
    const res = await names(people.dana);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    const body = (await res.json()) as ComposerNames;
    expect(body).toMatchObject({ more: false, connected: [], invoices: true });
    expect(body.timeZone).toMatch(/\w+\/\w+/);
    expect(find(body.entries, dana)).toMatchObject({ kind: "person", member: true, you: true });
    expect(find(body.entries, sam)).toMatchObject({ kind: "person", member: true });
    expect(find(body.entries, sam)).not.toHaveProperty("you");
    expect(find(body.entries, AIDEN)).toMatchObject({ kind: "person", name: "Aiden Rigali", detail: `Operations director · ${CLIENT_NAME}`, clientId: bellhaven });
    expect(find(body.entries, MARK)).toMatchObject({ detail: expect.stringMatching(/^Opposing counsel · /), opposed: { role: "Opposing counsel", matter: MATTER } });
    expect(find(body.entries, bellhaven)).toMatchObject({ kind: "client", name: CLIENT_NAME });
    expect(find(body.entries, contractDispute)).toMatchObject({ kind: "matter", clientId: bellhaven, clientName: CLIENT_NAME, number: expect.stringMatching(/^\d{4}-/) });
    expect(find(body.entries, MEMO)).toMatchObject({ kind: "document", name: "Notice memo", matterId: contractDispute, privileged: true });
    expect(find(body.entries, SECRET)).not.toHaveProperty("privileged");
    expect(find(body.entries, TRASHED)).toBeUndefined();
  });

  it("leave out what a wall hides, and the part someone plays behind it", async () => {
    const list = await entries(people.priya);
    expect(find(list, ridgewayAcquisition)).toBeUndefined();
    expect(find(list, SECRET)).toBeUndefined();
    // The person is in the firm's address book; which matter they are against is not hers to know.
    expect(find(list, SECRET_WITNESS)?.opposed).toBeUndefined();
    expect(JSON.stringify(list)).not.toContain(SECRET_MATTER);
    expect(find(await entries(people.sam), SECRET_WITNESS)?.opposed).toMatchObject({ role: "Adverse party" });
  });

  it("are searched by what's typed after the @, by the same rules", async () => {
    expect((await entries(people.dana, "?q=rigal")).map((e) => e.id)).toEqual([AIDEN]);
    expect((await entries(people.dana, "?q=notice%20m")).map((e) => e.id)).toEqual([MEMO]);
    expect(await entries(people.priya, "?q=closing")).toEqual([]);
    expect(await entries(people.dana, "?q=%25")).toEqual([]);
    expect(await entries(people.dana, `?q=${"x".repeat(200)}`)).toEqual([]);
  });

  it("are nobody else's: a visitor is asked to sign in, and another site gets nothing", async () => {
    expect((await names(null)).status).toBe(401);
    expect((await names(people.dana, "", { "sec-fetch-site": "cross-site" })).status).toBe(403);
  });

  it("know a document that says it's privileged from one that says it isn't", () => {
    expect(saysPrivileged("PRIVILEGED & CONFIDENTIAL")).toBe(true);
    expect(saysPrivileged("Attorney-Client Communication")).toBe(true);
    expect(saysPrivileged("Attorney Work Product")).toBe(true);
    expect(saysPrivileged("This letter is not privileged.")).toBe(false);
    expect(saysPrivileged("Non-privileged production set")).toBe(false);
    expect(saysPrivileged("Dear Ms. Ortega")).toBe(false);
  });
});

describe("a document named in the chat box", () => {
  it("comes with its text and its parts, a heading's running to the next of its level", async () => {
    const body = (await (await document(people.dana, MEMO)).json()) as ComposerDocument;
    expect(body).toMatchObject({ id: MEMO, title: "Notice memo", words: 12 });
    expect(body.parts.map((p) => [p.title, p.level, body.text.slice(p.from, p.to).trim()])).toEqual([
      ["Notice", 1, "Notice\nTen days.\nHow\nIn writing."],
      ["How", 2, "How\nIn writing."],
      ["Cure", 1, "Cure\nThirty days."],
    ]);
  });

  it("answers the same for one in the trash, behind a wall, or never there", async () => {
    for (const [who, which] of [[people.dana, TRASHED], [people.priya, SECRET], [people.dana, id(99)], [people.dana, "nope"]] as const) {
      const res = await document(who, which);
      expect([which, res.status, await res.json()]).toEqual([which, 404, { error: "not_found" }]);
    }
    expect((await document(null, MEMO)).status).toBe(401);
  });

  it("reads one with no headings, and two of the same name, plainly", () => {
    expect(readParts({ type: "doc", content: [paragraph("One."), paragraph(""), paragraph("Two.")] })).toEqual({ text: "One.\nTwo.", parts: [] });
    expect(readParts({ type: "doc", content: [heading(1, "Terms"), paragraph("A"), heading(1, "Terms"), paragraph("B")] }).parts).toHaveLength(1);
  });
});
