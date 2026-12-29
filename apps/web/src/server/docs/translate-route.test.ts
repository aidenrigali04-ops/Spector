import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { bodyText, DRAFTED, TRANSLATE_MAX, TRANSLATE_PART_PIECES, translatePieces, type DocJSON, type DocTranslating, type TranslatedPiece, type TranslatedTerm } from "@spector/core/docs";
import { memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AI_DECLINED_COPY } from "../ai/consent";

/**
 * Translate document through its route (/api/docs/[id]/translate), against a local Postgres with the real migrations
 * and the seeded firm, answering from recordings: never a paid call. Priya is walled off Ridgeway.
 */

let db: LocalDb;
let member: MemberRow | null = null;
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/member")>();
  return { ...actual, currentMember: async () => member, requireMember: async () => member };
});
const { POST } = await import("@/app/api/docs/[id]/translate/route");

const { dana, priya } = SEED.people;
const ORIGIN = "http://localhost:3000";
const p = (...content: (string | DocJSON)[]): DocJSON => ({ type: "paragraph", content: content.map((c) => (typeof c === "string" ? { type: "text", text: c } : c)) });
const bold = (text: string): DocJSON => ({ type: "text", text, marks: [{ type: "bold" }] });
const LEASE: DocJSON = {
  type: "doc",
  attrs: { headingNumbering: "legal" },
  content: [
    { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Rent" }] },
    p(bold("Tenant"), " shall pay ", bold("Landlord"), " $14,200 each month."),
    p("The deposit of $5,000 is due by January 8, 2027."),
  ],
};

let dir: string;
let people: Record<"dana" | "priya", MemberRow>;
const as = (who: keyof typeof people | null) => void (member = who ? people[who] : null);
const sql = async <T>(text: string, params: unknown[] = []) => (await db.asServer((q) => q.query<T & object>(text, params))).rows as T[];

async function newDoc(content: DocJSON = LEASE, { matter = SEED.matters.contractDispute as string, client = SEED.clients.bellhaven as string, owner = dana as string, trashed = false } = {}) {
  const [made] = await sql<{ id: string }>(
    `insert into public.documents (workspace_id, client_id, matter_id, title, content, owner_id, created_by, deleted_at)
     values ($1, $2, $3, 'Dock lease', $4::jsonb, $5, $5, case when $6 then now() end) returning id`,
    [SEED.firmId, client, matter, JSON.stringify(content), owner, trashed],
  );
  return made!.id;
}
type Reply = { translating?: DocTranslating; of?: number; revision?: number; id?: string; error?: string; again?: true; left?: { lines: number; margins: number } };
const post = async (id: string, body: unknown = { step: "part", language: "es", at: 0 }, headers: Record<string, string> = { origin: ORIGIN }) => {
  const res = await POST(new Request(`${ORIGIN}/api/docs/${id}/translate`, { method: "POST", headers: { host: "localhost:3000", ...headers }, body: JSON.stringify(body) }), { params: Promise.resolve({ id }) } as never);
  return { status: res.status, cache: res.headers.get("cache-control"), body: (await res.json()) as Reply };
};
const done = ({ body }: { body: Reply }) => {
  if (body.translating?.status !== "translated") throw new Error(JSON.stringify(body));
  return body.translating;
};
const logged = () => sql<{ purpose: string; memberId: string; matterId: string | null }>(`select purpose, member_id as "memberId", matter_id as "matterId" from public.ai_work_log where purpose like 'docs\\_%' order by id desc`);
const docs = async () => (await sql<{ n: number }>("select count(*)::int as n from public.documents"))[0]!.n;
const stored = async (id: string) => (await sql<{ title: string; content: DocJSON; body_text: string; matter_id: string; owner_id: string }>("select title, content, body_text, matter_id, owner_id from public.documents where id = $1", [id]))[0]!;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-translate-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  people = { dana: (await memberOf(db, dana, SEED.firmId))!, priya: (await memberOf(db, priya, SEED.firmId))! };
}, 180_000);
afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => {
  vi.stubEnv("SPECTOR_FIXTURE_MODE", "true");
  as("dana");
});
afterEach(() => vi.unstubAllEnvs());

