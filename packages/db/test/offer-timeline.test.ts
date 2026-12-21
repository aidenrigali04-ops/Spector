import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, createUser, type TestPg, type TestTx } from "./harness";

/*
 * O: firm operations, slice 3: offers and client instructions. Hale & Ortiz LLP is synthetic; every name is invented.
 *
 * Falcon is walled: Priya (attorney) leads it and Paul (paralegal) is on its team. Dev is an attorney off the wall;
 * Rachel owns the firm and is off the wall too.
 */
const RACHEL = "00000000-0000-4000-8000-0000000007d1"; // owner, off the wall
const PRIYA = "00000000-0000-4000-8000-0000000007d3"; // attorney, on the wall
const DEV = "00000000-0000-4000-8000-0000000007d4"; // attorney, off the wall
const PAUL = "00000000-0000-4000-8000-0000000007d5"; // paralegal, on the wall

let db: TestPg;
let firm: string;
let falcon: string;

async function one<T>(sql: string, params: unknown[] = [], on: TestPg | TestTx = db): Promise<T> {
  return (await on.query<T>(sql, params)).rows[0]!;
}
const id = async (sql: string, params: unknown[], on: TestPg | TestTx = db) => (await one<{ id: string }>(sql, params, on)).id;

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

const negotiate = (tx: TestTx | TestPg, matter = falcon) =>
  id("insert into public.negotiations (matter_id, title, counterparty, opened_by) values ($1, 'Settlement with Orbit Parts', 'Orbit Parts Inc', $2) returning id", [matter, PRIYA], tx);
const log = (tx: TestTx | TestPg, negotiation: string, fields: Record<string, unknown>) => {
  const cols = Object.keys(fields);
  return one<{ id: string; revision: number; logged_by: string | null }>(
    `insert into public.offer_events (negotiation_id, ${cols.join(", ")}) values ($1, ${cols.map((_, i) => `$${i + 2}`).join(", ")})
     returning id, revision, logged_by::text`,
    [negotiation, ...Object.values(fields)],
    tx,
  );
};
const instruct = (tx: TestTx, negotiation: string, revision: number, extra: Record<string, unknown> = {}) => {
  const fields = { answers_revision: revision, instruction: "reject", given_at: "2026-12-10T15:00:00Z", channel: "phone", speaker: "Dana Whitfield, CFO", ...extra };
  const cols = Object.keys(fields);
  return one<{ id: string }>(
    `insert into public.client_instructions (negotiation_id, ${cols.join(", ")}) values ($1, ${cols.map((_, i) => `$${i + 2}`).join(", ")}) returning id`,
    [negotiation, ...Object.values(fields)],
    tx,
  );
};
const decision = (tx: TestTx, negotiation: string) =>
  one<{ decision: string; latest_revision: number; terms_revision: number; instructed_revision: number | null }>(
    "select decision, latest_revision, terms_revision, instructed_revision from public.negotiation_status where negotiation_id = $1",
    [negotiation],
    tx,
  );

beforeAll(async () => {
  db = await createTestDb();
  await createUser(db, RACHEL, "rachel.lee@haleortiz.example");
  await createUser(db, PRIYA, "priya.shah@haleortiz.example");
  await createUser(db, DEV, "dev.patel@haleortiz.example");
  await createUser(db, PAUL, "paul.okafor@haleortiz.example");
  firm = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id", [RACHEL]);
  await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney'), ($1, $3, 'attorney'), ($1, $4, 'paralegal')", [
    firm,
    PRIYA,
    DEV,
    PAUL,
  ]);
  const client = await id("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', 'Falcon Aerospace', 'client', $2) returning id", [
    firm,
    RACHEL,
  ]);
  falcon = await id(
    "insert into public.matters (workspace_id, client_id, name, access, practice_area, created_by) values ($1, $2, 'Falcon v. Orbit Parts', 'walled', 'Litigation', $3) returning id",
    [firm, client, PRIYA],
  );
  await db.query("insert into public.matter_team (matter_id, workspace_id, user_id, added_by) values ($1, $2, $3, $4)", [falcon, firm, PAUL, PRIYA]);
}, 60_000);

