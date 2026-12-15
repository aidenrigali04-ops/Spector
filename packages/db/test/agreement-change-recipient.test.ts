import { markupToDoc } from "@spector/core/agreements";
import { beforeAll, describe, expect, it } from "vitest";
import type { Queryable } from "../src/types";
import { createTestDb, createUser, testSpectorDb, type TestPg } from "./harness";

/*
 * Changing a recipient once it's sent (Agreements, slice 13): someone else in their place, or their name put right,
 * without a revert, so nobody who signed signs again. Hale & Ortiz LLP is synthetic; every name is invented.
 */
const RACHEL = "00000000-0000-4000-8000-0000000000d1"; // owner
const PRIYA = "00000000-0000-4000-8000-0000000000d2"; // paralegal
const SAM = "00000000-0000-4000-8000-0000000000d3"; // attorney
const LEE = "00000000-0000-4000-8000-0000000000d4"; // associate, who leaves the firm

let db: TestPg;
let firm: string;
let acme: string;

async function one<T>(sql: string, params: unknown[] = [], on: Queryable = db): Promise<T> {
  const r = await on.query<T>(sql, params);
  return r.rows[0]!;
}
const asUser = <T>(user: string, fn: (tx: Queryable) => Promise<T>) => testSpectorDb(db).asMember(user, fn);

async function refused(p: Promise<unknown>): Promise<Error & { code?: string; hint?: string }> {
  return p.then(
    () => {
      throw new Error("expected a refusal");
    },
    (e: Error & { code?: string; hint?: string }) => e,
  );
}

/** A signature for each party that signs. */
const bodyFor = (recipients: Who[]) =>
  ["# Engagement", "For {{Client.Name}}.", ...recipients.filter((r) => r[2]).map((r) => `[[signature:${r[2]}]]`)].join("\n\n");
type Who = [name: string, email: string, roleKey: string | null, role: string];
const SAM_SIGNS: Who = ["Sam Ortiz", "sam.ortiz@haleortiz.example", "firm", "signer"];
const RACHEL_SIGNS: Who = ["Rachel Lee", "rachel.lee@haleortiz.example", "firm", "signer"];
const ADA: Who = ["Ada Moss", "ada@acme.example", "client", "signer"];
const BO: Who = ["Bo Reyes", "bo@acme.example", "guarantor", "signer"];
const CC: Who = ["Kim Lowe", "kim@acme.example", null, "cc"];

/** An agreement sent by Sam, signed in this order. */
async function sent(recipients: Who[] = [SAM_SIGNS, ADA, BO], order = true) {
  const ag = await asUser(SAM, async (tx) => {
    const { id } = await one<{ id: string }>(
      `insert into public.agreements (workspace_id, client_id, title, content, variables, signing_order)
       values ($1, $2, 'Engagement letter', $3::jsonb, '{"Client.Name": "Acme Corp"}'::jsonb, $4) returning id`,
      [firm, acme, JSON.stringify(markupToDoc(bodyFor(recipients))), order],
      tx,
    );
    let n = 0;
    for (const [name, email, roleKey, role] of recipients) {
      n += 1;
      await tx.query(
        `insert into public.agreement_recipients (agreement_id, workspace_id, name, email, role, role_key, signing_order)
         values ($1, $2, $3, $4, $5, $6, $7)`,
        [id, firm, name, email, role, roleKey, n],
      );
    }
    await tx.query("select public.send_agreement($1)", [id]);
    return id;
  });
  return ag;
}

const recipient = (ag: string, email: string) =>
  one<{ id: string; name: string; email: string; status: string; viewed_at: string | null; token_hash: string | null }>(
    "select id, name, email, status, viewed_at, token_hash from public.agreement_recipients where agreement_id = $1 and lower(email) = lower($2)",
    [ag, email],
  );
const outbox = (ag: string) =>
  db
    .query<{ kind: string; to_name: string; to_email: string; recipient_id: string | null; link_path: string | null; handled_how: string | null }>(
      "select kind, to_name, to_email, recipient_id, link_path, handled_how from public.agreement_outbox where agreement_id = $1 order by created_at, to_email collate \"C\"",
      [ag],
    )
    .then((r) => r.rows);
const linkOf = async (ag: string, email: string) =>
  (await outbox(ag)).filter((m) => m.kind === "request" && m.to_email.toLowerCase() === email.toLowerCase()).at(-1)?.link_path ?? null;
const tokenOf = (path: string) => path.replace("/sign/", "");
const opens = (token: string) => one<{ r: unknown }>("select public.agreement_for_signing($1) as r", [token]).then((x) => x.r !== null);
const sign = (path: string, fieldId: string, name: string) =>
  db.query("select public.agreement_sign($1, $2::jsonb, true, '203.0.113.9', 'Test browser')", [
    tokenOf(path),
    JSON.stringify({ [fieldId]: { method: "typed", text: name } }),
  ]);
