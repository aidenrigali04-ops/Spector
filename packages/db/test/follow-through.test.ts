import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, createUser, type TestPg, type TestTx } from "./harness";

/*
 * M1 Clients and matters, Slice 8, Task 50: status and follow-through. Completing a task, getting the result
 * and telling the client are separate. Hale & Ortiz LLP is synthetic; every name is invented.
 *
 * Rachel owns the firm. Sam is an attorney. Priya is a paralegal, off the walled Falcon matter. Olu is in
 * another firm.
 */
const RACHEL = "00000000-0000-4000-8000-0000000008a1";
const SAM = "00000000-0000-4000-8000-0000000008a2";
const PRIYA = "00000000-0000-4000-8000-0000000008a3";
const OLU = "00000000-0000-4000-8000-0000000008a4";

let db: TestPg;
let firm: string;
let acme: string;
let acmeMatter: string;
let acmeLease: string;
let falconClient: string;
let falcon: string;

async function one<T>(sql: string, params: unknown[] = [], on: TestPg | TestTx = db): Promise<T> {
  return (await on.query<T>(sql, params)).rows[0]!;
}
const id = async (sql: string, params: unknown[], on: TestPg | TestTx = db) => (await one<{ id: string }>(sql, params, on)).id;
const actAs = (tx: TestTx, user: string) => tx.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);

/** Runs a write that should be refused, in a savepoint so the test's transaction carries on, and returns its code. */
async function refused(tx: TestTx, write: () => Promise<unknown>): Promise<string | undefined> {
  await tx.query("savepoint refused");
  try {
    await write();
  } catch (err) {
    await tx.query("rollback to savepoint refused");
    return (err as { code?: string }).code;
  }
  await tx.query("release savepoint refused");
  throw new Error("The write went through");
}

const update = (tx: TestTx, on: { client?: string; matter?: string }, status = "draft") =>
  id(
    "insert into public.client_updates (workspace_id, client_id, matter_id, channel, body, status) values ($1, $2, $3, 'email', 'We requested the records on Tuesday.', $4) returning id",
    [firm, on.client ?? acme, on.matter ?? null, status],
    tx,
  );
const move = (tx: TestTx, update: string, status: string, extra = "") =>
  tx.query(`update public.client_updates set status = $2${extra} where id = $1`, [update, status]);
const call = (tx: TestTx, on: { client?: string; matter?: string }, outcome: string, at = "now()") =>
  id(
    `insert into public.activities (workspace_id, kind, client_id, matter_id, body, outcome, occurred_at) values ($1, 'call', $2, $3, 'Called about the records.', $4, ${at}) returning id`,
    [firm, on.client ?? null, on.matter ?? null, outcome],
    tx,
  );
async function item(tx: TestTx, matter: string, labels: string[]): Promise<string> {
  const w = await id(
    `insert into public.waiting_items (workspace_id, matter_id, expected_result, counterparty, proof_required, review_on)
     values ($1, $2, 'Records and the bill', 'North Imaging', 'The complete file', current_date + 3) returning id`,
    [firm, matter],
    tx,
  );
  await tx.query(
    "insert into public.waiting_item_parts (workspace_id, item_id, label, position) select $1, $2, label, ord from unnest($3::text[]) with ordinality as u(label, ord)",
    [firm, w, labels],
  );
  return w;
}
const parts = async (tx: TestTx, item: string) =>
  (await tx.query<{ id: string; label: string }>("select id, label from public.waiting_item_parts where item_id = $1 order by position", [item])).rows;
const state = async (tx: TestTx, item: string) =>
  one<{ state: string; parts_accepted: number; parts_to_review: number }>(
    "select state, parts_accepted, parts_to_review from public.waiting_item_status where id = $1",
    [item],
    tx,
  );
const status = (tx: TestTx, matter: string) =>
  one<Record<string, unknown>>("select * from public.matter_follow_through where matter_id = $1", [matter], tx);

