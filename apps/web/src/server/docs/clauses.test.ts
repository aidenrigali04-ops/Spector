import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { bullets, DOC_SCHEMA, doc, footnote, para, type DocJSON } from "@spector/core/docs";
import { memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { DocClause, DocClauses } from "./clauses";

/**
 * One clause library for Docs and Agreements: a clause saved from a document comes back as it was written there, reads
 * as an agreement's text in Agreements, and loses its Docs form when that text is changed. Against a local Postgres
 * with the real migrations and the seeded firm (Marrow & Lisle), where Priya is walled off from Ridgeway.
 */

let db: LocalDb;
let member: MemberRow | null = null;
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, refresh: () => {} }));
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/member")>()),
  currentMember: async () => member,
  requireMember: async () => {
    if (!member) throw new Error("redirect:/sign-in");
    return member;
  },
}));

const { POST } = await import("@/app/api/docs/[id]/clauses/route");
const { saveAsClause } = await import("@/app/(paper)/(app)/docs/actions");
const { duplicateClause, findClauses, saveClause } = await import("@/app/(paper)/(app)/agreements/actions");

const { dana, sam, priya } = SEED.people;
const MEMO = "d0c00000-0000-4000-8000-0000000006b1";
const SECRET = "d0c00000-0000-4000-8000-0000000006b2";
let dir: string;
let people: Record<"dana" | "sam" | "priya", MemberRow>;
const server = async <T,>(sql: string, params: unknown[] = []) => (await db.asServer((q) => q.query<T>(sql, params))).rows;

const item = (...content: DocJSON[]): DocJSON => ({ type: "listItem", content });
const LEGAL: DocJSON[] = [
  { type: "heading", attrs: { level: 2, textAlign: "center" }, content: [{ type: "text", text: "Late bills" }] },
  { type: "orderedList", attrs: { scheme: "legal", start: null, continues: false }, content: [item(para("Interest runs from day 31.")), item(para("It's 1% a month for ", { type: "mergeField", attrs: { key: "Client.Name" } }, "."))] },
];
const save = (blocks: unknown, title: string, schema = DOC_SCHEMA, category = "fees") => saveAsClause({ title, category, text: JSON.stringify(blocks), schema });
const ask = (id: string, body: unknown = {}, headers: Record<string, string> = {}) =>
  POST(new Request(`http://localhost/api/docs/${id}/clauses`, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) }), {
    params: Promise.resolve({ id }),
  });
