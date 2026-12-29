import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLocalDb, seedLocalFirm, SEED, type SpectorDb } from "@spector/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { CheckKind } from "@/lib/closing";

/*
 * A matter's closing page and what its buttons do, against a local Postgres on disk with the seeded firm. What may
 * close, and what an exception covers, is packages/db/test/closing.test.ts; this is how the app asks and what it says.
 */

let db: SpectorDb | null = null;
let who = SEED.people.dana as string;
const refresh = vi.fn();
const roles: Record<string, string> = { [SEED.people.dana]: "owner", [SEED.people.sam]: "attorney", [SEED.people.priya]: "paralegal" };

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ refresh: () => refresh() }));
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", () => {
  const member = async () => ({ userId: who, firmId: SEED.firmId, firmName: SEED.firmName, role: roles[who], name: "Someone", email: "someone@example.com" });
  return { currentMember: member, requireMember: member };
});

const { answerClosingCheck, closeMatter, giveClosingCheck, reopenMatter } = await import("./actions");
const { matterClosing } = await import("@/server/crm/closing");
const { moveMatter } = await import("../../actions");
const { saveStages, stagesToEdit } = await import("../../stage-actions");

const MIGRATIONS = fileURLToPath(new URL("../../../../../../../../../supabase/migrations/", import.meta.url));
const { dana, sam, priya } = SEED.people;
let dir: string;
let matter: string;
let n = 0;

const q = <T,>(sql: string, params: unknown[] = []) => db!.asServer((x) => x.query<T>(sql, params)).then((r) => r.rows);
const one = async <T,>(sql: string, params: unknown[] = []) => (await q<T>(sql, params))[0]!;
const stage = async (kind: string) =>
  (await one<{ id: string }>("select s.id from public.pipeline_stages s join public.pipelines p on p.id = s.pipeline_id where p.workspace_id = $1 and p.kind = 'intake' and s.kind::text = $2", [SEED.firmId, kind])).id;
const page = async (id = matter) => {
  const p = await matterClosing(id);
  if (!p || p === "not_yet") throw new Error("no closing page");
  return p;
};
const check = async (kind: CheckKind) => (await page()).checks.find((c) => c.kind === kind)!;
async function settleByHand() {
  for (const kind of ["held_money", "closing_letter", "originals"] as const) expect(await answerClosingCheck({ matterId: matter, kind, answer: "done" })).toEqual({ ok: true });
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-closing-"));
  db = await openLocalDb(join(dir, "db"), MIGRATIONS);
  await seedLocalFirm(db);
}, 120_000);
afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(async () => {
  who = dana;
  n += 1;
  matter = (
    await one<{ id: string }>(
      `insert into public.matters (workspace_id, client_id, name, access, created_by, lead_id, status, conflicts_status, conflicts_checked_at, engagement_status, practice_area, fee_terms)
       values ($1, $2, $3, 'open', $4, $4, 'open', 'cleared', now(), 'signed', 'Litigation', 'hourly') returning id`,
      [SEED.firmId, SEED.clients.bellhaven, `Harbor claim ${n}`, dana],
    )
  ).id;
  refresh.mockClear();
});

describe("the page", () => {
  it("shows the matter, who may close it and what each product has open", async () => {
    await q("insert into public.tasks (workspace_id, title, client_id, matter_id, assignee_id, created_by) values ($1, 'Send the file', $2, $3, $4, $4)", [SEED.firmId, SEED.clients.bellhaven, matter, dana]);
    const p = await page();
    expect(p).toMatchObject({ matter: { id: matter, name: `Harbor claim ${n}`, status: "open" }, client: { id: SEED.clients.bellhaven }, closedOn: null, mayClose: true, history: [] });
    expect(p.checks.filter((c) => c.state === "open").map((c) => c.kind)).toEqual(["tasks", "held_money", "closing_letter", "originals"]);
    who = priya;
    expect(await page()).toMatchObject({ mayClose: false, people: [] });
  });

  it("isn't there for a matter behind a wall, a made-up address or a matter that never opened", async () => {
    who = priya;
    expect(await matterClosing(SEED.matters.ridgewayAcquisition)).toBeNull();
    expect(await matterClosing("not-an-id")).toBeNull();
    who = dana;
    // Still in intake: turned down by its stage, with nothing to check.
    expect((await page(SEED.matters.contractDispute)).checks).toEqual([]);
  });
});

