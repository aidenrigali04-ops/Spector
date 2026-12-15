import { markupToDoc } from "@spector/core/agreements";
import { beforeAll, describe, expect, it } from "vitest";
import type { Queryable } from "../src/types";
import { createTestDb, createUser, testSpectorDb, type TestPg } from "./harness";

/*
 * Approval before sending (Agreements, slice 17): whoever drafts an agreement asks a lawyer who can open it to
 * approve it; while they wait, or once they've asked for changes, it can't be sent; it goes out only as it was
 * approved. Hale & Ortiz LLP is synthetic.
 */
const RACHEL = "00000000-0000-4000-8000-0000000000e1"; // owner, leads the walled matter
const PRIYA = "00000000-0000-4000-8000-0000000000e2"; // paralegal
const SAM = "00000000-0000-4000-8000-0000000000e3"; // attorney, off the walled matter

let db: TestPg;
let firm: string;
let acme: string;
let bluefin: string;
let walledMatter: string;

async function one<T>(sql: string, params: unknown[] = [], on: Queryable = db): Promise<T> {
  const r = await on.query<T>(sql, params);
  return r.rows[0]!;
}
const asUser = <T>(user: string, fn: (tx: Queryable) => Promise<T>) =>
  testSpectorDb(db).asMember(user, fn);

async function refused(p: Promise<unknown>): Promise<Error & { code?: string; hint?: string }> {
  return p.then(
    () => {
      throw new Error("expected a refusal");
    },
    (e: Error & { code?: string; hint?: string }) => e,
  );
}

/** A draft by `who`, ready to send: Ada signs it. */
async function draft(who: string, where: { client?: string; matter?: string } = {}) {
  return asUser(who, async (tx) => {
    const { id } = await one<{ id: string }>(
      `insert into public.agreements (workspace_id, client_id, matter_id, title, content, variables)
       values ($1, $2, $3, 'Engagement letter', $4::jsonb, '{"Client.Name": "Acme Corp"}'::jsonb) returning id`,
      [
        firm,
        where.client ?? acme,
        where.matter ?? null,
        JSON.stringify(markupToDoc("# Engagement\n\nFor {{Client.Name}}.\n\n[[signature:client]]")),
      ],
      tx,
    );
    await tx.query(
      `insert into public.agreement_recipients (agreement_id, workspace_id, name, email, role, role_key, signing_order)
       values ($1, $2, 'Ada Moss', 'ada@acme.example', 'signer', 'client', 1)`,
      [id, firm],
    );
    return id;
  });
}

type State = {
  status: "pending" | "approved" | "changes" | null;
  approver_name?: string;
  requested_by_name?: string;
  note?: string | null;
  decision_note?: string | null;
  current?: boolean;
  fingerprint: string;
};
const ask = (who: string, ag: string, approver: string, note: string | null = null) =>
  asUser(who, (tx) =>
    one<{ r: Record<string, unknown> }>(
      "select public.request_agreement_approval($1, $2, $3) as r",
      [ag, approver, note],
      tx,
    ),
  ).then((x) => x.r);
const decide = (
  who: string,
  ag: string,
  approve: boolean,
  note: string | null = null,
  fingerprint: string | null = null,
) =>
  asUser(who, (tx) =>
    one<{ r: { status: string; fingerprint: string } }>(
      "select public.decide_agreement_approval($1, $2, $3, $4) as r",
      [ag, approve, note, fingerprint],
      tx,
    ),
  ).then((x) => x.r);
const withdraw = (who: string, ag: string) =>
  asUser(who, (tx) =>
    one<{ r: unknown }>("select public.withdraw_agreement_approval($1) as r", [ag], tx),
  ).then((x) => x.r);
const state = (who: string, ag: string) =>
  asUser(who, (tx) =>
    one<{ r: State | null }>("select public.agreement_approval_state($1) as r", [ag], tx),
  ).then((x) => x.r);