beforeAll(async () => {
  db = await createTestDb();
  await createUser(db, RACHEL, "rachel.lee@haleortiz.example");
  await createUser(db, SAM, "sam.okafor@haleortiz.example");
  await createUser(db, PRIYA, "priya.shah@haleortiz.example");
  await createUser(db, OLU, "olu.ade@brightline.example");
  firm = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id", [RACHEL]);
  await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney'), ($1, $3, 'paralegal')", [firm, SAM, PRIYA]);
  await db.query("insert into public.workspaces (kind, name, created_by) values ('org', 'Brightline Legal', $1)", [OLU]);
  acme = await id("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', 'Acme Supply Co', 'client', $2) returning id", [
    firm,
    RACHEL,
  ]);
  acmeMatter = await id(
    "insert into public.matters (workspace_id, client_id, name, access, practice_area, created_by) values ($1, $2, 'Acme supply dispute', 'open', 'Litigation', $3) returning id",
    [firm, acme, RACHEL],
  );
  acmeLease = await id(
    "insert into public.matters (workspace_id, client_id, name, access, practice_area, created_by) values ($1, $2, 'Acme lease renewal', 'open', 'Real estate', $3) returning id",
    [firm, acme, RACHEL],
  );
  falconClient = await id("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', 'Falcon Aerospace', 'client', $2) returning id", [
    firm,
    RACHEL,
  ]);
  // Walled, and Sam leads it: Rachel (the owner) and Priya aren't on its team.
  falcon = await id(
    "insert into public.matters (workspace_id, client_id, name, access, practice_area, created_by) values ($1, $2, 'Falcon acquisition', 'walled', 'Corporate', $3) returning id",
    [firm, falconClient, SAM],
  );
}, 60_000);

describe("client updates", () => {
  it("move only along the allowed path, and a held one needs an attorney to approve it", async () => {
    await asUser(db, PRIYA, async (tx) => {
      expect(await refused(tx, () => update(tx, { matter: acmeMatter }, "delivered"))).toBe("23514");
      const u = await update(tx, { matter: acmeMatter });
      expect(await refused(tx, () => move(tx, u, "delivered"))).toBe("23514");
      await move(tx, u, "held");
      expect(await refused(tx, () => move(tx, u, "sent"))).toBe("42501");
      await actAs(tx, SAM);
      await move(tx, u, "sent");
      const sent = await one<{ approved_by: string; sent_at: string | null }>("select approved_by, sent_at from public.client_updates where id = $1", [u], tx);
      expect(sent.approved_by).toBe(SAM);
      expect(sent.sent_at).not.toBeNull();
      expect(await refused(tx, () => tx.query("update public.client_updates set body = 'Changed after sending.' where id = $1", [u]))).toBe("23514");
      expect(await refused(tx, () => move(tx, u, "failed"))).toBe("23514"); // a reason is required
      await move(tx, u, "failed", ", failed_reason = 'Bounced: mailbox full'");
      await move(tx, u, "sent");
      await move(tx, u, "delivered");
      expect(await refused(tx, () => move(tx, u, "sent"))).toBe("23514");
      expect(await refused(tx, () => move(tx, u, "draft"))).toBe("23514");
    });
  });

  it("once held, only an attorney sends one, back in draft too, and nobody can write that it wasn't", async () => {
    await asUser(db, PRIYA, async (tx) => {
      const held = (u: string) => one<{ held: boolean; approved_by: string | null }>("select held_at is not null as held, approved_by from public.client_updates where id = $1", [u], tx);
      for (const u of [await update(tx, { matter: acmeMatter }, "held"), await update(tx, { matter: acmeMatter })]) {
        await move(tx, u, "held");
        await move(tx, u, "draft");
        await tx.query("update public.client_updates set body = 'Reworded.', held_at = null where id = $1", [u]);
        expect(await held(u)).toEqual({ held: true, approved_by: null });
        expect(await refused(tx, () => move(tx, u, "sent"))).toBe("42501");
        expect(await refused(tx, () => move(tx, u, "sent", ", held_at = null"))).toBe("42501");
        await actAs(tx, SAM);
        await move(tx, u, "sent");
        expect(await held(u)).toEqual({ held: true, approved_by: SAM });
        await actAs(tx, PRIYA);
      }
      // One nobody held goes as before, and isn't marked by whoever writes it.
      const plain = await update(tx, { matter: acmeMatter });
      await tx.query("update public.client_updates set held_at = now() where id = $1", [plain]);
      await move(tx, plain, "sent");
      expect(await held(plain)).toEqual({ held: false, approved_by: null });
    });
  });

  it("a delivery is never dated before it was sent or in the future", async () => {
    await asUser(db, SAM, async (tx) => {
      const u = await update(tx, { matter: acmeMatter }, "sent");
      await move(tx, u, "delivered", ", delivered_at = now() + interval '3 days'");
      const r = await one<{ ok: boolean }>("select delivered_at <= now() and delivered_at >= sent_at as ok from public.client_updates where id = $1", [u], tx);
      expect(r.ok).toBe(true);
    });
  });
});