describe("offers and client instructions", () => {
  it("two counteroffers and an amended expiry show in order, and new terms reopen the decision", async () => {
    const got = await asUser(db, PRIYA, async (tx) => {
      const n = await negotiate(tx);
      const opening = await log(tx, n, { kind: "offer", made_by: "theirs", amount_cents: 25_000_000, payment_terms: "Lump sum in 30 days", source: "Letter from Orbit's counsel, 1 Dec" });
      await instruct(tx, n, opening.revision, { instruction: "counter", counter_cents: 60_000_000 });
      const afterInstruction = await decision(tx, n);
      await log(tx, n, { kind: "counteroffer", made_by: "ours", amount_cents: 60_000_000, source: "Our letter, 4 Dec" });
      await log(tx, n, { kind: "counteroffer", made_by: "theirs", amount_cents: 40_000_000, conditions: "Mutual release", source: "Call with J. Ortiz, 8 Dec" });
      const amended = await log(tx, n, { kind: "expiry_amended", made_by: "theirs", expires_at: "2027-01-15T17:00:00Z", source: "Email from J. Ortiz, 9 Dec" });
      const timeline = (
        await tx.query<{ revision: number; kind: string; amount_cents: string | null }>(
          "select revision, kind, amount_cents::text from public.offer_events where negotiation_id = $1 order by revision",
          [n],
        )
      ).rows;
      return { afterInstruction, reopened: await decision(tx, n), amended, timeline };
    });
    expect(got.afterInstruction.decision).toBe("instructed");
    expect(got.timeline.map((e) => [e.revision, e.kind])).toEqual([
      [1, "offer"],
      [2, "counteroffer"],
      [3, "counteroffer"],
      [4, "expiry_amended"],
    ]);
    expect(got.amended.logged_by).toBe(PRIYA);
    expect(got.reopened).toMatchObject({ decision: "awaiting_instruction", latest_revision: 4, terms_revision: 4, instructed_revision: 1 });
  });

  it("a correction appends and leaves the original; a revision is never edited or deleted", async () => {
    const got = await asUser(db, PAUL, async (tx) => {
      const n = await negotiate(tx);
      const first = await log(tx, n, { kind: "offer", made_by: "theirs", amount_cents: 1_000_000, source: "Letter, 1 Dec" });
      const fix = await log(tx, n, { kind: "offer", made_by: "theirs", amount_cents: 10_000_000, source: "Letter, 1 Dec", corrects_id: first.id, note: "Misread the amount" });
      const twice = await refused(tx, () => log(tx, n, { kind: "offer", made_by: "theirs", amount_cents: 5, source: "x", corrects_id: first.id }));
      const edit = await refused(tx, () => tx.query("update public.offer_events set amount_cents = 1 where id = $1", [first.id]));
      const remove = await refused(tx, () => tx.query("delete from public.offer_events where id = $1", [first.id]));
      const noTerms = await refused(tx, () => log(tx, n, { kind: "counteroffer", made_by: "ours", source: "x" }));
      const status = await one<{ latest_amount_cents: string }>("select latest_amount_cents::text from public.negotiation_status where negotiation_id = $1", [n], tx);
      const rows = (await tx.query("select id from public.offer_events where negotiation_id = $1", [n])).rows.length;
      return { fix, twice, edit, remove, noTerms, status, rows };
    });
    expect(got.fix.revision).toBe(2);
    expect(got.twice).toBe("23514");
    expect(got.edit).toBe("42501");
    expect(got.remove).toBe("42501");
    expect(got.noTerms).toBe("23514");
    expect(got.status.latest_amount_cents).toBe("10000000");
    expect(got.rows).toBe(2);
  });

  it("staff log an offer but read no strategy and confirm no instruction; a staff export carries no strategy", async () => {
    // Priya's strategy and the instruction she confirmed, filed by the service so they outlast a session; Paul, the
    // paralegal on the team, then reads the timeline.
    const n = await negotiate(db);
    const offer = await log(db, n, { kind: "offer", made_by: "theirs", amount_cents: 30_000_000, source: "Letter, 2 Dec", logged_by: PAUL });
    await db.query(
      "insert into public.offer_counsel_notes (negotiation_id, kind, against_revision, body, low_cents, high_cents, recorded_by) values ($1, 'assessment', $2, 'Hold out for 45 million; their exposure on count two is large.', 45000000, 60000000, $3)",
      [n, offer.revision, PRIYA],
    );
    await db.query(
      "insert into public.offer_counsel_notes (negotiation_id, kind, against_revision, body, given_at, channel, recorded_by) values ($1, 'advice', $2, 'Advised rejecting.', '2026-12-03T10:00:00Z', 'meeting', $3)",
      [n, offer.revision, PRIYA],
    );
    await db.query(
      "insert into public.client_instructions (negotiation_id, answers_revision, instruction, given_at, channel, speaker, recorded_by) values ($1, $2, 'reject', '2026-12-10T15:00:00Z', 'phone', 'Dana Whitfield, CFO', $3)",
      [n, offer.revision, PRIYA],
    );
    const staff = await asUser(db, PAUL, async (tx) => ({
      notes: (await one<{ n: number }>("select count(*)::int as n from public.offer_counsel_notes where negotiation_id = $1", [n], tx)).n,
      events: (await one<{ n: number }>("select count(*)::int as n from public.offer_events where negotiation_id = $1", [n], tx)).n,
      instructions: (await one<{ n: number }>("select count(*)::int as n from public.client_instructions where negotiation_id = $1", [n], tx)).n,
      logOffer: (await log(tx, n, { kind: "counteroffer", made_by: "theirs", amount_cents: 35_000_000, source: "Call, 5 Dec" })).revision,
      writeNote: await refused(tx, () =>
        tx.query("insert into public.offer_counsel_notes (negotiation_id, kind, against_revision, body) values ($1, 'assessment', 1, 'Mine')", [n]),
      ),
      confirm: await refused(tx, () => instruct(tx, n, 1, { instruction: "accept" })),
    }));
    expect(staff).toMatchObject({ notes: 0, events: 1, instructions: 1, logOffer: 2, writeNote: "42501", confirm: "42501" });
    const counsel = await asUser(db, PRIYA, async (tx) => (await one<{ n: number }>("select count(*)::int as n from public.offer_counsel_notes where negotiation_id = $1", [n], tx)).n);
    expect(counsel).toBe(2);
  });

  it("an internal preference can't stand as the client's instruction: who said it, when and how are required", async () => {
    const got = await asUser(db, PRIYA, async (tx) => {
      const n = await negotiate(tx);
      const offer = await log(tx, n, { kind: "offer", made_by: "theirs", amount_cents: 1_000, source: "Letter" });
      await tx.query(
        "insert into public.offer_counsel_notes (negotiation_id, kind, against_revision, body) values ($1, 'assessment', $2, 'We would accept this.')",
        [n, offer.revision],
      );
      const noSpeaker = await refused(tx, () => instruct(tx, n, offer.revision, { speaker: null, instruction: "accept" }));
      const noChannel = await refused(tx, () => instruct(tx, n, offer.revision, { channel: null, instruction: "accept" }));
      const future = await refused(tx, () => instruct(tx, n, offer.revision, { given_at: "2099-01-01T00:00:00Z" }));
      const unknownRevision = await refused(tx, () => instruct(tx, n, 9));
      const advice = await refused(tx, () =>
        tx.query("insert into public.offer_counsel_notes (negotiation_id, kind, against_revision, body) values ($1, 'advice', $2, 'Told them')", [n, offer.revision]),
      );
      return { noSpeaker, noChannel, future, unknownRevision, advice, status: await decision(tx, n) };
    });
    expect(got).toMatchObject({ noSpeaker: "23502", noChannel: "23502", future: "23514", unknownRevision: "23503", advice: "23514" });
    expect(got.status.decision).toBe("awaiting_instruction");
  });

  it("a walled colleague sees nothing and can file nothing; the firm's owner off the wall neither", async () => {
    const n = await negotiate(db);
    await log(db, n, { kind: "offer", made_by: "theirs", amount_cents: 2_000, source: "Letter", logged_by: PRIYA });
    await db.query("insert into public.client_instructions (negotiation_id, answers_revision, instruction, given_at, channel, speaker, recorded_by) values ($1, 1, 'hold', now(), 'phone', 'Dana Whitfield', $2)", [n, PRIYA]);
    await db.query("insert into public.offer_counsel_notes (negotiation_id, kind, against_revision, body, recorded_by) values ($1, 'assessment', 1, 'Secret', $2)", [n, PRIYA]);
    for (const outsider of [DEV, RACHEL]) {
      const got = await asUser(db, outsider, async (tx) => {
        const counts: Record<string, number> = {};
        for (const t of ["negotiations", "offer_events", "offer_counsel_notes", "client_instructions", "negotiation_status"]) {
          counts[t] = (await one<{ n: number }>(`select count(*)::int as n from public.${t} where matter_id = $1`, [falcon], tx)).n;
        }
        return {
          counts,
          negotiation: await refused(tx, () => negotiate(tx)),
          offer: await refused(tx, () => log(tx, n, { kind: "offer", made_by: "ours", amount_cents: 1, source: "x" })),
          instruction: await refused(tx, () => instruct(tx, n, 1)),
          rename: (await tx.query("update public.negotiations set title = 'Peek' where id = $1", [n])).affectedRows ?? 0,
        };
      });
      expect(Object.values(got.counts).every((c) => c === 0)).toBe(true);
      expect(got).toMatchObject({ negotiation: "23503", offer: "23503", instruction: "23503", rename: 0 });
    }
  });
});
