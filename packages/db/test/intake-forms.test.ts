import { randomUUID } from "node:crypto";
import { FORM_TEMPLATES } from "@spector/core/intake";
import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, createUser, type TestPg } from "./harness";

// Phase 3: a firm's own intake forms. A synthetic firm; every name is invented.
const OWNER = "00000000-0000-4000-8000-0000000006b1"; // Fenwick & Doyle: owner
const LAWYER = "00000000-0000-4000-8000-0000000006b2"; // attorney
const RIVAL = "00000000-0000-4000-8000-0000000006b3"; // another firm's owner

let db: TestPg;
let firm: string;
let theirs: string;
const family = FORM_TEMPLATES.find((t) => t.area === "family")!;
const content = { ask: family.ask, questions: family.questions };

/** As the member, and kept (asUser rolls back). */
async function commitAs<T>(who: string, sql: string, params: unknown[] = []): Promise<T> {
  let row!: T;
  await db.transaction(async (tx) => {
    await tx.exec("set local role authenticated");
    await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [who]);
    row = (await tx.query<T>(sql, params)).rows[0]!;
  });
  return row;
}
type Form = { id: string; seen: string };
const SEEN = "id, to_jsonb(updated_at) #>> '{}' as seen";
const make = (name: string, draft: unknown = content, who = OWNER, general = false) =>
  commitAs<Form>(who, `insert into public.intake_forms (workspace_id, name, practice_area, general, draft) values ($1, $2, null, $3, $4) returning ${SEEN}`, [firm, name, general, JSON.stringify(draft)]);
const publish = (f: Form, who = OWNER) => commitAs<{ v: string }>(who, "select public.publish_intake_form($1, $2) as v", [f.id, f.seen]).then((r) => r.v);
const one = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0]!;
/** A new inquiry with its answers, as the server sends both. */
const inquire = (version: string | null, answers: unknown = [], roles: unknown = {}) =>
  db.transaction(async (tx) => {
    const id = randomUUID();
    await tx.query("select public.submit_intake('fenwick-doyle', $1, 'person', $2, 'leah@example.com', null, 'The heat is off.', '{Brightwater LLC}')", [id, `Leah ${id.slice(0, 6)}`]);
    await tx.query("select public.keep_intake_answers($1, $2, $3, $4)", [id, version, JSON.stringify(answers), JSON.stringify(roles)]);
    return id;
  });

beforeAll(async () => {
  db = await createTestDb();
  await createUser(db, OWNER, "owner@fenwickdoyle.example");
  await createUser(db, LAWYER, "lawyer@fenwickdoyle.example");
  await createUser(db, RIVAL, "owner@brooklegal.example");
  firm = (await one<{ id: string }>("insert into public.workspaces (kind, name, created_by) values ('org', 'Fenwick & Doyle', $1) returning id", [OWNER])).id;
  theirs = (await one<{ id: string }>("insert into public.workspaces (kind, name, created_by) values ('org', 'Brook Legal', $1) returning id", [RIVAL])).id;
  await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney')", [firm, LAWYER]);
  await db.query(
    `insert into public.brand_kits (workspace_id, stage, color, font, portal_address, sender_name, updated_by) values ($1, 'published', '#2457f5', 'inter', 'fenwick-doyle', 'Fenwick & Doyle', $2)`,
    [firm, OWNER],
  );
}, 120_000);