describe("closing", () => {
  it("leaves something open with a reason, closes once, and opens again", async () => {
    await q("insert into public.tasks (workspace_id, title, client_id, matter_id, assignee_id, created_by) values ($1, 'Send the file', $2, $3, $4, $4)", [SEED.firmId, SEED.clients.bellhaven, matter, dana]);
    await settleByHand();
    expect(await closeMatter(matter)).toEqual({ ok: false, message: "It didn't close: something is open again. The list is up to date now." });
    const { seen } = await check("tasks");
    expect(await answerClosingCheck({ matterId: matter, kind: "tasks", answer: "exception", why: "  ", seen })).toEqual({ ok: false, message: "Say why first." });
    expect(await answerClosingCheck({ matterId: matter, kind: "tasks", answer: "exception", why: "x".repeat(1001), seen })).toEqual({ ok: false, message: "Keep it under 1,000 characters." });
    expect(await answerClosingCheck({ matterId: matter, kind: "tasks", answer: "exception", why: "They have their file", seen: "an older page" })).toEqual({
      ok: false,
      message: "Something changed here since you opened the page. It's up to date now: look again.",
    });
    expect(await answerClosingCheck({ matterId: matter, kind: "tasks", answer: "exception", why: "They have their file", seen })).toEqual({ ok: true });
    refresh.mockClear();
    expect(await closeMatter(matter)).toEqual({ ok: true });
    expect(refresh).toHaveBeenCalledOnce();
    expect(await closeMatter(matter)).toEqual({ ok: true });
    const closed = await page();
    expect(closed).toMatchObject({ matter: { status: "closed" }, checks: [], history: [{ version: 1, state: "closed" }] });
    expect(closed.history[0]!.outcome!.find((o) => o.kind === "tasks")).toMatchObject({ state: "excepted", left: ["Send the file"], answers: [{ note: "They have their file" }] });

    expect(await reopenMatter(matter, " ")).toEqual({ ok: false, message: "Say why first." });
    expect(await reopenMatter(matter, "x".repeat(1001))).toEqual({ ok: false, message: "Keep it under 1,000 characters." });
    expect(await reopenMatter(matter, "They appealed")).toEqual({ ok: true });
    expect(await page()).toMatchObject({ matter: { status: "open" }, history: [{ version: 1, state: "reopened", reopenReason: "They appealed" }] });
  });

  it("is refused by the stage track and the board, which send the person here", async () => {
    const [openStage, closedStage] = [await stage("open"), await stage("closed")];
    expect(await moveMatter({ id: matter, stageId: closedStage, expectedStageId: openStage })).toEqual({ ok: false, reason: "closing" });
    await settleByHand();
    await closeMatter(matter);
    expect(await moveMatter({ id: matter, stageId: openStage, expectedStageId: closedStage })).toEqual({ ok: false, reason: "reopening" });
  });

  it("isn't done by removing the stage a matter went back to, and Edit stages is told how many", async () => {
    const { pipeline, engagement } = await one<{ pipeline: string; engagement: string }>(
      "select p.id as pipeline, s.id as engagement from public.pipelines p join public.pipeline_stages s on s.pipeline_id = p.id where p.workspace_id = $1 and p.kind = 'intake' and s.name = 'Engagement'",
      [SEED.firmId],
    );
    await q("update public.matters set intake_stage_id = $2 where id = $1", [matter, engagement]);
    const { updatedAt, stages } = (await stagesToEdit(pipeline))!;
    const left = stages.filter((s) => s.id !== engagement);
    expect(await saveStages({ pipelineId: pipeline, expectedUpdatedAt: updatedAt, stages: left, moves: { [engagement]: await stage("closed") } })).toEqual({
      ok: false,
      reason: "was_open",
      id: engagement,
      stage: "Engagement",
      matters: 1,
    });
  });

  it("is a lawyer's to do; a check can be given to whoever opens the matter", async () => {
    who = priya;
    const mine = "Only a lawyer on this matter can do that.";
    expect(await answerClosingCheck({ matterId: matter, kind: "originals", answer: "done" })).toEqual({ ok: false, message: mine });
    expect(await closeMatter(matter)).toEqual({ ok: false, message: mine });
    expect(await giveClosingCheck({ matterId: matter, kind: "originals", memberId: priya })).toEqual({ ok: false, message: mine });
    who = sam;
    expect(await giveClosingCheck({ matterId: matter, kind: "originals", memberId: "00000000-0000-4000-8000-0000000000ff" })).toEqual({ ok: false, message: "They can't open this matter, so they can't take this." });
    expect(await giveClosingCheck({ matterId: matter, kind: "originals", memberId: priya })).toEqual({ ok: true });
    who = priya;
    expect(await answerClosingCheck({ matterId: matter, kind: "originals", answer: "done" })).toEqual({ ok: true });
    expect((await check("originals")).state).toBe("done");
  });

  it("says what the firm asks for at Closed, and what Open waits for", async () => {
    await settleByHand();
    await q("update public.pipeline_stages set required = array['jurisdiction', 'originating_id'] where id = $1", [await stage("closed")]);
    expect(await closeMatter(matter)).toEqual({ ok: false, message: "Closed needs the matter's jurisdiction and originating attorney first. Add them on its record." });
    await q("update public.pipeline_stages set required = '{}' where id = $1", [await stage("closed")]);
    expect(await closeMatter(matter)).toEqual({ ok: true });
    await q("update public.matters set conflicts_status = 'not_started' where id = $1", [matter]);
    expect(await reopenMatter(matter, "They appealed")).toEqual({ ok: false, message: "It can't open yet: conflicts aren't cleared." });
  });
});

/** public.close_matter, answering busy the first few times it's asked. */
async function busyFor(times: number) {
  await q("drop sequence if exists public.asked");
  await q("create sequence public.asked");
  await q("grant usage on sequence public.asked to authenticated");
  await q(`create or replace function public.close_matter(target uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
    begin
      if nextval('public.asked') <= ${times} then return jsonb_build_object('closed', false, 'reason', 'busy'); end if;
      return public.really_close_matter(target);
    end; $$`);
}

it("asks again while someone else is changing something on the matter, and says so if they still are", async () => {
  await q("alter function public.close_matter(uuid) rename to really_close_matter");
  try {
    await settleByHand();
    await busyFor(9);
    expect(await closeMatter(matter)).toEqual({ ok: false, message: "Someone is working on this matter right now. Try again in a moment." });
    expect((await one<{ n: string }>("select last_value::text as n from public.asked")).n).toBe("4");
    await busyFor(2);
    expect(await closeMatter(matter)).toEqual({ ok: true });
    expect((await page()).matter.status).toBe("closed");
  } finally {
    await q("drop function public.close_matter(uuid)");
    await q("alter function public.really_close_matter(uuid) rename to close_matter");
  }
});
