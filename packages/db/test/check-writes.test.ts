import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { addCheckRun, checkRunExists, deleteCheckRun, fileCheck, getCheckRun, SEED, settleCheckRun, type SpectorDb } from "../src";
import { createTestDb, seedTestFirm, testSpectorDb } from "./harness";

/**
 * F6 fix round 1: reading a check never grants changing it. Only the member who ran a check updates or
 * deletes its row; nobody changes `created_by` or `workspace_id`; the matter is set only by the author, and
 * only to a matter they can read (an unreadable one fails exactly like a missing one). The server (settle on
 * purge, retention) keeps its privileged path.
 */
const { dana, sam, priya } = SEED.people;
const firmId = SEED.firmId;
const samM = { userId: sam, firmId };
const ridgeway = SEED.matters.ridgewayAcquisition;
const dispute = SEED.matters.contractDispute;
const lease = SEED.matters.leaseRenewal; // Dana and Priya; Sam can't read it (team only).
const MISSING = "0badc0de-0000-4000-8000-000000000000";
const counts = { Verified: 1, "Needs review": 0, "Not found": 0, Mismatch: 0, Unchecked: 0, "Not finished": 0 };

let pg: PGlite;
let db: SpectorDb;

const newRun = (runRef: string) => ({ runRef, documentName: `${runRef}.pdf`, pasted: false, mode: "quick" as const, startedAt: "2026-12-06T10:00:00.000Z" });
const raw = async (runRef: string) =>
  (
    await pg.query<{ status: string; summary: unknown; matter: string | null; by: string; ws: string }>(
      "select status::text as status, summary, matter_id::text as matter, created_by::text as by, workspace_id::text as ws from public.verification_runs where run_ref = $1",
      [runRef],
    )
  ).rows[0];

/** Runs one statement as `userId` with RLS; answers the rows changed, or the error's code and message. */
async function as(userId: string, sql: string, params: unknown[] = []): Promise<{ rows: number } | { code: string; message: string }> {
  try {
    const r = await db.asMember(userId, (q) => q.query(sql, params));
    return { rows: r.affectedRows ?? 0 };
  } catch (err) {
    const e = err as { code?: string; message: string };
    return { code: e.code ?? "", message: e.message };
  }
}

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  await addCheckRun(db, samM, newRun("wrun_samr"));
  expect(await fileCheck(db, samM, "wrun_samr", ridgeway)).toBe("ok");
}, 60_000);

describe("a reader who didn't run the check (Dana, on Ridgeway's team)", () => {
  it("is refused changing its state, summary, matter or owner, and deleting it; nothing changes", async () => {
    const before = await raw("wrun_samr");
    const where = "where run_ref = 'wrun_samr'";
    for (const sql of [
      `update public.verification_runs set status = 'completed', completed_at = now() ${where}`,
      `update public.verification_runs set summary = '{"counts":{},"line":"all verified"}' ${where}`,
      `update public.verification_runs set matter_id = '${dispute}' ${where}`,
      `update public.verification_runs set matter_id = null ${where}`,
      `update public.verification_runs set created_by = '${dana}' ${where}`,
      `delete from public.verification_runs ${where}`,
    ]) {
      const r = await as(dana, sql);
      expect("rows" in r ? r.rows : 0).toBe(0);
    }
    expect(await settleCheckRun(db, { userId: dana, firmId }, "wrun_samr", { state: "finished", finishedAt: "2026-12-06T10:05:00.000Z", counts, summary: "s" })).toBe(false);
    expect(await deleteCheckRun(db, { userId: dana, firmId }, "wrun_samr")).toBe(false);
    expect(await raw("wrun_samr")).toEqual(before);
    // She still reads it.
    expect(await getCheckRun(db, { userId: dana, firmId }, "wrun_samr")).not.toBeNull();
  });

  it("Priya still sees nothing of Ridgeway's check", async () => {
    expect(await getCheckRun(db, { userId: priya, firmId }, "wrun_samr")).toBeNull();
    const r = await as(priya, "update public.verification_runs set matter_id = null where run_ref = 'wrun_samr'");
    expect(r).toEqual({ rows: 0 });
  });
});

describe("the member who ran it (Sam)", () => {
  it("can never change who ran it or which firm it is in", async () => {
    await addCheckRun(db, samM, newRun("wrun_owner"));
    const r1 = await as(sam, `update public.verification_runs set created_by = '${dana}' where run_ref = 'wrun_owner'`);
    expect(r1).toMatchObject({ code: "23514" });
    const r2 = await as(sam, `update public.verification_runs set workspace_id = gen_random_uuid() where run_ref = 'wrun_owner'`);
    expect("code" in r2).toBe(true);
    expect((await raw("wrun_owner"))?.by).toBe(sam);
  });

  it("can't move his check to a matter he can't read: it fails exactly like a missing matter", async () => {
    await addCheckRun(db, samM, newRun("wrun_move"));
    const walled = await as(sam, `update public.verification_runs set matter_id = '${lease}' where run_ref = 'wrun_move'`);
    const missing = await as(sam, `update public.verification_runs set matter_id = '${MISSING}' where run_ref = 'wrun_move'`);
    expect(walled).toMatchObject({ code: "23503" });
    expect(walled).toEqual(missing);
    expect(await fileCheck(db, samM, "wrun_move", lease)).toBe("not_found");
    expect((await raw("wrun_move"))?.matter).toBeNull();
  });

  it("files, moves, unfiles, settles as stopped and deletes his own check", async () => {
    await addCheckRun(db, samM, newRun("wrun_own"));
    expect(await fileCheck(db, samM, "wrun_own", dispute)).toBe("ok");
    expect(await fileCheck(db, samM, "wrun_own", ridgeway)).toBe("ok");
    expect(await as(sam, "update public.verification_runs set matter_id = null where run_ref = 'wrun_own'")).toEqual({ rows: 1 });
    expect(await settleCheckRun(db, samM, "wrun_own", { state: "stopped", finishedAt: "2026-12-06T10:05:00.000Z", counts, summary: "s" })).toBe(true);
    expect((await raw("wrun_own"))?.status).toBe("stopped");
    expect(await deleteCheckRun(db, samM, "wrun_own")).toBe(true);
  });

  it("can't insert a check as someone else", async () => {
    const r = await as(
      sam,
      `insert into public.verification_runs (workspace_id, task, spector_model, status, run_ref, created_by) values ($1, 'cite_check', 'auto', 'running', 'wrun_forged', $2)`,
      [firmId, dana],
    );
    expect("code" in r).toBe(true);
  });
});

describe("the server's privileged path", () => {
  it("settles and deletes any member's check (purge)", async () => {
    await addCheckRun(db, samM, newRun("wrun_srv"));
    expect(await settleCheckRun(db, "server", "wrun_srv", { state: "finished", finishedAt: "2026-12-06T10:05:00.000Z", counts, summary: "s" })).toBe(true);
    expect(await deleteCheckRun(db, "server", "wrun_srv")).toBe(true);
  });
});

describe("checkRunExists", () => {
  it("says only whether any firm row holds a run id, whoever owns it (to protect its run data)", async () => {
    expect(await checkRunExists(db, "wrun_samr")).toBe(true);
    expect(await checkRunExists(db, "wrun_never")).toBe(false);
  });
});
