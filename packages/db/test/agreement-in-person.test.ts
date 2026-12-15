import { markupToDoc } from "@spector/core/agreements";
import { beforeAll, describe, expect, it } from "vitest";
import type { Queryable } from "../src/types";
import { createTestDb, createUser, testSpectorDb, type TestPg } from "./harness";

/*
 * Signing in person (Agreements, slice 15): a client at the office signs on the lawyer's device, through a link
 * of its own that only a lawyer starts, for the one whose turn it is, for two hours. The trail says what was done
 * in person and who hosted it. Hale & Ortiz LLP is synthetic; every name is invented.
 */
const RACHEL = "00000000-0000-4000-8000-0000000000e1"; // owner
const PRIYA = "00000000-0000-4000-8000-0000000000e2"; // paralegal
const SAM = "00000000-0000-4000-8000-0000000000e3"; // attorney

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

type Who = [name: string, email: string, roleKey: string | null, role: string];
const SAM_SIGNS: Who = ["Sam Ortiz", "sam.ortiz@haleortiz.example", "firm", "signer"];
const ADA: Who = ["Ada Moss", "ada@acme.example", "client", "signer"];
const BO: Who = ["Bo Reyes", "bo@acme.example", "guarantor", "signer"];
const CC: Who = ["Kim Lowe", "kim@acme.example", null, "cc"];
const bodyFor = (recipients: Who[]) =>
  ["# Engagement", "For {{Client.Name}}.", ...recipients.filter((r) => r[2]).map((r) => `[[signature:${r[2]}]]`)].join("\n\n");