describe("last verified client contact", () => {
  it("moves for a connected call and a delivered update, and nothing else", async () => {
    await asUser(db, SAM, async (tx) => {
      expect((await status(tx, acmeLease)).last_contact_at).toBeNull();
      await call(tx, { matter: acmeLease }, "left_voicemail");
      await tx.query("insert into public.activities (workspace_id, kind, matter_id, body) values ($1, 'meeting', $2, 'Met the client.')", [firm, acmeLease]);
      const draft = await update(tx, { matter: acmeLease });
      const held = await update(tx, { matter: acmeLease }, "held");
      const sent = await update(tx, { matter: acmeLease }, "sent");
      const failed = await update(tx, { matter: acmeLease }, "sent");
      await move(tx, failed, "failed", ", failed_reason = 'Returned to sender'");
      expect(draft && held && sent).toBeTruthy();
      expect((await status(tx, acmeLease)).last_contact_at).toBeNull();

      const connected = await call(tx, { matter: acmeLease }, "connected", "now() - interval '2 days'");
      expect((await status(tx, acmeLease)).last_contact_ref).toBe(connected);
      await move(tx, sent, "delivered");
      expect((await status(tx, acmeLease)).last_contact_ref).toBe(sent);
      expect((await status(tx, acmeLease)).last_contact_kind).toBe("update");

      // A call on another matter isn't this matter's contact; a client-wide one is.
      const other = await call(tx, { matter: acmeMatter }, "connected", "now() + interval '1 minute'");
      expect((await status(tx, acmeLease)).last_contact_ref).toBe(sent);
      expect(other).toBeTruthy();
      const clientWide = await call(tx, { client: acme }, "connected", "now() + interval '2 minutes'");
      expect((await status(tx, acmeLease)).last_contact_ref).toBe(clientWide);

      // Deleting the call falls back to what's left.
      await tx.query("update public.activities set deleted_at = now() where id = $1", [clientWide]);
      expect((await status(tx, acmeLease)).last_contact_ref).toBe(sent);
    });

    // A release handed off to the client counts once someone confirms it arrived; a filing never does.
    const doc = await id(
      "insert into public.documents (workspace_id, client_id, matter_id, title, owner_id, created_by, updated_by) values ($1, $2, $3, 'Renewal advice', $4, $4, $4) returning id",
      [firm, acme, acmeLease, RACHEL],
    );
    const release = (kind: string) =>
      id(
        "insert into public.release_requests (workspace_id, client_id, matter_id, kind, title, purpose, document_id, status, created_by) values ($1, $2, $3, $4, 'Renewal terms', 'Advise on the renewal', $5, 'handed_off', $6) returning id",
        [firm, acme, acmeLease, kind, doc, RACHEL],
      );
    const handOff = (r: string, outcome: string | null) =>
      db.query(
        `insert into public.release_handoffs (release_id, workspace_id, round, fingerprint, how, outcome, outcome_at) values ($1, $2, 1, repeat('a', 64), 'copied', $3, case when $3::text is null then null else now() + interval '5 minutes' end)`,
        [r, firm, outcome],
      );
    const filing = await release("filing");
    await handOff(filing, "confirmed");
    const pending = await release("advice");
    await handOff(pending, null);
    const lost = await release("client_message");
    await handOff(lost, "failed");
    // (asUser rolls back, so the calls and updates above are gone.)
    await asUser(db, SAM, async (tx) => expect((await status(tx, acmeLease)).last_contact_at).toBeNull());
    const advice = await release("advice");
    await handOff(advice, "confirmed");
    await asUser(db, SAM, async (tx) => {
      expect((await status(tx, acmeLease)).last_contact_ref).toBe(advice);
      expect((await status(tx, acmeLease)).last_contact_kind).toBe("release");
    });
  });
});