const approvers = (who: string, ag: string) =>
  asUser(who, (tx) =>
    tx.query<{ user_id: string; name: string; role: string }>(
      "select * from public.agreement_approvers($1)",
      [ag],
    ),
  ).then((r) => r.rows);
const send = (who: string, ag: string) =>
  asUser(who, (tx) => tx.query("select public.send_agreement($1)", [ag]));
const setClient = (who: string, ag: string, name: string) =>
  asUser(who, (tx) =>
    tx.query(
      "update public.agreements set variables = jsonb_build_object('Client.Name', $2::text) where id = $1",
      [ag, name],
    ),
  );
const notices = (user: string, ag: string) =>
  db
    .query<{ detail: string | null; actor_id: string | null; read: boolean }>(
      "select detail, actor_id, read_at is not null as read from public.notifications where user_id = $1 and agreement_id = $2 and kind = 'approval' order by created_at, id",
      [user, ag],
    )
    .then((r) => r.rows);
const kinds = (ag: string) =>
  db
    .query<{ kind: string; actor_label: string | null; details: Record<string, unknown> }>(
      "select kind, actor_label, details from public.agreement_events where agreement_id = $1 and kind like 'approval%' order by at, id",
      [ag],
    )
    .then((r) => r.rows);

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
    await one<{ id: string }>(
      "insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id",
      [RACHEL],
    )
  ).id;
  await db.query(
    "insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'paralegal'), ($1, $3, 'attorney')",
    [firm, PRIYA, SAM],
  );
  const client = async (name: string) =>
    (
      await one<{ id: string }>(
        "insert into public.clients (workspace_id, kind, name, created_by) values ($1, 'organization', $2, $3) returning id",
        [firm, name, RACHEL],
      )
    ).id;
  acme = await client("Acme Corp");
  bluefin = await client("Bluefin Ltd");
  walledMatter = (
    await one<{ id: string }>(
      "insert into public.matters (workspace_id, client_id, number, name, access, lead_id, created_by) values ($1, $2, '4004.001', 'Bluefin acquisition', 'walled', $3, $3) returning id",
      [firm, bluefin, RACHEL],
    )
  ).id;
}, 60_000);

