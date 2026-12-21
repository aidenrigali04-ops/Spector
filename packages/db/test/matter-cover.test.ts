import { beforeAll, describe, expect, it } from "vitest";
import {
  claimRecordProcessing,
  coverableMatters,
  coverRefusal,
  endCover,
  fileRecord,
  grantCover,
  listCovers,
  movableTasks,
  finishRecordProcessing,
  searchRecordPages,
  SEED,
  writeRecordPages,
  type SpectorDb,
} from "../src";
import type { Queryable } from "../src/types";
import { createTestDb, createUser, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/*
 * O: Firm operations, slice 2. Temporary coverage: Alex covers two of Dana's matters through Thursday. A supervisor
 * approves each task that moves to Alex. At expiry Alex's access stops at once, an unfinished task goes back to Dana,
 * a completed one keeps its completion and who completed it, and one changed by hand is flagged, never overwritten.
 * Dana's walled third matter leaks no label or count, and Priya, on none of it, sees nothing.
 */
const { dana, priya } = SEED.people;
const firm = SEED.firmId;
const ALEX = "5eed0000-0000-4000-8000-0000000a1e00"; // attorney, the substitute
const MORGAN = "5eed0000-0000-4000-8000-00000000a6a0"; // admin, the supervisor

let pg: TestPg;
let db: SpectorDb;
let estate: string; // team matter, Dana's
let trust: string; // team matter, Dana's
let quill: string; // walled matter, Dana's

const asUser = <T>(user: string, fn: (tx: Queryable) => Promise<T>) => db.asMember(user, fn);
const q = <T>(user: string, sql: string, params: unknown[] = []) => asUser(user, (tx) => tx.query<T>(sql, params)).then((r) => r.rows);
const one = async <T>(user: string, sql: string, params: unknown[] = []) => (await q<T>(user, sql, params))[0]!;

async function refused(p: Promise<unknown>): Promise<Error & { code?: string }> {
  return p.then(
    () => {
      throw new Error("expected a refusal");
    },
    (e: Error & { code?: string }) => e,
  );
}

const thursday = () => new Date(Date.now() + 3 * 86_400_000).toISOString();

const grant = (who: string, matters: string[], opts: { principal?: string; actions?: string[]; expires?: string; onEnd?: string } = {}) =>
  one<{ id: string }>(
    who,
    "select public.grant_cover($1, $2, $3::uuid[], $4::timestamptz, $5::text[], null, $6) as id",
    [opts.principal ?? dana, ALEX, matters, opts.expires ?? thursday(), opts.actions ?? ["tasks"], opts.onEnd ?? "return"],
  ).then((r) => r.id);

/** Thursday has come: the cover's window moves into the past (the database's clock can't be set here). */
const expire = (cover: string) =>
  pg.query("update public.covers set starts_at = starts_at - interval '30 days', expires_at = now() - interval '1 second' where id = $1", [
    cover,
  ]);

async function matter(name: string, access: "team" | "walled", number: string): Promise<string> {
  const r = await pg.query<{ id: string }>(
    `insert into public.matters (workspace_id, client_id, number, name, access, lead_id, created_by)
     values ($1, $2, $3, $4, $5, $6, $6) returning id`,
    [firm, SEED.clients.ridgeway, number, name, access, dana],
  );
  const id = r.rows[0]!.id;
  // Its lead joins its team as it's made.
  expect((await pg.query("select 1 from public.matter_team where matter_id = $1 and user_id = $2", [id, dana])).rows).toHaveLength(1);
  return id;
}

async function task(matterId: string, title: string): Promise<string> {
  const r = await pg.query<{ id: string }>(
    "insert into public.tasks (workspace_id, title, assignee_id, matter_id, created_by) values ($1, $2, $3, $4, $3) returning id",
    [firm, title, dana, matterId],
  );
  return r.rows[0]!.id;
}

const taskRow = (id: string) =>
  pg
    .query<{ assignee_id: string; completed_at: string | null; completed_by: string | null; revision: number; title: string }>(
      "select assignee_id, completed_at, completed_by, revision, title from public.tasks where id = $1",
      [id],
    )
    .then((r) => r.rows[0]!);

const visibleMatters = (user: string) =>
  q<{ id: string }>(user, "select id from public.matters where id = any ($1::uuid[]) order by name", [[estate, trust, quill]]).then((r) =>
    r.map((x) => x.id),
  );

const requestMove = (who: string, cover: string, t: string) =>
  one<{ id: string }>(who, "select public.request_cover_move($1, $2) as id", [cover, t]).then((r) => r.id);
const decide = (who: string, move: string, approve: boolean, revision: number) =>
  one<{ r: { status: string; revision?: number } }>(who, "select public.decide_cover_move($1, $2, $3) as r", [move, approve, revision]).then(
    (r) => r.r,
  );
const settle = (who: string) => one<{ n: number }>(who, "select public.settle_covers($1) as n", [firm]).then((r) => r.n);

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  await createUser(pg, ALEX, "alex@example.com");
  await createUser(pg, MORGAN, "morgan@example.com");
  await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney'), ($1, $3, 'admin')", [
    firm,
    ALEX,
    MORGAN,
  ]);
  estate = await matter("Ridgeway estate plan", "team", "COV-1");
  trust = await matter("Ridgeway trust dispute", "team", "COV-2");
  quill = await matter("Quill restricted review", "walled", "COV-3");
}, 120_000);