describe("the firm's forms", () => {
  it("are made by its owners and admins, read by everyone there, and seen by no other firm", async () => {
    const f = await make("Family law");
    await expect(make("Not theirs", content, LAWYER)).rejects.toThrow(/row-level security/);
    const seen = (who: string) => asUser(db, who, (tx) => tx.query("select 1 from public.intake_forms where id = $1", [f.id])).then((r) => r.rows.length);
    expect([await seen(LAWYER), await seen(RIVAL)]).toEqual([1, 0]);
    await expect(commitAs(RIVAL, "insert into public.intake_forms (workspace_id, name, draft) values ($1, 'Ours', $2) returning id", [firm, JSON.stringify(content)])).rejects.toThrow(/row-level security/);
    await expect(commitAs(OWNER, "update public.intake_forms set live_id = $2 where id = $1 returning id", [f.id, randomUUID()])).rejects.toThrow(/permission denied/);
    await expect(commitAs(OWNER, "delete from public.intake_forms where id = $1 returning id", [f.id])).rejects.toThrow(/permission denied/);
    await expect(commitAs(OWNER, "insert into public.intake_form_versions (form_id, workspace_id, name, content) values ($1, $2, 'x', $3) returning id", [f.id, firm, JSON.stringify(content)])).rejects.toThrow(/permission denied/);
    await expect(make("family LAW")).rejects.toThrow(/intake_forms_name_idx/);
    await make("General", content, OWNER, true);
    await expect(make("Another general", content, OWNER, true)).rejects.toThrow(/intake_forms_general_idx/);
  });

  it("publish what's there now, once it's finished, and only what the page last saw", async () => {
    const f = await make("Tenants", { ask: { label: "", help: "" }, questions: [] });
    await expect(publish(f)).rejects.toThrow(/isn't finished/);
    const saved = await commitAs<Form>(OWNER, `update public.intake_forms set draft = $2 where id = $1 returning ${SEEN}`, [f.id, JSON.stringify(content)]);
    await expect(publish(f)).rejects.toThrow(/Someone else changed this form/);
    await expect(publish(saved, LAWYER)).rejects.toThrow(/An owner or an admin/);
    await expect(publish(saved, RIVAL)).rejects.toThrow(/isn't there any more/);
    const first = await publish(saved);
    const later = await commitAs<Form>(OWNER, `update public.intake_forms set draft = jsonb_set(draft, '{ask,label}', '"What now?"') where id = $1 returning ${SEEN}`, [f.id]);
    expect(await one("select v.content #>> '{ask,label}' as said from public.intake_forms x join public.intake_form_versions v on v.id = x.live_id where x.id = $1", [f.id])).toEqual({ said: family.ask.label });
    const second = await publish(later);
    expect(second).not.toBe(first);
    expect((await db.query<{ summary: string }>("select summary from public.audit_events where target_type = 'intake_form' and target_id = $1 order by id", [f.id])).rows.map((r) => r.summary)).toEqual([
      "Made the intake form Tenants",
      "Published the intake form Tenants",
      "Published the intake form Tenants",
    ]);
  });

  it("are turned off and deleted, and their names used again", async () => {
    const f = await make("Leases");
    await publish(f);
    await commitAs(OWNER, "select public.unpublish_intake_form($1)", [f.id]);
    expect(await one("select live_id from public.intake_forms where id = $1", [f.id])).toEqual({ live_id: null });
    await expect(commitAs(LAWYER, "select public.delete_intake_form($1)", [f.id])).rejects.toThrow(/An owner or an admin/);
    await commitAs(OWNER, "select public.delete_intake_form($1)", [f.id]);
    await expect(commitAs(OWNER, "select public.delete_intake_form($1)", [f.id])).rejects.toThrow(/isn't there any more/);
    expect((await make("Leases")).id).not.toBe(f.id);
  });

  it("stop at 40", async () => {
    const had = (await one<{ n: number }>("select count(*)::int as n from public.intake_forms where workspace_id = $1", [theirs])).n;
    await db.query("insert into public.intake_forms (workspace_id, name, draft) select $1, 'Form ' || n, $2 from generate_series(1, $3) n", [theirs, JSON.stringify(content), 40 - had]);
    await expect(db.query("insert into public.intake_forms (workspace_id, name, draft) values ($1, 'One more', $2)", [theirs, JSON.stringify(content)])).rejects.toThrow(/40 forms/);
  });

  it("take every ready-made form, and refuse what the app's own rules would", async () => {
    const ok = async (form: unknown, whole = true) => (await one<{ ok: boolean }>("select private.intake_form_ok($1, $2) as ok", [JSON.stringify(form), whole])).ok;
    for (const t of FORM_TEMPLATES) expect(await ok({ ask: t.ask, questions: t.questions }), t.name).toBe(true);
    const ask = { label: "What?", help: "" };
    const about = { id: "about", type: "one", label: "About?", options: ["Renting", "Buying"] };
    const side = { id: "side", type: "yesno", label: "Yours?", when: { question: "about", is: "Renting" } };
    expect(await ok({ ask, questions: [about, side, { id: "n", type: "short", label: "Q", when: { question: "side", is: "No" } }] })).toBe(true);
    for (const questions of [
      [side, about],
      [about, { ...side, when: { question: "about", is: "Leasing" } }],
      [{ ...about, options: ["Only"] }],
      [{ ...about, options: ["One", 2] }],
      [about, about],
      [{ id: "a", type: "file", label: "Q" }],
      [{ id: "a", type: "short", label: " " }],
      ["a"],
      Array.from({ length: 21 }, (_, i) => ({ id: `q${i}`, type: "short", label: "Q" })),
    ])
      expect(await ok({ ask, questions }), JSON.stringify(questions).slice(0, 80)).toBe(false);
    expect(await ok({ ask: { label: " " }, questions: [] })).toBe(false);
    expect(await ok({ ask: { label: " " }, questions: [] }, false)).toBe(true);
    for (const bad of [[], null, "x", { ask }, { questions: [] }]) expect(await ok(bad, false)).toBe(false);
  });
});

describe("what they answered", () => {
  const answers = [{ id: "kids", type: "yesno", question: "Do you have children together under 18?", answer: ["Yes"] }];

  it("is kept on the inquiry with the form it was, whatever the firm does to the form next", async () => {
    const f = await make("Custody");
    const version = await publish(f);
    await commitAs(OWNER, "select public.delete_intake_form($1)", [f.id]);
    const id = await inquire(version, answers, { "Brightwater LLC": "My landlord" });
    const kept = "select form_name, answers, party_roles from public.intake_inquiries where id = $1";
    expect(await one(kept, [id])).toEqual({ form_name: "Custody", answers, party_roles: { "Brightwater LLC": "My landlord" } });
    expect((await asUser(db, OWNER, (tx) => tx.query(kept, [id]))).rows).toHaveLength(1);
    expect((await asUser(db, RIVAL, (tx) => tx.query(kept, [id]))).rows).toHaveLength(0);
  });

  it("gives the lead it made the form's kind of law, and changes nothing on a client the firm already had", async () => {
    const f = await make("Divorce");
    await db.query("update public.intake_forms set practice_area = 'Family law' where id = $1", [f.id]);
    const version = await publish({ ...f, seen: (await one<Form>(`select ${SEEN} from public.intake_forms where id = $1`, [f.id])).seen });
    const area = "select c.practice_area from public.clients c join public.intake_inquiries i on i.client_id = c.id where i.id = $1";
    expect(await one(area, [await inquire(version, answers)])).toEqual({ practice_area: "Family law" });
    expect(await one(area, [await inquire(null)])).toEqual({ practice_area: null });
    const had = (await one<{ id: string }>("insert into public.clients (workspace_id, kind, name, created_by) values ($1, 'person', 'Cleo Dane', $2) returning id", [firm, OWNER])).id;
    const { token } = (await commitAs<{ r: { token: string } }>(OWNER, "select public.send_intake_form($1, $2) as r", [had, f.id])).r;
    await db.transaction(async (tx) => {
      const id = randomUUID();
      await tx.query("select public.answer_intake_link('fenwick-doyle', $1, $2, 'The heat is off.', '{}')", [token, id]);
      await tx.query("select public.keep_intake_answers($1, $2, $3, '{}')", [id, version, JSON.stringify(answers)]);
    });
    expect(await one("select practice_area from public.clients where id = $1", [had])).toEqual({ practice_area: null });
  });

  it("is taken once, as the inquiry is made, and from the server alone", async () => {
    const plain = await inquire(null, answers, {});
    expect(await one("select form_name, answers from public.intake_inquiries where id = $1", [plain])).toEqual({ form_name: null, answers: [] });
    await expect(db.query("select public.keep_intake_answers($1, null, '[]', '{}')", [plain])).rejects.toThrow(/as an inquiry is made/);
    await expect(commitAs(OWNER, "select public.keep_intake_answers($1, null, '[]', '{}')", [plain])).rejects.toThrow(/only the server/);
    const rival = await one<{ id: string }>("insert into public.intake_form_versions (form_id, workspace_id, name, content) select id, workspace_id, name, draft from public.intake_forms where workspace_id = $1 limit 1 returning id", [theirs]);
    await expect(inquire(rival.id, answers)).rejects.toThrow(/isn't this firm's/);
  });
});

describe("a form sent to a client", () => {
  const client = async (name: string) =>
    (await one<{ id: string }>("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'person', $2, 'lead', $3) returning id", [firm, name, OWNER])).id;
  const send = (id: string, form: string | null, who = LAWYER) => commitAs<{ l: { token: string } }>(who, "select public.send_intake_form($1, $2) as l", [id, form]).then((r) => r.l.token);
  const opens = async (token: string) => (await one<{ l: { form: string | null } }>("select public.intake_link('fenwick-doyle', $1) as l", [token])).l.form;

  it("is one of the firm's live ones, or Spector's own", async () => {
    const f = await make("Wills");
    const leah = await client("Leah Brandt");
    await expect(send(leah, f.id)).rejects.toThrow(/isn't live any more/);
    await publish(f);
    expect(await opens(await send(leah, f.id))).toBe(f.id);
    expect(await opens(await send(leah, null))).toBeNull();
    // As the app called it before this migration.
    const old = await commitAs<{ l: { token: string } }>(LAWYER, "select public.send_intake_form($1) as l", [leah]);
    expect(await opens(old.l.token)).toBeNull();
    const other = await one<{ id: string }>("select id from public.intake_forms where workspace_id = $1 limit 1", [theirs]);
    await expect(send(leah, other.id)).rejects.toThrow(/isn't live any more/);
  });
});