describe("waiting items", () => {
  it("are open, partly satisfied and satisfied by their parts, and a part sent back opens again", async () => {
    await asUser(db, PRIYA, async (tx) => {
      const w = await item(tx, acmeMatter, ["Records", "Bill"]);
      const [records, bill] = await parts(tx, w);
      expect(await state(tx, w)).toEqual({ state: "open", parts_accepted: 0, parts_to_review: 0 });

      // The bill arrives: received, not yet accepted, and only an attorney accepts it.
      await tx.query("update public.waiting_item_parts set received_at = now(), received_note = 'Bill for March 5' where id = $1", [bill!.id]);
      expect(await state(tx, w)).toEqual({ state: "open", parts_accepted: 0, parts_to_review: 1 });
      expect(await refused(tx, () => tx.query("update public.waiting_item_parts set review = 'accepted' where id = $1", [bill!.id]))).toBe("42501");
      await actAs(tx, SAM);
      await tx.query("update public.waiting_item_parts set review = 'accepted' where id = $1", [bill!.id]);
      expect(await state(tx, w)).toEqual({ state: "partly", parts_accepted: 1, parts_to_review: 0 });

      // The records come, but they're the wrong ones: sent back, outstanding again.
      expect(await refused(tx, () => tx.query("update public.waiting_item_parts set review = 'accepted' where id = $1", [records!.id]))).toBe("23514");
      await actAs(tx, PRIYA);
      await tx.query("update public.waiting_item_parts set received_at = now() where id = $1", [records!.id]);
      await actAs(tx, SAM);
      await tx.query("update public.waiting_item_parts set review = 'returned', review_note = 'Wrong date range' where id = $1", [records!.id]);
      const back = await one<{ received_at: string | null; review: string }>("select received_at, review from public.waiting_item_parts where id = $1", [records!.id], tx);
      expect(back).toEqual({ received_at: null, review: "returned" });
      expect((await state(tx, w)).state).toBe("partly");

      await actAs(tx, PRIYA);
      await tx.query("update public.waiting_item_parts set received_at = now() where id = $1", [records!.id]);
      expect((await one<{ review: string }>("select review from public.waiting_item_parts where id = $1", [records!.id], tx)).review).toBe("pending");
      await actAs(tx, SAM);
      await tx.query("update public.waiting_item_parts set review = 'accepted' where id = $1", [records!.id]);
      expect((await state(tx, w)).state).toBe("satisfied");
    });
  });

  it("finishing the task an item follows doesn't close it, and the task must be on the same matter", async () => {
    await asUser(db, PRIYA, async (tx) => {
      const task = await id("insert into public.tasks (workspace_id, title, matter_id) values ($1, 'Send the records request', $2) returning id", [firm, acmeMatter], tx);
      const otherTask = await id("insert into public.tasks (workspace_id, title, matter_id) values ($1, 'Renewal letter', $2) returning id", [firm, acmeLease], tx);
      const w = await item(tx, acmeMatter, ["Records"]);
      await tx.query("update public.waiting_items set task_id = $2 where id = $1", [w, task]);
      expect(await refused(tx, () => tx.query("update public.waiting_items set task_id = $2 where id = $1", [w, otherTask]))).toBe("23514");
      await tx.query("update public.tasks set completed_at = now() where id = $1", [task]);
      expect((await state(tx, w)).state).toBe("open");
      expect(await refused(tx, () => tx.query("update public.waiting_items set matter_id = $2 where id = $1", [w, acmeLease]))).toBe("23514");
      expect(await refused(tx, () => tx.query("update public.waiting_items set backup_id = owner_id where id = $1", [w]))).toBe("23514");
    });
  });

  it("name an owner and a backup at the firm, and outlast their leaving it", async () => {
    const LEAVER = "00000000-0000-4000-8000-0000000008a5";
    await createUser(db, LEAVER, "lee.brant@haleortiz.example");
    await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney')", [firm, LEAVER]);
    await asUser(db, PRIYA, async (tx) => {
      const w = await item(tx, acmeMatter, ["Records"]);
      expect(await refused(tx, () => tx.query("update public.waiting_items set owner_id = $2 where id = $1", [w, OLU]))).toBe("23503");
      expect(await refused(tx, () => tx.query("update public.waiting_items set backup_id = $2 where id = $1", [w, OLU]))).toBe("23503");
      expect(
        await refused(tx, () =>
          tx.query("insert into public.client_promises (workspace_id, client_id, words, due_on, owner_id) values ($1, $2, 'A call back', current_date, $3)", [firm, acme, OLU]),
        ),
      ).toBe("23503");
    });
    const w = await id(
      `insert into public.waiting_items (workspace_id, matter_id, expected_result, counterparty, proof_required, review_on, owner_id, backup_id, created_by)
       values ($1, $2, 'Signed estoppel', 'Landlord', 'The signed page', current_date + 5, $3, $4, $3) returning id`,
      [firm, acmeLease, SAM, LEAVER],
    );
    const p = await id(
      "insert into public.client_promises (workspace_id, client_id, words, due_on, owner_id, created_by) values ($1, $2, 'The draft by Friday', current_date + 2, $3, $3) returning id",
      [firm, acme, LEAVER],
    );
    await db.query("delete from public.workspace_members where workspace_id = $1 and user_id = $2", [firm, LEAVER]);
    expect(await one("select backup_id from public.waiting_items where id = $1", [w])).toEqual({ backup_id: LEAVER });
    expect(await one("select owner_id from public.client_promises where id = $1", [p])).toEqual({ owner_id: LEAVER });
  });
});