describe("granting a cover", () => {
  it("is for the person whose matters they are, or an owner or admin, and never past a wall", async () => {
    // Alex can't grant himself Dana's matters, and Priya can't grant anyone's.
    expect((await refused(grant(ALEX, [estate]))).code).toBe("42501");
    expect((await refused(grant(priya, [estate])))).toBeTruthy();
    // Dana's walled matter stays with its team.
    const walled = await refused(grant(dana, [estate, quill]));
    expect(walled.message).toMatch(/walled/);
    // A cover ends in the future.
    expect((await refused(grant(dana, [estate], { expires: new Date(Date.now() - 60_000).toISOString() }))).code).toBe("22023");
    // Nothing was written by any refusal.
    expect((await pg.query("select count(*)::int as n from public.covers")).rows[0]).toEqual({ n: 0 });
    // An admin may grant one for Dana.
    const id = await grant(MORGAN, [estate]);
    expect(await one(MORGAN, "select principal_id, substitute_id, granted_by from public.covers where id = $1", [id])).toEqual({
      principal_id: dana,
      substitute_id: ALEX,
      granted_by: MORGAN,
    });
    await one(MORGAN, "select public.end_cover($1)", [id]);
  });
});

describe("Alex covers two of Dana's matters through Thursday", () => {
  it("reads them only inside the window, moves tasks only with a supervisor, and settles cleanly at expiry", async () => {
    const draftLetter = await task(estate, "Draft the beneficiary letter");
    const fileMotion = await task(estate, "File the motion to compel");
    const callWitness = await task(trust, "Call the trustee's accountant");
    const record = await fileRecord(db, { userId: dana, firmId: firm }, estate, { name: "Trust deed.pdf", sha256: "c".repeat(64), bytes: 100 });
    if (record.outcome !== "filed") throw new Error(record.outcome);
    await claimRecordProcessing(db, record.id);
    await writeRecordPages(db, record.id, [{ pageNo: 1, text: "The trustee shall distribute the residuary estate.", textSource: "layer", quality: "ok" }]);
    await finishRecordProcessing(db, record.id);
    await pg.query(
      `insert into public.events (workspace_id, title, matter_id, organizer_id, visibility, starts_at, ends_at, time_zone, created_by)
       values ($1, 'Dana: medical appointment', $2, $3, 'private', now() + interval '1 day', now() + interval '1 day 1 hour', 'America/New_York', $3)`,
      [firm, estate, dana],
    );
    const alexM = { userId: ALEX, firmId: firm };

    // Before the cover Alex reads none of them.
    expect(await visibleMatters(ALEX)).toEqual([]);
    expect(await searchRecordPages(db, alexM, estate, "residuary estate")).toEqual([]);

    const cover = await grant(dana, [estate, trust]);

    // During it: the two covered matters, their tasks and their record search; never the walled one.
    expect(await visibleMatters(ALEX)).toEqual([estate, trust]);
    expect((await searchRecordPages(db, alexM, estate, "residuary estate")).map((h) => h.fileName)).toEqual(["Trust deed.pdf"]);
    expect(await q(ALEX, "select id from public.tasks where id = any ($1::uuid[])", [[draftLetter, fileMotion, callWitness]])).toHaveLength(3);
    expect(await q(ALEX, "select matter_id from public.cover_matters where cover_id = $1", [cover])).toHaveLength(2);
    // Dana's private event on a covered matter shows only as busy.
    expect(await q(ALEX, "select id from public.events where matter_id = $1", [estate])).toEqual([]);
    const busy = await q<{ member_id: string }>(
      ALEX,
      "select member_id from public.busy_blocks($1, array[$2]::uuid[], now(), now() + interval '3 days')",
      [firm, dana],
    );
    expect(busy.map((b) => b.member_id)).toContain(dana);
    // A stored chat summary on a covered matter follows the window.
    const convo = await one<{ id: string }>(
      ALEX,
      "insert into public.conversations (workspace_id, matter_id, title, summary) values ($1, $2, 'Estate questions', 'Residuary goes to the nephews.') returning id",
      [firm, estate],
    ).then((r) => r.id);
    // The cover allows tasks, not activity.
    const noActivity = await refused(
      q(ALEX, "insert into public.activities (workspace_id, kind, matter_id, body) values ($1, 'note', $2, 'Spoke to the trustee')", [firm, estate]),
    );
    expect(noActivity.message).toMatch(/doesn't include logging activity/);

    // Priya, on none of it, sees no cover, no covered matter and no move.
    expect(await q(priya, "select id from public.covers")).toEqual([]);
    expect(await q(priya, "select matter_id from public.cover_matters")).toEqual([]);

    // Dana asks for her three tasks to move to Alex. A supervisor other than her decides.
    const moves = [
      await requestMove(dana, cover, draftLetter),
      await requestMove(dana, cover, fileMotion),
      await requestMove(dana, cover, callWitness),
    ];
    expect((await refused(requestMove(dana, cover, draftLetter))).code).toBe("23505");
    const rev = (await taskRow(draftLetter)).revision;
    expect((await refused(decide(dana, moves[0]!, true, rev))).code).toBe("42501"); // asked for it
    expect((await refused(decide(ALEX, moves[0]!, true, rev))).code).toBe("42501"); // covers
    expect((await refused(decide(MORGAN, moves[0]!, true, rev + 5))).code).toBe("40001"); // not the version asked about
    for (const [m, t] of [
      [moves[0]!, draftLetter],
      [moves[1]!, fileMotion],
      [moves[2]!, callWitness],
    ] as const) {
      const r = await decide(MORGAN, m, true, (await taskRow(t)).revision);
      expect(r.status).toBe("approved");
    }
    expect(await one(MORGAN, "select original_assignee, request_revision, moved_revision from public.cover_task_moves where id = $1", [moves[0]])).toEqual({
      original_assignee: dana,
      request_revision: rev,
      moved_revision: rev + 1,
    });
    expect((await taskRow(draftLetter)).assignee_id).toBe(ALEX);

    // Alex completes one. Dana changes another by hand while it's covered. The third nobody touches.
    await q(ALEX, "update public.tasks set completed_at = now() where id = $1", [fileMotion]);
    await q(dana, "update public.tasks set title = 'Call the accountant before Friday' where id = $1", [callWitness]);
    const completed = await taskRow(fileMotion);
    expect(completed.completed_by).toBe(ALEX);

    // Thursday: Alex's access stops at once, before anything settles.
    await expire(cover);
    expect(await visibleMatters(ALEX)).toEqual([]);
    expect(await q(ALEX, "select id from public.tasks where id = any ($1::uuid[])", [[draftLetter, fileMotion, callWitness]])).toEqual([]);
    expect(await searchRecordPages(db, alexM, estate, "residuary estate")).toEqual([]);
    expect(await q(ALEX, "select summary from public.conversations where id = $1", [convo])).toEqual([]);
    // The cover is still his to see, but it names no matter and counts none.
    expect(await q(ALEX, "select id from public.covers where id = $1", [cover])).toHaveLength(1);
    expect(await q(ALEX, "select matter_id from public.cover_matters where cover_id = $1", [cover])).toEqual([]);
    expect(await q(ALEX, "select id from public.cover_task_moves where cover_id = $1", [cover])).toEqual([]);

    // Settling (any member may run it; the cron does too) returns, keeps and flags.
    expect(await settle(ALEX)).toBe(3);
    expect((await taskRow(draftLetter)).assignee_id).toBe(dana);
    expect(await taskRow(fileMotion)).toEqual(completed);
    const changed = await taskRow(callWitness);
    expect(changed).toMatchObject({ assignee_id: ALEX, title: "Call the accountant before Friday" });
    const outcomes = await q<{ task_id: string; outcome: string; flag_reason: string | null }>(
      MORGAN,
      "select task_id, outcome, flag_reason from public.cover_task_moves where cover_id = $1",
      [cover],
    );
    expect(Object.fromEntries(outcomes.map((o) => [o.task_id, [o.outcome, o.flag_reason]]))).toEqual({
      [draftLetter]: ["returned", null],
      [fileMotion]: ["kept_completed", null],
      [callWitness]: ["flagged", "Changed while covered"],
    });
    // Settling twice changes nothing.
    expect(await settle(dana)).toBe(0);
    expect(await taskRow(callWitness)).toEqual(changed);

    // The supervisor reviews the flag; the task stays as it is.
    const flagged = moves[2]!;
    expect((await refused(one(ALEX, "select public.review_cover_flag($1)", [flagged])))).toBeTruthy();
    await one(MORGAN, "select public.review_cover_flag($1)", [flagged]);
    expect(await taskRow(callWitness)).toEqual(changed);

    // Every step is on the trail, with who and which revision.
    const trail = await pg.query<{ action: string; actor_id: string }>(
      "select action, actor_id from public.audit_events where target_type = 'cover' and target_id = $1 order by id",
      [cover],
    );
    expect(trail.rows.map((r) => r.action)).toEqual([
      "cover.granted",
      "cover.granted",
      "cover.move_requested",
      "cover.move_requested",
      "cover.move_requested",
      "cover.task_moved",
      "cover.task_moved",
      "cover.task_moved",
      "cover.task_returned",
      "cover.task_kept_completed",
      "cover.task_flagged",
      "cover.flag_reviewed",
    ]);
    expect(trail.rows.find((r) => r.action === "cover.task_moved")!.actor_id).toBe(MORGAN);
    // Nothing on the trail names Dana's walled matter.
    expect(
      (await pg.query("select count(*)::int as n from public.audit_events where target_type = 'cover' and matter_id = $1", [quill])).rows[0],
    ).toEqual({ n: 0 });
  });

  it("ends early on request, stopping access at once; a cover without tasks can't move or work them", async () => {
    const cover = await grant(dana, [trust], { actions: [] });
    expect(await visibleMatters(ALEX)).toEqual([trust]);
    const t = await task(trust, "Index the trust's bank statements");
    expect((await refused(q(ALEX, "update public.tasks set title = 'Index statements' where id = $1", [t]))).message).toMatch(
      /doesn't include working its tasks/,
    );
    expect((await refused(requestMove(dana, cover, t))).code).toBe("22023");
    expect((await refused(one(ALEX, "select public.end_cover($1)", [cover]))).code).toBe("42501");
    await one(dana, "select public.end_cover($1)", [cover]);
    expect(await visibleMatters(ALEX)).toEqual([]);
    expect((await refused(one(dana, "select public.end_cover($1)", [cover]))).code).toBe("22023");
  });

  it("counts a task's revisions only when something changed", async () => {
    const t = await task(estate, "Order the appraisal");
    const before = (await taskRow(t)).revision;
    await pg.query("update public.tasks set title = title where id = $1", [t]);
    expect((await taskRow(t)).revision).toBe(before);
    await pg.query("update public.tasks set title = 'Order the house appraisal' where id = $1", [t]);
    expect((await taskRow(t)).revision).toBe(before + 1);
  });
});

describe("the repo", () => {
  it("lists covers with only readable matters, offers coverable matters and movable tasks, and maps refusals", async () => {
    const danaA = { userId: dana, firmId: firm };
    const alexA = { userId: ALEX, firmId: firm };
    // Dana's own matters she can cover: the two team matters, never the walled one.
    const coverable = (await coverableMatters(db, danaA, dana)).map((m) => m.id);
    expect(coverable).toEqual(expect.arrayContaining([estate, trust]));
    expect(coverable).not.toContain(quill);

    const id = await grantCover(db, danaA, {
      principalId: dana,
      substituteId: ALEX,
      matterIds: [estate],
      expiresAt: thursday(),
      actions: ["tasks"],
      onEnd: "return",
      note: "  While I'm at trial  ",
    });
    const mine = (await listCovers(db, alexA)).find((c) => c.id === id)!;
    expect(mine).toMatchObject({ state: "live", note: "While I'm at trial", actions: ["tasks"], matters: [{ id: estate }] });
    const t = await task(estate, "Send the engagement letter");
    expect((await movableTasks(db, danaA)).map((x) => x.taskId)).toContain(t);
    // Priya lists nothing of it.
    expect((await listCovers(db, { userId: priya, firmId: firm })).find((c) => c.id === id)).toBeUndefined();

    const err = await refused(grantCover(db, alexA, { principalId: dana, substituteId: ALEX, matterIds: [estate], expiresAt: thursday(), actions: [], onEnd: "return" }));
    expect(coverRefusal(err)).toMatch(/^Only the person whose matters/);
    expect(coverRefusal(new Error("connection reset"))).toBeNull();

    await endCover(db, danaA, id);
    expect((await listCovers(db, alexA)).find((c) => c.id === id)).toMatchObject({ state: "ended", matters: [] });
  });
});

describe("the cover functions' own helpers", () => {
  it("refuse a member who calls them directly", async () => {
    const cover = await grant(dana, [estate]);
    expect((await refused(q(ALEX, "select private.finish_cover($1)", [cover]))).code).toBe("42501");
    expect(
      (await refused(q(ALEX, "select private.cover_audit(c, 'cover.granted', null, 'made up', '{}'::jsonb) from public.covers c where c.id = $1", [cover])))
        .code,
    ).toBe("42501");
    expect((await refused(q(ALEX, "select public.settle_all_covers()"))).code).toBe("42501");
    await one(dana, "select public.end_cover($1)", [cover]);
  });
});
