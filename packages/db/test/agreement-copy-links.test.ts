import { markupToDoc } from "@spector/core/agreements";
import { beforeAll, describe, expect, it } from "vitest";
import type { Queryable } from "../src/types";
import { createTestDb, createUser, testSpectorDb, type TestPg } from "./harness";

/*
 * A signed copy for people only copied in (Agreements, slice 24): when the last person signs, each outside person
 * copied in gets a link of their own in the Outbox. It opens the copy for outsiders and nothing else: it can't sign,
 * decline or open the signing page, and it never shows the trail, an address, the firm's approver or who else was
 * copied. Hale & Ortiz LLP is synthetic; every name is invented.
 */
const RACHEL = "00000000-0000-4000-8000-0000000000c1"; // owner
const PRIYA = "00000000-0000-4000-8000-0000000000c2"; // paralegal, off the walled matter
const SAM = "00000000-0000-4000-8000-0000000000c3"; // attorney

let db: TestPg;
let firm: string;
let acme: string;
let bluefin: string;
let walledMatter: string;

async function one<T>(sql: string, params: unknown[] = [], on: Queryable = db): Promise<T> {
  const r = await on.query<T>(sql, params);
  return r.rows[0]!;
}
const id = async (sql: string, params: unknown[], on: Queryable = db) => (await one<{ id: string }>(sql, params, on)).id;
const asUser = <T>(user: string, fn: (tx: Queryable) => Promise<T>) => testSpectorDb(db).asMember(user, fn);

async function refused(p: Promise<unknown>): Promise<Error & { code?: string; hint?: string }> {
  return p.then(
    () => {
      throw new Error("expected a refusal");
    },
    (e: Error & { code?: string; hint?: string }) => e,
  );
}

const BODY = "# Engagement\n\nFor {{Client.Name}}.\n\n[[signature:client]] [[date:client]]\n\n[[signature:firm]]";

const PEOPLE: [string, string, string | null, string][] = [
  ["Ada Moss", "ada@acme.example", "client", "signer"],
  ["Rachel Lee", "rachel.lee@haleortiz.example", "firm", "signer"],
  ["Priya Shah", "priya.shah@haleortiz.example", null, "approver"],
  ["Omar Reyes", "omar@acmecounsel.example", null, "cc"],
  ["Lena Park", "lena@acme.example", null, "cc"],
  ["Sam Ortiz", "sam.ortiz@haleortiz.example", null, "cc"],
];

/** A sent agreement, unordered, as SAM sends it. */
async function sent(opts: { matter?: string; client?: string; people?: typeof PEOPLE; by?: string } = {}) {
  const by = opts.by ?? SAM;
  const ag = await asUser(by, async (tx) => {
    const ag = await id(
      `insert into public.agreements (workspace_id, client_id, matter_id, title, content, variables, signing_order)
       values ($1, $2, $3, 'Engagement letter', $4::jsonb, '{"Client.Name": "Acme Corp"}'::jsonb, false) returning id`,
      [firm, opts.client ?? acme, opts.matter ?? null, JSON.stringify(markupToDoc(BODY))],
      tx,
    );
    let n = 0;
    for (const [name, email, roleKey, role] of opts.people ?? PEOPLE) {
      n += 1;
      await tx.query(
        `insert into public.agreement_recipients (agreement_id, workspace_id, name, email, role, role_key, signing_order)
         values ($1, $2, $3, $4, $5, $6, $7)`,
        [ag, firm, name, email, role, roleKey, n],
      );
    }
    return ag;
  });
  await asUser(by, (tx) => tx.query("select public.send_agreement($1)", [ag]));
  return ag;
}

async function requestToken(ag: string, email: string): Promise<string> {
  const m = await one<{ link_path: string }>(
    "select link_path from public.agreement_outbox where agreement_id = $1 and to_email = $2 and kind = 'request' order by created_at desc limit 1",
    [ag, email],
  );
  return m.link_path.replace("/sign/", "");
}

const sign = (token: string, values: object) =>
  db.query("select public.agreement_sign($1, $2::jsonb, true, '203.0.113.9', 'Test browser')", [token, JSON.stringify(values)]);

/** Everyone signs: Ada, Rachel (signing in Spector through her own link) and Priya approving, when she's on it. */
async function complete(ag: string, approver = true) {
  await sign(await requestToken(ag, "ada@acme.example"), { "signature-client-1": { method: "typed", text: "Ada Moss" } });
  await sign(await requestToken(ag, "rachel.lee@haleortiz.example"), { "signature-firm-1": { method: "typed", text: "Rachel Lee" } });
  if (approver) await sign(await requestToken(ag, "priya.shah@haleortiz.example"), {});
}

