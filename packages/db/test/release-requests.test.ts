import { beforeAll, describe, expect, it } from "vitest";
import type { Queryable } from "../src/types";
import { createTestDb, createUser, testSpectorDb, type TestPg } from "./harness";

/*
 * Approval before anything leaves (O: Firm operations, slice 1): a package of advice, a filing or a client message
 * goes out only as a lawyer approved it (its document and attachments at their revisions, its recipients, the facts
 * it cites), and each approved version is handed off once. Hale & Ortiz LLP is synthetic.
 */
const RACHEL = "00000000-0000-4000-8000-0000000001e1"; // owner, the only one on the walled matter
const PRIYA = "00000000-0000-4000-8000-0000000001e2"; // paralegal
const SAM = "00000000-0000-4000-8000-0000000001e3"; // attorney

let db: TestPg;
let firm: string;
let acme: string;
let bluefin: string;
let openMatter: string;
let walledMatter: string;
let letter: string;
let exhibitA: string;
let exhibitB: string;
let walledLetter: string;
let fact: string;

async function one<T>(sql: string, params: unknown[] = [], on: Queryable = db): Promise<T> {
  const r = await on.query<T>(sql, params);
  return r.rows[0]!;
}
const asUser = <T>(user: string, fn: (tx: Queryable) => Promise<T>) => testSpectorDb(db).asMember(user, fn);
const fn = <T>(user: string, sql: string, params: unknown[]) =>
  asUser(user, (tx) => one<{ r: T }>(`select ${sql} as r`, params, tx)).then((x) => x.r);

async function refused(p: Promise<unknown>): Promise<Error & { code?: string; hint?: string }> {
  return p.then(
    () => {
      throw new Error("expected a refusal");
    },
    (e: Error & { code?: string; hint?: string }) => e,
  );
}

type State = { status: string; fingerprint: string; current: boolean; changed: string[]; round: number; can_decide: boolean };
const state = (who: string, id: string) => fn<State | null>(who, "public.release_state($1)", [id]);
const create = (who: string, matter: string, document: string, kind = "advice") =>
  fn<string>(who, "public.create_release($1, $2, $3, $4, $5)", [matter, kind, "Advice letter", "Advise on the settlement offer", document]);
const setRecipients = (who: string, id: string, list: { name: string; address: string }[]) =>
  fn(who, "public.set_release_recipients($1, $2::jsonb)", [id, JSON.stringify(list)]);
const setAttachments = (who: string, id: string, docs: string[]) => fn(who, "public.set_release_attachments($1, $2::uuid[])", [id, docs]);
const setFacts = (who: string, id: string, facts: string[]) => fn(who, "public.set_release_facts($1, $2::uuid[])", [id, facts]);
const ask = (who: string, id: string, approver: string) =>
  fn<{ status: string; fingerprint: string }>(who, "public.request_release_approval($1, $2, $3)", [id, approver, "Ready for you"]);
const decide = (who: string, id: string, approve: boolean, fingerprint: string, note: string | null = null) =>
  fn<{ status: string }>(who, "public.decide_release($1, $2, $3, $4)", [id, approve, fingerprint, note]);
const handOff = (who: string, id: string, fingerprint: string) =>
  fn<{ status: string; round: number }>(who, "public.hand_off_release($1, $2, 'copied')", [id, fingerprint]);
const outcome = (who: string, id: string, what: string, note: string | null = null) =>
  fn(who, "public.record_release_outcome($1, $2, $3)", [id, what, note]);
const events = (id: string) =>
  db
    .query<{ kind: string; actor_id: string | null; round: number; fingerprint: string; details: Record<string, unknown> }>(
      "select kind, actor_id, round, fingerprint, details from public.release_events where release_id = $1 order by at, id",
      [id],
    )
    .then((r) => r.rows);
/** A save of a document, as the editor makes one: a new revision. */
const save = (doc: string) => db.query("update public.documents set revision = revision + 1 where id = $1", [doc]);

const ADA = { name: "Ada Moss", address: "ada@acme.example" };
const BEN = { name: "Ben Ito", address: "ben@acme.example" };

/** A letter Priya prepared and Sam approved: to Ada, with exhibit A, citing the fact. */
async function approved() {
  const id = await create(PRIYA, openMatter, letter);
  await setRecipients(PRIYA, id, [ADA]);
  await setAttachments(PRIYA, id, [exhibitA]);
  await setFacts(PRIYA, id, [fact]);
  const { fingerprint } = await ask(PRIYA, id, SAM);
  expect(await decide(SAM, id, true, fingerprint)).toMatchObject({ status: "approved" });
  return { id, fingerprint };
}

