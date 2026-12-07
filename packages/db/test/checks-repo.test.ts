import { beforeAll, describe, expect, it } from "vitest";
import {
  addCheckRun,
  deleteCheckRun,
  fileCheck,
  getCheckRun,
  importLocalCheckRuns,
  listActivity,
  listCheckRuns,
  listCheckRunsEndedBefore,
  listCheckRunsRunningBefore,
  listMatterChecks,
  SEED,
  settleCheckRun,
  type SpectorDb,
} from "../src";
import { createTestDb, ON_REAL_POSTGRES, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * Checks as `verification_runs` rows (F6): keyed by the workflow run id (`run_ref`), filed to matters, and
 * behind the wall. A check filed to Ridgeway is invisible to Priya; an unfiled check is its author's alone.
 */
const { dana, sam, priya } = SEED.people;
const firmId = SEED.firmId;
const danaM = { userId: dana, firmId };
const samM = { userId: sam, firmId };
const priyaM = { userId: priya, firmId };
const ridgeway = SEED.matters.ridgewayAcquisition;
const dispute = SEED.matters.contractDispute;
const lease = SEED.matters.leaseRenewal;
const MISSING = "0badc0de-0000-4000-8000-000000000000";

const counts = { Verified: 2, "Needs review": 0, "Not found": 1, Mismatch: 0, Unchecked: 0, "Not finished": 0 };
const newRun = (runRef: string, startedAt = "2026-12-06T10:00:00.000Z") => ({
  runRef,
  documentName: `${runRef}.pdf`,
  pasted: false,
  mode: "quick" as const,
  startedAt,
});

let pg: TestPg;
let db: SpectorDb;

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
}, 60_000);

describe("a check as a firm row", () => {
  it("is a cite_check run in the member's firm, model 'auto', keyed by its run id, unfiled", async () => {
    await addCheckRun(db, samM, newRun("wrun_row"));
    const raw = (
      await pg.query<Record<string, unknown>>(
        "select task, spector_model, workspace_id::text as ws, created_by::text as by, status::text as status, matter_id from public.verification_runs where run_ref = 'wrun_row'",
      )
    ).rows[0];
    expect(raw).toEqual({ task: "cite_check", spector_model: "auto", ws: firmId, by: sam, status: "running", matter_id: null });
    expect(await getCheckRun(db, samM, "wrun_row")).toEqual({
      id: "wrun_row",
      documentName: "wrun_row.pdf",
      pasted: false,
      mode: "quick",
      state: "running",
      startedAt: "2026-12-06T10:00:00.000Z",
      finishedAt: null,
      counts: null,
      summary: null,
      ownerId: sam,
      matter: null,
    });
  });

  it("adding the same run twice keeps one row", async () => {
    await addCheckRun(db, samM, newRun("wrun_twice"));
    await addCheckRun(db, samM, newRun("wrun_twice"));
    expect((await pg.query("select 1 from public.verification_runs where run_ref = 'wrun_twice'")).rows).toHaveLength(1);
  });

  it("maps each state both ways, counts and the line in summary as { counts, line }", async () => {
    const cases = [
      ["wrun_fin", { state: "finished", finishedAt: "2026-12-06T10:05:00.000Z" }, "completed"],
      ["wrun_stop", { state: "stopped", finishedAt: "2026-12-06T10:05:00.000Z" }, "stopped"],
      ["wrun_nf", { state: "not_finished", finishedAt: "2026-12-06T10:05:00.000Z" }, "failed"],
    ] as const;
    for (const [ref, s, status] of cases) {
      await addCheckRun(db, samM, newRun(ref));
      expect(await settleCheckRun(db, samM, ref, { ...s, counts, summary: "3 citations: 1 not found, 2 verified" })).toBe(true);
      const raw = (await pg.query<{ status: string; summary: unknown }>("select status::text as status, summary from public.verification_runs where run_ref = $1", [ref])).rows[0];
      expect(raw).toEqual({ status, summary: { counts, line: "3 citations: 1 not found, 2 verified" } });
      expect(await getCheckRun(db, samM, ref)).toMatchObject({ state: s.state, finishedAt: s.finishedAt, counts, summary: "3 citations: 1 not found, 2 verified" });
    }
    // Once settled, a second settlement is ignored.
    expect(await settleCheckRun(db, samM, "wrun_fin", { state: "stopped", finishedAt: "2026-12-06T11:00:00.000Z", counts, summary: "x" })).toBe(false);
  });

  it("a gone settlement has no finish time, and a real result replaces it once", async () => {
    await addCheckRun(db, samM, newRun("wrun_gone"));
    expect(await settleCheckRun(db, samM, "wrun_gone", { state: "not_finished", finishedAt: null, counts, summary: "", gone: true })).toBe(true);
    expect(await getCheckRun(db, samM, "wrun_gone")).toMatchObject({ state: "not_finished", finishedAt: null });
    expect(await settleCheckRun(db, samM, "wrun_gone", { state: "finished", finishedAt: "2026-12-06T10:09:00.000Z", counts, summary: "s" })).toBe(true);
    expect(await settleCheckRun(db, samM, "wrun_gone", { state: "not_finished", finishedAt: null, counts, summary: "", gone: true })).toBe(false);
    expect(await getCheckRun(db, samM, "wrun_gone")).toMatchObject({ state: "finished" });
  });
});