const samSigns = async (ag: string) => {
  const { r } = await asUser(SAM, (tx) => one<{ r: { link_path: string } }>("select public.agreement_sign_in_app($1) as r", [ag], tx));
  await sign(r.link_path, "signature-firm-1", "Sam Ortiz");
};
const passOn = (ag: string, email: string) =>
  asUser(SAM, async (tx) => {
    const m = await one<{ id: string }>(
      "select id from public.agreement_outbox where agreement_id = $1 and kind = 'request' and lower(to_email) = lower($2) order by created_at desc limit 1",
      [ag, email],
      tx,
    );
    await tx.query("select public.agreement_outbox_handled($1, 'copied')", [m.id]);
  });

type Changed = { recipient_id: string; link: "new" | "kept" | "later" | "none"; in_app: boolean };
const change = (user: string, ag: string, recipientId: string, name: string, email: string, reason: string | null = null) =>
  asUser(user, (tx) =>
    one<{ r: Changed }>("select public.change_agreement_recipient($1, $2, $3, $4, p_reason => $5) as r", [ag, recipientId, name, email, reason], tx),
  ).then((x) => x.r);

beforeAll(async () => {
  db = await createTestDb();
  await createUser(db, RACHEL, "rachel.lee@haleortiz.example");
  await createUser(db, PRIYA, "priya.shah@haleortiz.example");
  await createUser(db, SAM, "sam.ortiz@haleortiz.example");
  firm = (await one<{ id: string }>("insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id", [RACHEL])).id;
  await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'paralegal'), ($1, $3, 'attorney')", [firm, PRIYA, SAM]);
  acme = (
    await one<{ id: string }>("insert into public.clients (workspace_id, kind, name, created_by) values ($1, 'organization', 'Acme Corp', $2) returning id", [
      firm,
      RACHEL,
    ])
  ).id;
}, 60_000);