beforeAll(async () => {
  db = await createTestDb();
  await createUser(db, RACHEL, "rachel.lee@haleortiz.example");
  await createUser(db, PRIYA, "priya.shah@haleortiz.example");
  await createUser(db, SAM, "sam.ortiz@haleortiz.example");
  await db.query(
    "update public.profiles set display_name = case id when $1::uuid then 'Rachel Lee' when $2::uuid then 'Priya Shah' else 'Sam Ortiz' end where id in ($1, $2, $3)",
    [RACHEL, PRIYA, SAM],
  );
  firm = (
    await one<{ id: string }>("insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id", [
      RACHEL,
    ])
  ).id;
  await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'paralegal'), ($1, $3, 'attorney')", [
    firm,
    PRIYA,
    SAM,
  ]);
  const client = async (name: string) =>
    (
      await one<{ id: string }>(
        "insert into public.clients (workspace_id, kind, name, created_by) values ($1, 'organization', $2, $3) returning id",
        [firm, name, RACHEL],
      )
    ).id;
  acme = await client("Acme Corp");
  bluefin = await client("Bluefin Ltd");
  const matter = async (c: string, number: string, name: string, access: string) =>
    (
      await one<{ id: string }>(
        "insert into public.matters (workspace_id, client_id, number, name, access, lead_id, created_by) values ($1, $2, $3, $4, $5, $6, $6) returning id",
        [firm, c, number, name, access, RACHEL],
      )
    ).id;
  openMatter = await matter(acme, "4001.001", "Acme supply dispute", "open");
  walledMatter = await matter(bluefin, "4004.001", "Bluefin acquisition", "walled");
  const doc = async (c: string, m: string, title: string) =>
    (
      await one<{ id: string }>(
        "insert into public.documents (workspace_id, client_id, matter_id, title, owner_id, created_by, updated_by) values ($1, $2, $3, $4, $5, $5, $5) returning id",
        [firm, c, m, title, RACHEL],
      )
    ).id;
  letter = await doc(acme, openMatter, "Advice on the offer");
  exhibitA = await doc(acme, openMatter, "Exhibit A");
  exhibitB = await doc(acme, openMatter, "Exhibit B");
  walledLetter = await doc(bluefin, walledMatter, "Bluefin advice");
  fact = await asUser(RACHEL, (tx) =>
    one<{ id: string }>(
      "insert into public.matter_facts (matter_id, kind, label, value) values ($1, 'key_date', 'Offer expires', '2027-01-15') returning id",
      [openMatter],
      tx,
    ),
  ).then((r) => r.id);
}, 60_000);