describe("promises", () => {
  it("are kept by hand, only by a delivered update to the same client", async () => {
    await asUser(db, PRIYA, async (tx) => {
      const p = await id(
        "insert into public.client_promises (workspace_id, client_id, matter_id, words, due_on, source) values ($1, $2, $3, 'An update on Friday', current_date + 2, 'Call on Monday') returning id",
        [firm, acme, acmeMatter],
        tx,
      );
      const sent = await update(tx, { matter: acmeMatter }, "sent");
      expect(await refused(tx, () => tx.query("update public.client_promises set status = 'kept', kept_update_id = $2 where id = $1", [p, sent]))).toBe("23514");
      await move(tx, sent, "delivered");
      await tx.query("update public.client_promises set status = 'kept', kept_update_id = $2 where id = $1", [p, sent]);
      const kept = await one<{ resolved_by: string }>("select resolved_by from public.client_promises where id = $1", [p], tx);
      expect(kept.resolved_by).toBe(PRIYA);
      await tx.query("update public.client_promises set status = 'open', kept_update_id = null where id = $1", [p]);
      expect((await one<{ resolved_at: string | null }>("select resolved_at from public.client_promises where id = $1", [p], tx)).resolved_at).toBeNull();
      expect(
        await refused(tx, () =>
          tx.query("insert into public.client_promises (workspace_id, client_id, words, due_on, status) values ($1, $2, 'Call back', current_date, 'kept')", [firm, acme]),
        ),
      ).toBe("23514");
    });
  });
});

describe("marked notes", () => {
  it("need a matter, never move off it, keep their mark, and stay off the client's timeline", async () => {
    await asUser(db, SAM, async (tx) => {
      expect(
        await refused(tx, () => tx.query("insert into public.activities (workspace_id, kind, client_id, body, marked) values ($1, 'note', $2, 'Offer of 40', 'offer')", [firm, acme])),
      ).toBe("23514");
      const marked = await id(
        "insert into public.activities (workspace_id, kind, matter_id, body, marked) values ($1, 'note', $2, 'They offered 40; we hold at 60.', 'offer') returning id",
        [firm, acmeMatter],
        tx,
      );
      const plain = await id("insert into public.activities (workspace_id, kind, matter_id, body) values ($1, 'note', $2, 'Sent the scheduling letter.') returning id", [firm, acmeMatter], tx);
      expect(await refused(tx, () => tx.query("update public.activities set matter_id = $2 where id = $1", [marked, acmeLease]))).toBe("23514");
      expect(await refused(tx, () => tx.query("update public.activities set matter_id = null where id = $1", [marked]))).toBe("23514");
      expect(await refused(tx, () => tx.query("update public.activities set marked = null where id = $1", [marked]))).toBe("23514");
      await tx.query("update public.activities set marked = 'strategy' where id = $1", [marked]);
      // A plain note can't be marked and moved in one go.
      expect(await refused(tx, () => tx.query("update public.activities set marked = 'medical', matter_id = $2 where id = $1", [plain, acmeLease]))).toBe("23514");

      const ids = async (object: string, target: string) =>
        (await tx.query<{ id: string }>("select id from public.timeline(target_object => $1, target_id => $2)", [object, target])).rows.map((r) => r.id);
      expect(await ids("matter", acmeMatter)).toEqual(expect.arrayContaining([marked, plain]));
      expect(await ids("matter", acmeLease)).not.toContain(marked);
      const client = await ids("client", acme);
      expect(client).toContain(plain);
      expect(client).not.toContain(marked);
    });
  });
});