const copies = (ag: string, on: Queryable = db) =>
  on.query<{ to_email: string; link_path: string | null }>(
    "select to_email, link_path from public.agreement_outbox where agreement_id = $1 and kind = 'completed' order by to_email",
    [ag],
  );

const openCopy = (token: string) => one<{ r: Record<string, any> | null }>("select public.agreement_copy($1) as r", [token]).then((x) => x.r);

beforeAll(async () => {
  db = await createTestDb();
  await createUser(db, RACHEL, "rachel.lee@haleortiz.example");
  await createUser(db, PRIYA, "priya.shah@haleortiz.example");
  await createUser(db, SAM, "sam.ortiz@haleortiz.example");
  firm = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id", [RACHEL]);
  await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'paralegal'), ($1, $3, 'attorney')", [firm, PRIYA, SAM]);
  acme = await id("insert into public.clients (workspace_id, kind, name, created_by) values ($1, 'organization', 'Acme Corp', $2) returning id", [firm, RACHEL]);
  bluefin = await id("insert into public.clients (workspace_id, kind, name, created_by) values ($1, 'organization', 'Bluefin Ltd', $2) returning id", [firm, RACHEL]);
  walledMatter = await id(
    "insert into public.matters (workspace_id, client_id, number, name, access, lead_id, created_by) values ($1, $2, '2002.001', 'Bluefin acquisition', 'walled', $3, $3) returning id",
    [firm, bluefin, RACHEL],
  );
}, 60_000);