const library = async (body: unknown = {}, id = MEMO) => {
  const response = await ask(id, body);
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  return (await response.json()) as DocClauses;
};
const titled = async (title: string): Promise<DocClause | undefined> => (await library({ q: title })).clauses.find((c) => c.title === title);

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-docs-clauses-"));
  db = await openLocalDb(join(dir, "db"), fileURLToPath(new URL("../../../../../supabase/migrations/", import.meta.url)));
  await seedLocalFirm(db);
  const who = async (id: string) => (await memberOf(db, id, SEED.firmId))!;
  people = { dana: await who(dana), sam: await who(sam), priya: await who(priya) };
  member = people.sam;
  for (const [id, client, matter] of [
    [MEMO, SEED.clients.bellhaven, SEED.matters.contractDispute],
    [SECRET, SEED.clients.ridgeway, SEED.matters.ridgewayAcquisition],
  ])
    await server(
      `insert into public.documents (id, workspace_id, client_id, matter_id, title, owner_id, created_by, updated_by, body_text, content)
       values ($1, $2, $3, $4, 'Letter', $5, $5, $5, '', '{"type":"doc","content":[{"type":"paragraph"}]}'::jsonb)`,
      [id, SEED.firmId, client, matter, dana],
    );
}, 120_000);

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("the library in a document", () => {
  it("lists Spector's starters as blocks, with the record's values for their fields", async () => {
    const { clauses, values } = await library({ q: "limited to this matter" });
    expect(clauses).toHaveLength(1);
    expect(clauses[0]).toMatchObject({ title: "Scope limited to this matter", category: "scope", source: "spector", schema: null });
    expect(clauses[0]!.blocks[0]).toEqual({ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Scope of our work" }] });
    expect(JSON.stringify(clauses[0]!.blocks)).toContain('{"type":"mergeField","attrs":{"key":"Client.Name"}}');
    const [client] = await server<{ name: string }>("select name from public.clients where id = $1", [SEED.clients.bellhaven]);
    expect(values["Client.Name"]).toBe(client!.name);
    expect((await library({ category: "scope" })).clauses.every((c) => c.category === "scope")).toBe(true);
  });

  it("is as absent as a missing document behind a wall, and closed to visitors, other sites and odd questions", async () => {
    member = people.priya;
    expect((await ask(SECRET)).status).toBe(404);
    expect((await ask("d0c00000-0000-4000-8000-00000000dead")).status).toBe(404);
    expect((await ask("not-an-id")).status).toBe(404);
    member = null;
    expect((await ask(MEMO)).status).toBe(404);
    member = people.sam;
    expect((await ask(MEMO, {}, { "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await ask(MEMO, { category: "nonsense" })).status).toBe(400);
  });
});

describe("a clause saved from a document", () => {
  it("comes back as it was written, for anyone in the firm", async () => {
    expect(await save([para(), ...LEGAL, para()], "Late bills")).toEqual({ id: expect.any(String) });
    member = people.priya;
    expect(await titled("Late bills")).toMatchObject({ category: "fees", source: "firm", blocks: LEGAL, schema: DOC_SCHEMA });
    member = people.sam;
  });

  it("is an agreement's text in Agreements, and found by its words", async () => {
    const [found] = await findClauses({ q: "runs from day" });
    expect(found).toMatchObject({ title: "Late bills", from_docs: true, editable: true });
    expect(found!.content.content.map((n) => n.type)).toEqual(["heading", "orderedList"]);
    expect(JSON.stringify(found!.content)).toContain('{"type":"agreementVariable","attrs":{"key":"Client.Name"}}');
    expect(JSON.stringify(found!.content)).not.toContain("legal");
  });

  it("keeps its Docs form through a new title and a copy, and loses it when Agreements changes the text", async () => {
    const [found] = await findClauses({ q: "runs from day" });
    const again = { clause_id: found!.id, category: "fees" as const, contentJson: JSON.stringify(found!.content) };
    expect(await saveClause({ ...again, title: "Interest on late bills" })).toMatchObject({ ok: true });
    expect((await titled("Interest on late bills"))?.blocks).toEqual(LEGAL);

    expect(await duplicateClause(found!.id)).toMatchObject({ ok: true });
    expect((await titled("Interest on late bills (copy)"))?.blocks).toEqual(LEGAL);

    const changed = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Interest is 2% a month." }] }] };
    expect(await saveClause({ ...again, title: "Interest on late bills", contentJson: JSON.stringify(changed) })).toMatchObject({ ok: true });
    expect(await titled("Interest on late bills")).toMatchObject({ blocks: [para("Interest is 2% a month.")], schema: null });
    expect((await titled("Interest on late bills (copy)"))?.blocks).toEqual(LEGAL);
  });

  it("says why it can't be", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await save([para("Once")], "Only once")).toHaveProperty("id");
    expect(await save([para("Twice")], "ONLY once")).toEqual({ error: "title_taken" });
    expect(await save([para(), para("  ")], "A")).toEqual({ error: "empty" });
    expect(await save([para("See", footnote("a note"))], "A")).toEqual({ error: "footnotes" });
    expect(await save([para({ type: "image", attrs: {} })], "A")).toEqual({ error: "images" });
    expect(await save([para({ type: "text", text: "x", marks: [{ type: "insertion", attrs: { id: "s" } }] })], "A")).toEqual({ error: "suggestions" });
    expect(await save([para("x"), { type: "iframe" }, para("y")], "A")).toEqual({ error: "invalid" });
    expect(await save("text", "A")).toEqual({ error: "invalid" });
    expect(await save([para("x")], " ")).toEqual({ error: "invalid" });
    expect(await save([para("x")], "A", DOC_SCHEMA, "nonsense")).toEqual({ error: "invalid" });
    expect(await save([para("x")], "A", DOC_SCHEMA - 1)).toEqual({ error: "outdated" });
    expect(await save([para("a".repeat(100_001))], "A")).toEqual({ error: "too_long" });
    expect(console.error).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });
});

describe("in the minutes before the migration", () => {
  it("the library reads and Agreements saves as before, and a document says it isn't available yet", async () => {
    await server("alter table public.agreement_clauses drop column doc_content cascade, drop column doc_schema cascade");
    await server("drop trigger agreement_clauses_one_text on public.agreement_clauses");
    expect(await titled("Interest on late bills (copy)")).toMatchObject({ schema: null, blocks: [{ type: "heading" }, { type: "orderedList" }] });
    expect((await findClauses({ q: "Only once" }))[0]).toMatchObject({ from_docs: false });
    expect(await saveClause({ title: "Plain", category: "general", contentJson: JSON.stringify(doc(bullets(["One"]))) })).toMatchObject({ ok: true });
    expect(await save(LEGAL, "Too soon")).toEqual({ error: "unavailable" });
  });
});
