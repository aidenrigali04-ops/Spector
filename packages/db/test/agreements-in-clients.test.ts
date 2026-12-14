import { markupToDoc } from "@spector/core/agreements";
import { beforeAll, describe, expect, it } from "vitest";
import type { Queryable } from "../src/types";
import { createTestDb, createUser, testSpectorDb, type TestPg } from "./harness";

/*
 * A signed agreement lands in Clients (Agreements, slice 7): once everyone has signed, it's on the timeline of its
 * client, its matter and the people at the client who signed it, dated when it completed, and only for whoever can
 * see it. Hale & Ortiz LLP is synthetic; every name is invented.
 */
const RACHEL = "00000000-0000-4000-8000-0000000000d1"; // owner, on the walled matter's team
const PRIYA = "00000000-0000-4000-8000-0000000000d2"; // paralegal, off it

let db: TestPg;
let firm: string;
let acme: string;
let ada: string;
let ben: string;
let general: string;
let walled: string;

async function one<T>(sql: string, params: unknown[] = [], on: Queryable = db): Promise<T> {
  const r = await on.query<T>(sql, params);
  return r.rows[0]!;
}
const id = async (sql: string, params: unknown[], on: Queryable = db) => (await one<{ id: string }>(sql, params, on)).id;
const asUser = <T>(user: string, fn: (tx: Queryable) => Promise<T>) => testSpectorDb(db).asMember(user, fn);

const BODY = "# Engagement\n\nFor {{Client.Name}}.\n\n[[signature:client]]";

/** An agreement Rachel sends to Ada, on `matter`, signed by Ada when `sign` is set. */
async function agreement(opts: { matter: string | null; sign: boolean; send?: boolean; title?: string; cc?: string }): Promise<string> {
  const ag = await asUser(RACHEL, async (tx) => {
    const made = await id(
      `insert into public.agreements (workspace_id, client_id, matter_id, title, content, variables, value_cents, currency)
       values ($1, $2, $3, $4, $5::jsonb, '{"Client.Name": "Acme Corp"}'::jsonb, 500000, 'USD') returning id`,
      [firm, acme, opts.matter, opts.title ?? "Engagement letter", JSON.stringify(markupToDoc(BODY))],
      tx,
    );
    await tx.query(
      `insert into public.agreement_recipients (agreement_id, workspace_id, name, email, role, role_key, signing_order, person_id)
       values ($1, $2, 'Ada Moss', 'ada@acme.example', 'signer', 'client', 1, $3)`,
      [made, firm, ada],
    );
    if (opts.cc)
      await tx.query(
        `insert into public.agreement_recipients (agreement_id, workspace_id, name, email, role, signing_order, person_id)
         values ($1, $2, 'Ben Ruiz', 'ben@acme.example', 'cc', 2, $3)`,
        [made, firm, opts.cc],
      );
    if (opts.send !== false) await tx.query("select public.send_agreement($1)", [made]);
    return made;
  });
  if (opts.sign) {
    const link = await one<{ link_path: string }>("select link_path from public.agreement_outbox where agreement_id = $1 and kind = 'request'", [ag]);
    await db.query("select public.agreement_sign($1, $2::jsonb, true, '203.0.113.9', 'Test browser')", [
      link.link_path.replace("/sign/", ""),
      JSON.stringify({ "signature-client-1": { method: "typed", text: "Ada Moss" } }),
    ]);
  }
  return ag;
}

type Item = { key: string; kind: string; by_id: string | null; title: string; matter_id: string | null; person_id: string | null; data: Record<string, unknown> };
const timeline = (user: string, object: string, record: string, kinds: string[] | null = null) =>
  asUser(user, (tx) =>
    tx
      .query<Item>("select key, kind, by_id, title, matter_id, person_id, data from public.timeline($1, $2, kinds => $3::text[])", [object, record, kinds])
      .then((r) => r.rows),
  );
const agreementsOn = async (user: string, object: string, record: string) =>
  (await timeline(user, object, record)).filter((i) => i.kind === "agreement").map((i) => i.key);

