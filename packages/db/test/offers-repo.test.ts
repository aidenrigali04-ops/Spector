import { beforeAll, describe, expect, it } from "vitest";
import {
  confirmClientInstruction,
  listNegotiations,
  logOfferEvent,
  openNegotiation,
  recordCounselNote,
  type OfferWrite,
} from "../src/repo/offers";
import type { SpectorDb } from "../src/types";
import { createTestDb, createUser, testSpectorDb, type TestPg } from "./harness";

/*
 * The offers repo (O: firm operations, slice 3), as the members of a synthetic firm use it. Falcon is walled: Priya
 * (attorney) and Paul (paralegal) are on it; Dev (attorney) is not.
 */
const RACHEL = "00000000-0000-4000-8000-0000000008d1";
const PRIYA = "00000000-0000-4000-8000-0000000008d3";
const DEV = "00000000-0000-4000-8000-0000000008d4";
const PAUL = "00000000-0000-4000-8000-0000000008d5";

let pg: TestPg;
let db: SpectorDb;
let firm: string;
let falcon: string;
const as = (userId: string) => ({ userId, firmId: firm });
const ok = (w: OfferWrite): string => {
  if (w.outcome !== "ok") throw new Error(`Expected ok, got ${JSON.stringify(w)}`);
  return w.id;
};
const id = async (sql: string, params: unknown[]) => (await pg.query<{ id: string }>(sql, params)).rows[0]!.id;

beforeAll(async () => {
  pg = await createTestDb();
  db = testSpectorDb(pg);
  for (const [u, e] of [
    [RACHEL, "rachel"],
    [PRIYA, "priya"],
    [DEV, "dev"],
    [PAUL, "paul"],
  ] as const)
    await createUser(pg, u, `${e}@haleortiz.example`);
  firm = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id", [RACHEL]);
  await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney'), ($1, $3, 'attorney'), ($1, $4, 'paralegal')", [firm, PRIYA, DEV, PAUL]);
  const client = await id("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', 'Falcon Aerospace', 'client', $2) returning id", [firm, RACHEL]);
  falcon = await id(
    "insert into public.matters (workspace_id, client_id, name, access, practice_area, created_by) values ($1, $2, 'Falcon v. Orbit Parts', 'walled', 'Litigation', $3) returning id",
    [firm, client, PRIYA],
  );
  await pg.query("insert into public.matter_team (matter_id, workspace_id, user_id, added_by) values ($1, $2, $3, $4)", [falcon, firm, PAUL, PRIYA]);
}, 60_000);

describe("the offers repo", () => {
  it("logs a timeline, keeps strategy from staff, and reopens the decision on new terms", async () => {
    const n = ok(await openNegotiation(db, as(PAUL), falcon, { title: "Settlement with Orbit Parts", counterparty: "Orbit Parts Inc" }));
    const first = ok(await logOfferEvent(db, as(PAUL), n, { kind: "offer", madeBy: "theirs", amountCents: 25_000_000, paymentTerms: "30 days", source: "Letter, 1 Dec" }));
    expect(await logOfferEvent(db, as(PAUL), n, { kind: "counteroffer", madeBy: "ours", source: "Letter" })).toEqual({ outcome: "invalid" });
    expect(await recordCounselNote(db, as(PAUL), n, { kind: "assessment", againstRevision: 1, body: "Mine" })).toEqual({ outcome: "counsel_only" });
    expect(await confirmClientInstruction(db, as(PAUL), n, { answersRevision: 1, instruction: "reject", givenAt: "2026-12-02T10:00:00Z", channel: "phone", speaker: "Dana" })).toEqual({
      outcome: "counsel_only",
    });
    ok(await recordCounselNote(db, as(PRIYA), n, { kind: "assessment", againstRevision: 1, body: "Hold out for 45 million.", lowCents: 45_000_000, highCents: 60_000_000 }));
    ok(await confirmClientInstruction(db, as(PRIYA), n, { answersRevision: 1, instruction: "counter", counterCents: 60_000_000, givenAt: "2026-12-02T10:00:00Z", channel: "phone", speaker: "Dana Whitfield, CFO" }));
    expect((await listNegotiations(db, as(PRIYA), falcon))[0]!.decision).toBe("instructed");

    ok(await logOfferEvent(db, as(PAUL), n, { kind: "offer", madeBy: "theirs", amountCents: 2_500_000_000, source: "Letter, 1 Dec", correctsId: first }));
    expect(await logOfferEvent(db, as(PAUL), n, { kind: "offer", madeBy: "theirs", amountCents: 1, source: "x", correctsId: first })).toEqual({ outcome: "conflict", reason: "already_corrected" });

    const [staff] = await listNegotiations(db, as(PAUL), falcon);
    const [counsel] = await listNegotiations(db, as(PRIYA), falcon);
    expect(staff!.counselNotes).toEqual([]);
    expect(counsel!.counselNotes).toHaveLength(1);
    expect(staff!.events.map((e) => [e.revision, e.correctsRevision, e.correctedByRevision])).toEqual([
      [1, null, 2],
      [2, 1, null],
    ]);
    expect(staff!.instructions[0]).toMatchObject({ speaker: "Dana Whitfield, CFO", channel: "phone", answersRevision: 1 });
    expect(staff!.decision).toBe("awaiting_instruction");

    expect(await listNegotiations(db, as(DEV), falcon)).toEqual([]);
    expect(await logOfferEvent(db, as(DEV), n, { kind: "withdrawn", madeBy: "theirs", source: "x" })).toEqual({ outcome: "not_allowed" });
    expect(await openNegotiation(db, as(DEV), falcon, { title: "Peek" })).toEqual({ outcome: "not_allowed" });
    expect(await openNegotiation(db, as(PAUL), falcon, { title: "  " })).toEqual({ outcome: "invalid" });
    expect(await confirmClientInstruction(db, as(PRIYA), n, { answersRevision: 1, instruction: "hold", givenAt: "2099-01-01T00:00:00Z", channel: "phone", speaker: "Dana" })).toEqual({
      outcome: "conflict",
      reason: "future",
    });
  });
});
