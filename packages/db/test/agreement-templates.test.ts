import { beforeAll, describe, expect, it } from "vitest";
import type { Queryable } from "../src/types";
import { createTestDb, createUser, ON_REAL_POSTGRES, restoreAgreementStarters, testSpectorDb, type TestPg } from "./harness";

/*
 * The firm's own templates and clause library (Agreements, slice 5): Spector's starters for everyone, the firm's
 * own for its members only; any member makes and edits them, a lawyer or the maker removes them. Hale & Ortiz LLP
 * and Pell & Quay are synthetic; every name is invented.
 */
const RACHEL = "00000000-0000-4000-8000-0000000000d1"; // owner
const PRIYA = "00000000-0000-4000-8000-0000000000d2"; // paralegal
const SAM = "00000000-0000-4000-8000-0000000000d3"; // attorney
const OTTO = "00000000-0000-4000-8000-0000000000d4"; // another firm's owner

let db: TestPg;
let firm: string;
let other: string;

const asUser = <T>(user: string, fn: (tx: Queryable) => Promise<T>) => testSpectorDb(db).asMember(user, fn);
async function refused(p: Promise<unknown>): Promise<Error & { code?: string }> {
  return p.then(
    () => {
      throw new Error("expected a refusal");
    },
    (e: Error & { code?: string }) => e,
  );
}

const DOC = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Our terms." }] }] };
const ROLES = [
  { key: "client", label: "Client", kind: "signer" },
  { key: "firm", label: "Firm", kind: "signer" },
];

const makeTemplate = (user: string, name: string, roles: unknown = ROLES, ws = firm) =>
  asUser(user, async (tx) => {
    const r = await tx.query<{ id: string }>(
      `insert into public.agreement_templates (workspace_id, name, category, roles, body, content, source)
       values ($1, $2, 'engagement', $3::jsonb, 'Our terms.', $4::jsonb, 'firm') returning id`,
      [ws, name, JSON.stringify(roles), JSON.stringify(DOC)],
    );
    return r.rows[0]!.id;
  });
const makeClause = (user: string, title: string, ws = firm) =>
  asUser(user, async (tx) => {
    const r = await tx.query<{ id: string }>(
      `insert into public.agreement_clauses (workspace_id, title, category, body, content, source)
       values ($1, $2, 'fees', 'Late bills carry interest.', $3::jsonb, 'firm') returning id`,
      [ws, title, JSON.stringify(DOC)],
    );
    return r.rows[0]!.id;
  });
const count = async (user: string, table: string, where = "true", params: unknown[] = []) =>
  asUser(user, async (tx) => (await tx.query<{ n: number }>(`select count(*)::int as n from public.${table} where ${where}`, params)).rows[0]!.n);

beforeAll(async () => {
  db = await createTestDb();
  if (ON_REAL_POSTGRES) await restoreAgreementStarters(db);
  await createUser(db, RACHEL, "rachel.lee@haleortiz.example");
  await createUser(db, PRIYA, "priya.shah@haleortiz.example");
  await createUser(db, SAM, "sam.ortiz@haleortiz.example");
  await createUser(db, OTTO, "otto.pell@pellquay.example");
  const ws = async (name: string, by: string) =>
    (await db.query<{ id: string }>("insert into public.workspaces (kind, name, created_by) values ('org', $1, $2) returning id", [name, by])).rows[0]!.id;
  firm = await ws("Hale & Ortiz LLP", RACHEL);
  other = await ws("Pell & Quay", OTTO);
  await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'paralegal'), ($1, $3, 'attorney')", [firm, PRIYA, SAM]);
}, 60_000);