describe("approval before anything leaves", () => {
  it("binds an approval to the exact package, and hands it off once", async () => {
    const id = await create(PRIYA, openMatter, letter);
    expect(await state(PRIYA, id)).toMatchObject({ status: "draft", current: false, round: 0 });
    // Nobody to send it to yet.
    expect(await refused(ask(PRIYA, id, SAM))).toMatchObject({ hint: "release_recipient" });
    await setRecipients(PRIYA, id, [ADA]);
    // Lawyers who can read the matter, but not yourself.
    expect(await fn(PRIYA, "(select jsonb_agg(user_id order by name) from public.release_approvers($1))", [id])).toEqual([RACHEL, SAM]);
    expect(await refused(ask(SAM, id, SAM))).toMatchObject({ hint: "release_self" });
    expect(await refused(ask(SAM, id, PRIYA))).toMatchObject({ hint: "release_approver" });

    const { fingerprint } = await ask(PRIYA, id, SAM);
    expect(await state(SAM, id)).toMatchObject({ status: "awaiting_approval", can_decide: true, round: 1 });
    // Only Sam decides, of what he read; changes need a reason.
    expect(await refused(decide(RACHEL, id, true, fingerprint))).toMatchObject({ hint: "release_not_yours" });
    expect(await refused(decide(SAM, id, true, "0".repeat(64)))).toMatchObject({ hint: "release_changed" });
    expect(await refused(decide(SAM, id, false, fingerprint))).toMatchObject({ hint: "release_note_needed" });
    // Nothing leaves before it's approved.
    expect(await refused(handOff(PRIYA, id, fingerprint))).toMatchObject({ hint: "release_not_approved" });

    await decide(SAM, id, true, fingerprint);
    expect(await state(PRIYA, id)).toMatchObject({ status: "approved", current: true, changed: [] });
    // Approved as it is: there's nothing to ask again.
    expect(await refused(ask(PRIYA, id, SAM))).toMatchObject({ hint: "release_current" });

    // Two tries at the same version: one goes, the other is refused.
    expect(await handOff(PRIYA, id, fingerprint)).toMatchObject({ status: "handed_off", round: 1 });
    expect(await refused(handOff(PRIYA, id, fingerprint))).toMatchObject({ hint: "release_already_out" });
    expect(await refused(handOff(RACHEL, id, fingerprint))).toMatchObject({ hint: "release_already_out" });
    const out = await db.query("select round, how, handed_off_by from public.release_handoffs where release_id = $1", [id]);
    expect(out.rows).toEqual([{ round: 1, how: "copied", handed_off_by: PRIYA }]);
    // Once out, it's the record of what went.
    expect(await refused(setRecipients(PRIYA, id, [BEN]))).toMatchObject({ hint: "release_out" });

    // Handed off is never delivered: the firm says what became of it.
    await outcome(PRIYA, id, "delivery_unknown");
    await outcome(PRIYA, id, "failed", "Bounced: mailbox full");
    expect(await refused(handOff(PRIYA, id, fingerprint))).toMatchObject({ hint: "release_already_out" });
    // After a failure it's asked again, and the new round goes once.
    const again = await ask(PRIYA, id, SAM);
    await decide(SAM, id, true, again.fingerprint);
    expect(await handOff(PRIYA, id, again.fingerprint)).toMatchObject({ round: 2 });
    await outcome(PRIYA, id, "confirmed", "Read receipt 09:14");
    expect(await refused(outcome(PRIYA, id, "failed"))).toMatchObject({ hint: "release_not_out" });

    // Every decision names who, when and which version.
    const trail = await events(id);
    expect(trail.map((e) => e.kind)).toEqual([
      "created",
      "edited",
      "approval_requested",
      "approved",
      "handed_off",
      "delivery_unknown",
      "failed",
      "approval_requested",
      "approved",
      "handed_off",
      "confirmed",
    ]);
    const approvedEvent = trail.find((e) => e.kind === "approved")!;
    expect(approvedEvent).toMatchObject({ actor_id: SAM, round: 1, fingerprint });
    const audit = await db.query<{ action: string }>(
      "select action from public.audit_events where target_type = 'release' and target_id = $1 order by id",
      [id],
    );
    expect(audit.rows.map((r) => r.action)).toContain("release.approved");
  });

  it("blocks the old approval when a recipient changes", async () => {
    const { id, fingerprint } = await approved();
    await setRecipients(PRIYA, id, [ADA, BEN]);
    expect(await state(PRIYA, id)).toMatchObject({ status: "draft", current: false });
    expect(await refused(handOff(PRIYA, id, fingerprint))).toMatchObject({ hint: "release_not_approved" });
    const voided = (await events(id)).find((e) => e.kind === "approval_voided")!;
    expect(voided.details).toMatchObject({ was: "approved", changed: ["recipients"], what: "recipients" });
  });

  it("blocks the old approval when an attachment changes, on the package or in the document", async () => {
    const swapped = await approved();
    await setAttachments(PRIYA, swapped.id, [exhibitB]);
    expect(await refused(handOff(PRIYA, swapped.id, swapped.fingerprint))).toMatchObject({ hint: "release_not_approved" });

    // Someone saves exhibit A after Sam read it: the approval no longer holds.
    const edited = await approved();
    await save(exhibitA);
    expect(await state(PRIYA, edited.id)).toMatchObject({ status: "approved", current: false, changed: ["attachments"] });
    const e = await refused(handOff(PRIYA, edited.id, edited.fingerprint));
    expect(e).toMatchObject({ hint: "release_stale", message: "It changed after it was approved (attachments): ask again." });
    // Asked again, of the version as it is now, it goes.
    const again = await ask(PRIYA, edited.id, SAM);
    await decide(SAM, edited.id, true, again.fingerprint);
    expect(await handOff(PRIYA, edited.id, again.fingerprint)).toMatchObject({ round: 2 });
  });

  it("blocks the old approval when a cited fact or the letter itself changes", async () => {
    const cited = await approved();
    // A fact changes only as a new version (D, Slice 4).
    const corrected = await asUser(RACHEL, (tx) =>
      tx.query<{ r: string }>("select public.fact_correct(f.id, f.current_version_id, f.kind, f.label, '2027-01-22', 'Rescheduled') as r from public.matter_facts f where f.id = $1", [fact]),
    );
    expect(corrected.rows[0]?.r).toBe("saved");
    expect(await refused(handOff(PRIYA, cited.id, cited.fingerprint))).toMatchObject({ hint: "release_stale" });
    expect(await state(PRIYA, cited.id)).toMatchObject({ changed: ["facts"] });

    const letterEdited = await approved();
    await save(letter);
    expect(await state(PRIYA, letterEdited.id)).toMatchObject({ changed: ["document"] });
    expect(await refused(handOff(PRIYA, letterEdited.id, letterEdited.fingerprint))).toMatchObject({ hint: "release_stale" });
  });

  it("rechecks the approver and the approval's time when handing off", async () => {
    const { id, fingerprint } = await approved();
    // Sam is no longer a lawyer of the firm: his approval doesn't carry it out.
    await db.query("update public.workspace_members set role = 'paralegal' where workspace_id = $1 and user_id = $2", [firm, SAM]);
    expect(await refused(handOff(PRIYA, id, fingerprint))).toMatchObject({ hint: "release_approver_gone" });
    await db.query("update public.workspace_members set role = 'attorney' where workspace_id = $1 and user_id = $2", [firm, SAM]);

    await db.query("update public.release_requests set expires_at = now() - interval '1 minute' where id = $1", [id]);
    expect(await refused(handOff(PRIYA, id, fingerprint))).toMatchObject({ code: "P0001" });
  });

  it("keeps internal drafts in the firm", async () => {
    const id = await create(PRIYA, openMatter, letter, "internal");
    await setRecipients(PRIYA, id, [ADA]);
    expect(await refused(ask(PRIYA, id, SAM))).toMatchObject({ hint: "release_internal" });
    // Making an approved package internal ends its approval.
    const pkg = await approved();
    await fn(PRIYA, "public.update_release($1, null, null, null, 'internal')", [pkg.id]);
    expect(await state(PRIYA, pkg.id)).toMatchObject({ status: "draft" });
    expect(await refused(handOff(PRIYA, pkg.id, pkg.fingerprint))).toMatchObject({ hint: "release_not_approved" });
  });

  it("keeps a walled matter's packages from Priya", async () => {
    const id = await create(RACHEL, walledMatter, walledLetter);
    await setRecipients(RACHEL, id, [ADA]);
    // Priya sees nothing of it, and can't act on it.
    expect(await asUser(PRIYA, (tx) => tx.query("select id from public.release_requests where id = $1", [id])).then((r) => r.rows)).toEqual([]);
    expect(
      await asUser(PRIYA, (tx) => tx.query("select * from public.release_recipients where release_id = $1", [id])).then((r) => r.rows),
    ).toEqual([]);
    expect(await state(PRIYA, id)).toBeNull();
    expect(await refused(setRecipients(PRIYA, id, [BEN]))).toMatchObject({ hint: "release_not_found" });
    expect(await refused(handOff(PRIYA, id, "0".repeat(64)))).toMatchObject({ hint: "release_not_found" });
    expect(await refused(create(PRIYA, walledMatter, walledLetter))).toMatchObject({ hint: "release_not_found" });
    // Nor can she start a package of her matter from the walled matter's letter.
    expect(await refused(create(PRIYA, openMatter, walledLetter))).toMatchObject({ code: expect.stringMatching(/P0001|23503/) });
    // Sam isn't on the walled matter, so he can't approve it.
    expect(await fn(RACHEL, "(select coalesce(jsonb_agg(user_id), '[]') from public.release_approvers($1))", [id])).toEqual([]);
    expect(await refused(ask(RACHEL, id, SAM))).toMatchObject({ hint: "release_approver" });
    // Nobody writes the tables directly.
    expect(
      await refused(
        asUser(PRIYA, (tx) =>
          tx.query(
            "insert into public.release_requests (workspace_id, client_id, matter_id, kind, title, purpose, document_id) values ($1, $2, $3, 'advice', 'x', 'x', $4)",
            [firm, acme, openMatter, letter],
          ),
        ),
      ),
    ).toMatchObject({ code: "42501" });
    expect(
      await refused(asUser(PRIYA, (tx) => tx.query("update public.release_requests set status = 'approved'"))),
    ).toMatchObject({ code: "42501" });
  });
});
