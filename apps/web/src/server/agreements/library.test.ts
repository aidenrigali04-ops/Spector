import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { markupToDoc } from "@spector/core/agreements";
import { memberOf, openLocalDb, SEED, SEED_AGREEMENTS, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * The firm's library on the server: templates with their parties, edited by the template page and the chat alike,
 * and the clause library a draft draws from. Against a local Postgres with the real migrations and the seeded firm
 * (Marrow & Lisle): Dana and Sam are lawyers, Priya a paralegal.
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
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const { runAgreementAction } = await import("./run");
const { saveTemplateBody, findClauses, saveClause, duplicateClause } = await import("@/app/(paper)/(app)/agreements/actions");

const STARTER_ENGAGEMENT = "a9ee0000-0000-4000-8000-000000000001";
const CLAUSE_SCOPE = "a9ec0000-0000-4000-8000-000000000001";
const CLAUSE_CONFLICT = "a9ec0000-0000-4000-8000-000000000005";

const { dana, sam, priya } = SEED.people;
let dir: string;
let people: Record<"dana" | "sam" | "priya", MemberRow>;
const as = (who: keyof typeof people) => {
  member = people[who];
};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-library-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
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

afterEach(() => {
  member = null;
});

type Template = { name: string; markup: string; editable: boolean; roles: { key: string; label: string; kind: string }[] };
const idOf = (r: unknown, key: "template_id" | "clause_id" | "agreement_id") => (r as { data: Record<string, string> }).data[key]!;

describe("templates", () => {
  it("makes one from markup with its parties, and refuses a field for someone who isn't one", async () => {
    as("sam");
    const refused = await runAgreementAction(
      "create_agreement_template",
      { name: "Litigation hold letter", roles: [{ key: "client", label: "Client" }], markup: "# Hold\n\n[[signature:guarantor]]" },
      "chat",
    );
    expect(refused).toMatchObject({ ok: false, error: "invalid" });
    expect((refused as { message: string }).message).toContain("Guarantor");

    const made = await runAgreementAction(
      "create_agreement_template",
      {
        name: "Litigation hold letter",
        category: "other",
        roles: [{ key: "client", label: "Client" }],
        markup: "# Litigation hold\n\nKeep everything about {{Matter.Name}}.\n\n[[signature:client]]",
      },
      "chat",
    );
    expect(made.ok).toBe(true);
    const id = idOf(made, "template_id");
    const got = (await runAgreementAction("get_agreement_template", { template_id: id })) as { data: Template };
    expect(got.data).toMatchObject({ name: "Litigation hold letter", editable: true, roles: [{ key: "client", label: "Client", kind: "signer" }] });
    expect(got.data.markup).toContain("Keep everything about {{Matter.Name}}.");
    expect(got.data.markup).toContain("[[signature:client]]");

    // The same name again is the firm's twice: refused in words.
    expect(await runAgreementAction("create_agreement_template", { name: "litigation HOLD letter", roles: [{ key: "client", label: "Client" }] })).toMatchObject({
      ok: false,
      error: "duplicate",
    });
  });

  it("changes its parties, but keeps one the text still gives fields to", async () => {
    as("sam");
    const id = idOf(
      await runAgreementAction("create_agreement_template", {
        name: "Two-party consent",
        roles: [{ key: "client", label: "Client" }],
        markup: "# Consent\n\n[[signature:client]]",
      }),
      "template_id",
    );
    expect(
      await runAgreementAction("update_agreement_template", {
        template_id: id,
        roles: [
          { key: "client", label: "Client" },
          { key: "spouse", label: "Spouse", kind: "approver" },
        ],
      }),
    ).toMatchObject({ ok: true });
    expect(await runAgreementAction("update_agreement_template", { template_id: id, roles: [{ key: "spouse", label: "Spouse" }] })).toMatchObject({
      ok: false,
      error: "invalid",
    });
    const got = (await runAgreementAction("get_agreement_template", { template_id: id })) as { data: Template };
    expect(got.data.roles.map((r) => [r.key, r.kind])).toEqual([
      ["client", "signer"],
      ["spouse", "approver"],
    ]);
  });

  it("saves the editor's text against its version, refusing a stale save and a starter", async () => {
    as("sam");
    const id = idOf(
      await runAgreementAction("create_agreement_template", { name: "Editor test", roles: [{ key: "client", label: "Client" }], markup: "# Editor test" }),
      "template_id",
    );
    const { rows } = await db.asServer((q) => q.query<{ v: string }>("select md5(content::text) as v from public.agreement_templates where id = $1", [id]));
    const base = rows[0]!.v;
    const doc = markupToDoc("# Editor test\n\nNew words.\n\n[[signature:client]]");
    const saved = await saveTemplateBody(id, JSON.stringify(doc), base);
    expect(saved).toMatchObject({ ok: true, data: { fields: 1 } });
    expect(await saveTemplateBody(id, JSON.stringify(doc), base)).toMatchObject({ ok: false, error: "stale" });

    const starter = await saveTemplateBody(STARTER_ENGAGEMENT, JSON.stringify(doc), "x");
    expect(starter).toMatchObject({ ok: false, error: "forbidden" });
    expect((starter as { message: string }).message).toContain("Duplicate it");
  });

  it("duplicates a starter for the firm under a free name, and only its maker or a lawyer deletes it", async () => {
    as("sam");
    const first = idOf(await runAgreementAction("duplicate_agreement_template", { template_id: STARTER_ENGAGEMENT }), "template_id");
    const second = idOf(await runAgreementAction("duplicate_agreement_template", { template_id: STARTER_ENGAGEMENT }), "template_id");
    const names = await Promise.all(
      [first, second].map(async (id) => ((await runAgreementAction("get_agreement_template", { template_id: id })) as { data: Template }).data.name),
    );
    expect(names).toEqual(["Engagement letter", "Engagement letter (copy)"]);

    expect(await runAgreementAction("update_agreement_template", { template_id: STARTER_ENGAGEMENT, name: "Mine now" })).toMatchObject({
      ok: false,
      error: "forbidden",
    });
    expect(await runAgreementAction("delete_agreement_template", { template_id: STARTER_ENGAGEMENT })).toMatchObject({ ok: false, error: "forbidden" });

    as("priya");
    const refused = await runAgreementAction("delete_agreement_template", { template_id: first });
    expect(refused).toMatchObject({ ok: false, error: "forbidden" });
    expect((refused as { message: string }).message).toContain("whoever made it");
    as("dana");
    expect(await runAgreementAction("delete_agreement_template", { template_id: first })).toMatchObject({ ok: true });
    expect(await runAgreementAction("get_agreement_template", { template_id: first })).toMatchObject({ ok: false, error: "not_found" });
  });

  it("saves an agreement as a template signed as its recipients sign, and makes agreements from its text", async () => {
    as("priya");
    const tid = idOf(
      await runAgreementAction("save_agreement_as_template", { agreement_id: SEED_AGREEMENTS.engagementDraft, name: "Lease engagement", category: "engagement" }),
      "template_id",
    );
    const t = (await runAgreementAction("get_agreement_template", { template_id: tid })) as { data: Template };
    expect(t.data.roles.map((r) => r.key)).toEqual(["client", "firm"]);
    // Values stay with the agreement: the template keeps its variables.
    expect(t.data.markup).toContain("{{Client.Name}}");

    const made = await runAgreementAction("create_agreement", { template_id: tid, client_id: SEED.clients.bellhaven, title: "From the firm's template" });
    expect(made.ok).toBe(true);
    const got = (await runAgreementAction("get_agreement", { agreement_id: idOf(made, "agreement_id") })) as {
      data: { template_name: string; fields: { role: string }[] };
    };
    expect(got.data.template_name).toBe("Lease engagement");
    expect(new Set(got.data.fields.map((f) => f.role))).toEqual(new Set(["client", "firm"]));
  });
});

describe("clauses", () => {
  it("lists Spector's starters and the firm's, searched without accents or case", async () => {
    as("priya");
    const all = await findClauses({});
    expect(all.filter((c) => c.source === "spector")).toHaveLength(10);
    expect((await findClauses({ q: "RETAINER" })).map((c) => c.title)).toContain("Retainer held in trust");
    expect((await findClauses({ category: "conflicts" })).map((c) => c.id)).toEqual([CLAUSE_CONFLICT]);
    const chat = (await runAgreementAction("list_agreement_clauses", { q: "scope" }, "chat")) as { data: { id: string; markup: string }[] };
    expect(chat.data.find((c) => c.id === CLAUSE_SCOPE)?.markup).toContain("{{Client.Name}}");
  });

  it("saves a clause from the editor and from markup, refusing a title the firm already has", async () => {
    as("priya");
    const doc = markupToDoc("## Late payment\n\nBills unpaid after 60 days accrue interest at 1% a month.");
    const saved = await saveClause({ title: "Late payment interest", category: "fees", contentJson: JSON.stringify(doc) });
    expect(saved.ok).toBe(true);
    expect(await saveClause({ title: "late payment INTEREST", category: "fees", contentJson: JSON.stringify(doc) })).toMatchObject({
      ok: false,
      error: "duplicate",
    });
    expect(await saveClause({ title: "", category: "fees", contentJson: JSON.stringify(doc) })).toMatchObject({ ok: false, error: "invalid" });

    // A search's % and _ are the characters themselves, not wildcards.
    expect((await findClauses({ q: "1%" })).map((c) => c.title)).toEqual(["Late payment interest"]);
    expect(await findClauses({ q: "60_days" })).toEqual([]);

    const chat = await runAgreementAction("create_agreement_clause", { title: "Venue", category: "disputes", markup: "Disputes are heard in Cook County." }, "chat");
    expect(chat.ok).toBe(true);
    expect((await findClauses({ q: "cook county" })).map((c) => c.title)).toEqual(["Venue"]);

    // A starter is copied to change.
    const copy = await duplicateClause(CLAUSE_SCOPE);
    expect(copy.ok).toBe(true);
    expect(await runAgreementAction("update_agreement_clause", { clause_id: CLAUSE_SCOPE, title: "Mine" })).toMatchObject({ ok: false, error: "forbidden" });
    expect(await runAgreementAction("delete_agreement_clause", { clause_id: idOf(chat, "clause_id") })).toMatchObject({ ok: true });
  });

  it("moves and takes out a draft's sections by name, as dragging them does", async () => {
    as("sam");
    const id = idOf(
      await runAgreementAction("create_agreement", { template_id: "a9ee0000-0000-4000-8000-000000000005", client_id: SEED.clients.bellhaven, title: "Sections" }),
      "agreement_id",
    );
    const markup = "# NDA\n\n## 1. Term\n\nTwo years.\n\n## 2. Fees\n\nNone, as Section 1 says.\n\n## 3. Notices\n\nIn writing.\n\n[[signature:client]]";
    await runAgreementAction("write_agreement_body", { agreement_id: id, markup }, "chat");
    const move = (input: object) => runAgreementAction("move_agreement_section", { agreement_id: id, ...input }, "chat");
    const headings = async () => {
      const got = (await runAgreementAction("get_agreement", { agreement_id: id })) as { data: { body_text: string } };
      return got.data.body_text.match(/\d\. \w+/g);
    };

    expect(await move({ section: "Notices", before: "Term" })).toMatchObject({ ok: true, data: { renumbered: 3, check: ["Section 1"], fields: 1 } });
    expect(await headings()).toEqual(["1. Notices", "2. Term", "3. Fees"]);
    // After the last section, and still before the signatures.
    expect(await move({ section: "Notices", after: "Fees" })).toMatchObject({ ok: true });
    expect(await headings()).toEqual(["1. Term", "2. Fees", "3. Notices"]);
    expect(await move({ section: "Notices", after: "Fees" })).toMatchObject({ ok: false, error: "invalid", message: "“3. Notices” is already there." });
    expect(await move({ section: "Costs", after: "Fees" })).toMatchObject({
      ok: false,
      error: "invalid",
      message: "No section is called “Costs”. Its sections: “1. Term”, “2. Fees”, “3. Notices”.",
    });
    expect(await move({ section: "Fees" })).toMatchObject({ ok: false, error: "invalid" });
    expect(await move({ section: "Fees", before: "Term", after: "Notices" })).toMatchObject({ ok: false, error: "invalid" });

    expect(await runAgreementAction("remove_agreement_section", { agreement_id: id, section: "Notice" }, "chat")).toMatchObject({
      ok: false,
      error: "invalid",
      message: "No section is called “Notice”. Closest: “3. Notices”.",
    });
    expect(await runAgreementAction("remove_agreement_section", { agreement_id: id, section: "Term" }, "chat")).toMatchObject({
      ok: true,
      data: { section: "1. Term", renumbered: 2, check: ["Section 1"], uncounted: false },
    });
    expect(await headings()).toEqual(["1. Fees", "2. Notices"]);
  });

  it("puts a clause into a draft after a heading, its fields new each time", async () => {
    as("sam");
    const id = idOf(
      await runAgreementAction("create_agreement", {
        template_id: "a9ee0000-0000-4000-8000-000000000005",
        client_id: SEED.clients.bellhaven,
        title: "NDA with a conflict note",
      }),
      "agreement_id",
    );
    await runAgreementAction("write_agreement_body", { agreement_id: id, markup: "# NDA\n\n## Term\n\nTwo years.\n\n## Signatures\n\n[[signature:client]]" }, "chat");
    expect(await runAgreementAction("add_agreement_clause", { agreement_id: id, clause_id: CLAUSE_CONFLICT, after: "Two years" }, "chat")).toMatchObject({ ok: true });
    expect(await runAgreementAction("add_agreement_clause", { agreement_id: id, clause_id: CLAUSE_CONFLICT }, "chat")).toMatchObject({ ok: true });
    expect(await runAgreementAction("add_agreement_clause", { agreement_id: id, clause_id: CLAUSE_CONFLICT, after: "nowhere" }, "chat")).toMatchObject({
      ok: false,
      error: "invalid",
    });
    const got = (await runAgreementAction("get_agreement", { agreement_id: id })) as { data: { body_text: string; fields: { id: string; kind: string }[] } };
    expect(got.data.body_text.indexOf("Conflict of interest")).toBeGreaterThan(got.data.body_text.indexOf("Two years."));
    expect(got.data.body_text.indexOf("Conflict of interest")).toBeLessThan(got.data.body_text.indexOf("Signatures"));
    const boxes = got.data.fields.filter((f) => f.kind === "checkbox");
    expect(boxes).toHaveLength(2);
    expect(new Set(got.data.fields.map((f) => f.id)).size).toBe(got.data.fields.length);
  });
});