describe("templates", () => {
  it("every member reads Spector's starters; a firm's own stay inside the firm", async () => {
    expect(await count(PRIYA, "agreement_templates", "workspace_id is null")).toBe(6);
    const mine = await makeTemplate(PRIYA, "Hale engagement letter");
    expect(await count(SAM, "agreement_templates", "id = $1", [mine])).toBe(1);
    expect(await count(OTTO, "agreement_templates", "id = $1", [mine])).toBe(0);
    expect((await refused(makeTemplate(OTTO, "Sneaky", ROLES, firm))).code).toBe("42501");
  });

  it("names its parties properly, once each", async () => {
    for (const roles of [
      [],
      [{ key: "Client", label: "Client" }],
      [{ key: "client", label: "" }],
      [{ key: "client", label: "Client", kind: "cc" }],
      [
        { key: "client", label: "Client" },
        { key: "client", label: "Again" },
      ],
    ]) {
      expect((await refused(makeTemplate(SAM, `Bad ${JSON.stringify(roles)}`, roles))).code).toBe("23514");
    }
    expect(await makeTemplate(SAM, "Approved first", [{ key: "partner", label: "Partner", kind: "approver" }, ...ROLES])).toMatch(/^[0-9a-f-]{36}$/);
    expect((await refused(makeTemplate(SAM, "hale engagement LETTER"))).code).toBe("23505");
  });

  it("can't pass itself off as a starter, and the starters can't be changed", async () => {
    const e = await refused(
      asUser(SAM, (tx) =>
        tx.query("insert into public.agreement_templates (workspace_id, name, category, roles, body, source) values (null, 'Fake starter', 'other', $1::jsonb, 'x', 'spector')", [
          JSON.stringify(ROLES),
        ]),
      ),
    );
    expect(e.code).toBe("42501");
    await asUser(RACHEL, (tx) => tx.query("update public.agreement_templates set name = 'Mine now' where workspace_id is null"));
    expect((await db.query("select 1 from public.agreement_templates where name = 'Mine now'")).rows).toHaveLength(0);
    expect((await refused(asUser(RACHEL, (tx) => tx.query("update public.agreement_templates set source = 'spector' where workspace_id = $1", [firm])))).code).toBe("42501");
  });

  it("any member edits one, and the edit names them; a lawyer or its maker removes it", async () => {
    const t = await makeTemplate(SAM, "Flat fee, Hale style");
    await asUser(PRIYA, (tx) => tx.query("update public.agreement_templates set description = 'For small matters' where id = $1", [t]));
    const row = (await db.query<{ description: string; updated_by: string }>("select description, updated_by from public.agreement_templates where id = $1", [t])).rows[0]!;
    expect(row).toEqual({ description: "For small matters", updated_by: PRIYA });

    await asUser(PRIYA, (tx) => tx.query("delete from public.agreement_templates where id = $1", [t]));
    expect(await count(SAM, "agreement_templates", "id = $1", [t])).toBe(1);
    const hers = await makeTemplate(PRIYA, "Priya's draft");
    await asUser(PRIYA, (tx) => tx.query("delete from public.agreement_templates where id = $1", [hers]));
    await asUser(RACHEL, (tx) => tx.query("delete from public.agreement_templates where id = $1", [t]));
    expect(await count(SAM, "agreement_templates", "id = any($1)", [[t, hers]])).toBe(0);
    const audit = await db.query<{ action: string }>(
      "select action from public.audit_events where target_id = $1 order by id",
      [t],
    );
    expect(audit.rows.map((r) => r.action)).toEqual(["agreement_template.created", "agreement_template.deleted"]);
  });
});