describe("approval before sending", () => {
  it("holds a draft until the lawyer asked approves it, and sends it only as they approved it", async () => {
    const ag = await draft(PRIYA);
    // Who Priya could ask: the firm's lawyers who can open it.
    expect(await approvers(PRIYA, ag)).toEqual([
      { user_id: RACHEL, name: "Rachel Lee", role: "owner" },
      { user_id: SAM, name: "Sam Ortiz", role: "attorney" },
    ]);
    expect(await state(PRIYA, ag)).toMatchObject({ status: null });

    expect(await ask(PRIYA, ag, SAM, "  Rates as quoted to Ada?  ")).toEqual({
      status: "pending",
      approver_id: SAM,
      approver_name: "Sam Ortiz",
    });
    expect(await state(SAM, ag)).toMatchObject({
      status: "pending",
      requested_by_name: "Priya Shah",
      approver_name: "Sam Ortiz",
      note: "Rates as quoted to Ada?",
    });
    expect(await notices(SAM, ag)).toEqual([{ detail: null, actor_id: PRIYA, read: false }]);

    // Nobody sends it while Sam is asked, not even the owner.
    for (const who of [SAM, RACHEL]) {
      expect(await refused(send(who, ag))).toMatchObject({
        hint: "agreement_not_approved",
        message: "Waiting for Sam Ortiz to approve it before it's sent.",
      });
    }
    // Only Sam decides.
    for (const who of [PRIYA, RACHEL]) {
      expect(await refused(decide(who, ag, true))).toMatchObject({
        hint: "approval_not_yours",
        message: "Sam Ortiz was asked to approve it, not you.",
      });
    }
    // Not a version he didn't read, and changes say what.
    expect((await refused(decide(SAM, ag, true, null, "a".repeat(64)))).hint).toBe(
      "approval_changed",
    );
    expect((await refused(decide(SAM, ag, false, "  "))).hint).toBe("approval_note_needed");

    const seen = (await state(SAM, ag))!.fingerprint;
    expect(await decide(SAM, ag, true, null, seen)).toEqual({
      status: "approved",
      fingerprint: seen,
    });
    expect(await state(PRIYA, ag)).toMatchObject({ status: "approved", current: true });
    expect(await notices(SAM, ag)).toEqual([{ detail: null, actor_id: PRIYA, read: true }]);
    expect(await notices(PRIYA, ag)).toEqual([{ detail: "approved", actor_id: SAM, read: false }]);

    // A change after it was approved asks again; changing it back is what he approved.
    await setClient(PRIYA, ag, "Acme Corporation");
    expect(await state(PRIYA, ag)).toMatchObject({ status: "approved", current: false });
    expect(await refused(send(SAM, ag))).toMatchObject({
      hint: "agreement_not_approved",
      message: "It changed after Sam Ortiz approved it: ask again.",
    });
    await setClient(PRIYA, ag, "Acme Corp");
    expect(await state(PRIYA, ag)).toMatchObject({ current: true });
    // The signing order and the title aren't what he approved; who signs is.
    await asUser(PRIYA, (tx) =>
      tx.query(
        "update public.agreements set title = 'Engagement letter (Acme)', signing_order = true where id = $1",
        [ag],
      ),
    );
    expect(await state(PRIYA, ag)).toMatchObject({ current: true });
    await asUser(PRIYA, (tx) =>
      tx.query(
        "update public.agreement_recipients set email = 'ada.moss@acme.example' where agreement_id = $1",
        [ag],
      ),
    );
    expect(await state(PRIYA, ag)).toMatchObject({ current: false });
    await asUser(PRIYA, (tx) =>
      tx.query(
        "update public.agreement_recipients set email = 'ADA@acme.example' where agreement_id = $1",
        [ag],
      ),
    );
    expect(await state(PRIYA, ag)).toMatchObject({ current: true });

    await send(SAM, ag);
    expect(await kinds(ag)).toEqual([
      {
        kind: "approval_requested",
        actor_label: "Priya Shah",
        details: { approver: "Sam Ortiz", approver_id: SAM, note: "Rates as quoted to Ada?" },
      },
      {
        kind: "approval_given",
        actor_label: "Sam Ortiz",
        details: { name: "Sam Ortiz", requested_by: "Priya Shah", fingerprint: seen },
      },
    ]);
    const audit = await db.query<{ action: string; summary: string }>(
      "select action, summary from public.audit_events where target_id = $1 and action like 'agreement.approval%' order by at, action collate \"C\"",
      [ag],
    );
    expect(audit.rows).toEqual([
      {
        action: "agreement.approval_requested",
        summary: "Asked Sam Ortiz to approve the agreement Engagement letter",
      },
      {
        action: "agreement.approval_given",
        summary: "Approved the agreement Engagement letter to send",
      },
    ]);
    // Out for signature, there's nothing left to approve.
    expect((await refused(ask(PRIYA, ag, RACHEL))).hint).toBe("agreement_not_draft");
  });

  it("keeps it back after changes are asked for until someone approves it again; withdrawing never gets round an answer", async () => {
    const ag = await draft(PRIYA);
    await ask(PRIYA, ag, RACHEL);
    expect(await refused(ask(PRIYA, ag, SAM))).toMatchObject({
      hint: "approval_pending",
      message: "Already waiting for Rachel Lee to approve it.",
    });

    expect(await decide(RACHEL, ag, false, "Use the 2026 rates.")).toMatchObject({
      status: "changes",
    });
    expect(await notices(PRIYA, ag)).toEqual([
      { detail: "changes", actor_id: RACHEL, read: false },
    ]);
    expect(await refused(send(SAM, ag))).toMatchObject({
      hint: "agreement_not_approved",
      message: "Rachel Lee asked for changes: “Use the 2026 rates.” Ask again once it's changed.",
    });
    // A decision stands: there's nothing waiting to withdraw.
    expect((await refused(withdraw(PRIYA, ag))).hint).toBe("approval_not_pending");
    expect((await refused(decide(RACHEL, ag, true))).hint).toBe("approval_not_pending");

    // Asking again starts over, of anyone; what the last round said is read.
    await ask(PRIYA, ag, SAM, "Rates updated.");
    expect(await state(PRIYA, ag)).toMatchObject({
      status: "pending",
      approver_name: "Sam Ortiz",
      note: "Rates updated.",
      decision_note: null,
    });
    expect(await notices(PRIYA, ag)).toEqual([{ detail: "changes", actor_id: RACHEL, read: true }]);
    expect(await notices(SAM, ag)).toEqual([{ detail: null, actor_id: PRIYA, read: false }]);

    // Whoever asked, or an owner or admin, withdraws it; not the approver. Asked again after a decision, taking
    // it back brings that decision back: asking again and withdrawing never gets round "changes".
    expect(await refused(withdraw(SAM, ag))).toMatchObject({ hint: "approval_not_yours" });
    expect(await withdraw(RACHEL, ag)).toEqual({ status: "changes" });
    expect(await state(PRIYA, ag)).toMatchObject({
      status: "changes",
      approver_name: "Rachel Lee",
      requested_by_name: "Priya Shah",
      decision_note: "Use the 2026 rates.",
    });
    expect(await refused(send(SAM, ag))).toMatchObject({ hint: "agreement_not_approved" });
    expect(await notices(SAM, ag)).toEqual([{ detail: null, actor_id: PRIYA, read: true }]);
    expect(
      (await kinds(ag)).map((e) => [
        e.kind,
        e.actor_label,
        e.details.approver ?? e.details.note ?? null,
        e.details.restored ?? null,
      ]),
    ).toEqual([
      ["approval_requested", "Priya Shah", "Rachel Lee", null],
      ["approval_changes", "Rachel Lee", "Use the 2026 rates.", null],
      ["approval_requested", "Priya Shah", "Sam Ortiz", null],
      ["approval_withdrawn", "Rachel Lee", "Sam Ortiz", "changes"],
    ]);

    // An approval comes back the same way, and still holds only for what it was of.
    await ask(PRIYA, ag, SAM, "Rates updated.");
    await decide(SAM, ag, true);
    await setClient(PRIYA, ag, "Acme Corporation");
    await ask(PRIYA, ag, RACHEL);
    expect(await withdraw(PRIYA, ag)).toEqual({ status: "approved" });
    expect(await state(PRIYA, ag)).toMatchObject({
      status: "approved",
      approver_name: "Sam Ortiz",
      current: false,
    });
    expect(await refused(send(SAM, ag))).toMatchObject({
      message: "It changed after Sam Ortiz approved it: ask again.",
    });
    await setClient(PRIYA, ag, "Acme Corp");
    await send(SAM, ag);

    // A first request taken back leaves it as if nobody had asked: it sends.
    const fresh = await draft(PRIYA);
    await ask(PRIYA, fresh, RACHEL);
    expect(await withdraw(PRIYA, fresh)).toEqual({ status: null });
    expect(await state(PRIYA, fresh)).toMatchObject({ status: null });
    expect(await notices(RACHEL, fresh)).toEqual([{ detail: null, actor_id: PRIYA, read: true }]);
    await send(SAM, fresh);
  });

  it("is a lawyer's to give who can open it, never your own, and only through the functions", async () => {
    const ag = await draft(PRIYA);
    expect(await refused(ask(PRIYA, ag, PRIYA))).toMatchObject({ hint: "approval_self" });
    expect(await refused(ask(SAM, ag, PRIYA))).toMatchObject({
      hint: "approval_approver",
      message: "Only a lawyer who can open this agreement approves it.",
    });
    expect((await refused(ask(SAM, ag, SAM))).hint).toBe("approval_self");

    // Behind the wall Sam can't open it, so he can't approve it.
    const walled = await draft(RACHEL, { client: bluefin, matter: walledMatter });
    expect(await approvers(RACHEL, walled)).toEqual([]);
    expect((await refused(ask(RACHEL, walled, SAM))).hint).toBe("approval_approver");
    expect((await refused(approvers(SAM, walled))).hint).toBe("agreement_not_found");
    expect(await state(SAM, walled)).toBeNull();

    // Approved as it stands: asking again is pointless.
    await ask(PRIYA, ag, SAM);
    await decide(SAM, ag, true);
    expect(await refused(ask(PRIYA, ag, RACHEL))).toMatchObject({
      hint: "approval_current",
      message: "Sam Ortiz already approved it as it is.",
    });

    // Someone who stops being a lawyer stops approving.
    const other = await draft(PRIYA);
    await ask(PRIYA, other, SAM);
    expect(await state(PRIYA, other)).toMatchObject({ approver_can_decide: true });
    await db.query(
      "update public.workspace_members set role = 'paralegal' where workspace_id = $1 and user_id = $2",
      [firm, SAM],
    );
    try {
      expect((await refused(decide(SAM, other, true))).hint).toBe("approval_approver");
      // It waits on nobody who can answer: the page says to withdraw it, and nobody sends it meanwhile.
      expect(await state(PRIYA, other)).toMatchObject({ status: "pending", approver_can_decide: false });
      expect((await refused(send(RACHEL, other))).hint).toBe("agreement_not_approved");
    } finally {
      await db.query(
        "update public.workspace_members set role = 'attorney' where workspace_id = $1 and user_id = $2",
        [firm, SAM],
      );
    }

    // Members read where it stands; nobody writes it by hand.
    const row = await asUser(PRIYA, (tx) =>
      tx.query<{ status: string }>(
        "select status from public.agreement_approvals where agreement_id = $1",
        [other],
      ),
    );
    expect(row.rows).toEqual([{ status: "pending" }]);
    expect(
      (
        await refused(
          asUser(SAM, (tx) =>
            tx.query(
              "update public.agreement_approvals set status = 'approved', decided_at = now() where agreement_id = $1",
              [other],
            ),
          ),
        )
      ).code,
    ).toBe("42501");
    expect(
      (
        await refused(
          asUser(SAM, (tx) =>
            tx.query("delete from public.agreement_approvals where agreement_id = $1", [other]),
          ),
        )
      ).code,
    ).toBe("42501");

    // In the trash, nothing to ask about.
    const gone = await draft(PRIYA);
    await asUser(PRIYA, (tx) =>
      tx.query("update public.agreements set deleted_at = now(), deleted_by = $2 where id = $1", [
        gone,
        PRIYA,
      ]),
    );
    expect((await refused(ask(PRIYA, gone, SAM))).hint).toBe("agreement_not_found");
  });

  it("tells nobody who turned assignments off, and nobody about their own step", async () => {
    const ag = await draft(PRIYA);
    await db.query(
      `insert into public.notification_preferences (workspace_id, user_id, assignments) values ($1, $2, false)
       on conflict (workspace_id, user_id) do update set assignments = false`,
      [firm, SAM],
    );
    try {
      await ask(PRIYA, ag, SAM);
      expect(await notices(SAM, ag)).toEqual([]);
    } finally {
      await db.query(
        "update public.notification_preferences set assignments = true where workspace_id = $1 and user_id = $2",
        [firm, SAM],
      );
    }
    await decide(SAM, ag, true);
    expect(await notices(PRIYA, ag)).toEqual([{ detail: "approved", actor_id: SAM, read: false }]);
  });

  it("tells nobody who has left the firm how it was decided", async () => {
    const ag = await draft(PRIYA);
    await ask(PRIYA, ag, SAM);
    await db.query("delete from public.workspace_members where workspace_id = $1 and user_id = $2", [
      firm,
      PRIYA,
    ]);
    try {
      expect(await decide(SAM, ag, true)).toMatchObject({ status: "approved" });
      expect(await notices(PRIYA, ag)).toEqual([]);
    } finally {
      await db.query(
        "insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'paralegal')",
        [firm, PRIYA],
      );
    }
  });
});