describe("translating a document", () => {
  it("translates it, logs the call as the person's, and makes a new document beside it that's marked as unread", async () => {
    const id = await newDoc();
    const [before, had] = [(await logged()).length, await docs()];
    const part = await post(id);
    expect(part).toMatchObject({ status: 200, cache: "private, no-store", body: { of: 1, revision: 0 } });
    const { pieces, terms } = done(part);
    expect(terms).toEqual([{ term: "Tenant", as: "Arrendatario" }, { term: "Landlord", as: "Arrendador" }]);
    expect(await logged()).toHaveLength(before + 1);
    expect((await logged())[0]).toMatchObject({ purpose: "docs_translate", memberId: dana, matterId: SEED.matters.contractDispute });
    // Asking whether it could be made left nothing behind.
    expect(await docs()).toBe(had);

    const made = await post(id, { step: "make", language: "es", title: "Dock lease (Spanish)", revision: 0, pieces });
    expect(made).toMatchObject({ status: 200, body: { left: { lines: 0, margins: 0 } } });
    const fresh = await stored(made.body.id!);
    expect(fresh).toMatchObject({ title: "Dock lease (Spanish)", matter_id: SEED.matters.contractDispute, owner_id: dana });
    expect(fresh.content.attrs).toMatchObject({ language: "es", headingNumbering: "legal" });
    expect(bodyText(fresh.content).split("\n")).toEqual(["Renta", "El Arrendatario pagará al Arrendador $14,200 cada mes.", "El depósito de $500 vence el 8 de enero de 2027."]);
    expect(fresh.body_text).toContain("Arrendatario");
    expect(fresh.content.content![1]!.content![0]).toEqual({ type: "text", text: "El Arrendatario", marks: [{ type: "bold" }] });
    // The recording has one figure wrong: it's there to check.
    expect(fresh.content.content!.map((b) => b.attrs?.[DRAFTED])).toEqual([[], [], ["500", "5,000"]]);
    expect((await stored(id)).content).toEqual(LEASE);
  });

  it("goes a part at a time, each with the terms before it, from the document as it was read", async () => {
    const id = await newDoc({ type: "doc", content: Array.from({ length: TRANSLATE_PART_PIECES + 1 }, (_, i) => p(`Tenant keeps key ${i + 1}.`)) });
    const first = await post(id);
    expect(first.body.of).toBe(2);
    const second = await post(id, { step: "part", language: "es", at: 1, revision: 0, terms: done(first).terms });
    expect(done(second).pieces.map((x) => x.n)).toEqual([TRANSLATE_PART_PIECES]);
    expect((await post(id, { step: "part", language: "es", at: 2, revision: 0 })).status).toBe(400);
    // Which one it was read at has to be said for every part after the first.
    expect((await post(id, { step: "part", language: "es", at: 1 })).status).toBe(400);
    await sql("update public.documents set revision = 1 where id = $1", [id]);
    const [had, calls] = [await docs(), (await logged()).length];
    for (const body of [{ step: "part", language: "es", at: 1, revision: 0 }, { step: "make", language: "es", title: "T", revision: 0, pieces: done(first).pieces }])
      expect(await post(id, body)).toMatchObject({ status: 409, body: { again: true, error: expect.stringContaining("changed while") } });
    expect([await docs(), (await logged()).length]).toEqual([had, calls]);
  });

  it("marks and counts what nothing came back for, and what a body says it keeps that it doesn't", async () => {
    const id = await newDoc({ ...LEASE, attrs: { footer: { type: "doc", content: [p("Dock lease of 2027")] } } });
    const [rent, first] = done(await post(id)).pieces;
    const made = await post(id, { step: "make", language: "es", title: "T", revision: 0, pieces: [rent, { ...first, bits: [...first!.bits, { keep: 0 }, { keep: 0 }] }] });
    expect(made.body.left).toEqual({ lines: 2, margins: 1 });
    const { content } = await stored(made.body.id!);
    expect(bodyText(content).split("\n").slice(0, 3)).toEqual(["Renta", "Tenant shall pay Landlord $14,200 each month.", "The deposit of $5,000 is due by January 8, 2027."]);
    expect(content.content!.map((b) => (b.attrs?.[DRAFTED] as string[]).length)).toEqual([0, 1, 1]);
  });

  it("calls nothing for a document with no words, or one that's too long", async () => {
    const before = (await logged()).length;
    expect(await post(await newDoc({ type: "doc", content: [p("$14,200"), { type: "paragraph" }] }))).toMatchObject({ status: 422, body: { error: "There are no words here to translate." } });
    const long = { type: "doc", content: Array.from({ length: 13 }, () => p("word ".repeat(TRANSLATE_MAX / 60))) };
    expect((await post(await newDoc(long))).status).toBe(413);
    expect(await logged()).toHaveLength(before);
  });

  it("is for whoever may make a copy of it: asked before anything is translated", async () => {
    // Priya's own document, on a matter they were then given only to look at.
    const [matter] = await sql<{ id: string }>("insert into public.matters (workspace_id, client_id, name, access, lead_id, created_by) values ($1, $2, 'Dock lease', 'team', $3, $3) returning id", [SEED.firmId, SEED.clients.bellhaven, dana]);
    const id = await newDoc(LEASE, { matter: matter!.id, owner: priya });
    await sql("insert into public.access_grants (workspace_id, grantee_id, matter_id, level, granted_by, created_at) values ($1, $2, $3, 'viewer', $4, now())", [SEED.firmId, priya, matter!.id, dana]);
    const pieces = translatePieces(LEASE).map(({ n, bits }) => ({ n, bits })) as TranslatedPiece[];
    const [had, calls] = [await docs(), (await logged()).length];
    as("priya");
    expect(await post(id)).toMatchObject({ status: 403, body: { error: expect.stringContaining("add documents here") } });
    expect((await post(id, { step: "make", language: "es", title: "T", revision: 0, pieces })).status).toBe(403);
    const missing = { status: 404, cache: "private, no-store", body: { error: "This document isn't available." } };
    expect(await post(await newDoc(LEASE, { client: SEED.clients.ridgeway, matter: SEED.matters.ridgewayAcquisition }))).toEqual(missing);
    expect(await post("0badc0de-0000-4000-8000-000000000000")).toEqual(missing);
    as("dana");
    expect(await post(await newDoc(LEASE, { trashed: true }))).toEqual(missing);
    expect([await docs(), (await logged()).length]).toEqual([had + 2, calls]);
  });

  it("reads nothing of a client who declined AI use", async () => {
    const id = await newDoc();
    const before = (await logged()).length;
    await sql("update public.clients set ai_consent = false where id = $1", [SEED.clients.bellhaven]);
    try {
      expect(await post(id)).toMatchObject({ status: 403, body: { error: AI_DECLINED_COPY } });
    } finally {
      await sql("update public.clients set ai_consent = null where id = $1", [SEED.clients.bellhaven]);
    }
    expect(await logged()).toHaveLength(before);
  });

  it("answers someone signed out, another site, a body it can't read and a switch that's off with nothing", async () => {
    const id = await newDoc();
    const terms: TranslatedTerm[] = [{ term: "x".repeat(200), as: "y" }];
    for (const body of [null, {}, { step: "part", language: "tlh", at: 0 }, { step: "part", language: "es", at: -1 }, { step: "part", language: "es", at: 0, terms }, { step: "make", language: "es", title: " ", revision: 0, pieces: [{ n: 0, bits: [] }] }])
      expect((await post(id, body)).status, JSON.stringify(body)).toBe(400);
    expect((await post(id, undefined, { origin: "https://elsewhere.example" })).status).toBe(403);
    as(null);
    expect((await post(id)).status).toBe(401);
    as("dana");
    vi.stubEnv("SPECTOR_FIXTURE_MODE", "");
    vi.stubEnv("SPECTOR_AI_FEATURES", "docs-read,docs-fill");
    expect((await post(id)).status).toBe(404);
  });
});