/** An agreement sent by Sam, signed in this order. */
async function sent(recipients: Who[] = [SAM_SIGNS, ADA], order = true) {
  return asUser(SAM, async (tx) => {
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
}

const recipientId = (ag: string, email: string) =>
  one<{ id: string }>("select id from public.agreement_recipients where agreement_id = $1 and lower(email) = lower($2)", [ag, email]).then(
    (r) => r.id,
  );
const linkOf = async (ag: string, email: string) =>
  (
    await one<{ link_path: string | null }>(
      "select link_path from public.agreement_outbox where agreement_id = $1 and kind = 'request' and lower(to_email) = lower($2) order by created_at desc limit 1",
      [ag, email],
    )
  ).link_path;
const tokenOf = (path: string) => path.replace("/sign/", "");
const opens = (path: string) => one<{ r: unknown }>("select public.agreement_for_signing($1) as r", [tokenOf(path)]).then((x) => x.r !== null);
const sign = (path: string, fieldId: string, name: string) =>
  db.query("select public.agreement_sign($1, $2::jsonb, true, '203.0.113.9', 'Test browser')", [
    tokenOf(path),
    JSON.stringify({ [fieldId]: { method: "typed", text: name } }),
  ]);
const samSigns = async (ag: string) => {
  const { r } = await asUser(SAM, (tx) => one<{ r: { link_path: string } }>("select public.agreement_sign_in_app($1) as r", [ag], tx));
  await sign(r.link_path, "signature-firm-1", "Sam Ortiz");
};
type Sitting = { path: string; expires_at: string; recipient_id: string };
const startInPerson = (user: string, ag: string, recipient: string) =>
  asUser(user, (tx) => one<{ r: Sitting }>("select public.agreement_start_in_person($1, $2) as r", [ag, recipient], tx)).then((x) => x.r);
const events = (ag: string) =>
  db
    .query<{ kind: string; recipient_id: string | null; actor_label: string | null; details: Record<string, unknown> }>(
      "select kind, recipient_id, actor_label, details from public.agreement_events where agreement_id = $1 order by at, kind collate \"C\"",
      [ag],
    )
    .then((r) => r.rows);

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

describe("signing in person", () => {
  it("opens the agreement for the one whose turn it is, and marks what they do as done in person", async () => {
    const ag = await sent();
    await samSigns(ag);
    const ada = await recipientId(ag, ADA[1]);
    const sitting = await startInPerson(SAM, ag, ada);
    expect(sitting.path).toMatch(/^\/sign\/[0-9a-f]{64}$/);
    expect(sitting.recipient_id).toBe(ada);
    // Two hours from now, give or take the test's own time.
    const left = new Date(sitting.expires_at).getTime() - Date.now();
    expect(left).toBeGreaterThan(119 * 60_000);
    expect(left).toBeLessThanOrEqual(120 * 60_000);
    // Its own link: not the one Ada was sent.
    expect(sitting.path).not.toBe(await linkOf(ag, ADA[1]));

    const host = (await one<{ label: string }>("select private.agreement_member_label($1) as label", [SAM])).label;
    const view = (await one<{ r: { me: { id: string; turn: boolean } } }>("select public.agreement_for_signing($1) as r", [tokenOf(sitting.path)])).r;
    expect(view.me).toMatchObject({ id: ada, turn: true });
    expect((await one<{ r: unknown }>("select public.agreement_signing_host($1) as r", [tokenOf(sitting.path)])).r).toMatchObject({
      host,
      agreement_id: ag,
    });
    // Ada's own link isn't a sitting's.
    expect((await one<{ r: unknown }>("select public.agreement_signing_host($1) as r", [tokenOf((await linkOf(ag, ADA[1]))!)])).r).toBeNull();

    await db.query("select public.agreement_signing_viewed($1, '198.51.100.4', 'Office tablet')", [tokenOf(sitting.path)]);
    await sign(sitting.path, "signature-client-1", "Ada Moss");
    expect((await one<{ status: string }>("select status from public.agreements where id = $1", [ag])).status).toBe("completed");

    const trail = await events(ag);
    expect(trail.find((e) => e.kind === "hosted")).toMatchObject({ recipient_id: ada, actor_label: host, details: { name: "Ada Moss" } });
    for (const kind of ["viewed", "signed"]) {
      expect(trail.find((e) => e.kind === kind && e.recipient_id === ada)?.details).toMatchObject({ in_person: true, host });
    }
    // Sam signed from his own account: nothing of his is in person.
    expect(trail.filter((e) => e.recipient_id !== ada).some((e) => e.details?.in_person)).toBe(false);
    // The firm's audit log names who opened it for whom.
    expect(
      await one("select actor_id, summary from public.audit_events where target_id = $1 and action = 'agreement.in_person'", [ag]),
    ).toEqual({ actor_id: SAM, summary: "Opened the agreement Engagement letter for Ada Moss to sign in person" });
    // Once signed, the sitting's link still shows it (the page says it's done) and nothing more can be signed.
    expect(await opens(sitting.path)).toBe(true);
    expect((await refused(sign(sitting.path, "signature-client-1", "Ada Moss"))).hint).toBe("signing_closed");
  });

  it("leaves the emailed link working, and marks only what the sitting did", async () => {
    const ag = await sent([ADA, BO]);
    const ada = await recipientId(ag, ADA[1]);
    const sitting = await startInPerson(SAM, ag, ada);
    // She'd rather sign at home: her own link still opens, and signing there isn't in person.
    await sign((await linkOf(ag, ADA[1]))!, "signature-client-1", "Ada Moss");
    expect((await events(ag)).find((e) => e.kind === "signed" && e.recipient_id === ada)?.details?.in_person).toBeUndefined();
    // A sitting is for one person: Bo's turn now, and Ada's sitting doesn't open it as his.
    const view = (await one<{ r: { me: { id: string } } }>("select public.agreement_for_signing($1) as r", [tokenOf(sitting.path)])).r;
    expect(view.me.id).toBe(ada);
  });

  it("refuses what can't be signed in person, saying why", async () => {
    const ag = await sent([SAM_SIGNS, ADA, BO, CC]);
    const [sam, ada, bo, kim] = await Promise.all([SAM_SIGNS, ADA, BO, CC].map((w) => recipientId(ag, w[1])));
    expect(await refused(startInPerson(SAM, ag, ada!))).toMatchObject({
      hint: "in_person_not_turn",
      message: "It isn't Ada Moss's turn yet: Sam Ortiz signs first.",
    });
    expect(await refused(startInPerson(SAM, ag, kim!))).toMatchObject({
      hint: "in_person_cc",
      message: "Kim Lowe gets a copy: there's nothing for them to sign.",
    });
    expect(await refused(startInPerson(SAM, ag, sam!))).toMatchObject({
      hint: "in_person_member",
      message: "Sam Ortiz is at the firm: they sign from their own account.",
    });
    expect((await refused(startInPerson(PRIYA, ag, ada!))).message).toBe("Only a lawyer can do that.");
    expect((await refused(startInPerson(SAM, ag, "00000000-0000-4000-8000-00000000ffff"))).hint).toBe("recipient_not_found");
    await samSigns(ag);
    expect(await refused(startInPerson(SAM, ag, bo!))).toMatchObject({ hint: "in_person_not_turn", message: "It isn't Bo Reyes's turn yet: Ada Moss signs first." });
    await sign((await linkOf(ag, ADA[1]))!, "signature-client-1", "Ada Moss");
    expect(await refused(startInPerson(SAM, ag, ada!))).toMatchObject({ hint: "recipient_done", message: "Ada Moss has already signed it." });
    // Nothing was started by any of that.
    expect((await events(ag)).some((e) => e.kind === "hosted")).toBe(false);

    const draft = await asUser(SAM, (tx) =>
      one<{ id: string }>(
        "insert into public.agreements (workspace_id, client_id, title) values ($1, $2, 'Draft letter') returning id",
        [firm, acme],
        tx,
      ),
    );
    expect((await refused(startInPerson(SAM, draft.id, ada!))).hint).toBe("agreement_not_open");
  });

  it("stops opening when its time is up, when another starts, on a revert and when the person is changed", async () => {
    const ag = await sent([ADA, BO]);
    const ada = await recipientId(ag, ADA[1]);
    const first = await startInPerson(SAM, ag, ada);
    // Starting again replaces it.
    const second = await startInPerson(SAM, ag, ada);
    expect(await opens(first.path)).toBe(false);
    expect(await opens(second.path)).toBe(true);
    // Its two hours run out.
    await db.query("update public.agreement_host_sessions set expires_at = now() - interval '1 second' where recipient_id = $1", [ada]);
    expect(await opens(second.path)).toBe(false);
    expect((await refused(sign(second.path, "signature-client-1", "Ada Moss"))).hint).toBe("signing_not_found");
    // Ada's own link never depended on it.
    expect(await opens((await linkOf(ag, ADA[1]))!)).toBe(true);

    // Her name put right on the same email keeps her link, and her sitting with it.
    const third = await startInPerson(SAM, ag, ada);
    await asUser(SAM, (tx) => tx.query("select public.change_agreement_recipient($1, $2, 'Ada M. Moss', 'ada@acme.example')", [ag, ada]));
    expect(await opens(third.path)).toBe(true);
    // Someone else in her place: her sitting doesn't open it as theirs, nor again once she's put back.
    await asUser(SAM, (tx) => tx.query("select public.change_agreement_recipient($1, $2, 'Cy Park', 'cy@acme.example')", [ag, ada]));
    expect(await opens(third.path)).toBe(false);
    await asUser(SAM, (tx) => tx.query("select public.change_agreement_recipient($1, $2, 'Ada Moss', 'ada@acme.example')", [ag, ada]));
    expect(await opens(third.path)).toBe(false);

    // A revert closes every link, a sitting's too, and sending it again doesn't reopen it: the new text is signed
    // only through a new link.
    const bo = await sent([BO]);
    const boId = await recipientId(bo, BO[1]);
    const boSitting = await startInPerson(SAM, bo, boId);
    await asUser(SAM, (tx) => tx.query("select public.revert_agreement($1)", [bo]));
    expect(await opens(boSitting.path)).toBe(false);
    await asUser(SAM, (tx) => tx.query("select public.send_agreement($1)", [bo]));
    expect(await opens(boSitting.path)).toBe(false);
    expect((await refused(sign(boSitting.path, "signature-guarantor-1", "Bo Reyes"))).hint).toBe("signing_not_found");
    expect(await opens((await linkOf(bo, BO[1]))!)).toBe(true);
  });

  it("is the database's alone: no member reads or makes a sitting", async () => {
    const ag = await sent([ADA]);
    await startInPerson(SAM, ag, await recipientId(ag, ADA[1]));
    expect((await refused(asUser(SAM, (tx) => tx.query("select * from public.agreement_host_sessions")))).code).toBe("42501");
    expect(
      (
        await refused(
          asUser(SAM, (tx) =>
            tx.query(
              `insert into public.agreement_host_sessions (workspace_id, agreement_id, recipient_id, link_hash, token_hash, host_name, expires_at)
               select workspace_id, agreement_id, id, token_hash, repeat('a', 64), 'Sam', now() + interval '1 day' from public.agreement_recipients
               where agreement_id = $1`,
              [ag],
            ),
          ),
        )
      ).code,
    ).toBe("42501");
    expect((await one<{ on: boolean }>("select relrowsecurity as on from pg_class where oid = 'public.agreement_host_sessions'::regclass")).on).toBe(true);
    // Nor starts one by calling the server's question about a link.
    expect((await refused(asUser(SAM, (tx) => tx.query("select public.agreement_signing_host($1)", ["a".repeat(64)])))).code).toBe("42501");
  });
});