describe("the status pane", () => {
  it("answers each question from rows the reader can open, and its counts equal those rows", async () => {
    await asUser(db, SAM, async (tx) => {
      const w1 = await item(tx, acmeMatter, ["Records", "Bill"]);
      await item(tx, acmeMatter, ["Signed authorization"]);
      const cancelled = await item(tx, acmeMatter, ["Old request"]);
      await tx.query("update public.waiting_items set cancelled_at = now() where id = $1", [cancelled]);
      const [, bill] = await parts(tx, w1);
      await tx.query("update public.waiting_item_parts set received_at = now() where id = $1", [bill!.id]);
      await update(tx, { matter: acmeMatter }, "held");
      const soon = await id("insert into public.tasks (workspace_id, title, matter_id, due_at) values ($1, 'Chase North Imaging', $2, now() + interval '1 day') returning id", [firm, acmeMatter], tx);
      await tx.query("insert into public.tasks (workspace_id, title, matter_id) values ($1, 'Undated task', $2)", [firm, acmeMatter]);

      const s = await status(tx, acmeMatter);
      expect(s).toMatchObject({ waiting_open: 2, waiting_partly: 0, review_parts: 1, review_updates: 1, next_task_id: soon, last_change_kind: "part" });
      const rows = await one<{ open: number; to_review: number; held: number }>(
        `select (select count(*)::int from public.waiting_item_status where matter_id = $1 and state in ('open', 'partly')) as open,
                (select coalesce(sum(parts_to_review), 0)::int from public.waiting_item_status where matter_id = $1 and state in ('open', 'partly')) as to_review,
                (select count(*)::int from public.client_updates where matter_id = $1 and status = 'held' and deleted_at is null) as held`,
        [acmeMatter],
        tx,
      );
      expect(rows).toEqual({ open: s.waiting_open, to_review: s.review_parts, held: s.review_updates });
    });
  });
});

describe("walls", () => {
  it("someone off a walled matter sees none of its items, parts, updates, promises or status", async () => {
    const made = await asUser(db, SAM, async (tx) => {
      const w = await item(tx, falcon, ["Disclosure schedules"]);
      const u = await update(tx, { matter: falcon });
      const p = await id("insert into public.client_promises (workspace_id, client_id, matter_id, words, due_on) values ($1, $2, $3, 'Draft by Monday', current_date) returning id", [
        firm,
        falconClient,
        falcon,
      ], tx);
      await actAs(tx, PRIYA);
      const priya = await one<{ items: number; parts: number; updates: number; promises: number; status: number }>(
        `select (select count(*)::int from public.waiting_items where id = $1) as items,
                (select count(*)::int from public.waiting_item_parts where item_id = $1) as parts,
                (select count(*)::int from public.client_updates where id = $2) as updates,
                (select count(*)::int from public.client_promises where id = $3) as promises,
                (select count(*)::int from public.matter_follow_through where matter_id = $4) as status`,
        [w, u, p, falcon],
        tx,
      );
      const write = await refused(tx, () =>
        tx.query("insert into public.waiting_items (workspace_id, matter_id, expected_result, counterparty, review_on) values ($1, $2, 'x', 'y', current_date)", [firm, falcon]),
      );
      const part = await refused(tx, () => tx.query("insert into public.waiting_item_parts (workspace_id, item_id, label) values ($1, $2, 'Snuck in')", [firm, w]));
      await actAs(tx, RACHEL);
      const rachel = await one<{ n: number }>("select count(*)::int as n from public.waiting_items where id = $1", [w], tx);
      await actAs(tx, OLU);
      const olu = await one<{ n: number }>(
        "select (select count(*) from public.waiting_items) + (select count(*) from public.client_updates) + (select count(*) from public.client_promises) + (select count(*) from public.matter_follow_through) as n",
        [],
        tx,
      );
      return { priya, write, part, rachel: rachel.n, olu: Number(olu.n) };
    });
    expect(made.priya).toEqual({ items: 0, parts: 0, updates: 0, promises: 0, status: 0 });
    expect(made.write).toBe("42501");
    expect(made.part).toBe("42501");
    expect(made.rachel).toBe(0); // walled: the owner isn't on its team
    expect(made.olu).toBe(0);
  });

  it("nobody writes a row in someone else's name", async () => {
    await asUser(db, PRIYA, async (tx) => {
      expect(
        await refused(tx, () =>
          tx.query("insert into public.client_updates (workspace_id, client_id, channel, body, created_by) values ($1, $2, 'email', 'Hello', $3)", [firm, acme, SAM]),
        ),
      ).toBe("42501");
    });
  });
});
