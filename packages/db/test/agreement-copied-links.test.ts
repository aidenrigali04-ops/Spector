import { markupToDoc } from "@spector/core/agreements";
import { beforeAll, describe, expect, it } from "vitest";
import type { Queryable } from "../src/types";
import { createTestDb, createUser, testSpectorDb, type TestPg } from "./harness";

/*
 * A signed copy for everyone copied in (Agreements, Slice 24): when the last person signs, each person outside the
 * firm who was copied gets a link of their own, in the Outbox. It opens the signed copy and nothing else: it can't
 * sign or decline, and the page lists only who signed, with no addresses, no trail, and nobody else who was copied. A
 * colleague copied in gets no link, and a colleague walled off the matter sees none of it. Hale & Ortiz LLP is
 * synthetic; every name is invented.
 */
const RACHEL = "00000000-0000-4000-8000-0000000000c1"; // owner
const PRIYA = "00000000-0000-4000-8000-0000000000c2"; // paralegal, off the walled matter
const SAM = "00000000-0000-4000-8000-0000000000c3"; // attorney

let db: TestPg;
let firm: string;
let acme: string;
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

const BODY = "# Engagement\n\nFor {{Client.Name}}.\n\n[[signature:client]]\n\n[[signature:firm]]";
type Recipient = [name: string, email: string, roleKey: string | null, role: string];
const ADA: Recipient = ["Ada Moss", "ada@acme.example", "client", "signer"];
const SAM_SIGNS: Recipient = ["Sam Ortiz", "sam.ortiz@haleortiz.example", "firm", "signer"];
const BO: Recipient = ["Bo Reyes", "bo@acme.example", null, "cc"];
const CY: Recipient = ["Cy Lam", "CY@counsel.example", null, "cc"];
const PRIYA_COPIED: Recipient = ["Priya Shah", "priya.shah@haleortiz.example", null, "cc"];

/** Sent by Sam, signed by nobody yet: Ada for the client, then Sam for the firm. */
async function sent(recipients: Recipient[], matter: string | null = null): Promise<string> {
  const ag = await asUser(SAM, async (tx) => {
    const ag = await id(
      `insert into public.agreements (workspace_id, client_id, matter_id, title, content, variables, signing_order)
       values ($1, $2, $3, 'Engagement letter', $4::jsonb, '{"Client.Name": "Acme Corp"}'::jsonb, true) returning id`,
      [firm, acme, matter, JSON.stringify(markupToDoc(BODY))],
      tx,
    );
    let n = 0;
    for (const [name, email, roleKey, role] of recipients) {
      n += 1;
      await tx.query(
        `insert into public.agreement_recipients (agreement_id, workspace_id, name, email, role, role_key, signing_order)
         values ($1, $2, $3, $4, $5, $6, $7)`,
        [ag, firm, name, email, role, roleKey, n],
      );
    }
    return ag;
  });
  await asUser(SAM, (tx) => tx.query("select public.send_agreement($1)", [ag]));
  return ag;
}

const tokenOf = (path: string) => path.replace("/sign/", "");
const linkFor = async (ag: string, email: string, kind: string) =>
  (
    await one<{ link_path: string | null } | undefined>(
      "select link_path from public.agreement_outbox where agreement_id = $1 and lower(to_email) = lower($2) and kind = $3 order by created_at desc limit 1",
      [ag, email, kind],
    )
  )?.link_path ?? null;
const server = {
  sign: (token: string, values: object) =>
    db.query("select public.agreement_sign($1, $2::jsonb, true, '203.0.113.9', 'Test browser') as r", [token, JSON.stringify(values)]),
  decline: (token: string, why: string) => db.query("select public.agreement_decline($1, $2)", [token, why]),
  viewed: (token: string) => db.query("select public.agreement_signing_viewed($1)", [token]),
  page: (token: string) => one<{ v: SigningPage | null }>("select public.agreement_for_signing($1) as v", [token]).then((x) => x.v),
};
type SigningPage = {
  agreement: { status: string; content_hash: string | null };
  me: { role: string; name: string; turn: boolean };
  recipients: { name: string; role: string; [k: string]: unknown }[];
  values: { recipient_id: string }[];
  [k: string]: unknown;
};

/** Ada signs, then Sam: the last signature completes it. */
async function everyoneSigns(ag: string): Promise<void> {
  await server.sign(tokenOf((await linkFor(ag, ADA[1], "request"))!), { "signature-client-1": { method: "typed", text: "Ada Moss" } });
  await server.sign(tokenOf((await linkFor(ag, SAM_SIGNS[1], "request"))!), { "signature-firm-1": { method: "typed", text: "Sam Ortiz" } });
  expect((await one<{ status: string }>("select status from public.agreements where id = $1", [ag])).status).toBe("completed");
}

beforeAll(async () => {
  db = await createTestDb();
  await createUser(db, RACHEL, "rachel.lee@haleortiz.example");
  await createUser(db, PRIYA, "priya.shah@haleortiz.example");
  await createUser(db, SAM, "sam.ortiz@haleortiz.example");
  firm = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id", [RACHEL]);
  await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'paralegal'), ($1, $3, 'attorney')", [firm, PRIYA, SAM]);
  acme = await id("insert into public.clients (workspace_id, kind, name, created_by) values ($1, 'organization', 'Acme Corp', $2) returning id", [firm, RACHEL]);
  walledMatter = await id(
    "insert into public.matters (workspace_id, client_id, number, name, access, lead_id, created_by) values ($1, $2, '4004.001', 'Acme acquisition', 'walled', $3, $3) returning id",
    [firm, acme, RACHEL],
  );
  await db.query("insert into public.matter_team (matter_id, workspace_id, user_id, role, added_by) values ($1, $2, $3, 'member', $4)", [walledMatter, firm, SAM, RACHEL]);
}, 60_000);