beforeAll(async () => {
  db = await createTestDb();
  await createUser(db, RACHEL, "rachel.lee@haleortiz.example");
  await createUser(db, PRIYA, "priya.shah@haleortiz.example");
  firm = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id", [RACHEL]);
  await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'paralegal')", [firm, PRIYA]);
  acme = await id("insert into public.clients (workspace_id, kind, name, created_by) values ($1, 'organization', 'Acme Corp', $2) returning id", [firm, RACHEL]);
  ada = await id(
    "insert into public.people (workspace_id, client_id, first_name, last_name, email, created_by) values ($1, $2, 'Ada', 'Moss', 'ada@acme.example', $3) returning id",
    [firm, acme, RACHEL],
  );
  const matter = (number: string, name: string, access: string) =>
    id(
      "insert into public.matters (workspace_id, client_id, number, name, access, lead_id, created_by) values ($1, $2, $3, $4, $5, $6, $6) returning id",
      [firm, acme, number, name, access, RACHEL],
    );
  ben = await id(
    "insert into public.people (workspace_id, client_id, first_name, last_name, email, created_by) values ($1, $2, 'Ben', 'Ruiz', 'ben@acme.example', $3) returning id",
    [firm, acme, RACHEL],
  );
  general = await matter("5001.001", "Acme general", "open");
  walled = await matter("5001.002", "Acme investigation", "walled");
}, 60_000);

describe("a signed agreement in Clients", () => {
  it("is on its client, its matter and the person who signed it, as it completed", async () => {
    const ag = await agreement({ matter: general, sign: true });
    const key = `agreement:${ag}`;
    for (const [object, record] of [
      ["client", acme],
      ["matter", general],
      ["person", ada],
    ] as const) {
      expect(await agreementsOn(PRIYA, object, record)).toContain(key);
    }
    const [item] = (await timeline(RACHEL, "client", acme, ["agreement"])).filter((i) => i.key === key);
    const completed = await one<{ completed_at: string; content_hash: string }>("select completed_at, content_hash from public.agreements where id = $1", [ag]);
    expect(item).toMatchObject({
      by_id: RACHEL,
      title: "Engagement letter",
      matter_id: general,
      person_id: ada,
      data: { signers: ["Ada Moss"], value_cents: 500000, currency: "USD", hash: completed.content_hash },
    });
  });

  it("isn't on the timeline of someone who was only sent a copy", async () => {
    const ag = await agreement({ matter: general, sign: true, title: "Copied engagement", cc: ben });
    expect(await agreementsOn(RACHEL, "person", ada)).toContain(`agreement:${ag}`);
    expect(await agreementsOn(RACHEL, "person", ben)).not.toContain(`agreement:${ag}`);
  });

  it("isn't there before everyone has signed", async () => {
    const draft = await agreement({ matter: general, sign: false, send: false });
    const out = await agreement({ matter: general, sign: false });
    const on = await agreementsOn(RACHEL, "client", acme);
    expect(on).not.toContain(`agreement:${draft}`);
    expect(on).not.toContain(`agreement:${out}`);
  });

  it("stays behind its matter's wall", async () => {
    const ag = await agreement({ matter: walled, sign: true, title: "Investigation engagement" });
    expect(await agreementsOn(RACHEL, "client", acme)).toContain(`agreement:${ag}`);
    expect(await agreementsOn(PRIYA, "client", acme)).not.toContain(`agreement:${ag}`);
    expect(await agreementsOn(PRIYA, "person", ada)).not.toContain(`agreement:${ag}`);
  });

  it("is its own kind to filter by, and goes when the agreement is deleted", async () => {
    const ag = await agreement({ matter: null, sign: true, title: "Retainer" });
    const only = await timeline(RACHEL, "client", acme, ["agreement"]);
    expect(only.length).toBeGreaterThan(0);
    expect(new Set(only.map((i) => i.kind))).toEqual(new Set(["agreement"]));
    expect(only.find((i) => i.key === `agreement:${ag}`)?.matter_id).toBeNull();
    await db.query("update public.agreements set deleted_at = now() where id = $1", [ag]);
    expect(await agreementsOn(RACHEL, "client", acme)).not.toContain(`agreement:${ag}`);
  });
});