describe("clauses", () => {
  it("ten starters for everyone, the firm's own for its members, searchable by their words", async () => {
    expect(await count(PRIYA, "agreement_clauses", "workspace_id is null")).toBe(10);
    const c = await makeClause(PRIYA, "Interest on late bills");
    expect(await count(SAM, "agreement_clauses", "id = $1 and search_text like '%interest%late%'", [c])).toBe(1);
    expect(await count(OTTO, "agreement_clauses", "id = $1", [c])).toBe(0);
    expect((await refused(makeClause(OTTO, "Sneaky", firm))).code).toBe("42501");
  });

  it("starters stay as they are; a lawyer or the maker removes a firm clause", async () => {
    await asUser(RACHEL, (tx) => tx.query("update public.agreement_clauses set title = 'Ours' where workspace_id is null"));
    expect((await db.query("select 1 from public.agreement_clauses where title = 'Ours'")).rows).toHaveLength(0);
    await asUser(RACHEL, (tx) => tx.query("delete from public.agreement_clauses where workspace_id is null"));
    expect(await count(PRIYA, "agreement_clauses", "workspace_id is null")).toBe(10);

    const c = await makeClause(SAM, "Travel billed at half rate");
    await asUser(PRIYA, (tx) => tx.query("delete from public.agreement_clauses where id = $1", [c]));
    expect(await count(PRIYA, "agreement_clauses", "id = $1", [c])).toBe(1);
    await asUser(SAM, (tx) => tx.query("delete from public.agreement_clauses where id = $1", [c]));
    expect(await count(PRIYA, "agreement_clauses", "id = $1", [c])).toBe(0);
    expect((await refused(makeClause(SAM, "interest on LATE bills"))).code).toBe("23505");
  });

  it("another firm keeps its own library", async () => {
    const theirs = await makeClause(OTTO, "Interest on late bills", other);
    expect(await count(PRIYA, "agreement_clauses", "id = $1", [theirs])).toBe(0);
  });

  describe("one saved from Docs", () => {
    const LEGAL = {
      type: "doc",
      content: [{ type: "orderedList", attrs: { scheme: "legal" }, content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Our terms." }] }] }] }],
    };
    const fromDocs = (user: string, title: string, doc: unknown = LEGAL, schema: number | null = 6) =>
      asUser(user, async (tx) => {
        const r = await tx.query<{ id: string }>(
          `insert into public.agreement_clauses (workspace_id, title, category, body, content, doc_content, doc_schema, source)
           values ($1, $2, 'general', 'Our terms.', $3::jsonb, $4::jsonb, $5, 'firm') returning id`,
          [firm, title, JSON.stringify(DOC), doc === null ? null : JSON.stringify(doc), schema],
        );
        return r.rows[0]!.id;
      });
    const kept = async (user: string, id: string) =>
      asUser(user, async (tx) => (await tx.query<{ doc_content: unknown; doc_schema: number | null }>("select doc_content, doc_schema from public.agreement_clauses where id = $1", [id])).rows[0]);

    it("keeps the document's own text beside the agreement's, for the firm alone", async () => {
      const id = await fromDocs(PRIYA, "Numbered terms");
      expect(await kept(SAM, id)).toEqual({ doc_content: LEGAL, doc_schema: 6 });
      expect(await kept(OTTO, id)).toBeUndefined();
    });

    it("loses it when the agreement's text changes without it, and not when only the title does", async () => {
      const id = await fromDocs(PRIYA, "Edited terms");
      const edit = (sql: string, ...params: unknown[]) => asUser(SAM, (tx) => tx.query(`update public.agreement_clauses set ${sql} where id = $1`, [id, ...params]));
      // As the library's page saves a new title: the same text with it.
      await edit("title = 'Renamed terms', content = $2::jsonb, body = 'Our terms.'", JSON.stringify(DOC));
      expect(await kept(SAM, id)).toEqual({ doc_content: LEGAL, doc_schema: 6 });
      const other = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "New terms." }] }] };
      await edit("content = $2::jsonb, body = 'New terms.'", JSON.stringify(other));
      expect(await kept(SAM, id)).toEqual({ doc_content: null, doc_schema: null });
      // Both at once, as Docs would save it again.
      await edit("content = $2::jsonb, doc_content = $3::jsonb, doc_schema = 7", JSON.stringify(DOC), JSON.stringify(LEGAL));
      expect(await kept(SAM, id)).toEqual({ doc_content: LEGAL, doc_schema: 7 });
    });

    it("takes a document with the number of its schema, and nothing else", async () => {
      expect((await refused(fromDocs(PRIYA, "A", {}))).code).toBe("23514");
      expect((await refused(fromDocs(PRIYA, "A", { type: "doc" }))).code).toBe("23514");
      expect((await refused(fromDocs(PRIYA, "A", LEGAL, null))).code).toBe("23514");
      expect((await refused(fromDocs(PRIYA, "A", null))).code).toBe("23514");
      const long = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "a".repeat(1_000_001) }] }] };
      expect((await refused(fromDocs(PRIYA, "A", long))).code).toBe("23514");
    });
  });
});