describe("a copied person's link to the signed copy", () => {
  it("comes when the last person signs, one for each person outside the firm, and none before", async () => {
    const ag = await sent([ADA, SAM_SIGNS, BO, CY, PRIYA_COPIED]);
    const copied = () =>
      db
        .query<{ email: string; token_hash: string | null }>(
          "select lower(email) as email, token_hash from public.agreement_recipients where agreement_id = $1 and role = 'cc' order by email collate \"C\"",
          [ag],
        )
        .then((r) => r.rows);
    expect((await copied()).every((r) => r.token_hash === null)).toBe(true);
    expect(await linkFor(ag, BO[1], "request")).toBeNull();

    await everyoneSigns(ag);
    const bo = await linkFor(ag, BO[1], "completed");
    const cy = await linkFor(ag, CY[1], "completed");
    expect(bo).toMatch(/^\/sign\/[0-9a-f]{64}$/);
    expect(cy).toMatch(/^\/sign\/[0-9a-f]{64}$/);
    expect(bo).not.toBe(cy);
    // A signer's copy still reuses their own link.
    expect(await linkFor(ag, ADA[1], "completed")).toBe(await linkFor(ag, ADA[1], "request"));
    // Priya is at the firm: she opens it in Spector, so her notice has no link.
    expect(await linkFor(ag, PRIYA_COPIED[1], "completed")).toBeNull();
    const after = await copied();
    expect(after.find((r) => r.email === "priya.shah@haleortiz.example")!.token_hash).toBeNull();
    expect(after.filter((r) => r.token_hash !== null).map((r) => r.email).sort()).toEqual(["bo@acme.example", "cy@counsel.example"]);
    // One completed notice each, never two.
    const completed = await db.query<{ to_email: string }>("select lower(to_email) as to_email from public.agreement_outbox where agreement_id = $1 and kind = 'completed'", [ag]);
    expect(completed.rows.map((m) => m.to_email).sort()).toEqual(["ada@acme.example", "bo@acme.example", "cy@counsel.example", "priya.shah@haleortiz.example"]);
  });

  it("opens the signed copy only: who signed, without addresses, the trail, or anyone else who was copied", async () => {
    const ag = await sent([ADA, SAM_SIGNS, BO, CY]);
    await everyoneSigns(ag);
    const page = (await server.page(tokenOf((await linkFor(ag, BO[1], "completed"))!)))!;
    expect(page.agreement.status).toBe("completed");
    expect(page.agreement.content_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(page.me).toMatchObject({ role: "cc", name: "Bo Reyes", turn: false });
    expect(page.recipients.map((r) => [r.name, r.role])).toEqual([
      ["Ada Moss", "signer"],
      ["Sam Ortiz", "signer"],
    ]);
    expect(page.recipients.every((r) => !("email" in r))).toBe(true);
    expect(Object.keys(page)).not.toContain("events");
    expect(JSON.stringify(page)).not.toContain("cy@counsel.example");
    expect(JSON.stringify(page)).not.toContain("Cy Lam");
    expect(page.values).toHaveLength(2);
  });

  it("can never sign, decline, or mark it viewed", async () => {
    const ag = await sent([ADA, SAM_SIGNS, BO]);
    await everyoneSigns(ag);
    const token = tokenOf((await linkFor(ag, BO[1], "completed"))!);
    const trail = () => db.query("select kind from public.agreement_events where agreement_id = $1", [ag]).then((r) => r.rows.length);
    const before = await trail();
    expect((await refused(server.sign(token, { "signature-client-1": { method: "typed", text: "Bo Reyes" } }))).hint).toBe("signing_copy_only");
    expect((await refused(server.decline(token, "no"))).hint).toBe("signing_closed");
    await server.viewed(token);
    expect(await trail()).toBe(before);
    expect((await one<{ status: string }>("select status from public.agreements where id = $1", [ag])).status).toBe("completed");
  });

  it("opens nothing once the agreement is deleted", async () => {
    const ag = await sent([ADA, SAM_SIGNS, BO]);
    await everyoneSigns(ag);
    const token = tokenOf((await linkFor(ag, BO[1], "completed"))!);
    await db.query("update public.agreements set deleted_at = now() where id = $1", [ag]);
    expect(await server.page(token)).toBeNull();
  });

  it("is never shown to a colleague walled off the matter", async () => {
    const ag = await sent([ADA, SAM_SIGNS, BO], walledMatter);
    await everyoneSigns(ag);
    expect(await linkFor(ag, BO[1], "completed")).toMatch(/^\/sign\//);
    const seen = await asUser(PRIYA, (tx) => tx.query("select 1 from public.agreement_outbox where agreement_id = $1", [ag]));
    expect(seen.rows).toHaveLength(0);
    const recipients = await asUser(PRIYA, (tx) => tx.query("select 1 from public.agreement_recipients where agreement_id = $1", [ag]));
    expect(recipients.rows).toHaveLength(0);
    // Sam, on the matter, sees the copy waiting to be passed on.
    const sams = await asUser(SAM, (tx) =>
      tx.query<{ to_email: string }>("select to_email from public.agreement_outbox where agreement_id = $1 and kind = 'completed' and link_path is not null", [ag]),
    );
    expect(sams.rows.map((m) => m.to_email).sort()).toEqual(["ada@acme.example", "bo@acme.example"]);
  });
});
