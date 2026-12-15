import { markupToDoc } from "@spector/core/agreements";
import { beforeAll, describe, expect, it } from "vitest";
import type { Queryable } from "../src/types";
import { createTestDb, createUser, testSpectorDb, type TestPg } from "./harness";

/*
 * A dropdown's choices (Agreements, slice 11): the signer picks one of the choices the agreement was sent with and
 * signing keeps nothing else; an optional one may be left empty; a dropdown without choices is still typed.
 * Hale & Ortiz LLP is synthetic; every name is invented.
 */
const RACHEL = "00000000-0000-4000-8000-0000000000c1"; // owner

let db: TestPg;
let firm: string;
let acme: string;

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

// Billing: required, two choices. Referral: optional. Notes: a dropdown with no choices, typed as before.
const BODY = "# Fees\n\n[[dropdown:client:Billing=Monthly|Quarterly]] [[dropdown?:client:Referral=Web|A friend]] [[dropdown:client:Notes]]\n\n[[signature:client]]";
const [BILLING, REFERRAL, NOTES, SIGNATURE] = ["dropdown-client-1", "dropdown-client-2", "dropdown-client-3", "signature-client-1"];

/** A sent agreement for Ada to sign alone, and her signing link's token. */
async function sentToAda(): Promise<{ ag: string; token: string }> {
  const ag = await asUser(RACHEL, async (tx) => {
    const ag = await id(
      `insert into public.agreements (workspace_id, client_id, title, content, variables, signing_order)
       values ($1, $2, 'Fee schedule', $3::jsonb, '{}'::jsonb, true) returning id`,
      [firm, acme, JSON.stringify(markupToDoc(BODY))],
      tx,
    );
    await tx.query(
      `insert into public.agreement_recipients (agreement_id, workspace_id, name, email, role, role_key, signing_order)
       values ($1, $2, 'Ada Moss', 'ada@acme.example', 'signer', 'client', 1)`,
      [ag, firm],
    );
    await tx.query("select public.send_agreement($1)", [ag]);
    return ag;
  });
  const m = await one<{ link_path: string }>(
    "select link_path from public.agreement_outbox where agreement_id = $1 and kind = 'request' order by created_at desc limit 1",
    [ag],
  );
  return { ag, token: m.link_path.replace("/sign/", "") };
}

const sign = (token: string, values: object) =>
  db.query("select public.agreement_sign($1, $2::jsonb, true, '203.0.113.9', 'Test browser') as r", [token, JSON.stringify(values)]);
const signature = { method: "typed", text: "Ada Moss" };

beforeAll(async () => {
  db = await createTestDb();
  await createUser(db, RACHEL, "rachel.lee@haleortiz.example");
  firm = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id", [RACHEL]);
  acme = await id("insert into public.clients (workspace_id, kind, name, created_by) values ($1, 'organization', 'Acme Corp', $2) returning id", [
    firm,
    RACHEL,
  ]);
}, 60_000);

describe("a dropdown", () => {
  it("lists its choices with the fields, and none for any other kind", async () => {
    const rows = await db.query<{ id: string; kind: string; choices: string[] | null }>(
      "select id, kind, choices from private.agreement_fields($1::jsonb)",
      [JSON.stringify(markupToDoc(BODY))],
    );
    expect(rows.rows).toEqual([
      { id: BILLING, kind: "dropdown", choices: ["Monthly", "Quarterly"] },
      { id: REFERRAL, kind: "dropdown", choices: ["Web", "A friend"] },
      { id: NOTES, kind: "dropdown", choices: null },
      { id: SIGNATURE, kind: "signature", choices: null },
    ]);
  });

  it("keeps only one of the choices it was sent with", async () => {
    const { ag, token } = await sentToAda();
    const wrong = await refused(sign(token, { [BILLING]: "Weekly", [NOTES]: "By wire", [SIGNATURE]: signature }));
    expect(wrong.hint).toBe("signing_invalid");
    expect(wrong.message).toBe("Choose one of the listed answers for Billing.");
    // Nothing was kept from the refused attempt, and Ada can still sign.
    expect((await db.query("select 1 from public.agreement_field_values where agreement_id = $1", [ag])).rows).toHaveLength(0);

    await sign(token, { [BILLING]: " Quarterly ", [NOTES]: "By wire", [SIGNATURE]: signature });
    const kept = await db.query<{ field_id: string; value: string }>(
      "select field_id, value from public.agreement_field_values where agreement_id = $1 and kind = 'dropdown' order by field_id collate \"C\"",
      [ag],
    );
    // The optional Referral left empty keeps nothing; Notes, with no choices, keeps what was typed.
    expect(kept.rows).toEqual([
      { field_id: BILLING, value: "Quarterly" },
      { field_id: NOTES, value: "By wire" },
    ]);
    expect((await one<{ status: string }>("select status from public.agreements where id = $1", [ag])).status).toBe("completed");
  });

  it("reads choices written straight to the table as the page shows them", async () => {
    // A body that skipped the app's tidying: odd spacing, a blank choice, and a dropdown whose only choices are blank.
    const raw = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "agreementField", attrs: { id: "dropdown-client-1", kind: "dropdown", role: "client", required: true, label: "Plan", choices: ["  Yes   please ", "", 7, "No"] } },
            { type: "agreementField", attrs: { id: "dropdown-client-2", kind: "dropdown", role: "client", required: true, label: "Note", choices: ["", "  "] } },
            { type: "agreementField", attrs: { id: "signature-client-1", kind: "signature", role: "client", required: true, label: null } },
          ],
        },
      ],
    };
    const ag = await asUser(RACHEL, async (tx) => {
      const ag = await id(
        `insert into public.agreements (workspace_id, client_id, title, content, variables, signing_order)
         values ($1, $2, 'Plan choice', $3::jsonb, '{}'::jsonb, true) returning id`,
        [firm, acme, JSON.stringify(raw)],
        tx,
      );
      await tx.query(
        `insert into public.agreement_recipients (agreement_id, workspace_id, name, email, role, role_key, signing_order)
         values ($1, $2, 'Ada Moss', 'ada@acme.example', 'signer', 'client', 1)`,
        [ag, firm],
      );
      await tx.query("select public.send_agreement($1)", [ag]);
      return ag;
    });
    const m = await one<{ link_path: string }>("select link_path from public.agreement_outbox where agreement_id = $1 and kind = 'request'", [ag]);
    // The page offers "Yes please" (cleanChoices); signing takes it. Note has no real choices: it's typed.
    await sign(m.link_path.replace("/sign/", ""), { "dropdown-client-1": "Yes please", "dropdown-client-2": "Anything", "signature-client-1": signature });
    const kept = await db.query<{ field_id: string; value: string }>(
      "select field_id, value from public.agreement_field_values where agreement_id = $1 and kind = 'dropdown' order by field_id collate \"C\"",
      [ag],
    );
    expect(kept.rows).toEqual([
      { field_id: "dropdown-client-1", value: "Yes please" },
      { field_id: "dropdown-client-2", value: "Anything" },
    ]);
  });

  it("refuses a choice from another dropdown, and a required one left empty", async () => {
    const { token } = await sentToAda();
    const crossed = await refused(sign(token, { [BILLING]: "Web", [NOTES]: "By wire", [SIGNATURE]: signature }));
    expect(crossed.hint).toBe("signing_invalid");
    const empty = await refused(sign(token, { [REFERRAL]: "Web", [NOTES]: "By wire", [SIGNATURE]: signature }));
    expect(empty.hint).toBe("signing_incomplete");
    expect(empty.message).toBe("Choose an answer in every required dropdown.");
  });
});
