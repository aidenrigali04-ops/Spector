import { markupToDoc } from "@spector/core/agreements";
import { beforeAll, describe, expect, it } from "vitest";
import type { Queryable } from "../src/types";
import { createTestDb, createUser, testSpectorDb, type TestPg } from "./harness";

/*
 * A signature as PandaDoc's dialog makes one (Agreements, slice 14): typed in one of three hands, drawn, or a picture
 * of their own uploaded, kept like a drawn one. Hale & Ortiz LLP is synthetic; every name is invented.
 */
const RACHEL = "00000000-0000-4000-8000-0000000000e1"; // owner
const SAM = "00000000-0000-4000-8000-0000000000e3"; // attorney

let db: TestPg;
let firm: string;
let acme: string;

async function one<T>(sql: string, params: unknown[] = [], on: Queryable = db): Promise<T> {
  const r = await on.query<T>(sql, params);
  return r.rows[0]!;
}
const asUser = <T>(user: string, fn: (tx: Queryable) => Promise<T>) => testSpectorDb(db).asMember(user, fn);

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

/** An agreement Sam sent to Ada alone: a signature and her initials. Returns her link's token. */
async function sentToAda(): Promise<{ ag: string; token: string }> {
  const ag = await asUser(SAM, async (tx) => {
    const { id } = await one<{ id: string }>(
      `insert into public.agreements (workspace_id, client_id, title, content, variables)
       values ($1, $2, 'Engagement letter', $3::jsonb, '{}'::jsonb) returning id`,
      [firm, acme, JSON.stringify(markupToDoc("# Engagement\n\n[[signature:client]] [[initials:client]]"))],
      tx,
    );
    await tx.query(
      "insert into public.agreement_recipients (agreement_id, workspace_id, name, email, role, role_key) values ($1, $2, 'Ada Moss', 'ada@acme.example', 'signer', 'client')",
      [id, firm],
    );
    await tx.query("select public.send_agreement($1)", [id]);
    return id;
  });
  const { link_path } = await one<{ link_path: string }>("select link_path from public.agreement_outbox where agreement_id = $1 and kind = 'request'", [ag]);
  return { ag, token: link_path.replace("/sign/", "") };
}
const sign = (token: string, values: object) =>
  db.query("select public.agreement_sign($1, $2::jsonb, true, '203.0.113.9', 'Test browser')", [token, JSON.stringify(values)]);
const kept = (ag: string) =>
  db
    .query<{ field_id: string; value: string; method: string; image: string | null; style: string | null }>(
      "select field_id, value, method, image, style from public.agreement_field_values where agreement_id = $1 order by field_id collate \"C\"",
      [ag],
    )
    .then((r) => r.rows);
async function refused(p: Promise<unknown>): Promise<Error & { code?: string; hint?: string }> {
  return p.then(
    () => {
      throw new Error("expected a refusal");
    },
    (e: Error & { code?: string; hint?: string }) => e,
  );
}

beforeAll(async () => {
  db = await createTestDb();
  await createUser(db, RACHEL, "rachel.lee@haleortiz.example");
  await createUser(db, SAM, "sam.ortiz@haleortiz.example");
  firm = (await one<{ id: string }>("insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id", [RACHEL])).id;
  await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney')", [firm, SAM]);
  acme = (
    await one<{ id: string }>("insert into public.clients (workspace_id, kind, name, created_by) values ($1, 'organization', 'Acme Corp', $2) returning id", [
      firm,
      RACHEL,
    ])
  ).id;
}, 60_000);

describe("a signature as the signer made it", () => {
  it("keeps a typed one's hand, script when none was chosen, and shows it on the signing page", async () => {
    const { ag, token } = await sentToAda();
    await sign(token, {
      "signature-client-1": { method: "typed", text: "Ada Moss", style: "formal" },
      "initials-client-1": { method: "typed", text: "AM" },
    });
    expect(await kept(ag)).toEqual([
      { field_id: "initials-client-1", value: "AM", method: "typed", image: null, style: "script" },
      { field_id: "signature-client-1", value: "Ada Moss", method: "typed", image: null, style: "formal" },
    ]);
    const view = await one<{ r: { values: { field_id: string; style: string | null }[] } }>("select public.agreement_for_signing($1) as r", [token]);
    expect(view.r.values.find((v) => v.field_id === "signature-client-1")?.style).toBe("formal");
    expect((await one<{ status: string }>("select status from public.agreements where id = $1", [ag])).status).toBe("completed");
  });

  it("keeps an uploaded one as its picture, and needs the picture", async () => {
    const { ag, token } = await sentToAda();
    const e = await refused(sign(token, { "signature-client-1": { method: "uploaded", text: "Ada Moss" }, "initials-client-1": { method: "typed", text: "AM" } }));
    expect([e.hint, e.message]).toEqual(["signing_incomplete", "Sign every signature field."]);
    await sign(token, {
      "signature-client-1": { method: "uploaded", text: "Ada Moss", image: PNG, style: "casual" },
      "initials-client-1": { method: "drawn", text: "AM", image: PNG },
    });
    // A picture has no hand: a style sent with it is ignored.
    expect(await kept(ag)).toEqual([
      { field_id: "initials-client-1", value: "AM", method: "drawn", image: PNG, style: null },
      { field_id: "signature-client-1", value: "Ada Moss", method: "uploaded", image: PNG, style: null },
    ]);
  });

  it("refuses a hand it doesn't offer, and a picture that isn't a PNG", async () => {
    const { token } = await sentToAda();
    const e = await refused(
      sign(token, { "signature-client-1": { method: "typed", text: "Ada Moss", style: "gothic" }, "initials-client-1": { method: "typed", text: "AM" } }),
    );
    expect([e.hint, e.message]).toEqual(["signing_invalid", "Choose one of the signature styles shown."]);
    const jpeg = await refused(
      sign(token, {
        "signature-client-1": { method: "uploaded", text: "Ada Moss", image: "data:image/jpeg;base64,/9j/4AAQ" },
        "initials-client-1": { method: "typed", text: "AM" },
      }),
    );
    expect(jpeg.code).toBe("23514");
  });

  it("keeps a hand only on a typed signature", async () => {
    const { ag, token } = await sentToAda();
    await sign(token, { "signature-client-1": { method: "drawn", text: "Ada Moss", image: PNG }, "initials-client-1": { method: "typed", text: "AM" } });
    const e = await refused(db.query("update public.agreement_field_values set style = 'formal' where agreement_id = $1 and method = 'drawn'", [ag]));
    expect(e.code).toBe("23514");
  });
});