describe("the wall", () => {
  beforeAll(async () => {
    await addCheckRun(db, samM, newRun("wrun_sam_unfiled", "2026-12-06T09:00:00.000Z"));
    await addCheckRun(db, samM, newRun("wrun_sam_ridgeway", "2026-12-06T09:30:00.000Z"));
    expect(await fileCheck(db, samM, "wrun_sam_ridgeway", ridgeway)).toBe("ok");
  });

  it("an unfiled check of Sam's is absent from Dana's list and her get is null, even as the firm's owner", async () => {
    expect((await listCheckRuns(db, danaM, 200)).map((r) => r.id)).not.toContain("wrun_sam_unfiled");
    expect(await getCheckRun(db, danaM, "wrun_sam_unfiled")).toBeNull();
    expect((await listCheckRuns(db, samM, 200)).map((r) => r.id)).toContain("wrun_sam_unfiled");
  });

  it("a check filed to Ridgeway is absent from Priya's list and her get is null; present for Sam with its matter", async () => {
    expect((await listCheckRuns(db, priyaM, 200)).map((r) => r.id)).not.toContain("wrun_sam_ridgeway");
    expect(await getCheckRun(db, priyaM, "wrun_sam_ridgeway")).toBeNull();
    expect(await getCheckRun(db, samM, "wrun_sam_ridgeway")).toMatchObject({
      id: "wrun_sam_ridgeway",
      matter: { id: ridgeway, name: "Ridgeway acquisition review" },
    });
    // Dana is on Ridgeway's team: a filed check follows its matter.
    expect((await listCheckRuns(db, danaM, 200)).map((r) => r.id)).toContain("wrun_sam_ridgeway");
  });

  it("listMatterChecks: Ridgeway's checks for Sam, none for Priya", async () => {
    expect((await listMatterChecks(db, samM, ridgeway)).map((r) => r.id)).toEqual(["wrun_sam_ridgeway"]);
    expect(await listMatterChecks(db, priyaM, ridgeway)).toEqual([]);
    expect(await listMatterChecks(db, samM, "not-a-uuid")).toEqual([]);
  });

  it("Priya can't settle, delete or file Sam's Ridgeway check: nothing changes", async () => {
    expect(await settleCheckRun(db, priyaM, "wrun_sam_ridgeway", { state: "stopped", finishedAt: "2026-12-06T10:00:00.000Z", counts, summary: "" })).toBe(false);
    expect(await deleteCheckRun(db, priyaM, "wrun_sam_ridgeway")).toBe(false);
    expect(await fileCheck(db, priyaM, "wrun_sam_ridgeway", dispute)).toBe("not_found");
    expect(await getCheckRun(db, samM, "wrun_sam_ridgeway")).toMatchObject({ state: "running", matter: { id: ridgeway } });
  });

  it("only the person who ran a check deletes it; a teammate who can read it can't", async () => {
    await addCheckRun(db, samM, newRun("wrun_del"));
    expect(await fileCheck(db, samM, "wrun_del", dispute)).toBe("ok");
    expect(await deleteCheckRun(db, danaM, "wrun_del")).toBe(false);
    expect(await deleteCheckRun(db, samM, "wrun_del")).toBe(true);
    expect(await getCheckRun(db, samM, "wrun_del")).toBeNull();
  });

  it("the server reads any owner's ended and running checks for retention", async () => {
    await addCheckRun(db, priyaM, newRun("wrun_old_priya", "2026-01-01T10:00:00.000Z"));
    await addCheckRun(db, samM, newRun("wrun_old_sam", "2026-01-02T10:00:00.000Z"));
    await settleCheckRun(db, samM, "wrun_old_sam", { state: "finished", finishedAt: "2026-01-02T10:05:00.000Z", counts, summary: "s" });
    expect(await listCheckRunsRunningBefore(db, "server", "2026-02-01T00:00:00.000Z")).toEqual(["wrun_old_priya"]);
    expect(await listCheckRunsEndedBefore(db, "server", "2026-02-01T00:00:00.000Z")).toEqual(["wrun_old_sam"]);
    // A member's own view is still behind the wall.
    expect(await listCheckRunsRunningBefore(db, samM, "2026-02-01T00:00:00.000Z")).toEqual([]);
  });
});