describe("a copy link for each outside person copied in", () => {
  it("is only made when the last person signs, and only for people outside the firm", async () => {
    const ag = await sent();
    const none = await db.query<{ n: number }>(
      "select count(*)::int as n from public.agreement_recipients where agreement_id = $1 and copy_token_hash is not null",
      [ag],
    );
    expect(none.rows[0]!.n).toBe(0);
    await complete(ag);

    const out = await copies(ag);
    // Ada's signing link opens her signed copy; Omar and Lena, only copied in, get links of their own. Sam, at the
    // firm, reads it in Spector, so nothing is queued for him.
    expect(out.rows.map((m) => m.to_email)).toEqual(["ada@acme.example", "lena@acme.example", "omar@acmecounsel.example"]);
    expect(out.rows[0]!.link_path).toMatch(/^\/sign\/[0-9a-f]{64}$/);
    expect(out.rows[1]!.link_path).toMatch(/^\/copy\/[0-9a-f]{64}$/);
    expect(out.rows[2]!.link_path).toMatch(/^\/copy\/[0-9a-f]{64}$/);
    expect(out.rows[1]!.link_path).not.toBe(out.rows[2]!.link_path);
    const sam = await one<{ copy_token_hash: string | null }>(
      "select copy_token_hash from public.agreement_recipients where agreement_id = $1 and email = 'sam.ortiz@haleortiz.example'",
      [ag],
    );
    expect(sam.copy_token_hash).toBeNull();
  });

  it("opens the copy for outsiders: who signed, no addresses, no trail, no firm approver, nobody else copied", async () => {
    const ag = await sent();
    await complete(ag);
    const token = (await copies(ag)).rows.find((m) => m.to_email === "omar@acmecounsel.example")!.link_path!.replace("/copy/", "");
    const copy = await openCopy(token);
    expect(copy).not.toBeNull();
    expect(copy!.agreement).toMatchObject({ id: ag, title: "Engagement letter", status: "completed", client_name: "Acme Corp" });
    expect(copy!.agreement.content_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(copy!.agreement.sent_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(copy!.firm).toMatchObject({ name: "Hale & Ortiz LLP" });
    expect((copy!.agreement.recipients as { name: string }[]).map((r) => r.name)).toEqual(["Ada Moss", "Rachel Lee"]);
    expect((copy!.agreement.values as { field_id: string }[]).map((v) => v.field_id).sort()).toEqual([
      "date-client-1",
      "signature-client-1",
      "signature-firm-1",
    ]);
    const text = JSON.stringify(copy);
    for (const hidden of ["@", "203.0.113.9", "Test browser", "Priya", "Omar", "Lena", "Sam Ortiz", walledMatter]) {
      expect(text).not.toContain(hidden);
    }
    expect(copy!.agreement).not.toHaveProperty("events");
  });

  it("can't sign, decline, open the signing page or be marked viewed", async () => {
    const ag = await sent();
    await complete(ag);
    const token = (await copies(ag)).rows.find((m) => m.to_email === "lena@acme.example")!.link_path!.replace("/copy/", "");
    expect((await one<{ r: unknown }>("select public.agreement_for_signing($1) as r", [token])).r).toBeNull();
    expect((await refused(sign(token, {}))).hint).toBe("signing_not_found");
    await refused(db.query("select public.agreement_decline($1, 'no', null, null)", [token]));
    await db.query("select public.agreement_signing_viewed($1, null, null)", [token]).catch(() => undefined);
    const lena = await one<{ status: string; viewed_at: string | null }>(
      "select status, viewed_at from public.agreement_recipients where agreement_id = $1 and email = 'lena@acme.example'",
      [ag],
    );
    expect(lena.viewed_at).toBeNull();
    // A signer's link is no copy link either.
    expect(await openCopy(await requestToken(ag, "ada@acme.example"))).toBeNull();
    expect(await openCopy("f".repeat(64))).toBeNull();
    expect(await openCopy("not a token")).toBeNull();
  });

  it("closes when the agreement goes to the trash", async () => {
    const ag = await sent();
    await complete(ag);
    const token = (await copies(ag)).rows.find((m) => m.to_email === "lena@acme.example")!.link_path!.replace("/copy/", "");
    expect(await openCopy(token)).not.toBeNull();
    await db.query("update public.agreements set deleted_at = now() where id = $1", [ag]);
    expect(await openCopy(token)).toBeNull();
  });

  it("is the server's alone: a member or a visitor can't open a copy by its token", async () => {
    const ag = await sent();
    await complete(ag);
    const token = (await copies(ag)).rows.find((m) => m.to_email === "lena@acme.example")!.link_path!.replace("/copy/", "");
    const e = await refused(asUser(SAM, (tx) => tx.query("select public.agreement_copy($1)", [token])));
    expect(e.code).toBe("42501");
    const anon = await one<{ ok: boolean }>("select has_function_privilege('anon', 'public.agreement_copy(text)', 'execute') as ok");
    expect(anon.ok).toBe(false);
    const issue = await one<{ ok: boolean }>(
      "select has_function_privilege('authenticated', 'private.agreement_issue_copy_links(public.agreements)', 'execute') as ok",
    );
    expect(issue.ok).toBe(false);
  });

  it("is never a member's to write: cleared on insert, refused on update", async () => {
    const chosen = "a".repeat(64);
    const ag = await asUser(SAM, async (tx) => {
      const ag = await id(
        `insert into public.agreements (workspace_id, client_id, title, content, variables, signing_order)
         values ($1, $2, 'Engagement letter', $3::jsonb, '{"Client.Name": "Acme Corp"}'::jsonb, false) returning id`,
        [firm, acme, JSON.stringify(markupToDoc(BODY))],
        tx,
      );
      await tx.query(
        `insert into public.agreement_recipients (agreement_id, workspace_id, name, email, role, signing_order, copy_token_hash)
         values ($1, $2, 'Omar Reyes', 'omar@acmecounsel.example', 'cc', 1, encode(sha256(convert_to($3, 'UTF8')), 'hex'))`,
        [ag, firm, chosen],
        tx,
      );
      return ag;
    });
    const omar = await one<{ copy_token_hash: string | null }>("select copy_token_hash from public.agreement_recipients where agreement_id = $1", [ag]);
    expect(omar.copy_token_hash).toBeNull();
    const e = await refused(
      asUser(SAM, (tx) =>
        tx.query("update public.agreement_recipients set copy_token_hash = encode(sha256(convert_to($2, 'UTF8')), 'hex') where agreement_id = $1", [ag, chosen]),
      ),
    );
    expect(e.code).toBe("42501");
  });

  it("only someone copied in holds one", async () => {
    const ag = await sent();
    const e = await refused(
      db.query("update public.agreement_recipients set copy_token_hash = 'x' where agreement_id = $1 and email = 'ada@acme.example'", [ag]),
    );
    expect(e.message).toContain("agreement_recipients_copy_link_cc");
  });

  it("is walled: a colleague off the matter sees no copy message, link or recipient", async () => {
    // Rachel leads the walled matter; Priya isn't on it, so she isn't on the agreement either.
    const ag = await sent({ matter: walledMatter, client: bluefin, by: RACHEL, people: PEOPLE.filter(([name]) => name !== "Priya Shah" && name !== "Sam Ortiz") });
    await complete(ag, false);
    expect((await copies(ag)).rows.filter((m) => m.link_path?.startsWith("/copy/"))).toHaveLength(2);
    const priya = await asUser(PRIYA, async (tx) => ({
      outbox: (await copies(ag, tx)).rows,
      recipients: (await tx.query("select id from public.agreement_recipients where agreement_id = $1", [ag])).rows,
    }));
    expect(priya).toEqual({ outbox: [], recipients: [] });
    const rachel = await asUser(RACHEL, (tx) => copies(ag, tx));
    expect(rachel.rows.filter((m) => m.link_path?.startsWith("/copy/"))).toHaveLength(2);
  });
});