describe("changing a recipient once it's sent", () => {
  it("puts someone new in place of the one whose turn it is, and keeps what was signed", async () => {
    const ag = await sent();
    await samSigns(ag);
    const adaLink = (await linkOf(ag, ADA[1]))!;
    await passOn(ag, ADA[1]);
    const ada = await recipient(ag, ADA[1]);

    expect(await change(SAM, ag, ada.id, "  Cy   Park ", "cy@acme.example", "Ada left Acme")).toEqual({ recipient_id: ada.id, link: "new", in_app: false });

    // Ada's link no longer opens anything; Cy has one of their own, waiting to be passed on.
    expect(await opens(tokenOf(adaLink))).toBe(false);
    expect(await recipient(ag, "cy@acme.example")).toEqual(expect.objectContaining({ id: ada.id, name: "Cy Park", status: "sent", viewed_at: null }));
    const cyLink = (await linkOf(ag, "cy@acme.example"))!;
    expect(cyLink).not.toBe(adaLink);
    expect(await opens(tokenOf(cyLink))).toBe(true);
    // What Ada was sent stays, no longer hers to act on, and she's told she needn't sign.
    expect(await outbox(ag)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: "request", to_email: ADA[1], recipient_id: null, handled_how: "copied" }),
        expect.objectContaining({ kind: "request", to_email: "cy@acme.example", recipient_id: ada.id, handled_how: null }),
        expect.objectContaining({ kind: "reassigned", to_name: "Ada Moss", to_email: ADA[1], recipient_id: null, link_path: null }),
      ]),
    );
    // Sam's signature stands.
    expect((await recipient(ag, SAM_SIGNS[1])).status).toBe("signed");
    expect((await one<{ n: number }>("select count(*)::int as n from public.agreement_field_values where agreement_id = $1", [ag])).n).toBe(1);

    // On the trail and in the firm's audit log, as Sam's.
    const step = await one<{ actor_id: string; recipient_id: string; details: Record<string, string> }>(
      "select actor_id, recipient_id, details from public.agreement_events where agreement_id = $1 and kind = 'reassigned'",
      [ag],
    );
    expect(step).toEqual({
      actor_id: SAM,
      recipient_id: ada.id,
      details: { from_name: "Ada Moss", from_email: ADA[1], to_name: "Cy Park", to_email: "cy@acme.example", reason: "Ada left Acme", link: "new" },
    });
    const audit = await one<{ actor_id: string; action: string; summary: string; detail: Record<string, string> }>(
      "select actor_id, action, summary, detail from public.audit_events where target_id = $1 and action = 'agreement.recipient_changed'",
      [ag],
    );
    expect(audit).toEqual({
      actor_id: SAM,
      action: "agreement.recipient_changed",
      summary: "Changed Ada Moss to Cy Park on the agreement Engagement letter",
      detail: { from: ADA[1], to: "cy@acme.example", reason: "Ada left Acme" },
    });

    // Cy signs, and the agreement carries on to the next signer.
    await sign(cyLink, "signature-client-1", "Cy Park");
    expect((await recipient(ag, BO[1])).status).toBe("sent");
  });

  it("gives someone not yet sent a link theirs when their turn comes, and tells nobody else", async () => {
    const ag = await sent();
    const bo = await recipient(ag, BO[1]);
    expect(await change(SAM, ag, bo.id, "Dee Fox", "dee@acme.example")).toEqual(expect.objectContaining({ link: "later" }));
    expect((await recipient(ag, "dee@acme.example")).status).toBe("pending");
    expect((await outbox(ag)).filter((m) => m.kind === "reassigned")).toEqual([]);

    await samSigns(ag);
    await sign((await linkOf(ag, ADA[1]))!, "signature-client-1", "Ada Moss");
    expect(await linkOf(ag, "dee@acme.example")).toMatch(/^\/sign\/[0-9a-f]{64}$/);
    expect(await linkOf(ag, BO[1])).toBeNull();
  });

  it("corrects a name on the same email and keeps the link working", async () => {
    const ag = await sent([ADA, SAM_SIGNS]);
    const ada = await recipient(ag, ADA[1]);
    const link = (await linkOf(ag, ADA[1]))!;
    expect(await change(SAM, ag, ada.id, "Ada Moss-Reyes", "ADA@acme.example")).toEqual(expect.objectContaining({ link: "kept" }));
    expect(await opens(tokenOf(link))).toBe(true);
    expect(await recipient(ag, ADA[1])).toEqual(expect.objectContaining({ name: "Ada Moss-Reyes", email: "ADA@acme.example", status: "sent" }));
    // The request still to be passed on carries the corrected name; nobody is told they're off it.
    expect(await outbox(ag)).toEqual([expect.objectContaining({ kind: "request", to_name: "Ada Moss-Reyes", to_email: "ADA@acme.example", recipient_id: ada.id })]);
  });

  it("swaps someone at the firm as anyone: their notice is read, the new one signs in Spector", async () => {
    // Rachel signs for the firm first; Sam sent it, so she has a notice.
    const ag = await sent([RACHEL_SIGNS, ADA]);
    const notice = () =>
      one<{ read_at: string | null }>("select read_at from public.notifications where agreement_id = $1 and user_id = $2 and kind = 'sign'", [ag, RACHEL]);
    expect((await notice()).read_at).toBeNull();
    const rachel = await recipient(ag, RACHEL_SIGNS[1]);
    expect(await change(SAM, ag, rachel.id, "Sam Ortiz", SAM_SIGNS[1])).toEqual(expect.objectContaining({ link: "new", in_app: true }));
    expect((await notice()).read_at).not.toBeNull();
    // Nothing is queued for the firm itself, either way.
    expect((await outbox(ag)).filter((m) => m.kind === "reassigned")).toEqual([]);
    expect((await outbox(ag)).find((m) => m.to_email === SAM_SIGNS[1])).toEqual(expect.objectContaining({ handled_how: "in_app" }));
    // And a client put in place of a colleague gets a link to pass on.
    const ag2 = await sent([ADA, RACHEL_SIGNS], false);
    const r2 = await recipient(ag2, RACHEL_SIGNS[1]);
    expect(await change(SAM, ag2, r2.id, "Bo Reyes", BO[1])).toEqual(expect.objectContaining({ link: "new", in_app: false }));
    expect((await outbox(ag2)).find((m) => m.to_email === BO[1])).toEqual(expect.objectContaining({ handled_how: null }));
  });

  it("changes a CC, who has no link", async () => {
    const ag = await sent([ADA, SAM_SIGNS, CC]);
    const kim = await recipient(ag, CC[1]);
    expect(await change(SAM, ag, kim.id, "Lou Park", "lou@acme.example")).toEqual(expect.objectContaining({ link: "none" }));
    expect((await recipient(ag, "lou@acme.example")).token_hash).toBeNull();
  });

  it("refuses what can't change, saying why", async () => {
    const ag = await sent([SAM_SIGNS, ADA]);
    await samSigns(ag);
    const sam = await recipient(ag, SAM_SIGNS[1]);
    const ada = await recipient(ag, ADA[1]);
    const why = async (p: Promise<unknown>) => {
      const e = await refused(p);
      return [e.hint ?? e.code, e.message];
    };
    expect(await why(change(SAM, ag, sam.id, "Rachel Lee", RACHEL_SIGNS[1]))).toEqual(["recipient_done", "Sam Ortiz has already signed it: that stays as it is."]);
    expect(await why(change(SAM, ag, ada.id, "Sam", "SAM.ORTIZ@haleortiz.example"))).toEqual([
      "recipient_duplicate",
      "SAM.ORTIZ@haleortiz.example is already on this agreement.",
    ]);
    expect(await why(change(SAM, ag, ada.id, "Ada Moss", ADA[1]))).toEqual(["recipient_unchanged", "Nothing to change."]);
    expect((await why(change(SAM, ag, ada.id, "Ada Moss", "not-an-email")))[0]).toBe("recipient_invalid");
    expect((await why(change(SAM, ag, ada.id, "   ", "cy@acme.example")))[0]).toBe("recipient_invalid");
    expect(await why(change(PRIYA, ag, ada.id, "Cy Park", "cy@acme.example"))).toEqual(["42501", "Only a lawyer can do that."]);
    const other = await sent([SAM_SIGNS, ADA]);
    expect((await why(change(SAM, other, ada.id, "Cy Park", "cy@acme.example")))[0]).toBe("recipient_not_found");

    // Only while it's out for signature: not a draft, nor once it's withdrawn.
    await asUser(SAM, (tx) => tx.query("select public.void_agreement($1, 'Wrong client')", [ag]));
    expect((await why(change(SAM, ag, ada.id, "Cy Park", "cy@acme.example")))[0]).toBe("agreement_not_open");
    await asUser(SAM, (tx) => tx.query("select public.revert_agreement($1)", [ag]));
    expect((await why(change(SAM, ag, ada.id, "Cy Park", "cy@acme.example")))[0]).toBe("agreement_not_open");
    // Nothing was changed along the way.
    expect(await recipient(ag, ADA[1])).toEqual(expect.objectContaining({ name: "Ada Moss" }));
  });

  it("records the new person's own first look, and leaves the old one's on the trail under their name", async () => {
    const ag = await sent([ADA, SAM_SIGNS], false);
    const adaLink = (await linkOf(ag, ADA[1]))!;
    const viewed = (token: string) => db.query("select public.agreement_signing_viewed($1, '203.0.113.7', 'Test browser')", [token]);
    await viewed(tokenOf(adaLink));
    const ada = await recipient(ag, ADA[1]);
    expect(ada.status).toBe("viewed");

    await change(SAM, ag, ada.id, "Cy Park", "cy@acme.example");
    expect(await recipient(ag, "cy@acme.example")).toEqual(expect.objectContaining({ status: "sent", viewed_at: null }));
    // The old link opens nothing, even to look.
    await viewed(tokenOf(adaLink));
    const stale = await one<{ r: { rec: { id: string | null } } }>("select row_to_json(private.agreement_by_token($1)) as r", [tokenOf(adaLink)]);
    expect(stale.r.rec?.id ?? null).toBeNull();
    // Within the ten minutes a look is counted once, Cy's first look is still his own.
    await viewed(tokenOf((await linkOf(ag, "cy@acme.example"))!));
    const looks = await db.query<{ recipient_id: string | null; actor_label: string }>(
      "select recipient_id, actor_label from public.agreement_events where agreement_id = $1 and kind = 'viewed' order by id",
      [ag],
    );
    expect(looks.rows).toEqual([
      { recipient_id: null, actor_label: "Ada Moss (ada@acme.example)" },
      { recipient_id: ada.id, actor_label: "Cy Park (cy@acme.example)" },
    ]);
    expect((await recipient(ag, "cy@acme.example")).status).toBe("viewed");
  });

  it("tells nobody a link was passed on that was only ever theirs to sign in Spector", async () => {
    // Lee signed in Spector, then left the firm: nothing was ever sent to them to say is no longer needed.
    await createUser(db, LEE, "lee.park@haleortiz.example");
    await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney')", [firm, LEE]);
    const ag = await sent([["Lee Park", "lee.park@haleortiz.example", "firm", "signer"], ADA], false);
    expect((await outbox(ag)).find((m) => m.to_email === "lee.park@haleortiz.example")?.handled_how).toBe("in_app");
    await db.query("delete from public.workspace_members where workspace_id = $1 and user_id = $2", [firm, LEE]);
    const lee = await recipient(ag, "lee.park@haleortiz.example");
    expect(await change(SAM, ag, lee.id, "Sam Ortiz", SAM_SIGNS[1])).toEqual(expect.objectContaining({ link: "new", in_app: true }));
    expect((await outbox(ag)).filter((m) => m.kind === "reassigned")).toEqual([]);
  });

  it("leaves a sent agreement's recipients to this function: a member can't edit one by hand", async () => {
    const ag = await sent([ADA, SAM_SIGNS]);
    const ada = await recipient(ag, ADA[1]);
    const e = await refused(asUser(SAM, (tx) => tx.query("update public.agreement_recipients set email = 'cy@acme.example' where id = $1", [ada.id])));
    expect(e.hint).toBe("agreement_not_draft");
  });
});