describe("fileCheck", () => {
  it("files the author's check and writes one check_filed row on the matter's activity", async () => {
    await addCheckRun(db, samM, newRun("wrun_file"));
    const before = (await listActivity(db, samM, dispute)).filter((a) => a.action === "check_filed").length;
    expect(await fileCheck(db, samM, "wrun_file", dispute)).toBe("ok");
    const filed = (await listActivity(db, samM, dispute)).filter((a) => a.action === "check_filed");
    expect(filed).toHaveLength(before + 1);
    expect(filed[0]).toMatchObject({ actorName: "Sam Reyes", detail: { document_name: "wrun_file.pdf" } });
    // Filing to the same matter again changes nothing and writes nothing.
    expect(await fileCheck(db, samM, "wrun_file", dispute)).toBe("ok");
    expect((await listActivity(db, samM, dispute)).filter((a) => a.action === "check_filed")).toHaveLength(before + 1);
  });

  it("moves a check: unfiled on the old matter's trail, filed on the new one's", async () => {
    await addCheckRun(db, danaM, newRun("wrun_move"));
    expect(await fileCheck(db, danaM, "wrun_move", dispute)).toBe("ok");
    expect(await fileCheck(db, danaM, "wrun_move", lease)).toBe("ok");
    expect((await getCheckRun(db, danaM, "wrun_move"))?.matter).toEqual({ id: lease, name: "Bellhaven lease renewal" });
    expect((await listActivity(db, danaM, dispute)).some((a) => a.action === "check_unfiled")).toBe(true);
    expect((await listActivity(db, danaM, lease)).filter((a) => a.action === "check_filed")).toHaveLength(1);
  });

  it("a walled matter fails exactly like a missing one", async () => {
    await addCheckRun(db, priyaM, newRun("wrun_priya"));
    expect(await fileCheck(db, priyaM, "wrun_priya", ridgeway)).toBe("not_found");
    expect(await fileCheck(db, priyaM, "wrun_priya", MISSING)).toBe("not_found");
    expect(await fileCheck(db, priyaM, "wrun_priya", "not-a-uuid")).toBe("not_found");
    expect(await fileCheck(db, priyaM, "wrun_nope", dispute)).toBe("not_found");
    expect((await getCheckRun(db, priyaM, "wrun_priya"))?.matter).toBeNull();
  });

  it("someone else's check the member can read is not theirs to file", async () => {
    await addCheckRun(db, samM, newRun("wrun_sams_open"));
    expect(await fileCheck(db, samM, "wrun_sams_open", dispute)).toBe("ok");
    expect(await fileCheck(db, priyaM, "wrun_sams_open", lease)).toBe("not_allowed");
    expect((await getCheckRun(db, samM, "wrun_sams_open"))?.matter?.id).toBe(dispute);
  });
});

// Local database only: `spector_local.imports` is made by the local migrator (migrate.ts), and only the local firm
// imports the old on-disk history. The hosted database has neither, so this does not run on real Postgres.
describe.skipIf(ON_REAL_POSTGRES)("importLocalCheckRuns", () => {
  const settled = {
    ...newRun("wrun_imp_old", "2026-11-01T10:00:00.000Z"),
    state: "finished" as const,
    finishedAt: "2026-11-01T10:02:00.000Z",
    counts,
    summary: "3 citations: 1 not found, 2 verified",
    ownerId: null,
  };

  it("imports once: ownerless rows to the firm's owner, a member's to that member, unfiled; others skipped", async () => {
    const rows = [
      settled,
      { ...newRun("wrun_imp_sam"), state: "running" as const, finishedAt: null, counts: null, summary: null, ownerId: sam },
      { ...newRun("wrun_imp_stranger"), state: "running" as const, finishedAt: null, counts: null, summary: null, ownerId: "u-not-a-member" },
    ];
    expect((await importLocalCheckRuns(db, firmId, "checks.db", rows)).sort()).toEqual(["wrun_imp_old", "wrun_imp_sam"]);
    expect(await getCheckRun(db, danaM, "wrun_imp_old")).toMatchObject({ state: "finished", ownerId: dana, matter: null, counts });
    expect(await getCheckRun(db, samM, "wrun_imp_sam")).toMatchObject({ state: "running", ownerId: sam });
    expect(await getCheckRun(db, danaM, "wrun_imp_stranger")).toBeNull();
    // A second import of the same name does nothing.
    expect(await importLocalCheckRuns(db, firmId, "checks.db", [{ ...settled, runRef: "wrun_imp_again" }])).toEqual([]);
    expect(await getCheckRun(db, danaM, "wrun_imp_again")).toBeNull();
  });
});
