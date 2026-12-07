import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import {
  addCheckRun,
  createConversation,
  listWork,
  recordWork,
  SEED,
  workLogActorForRun,
  workLogSink,
  type SpectorDb,
  type WorkRecord,
} from "../src";
import { asUser, createTestDb, createUser, MIGRATIONS_DIR, seedTestFirm, testSpectorDb } from "./harness";

/**
 * The AI work log (`ai_work_log`): one row per model call, append-only, firm-scoped. A member reads their own
 * rows, an owner or admin the firm's, and a row tied to a matter only someone who can read that matter.
 */
const { dana, sam, priya } = SEED.people;
const firmId = SEED.firmId;
const danaM = { userId: dana, firmId };
const samM = { userId: sam, firmId };
const priyaM = { userId: priya, firmId };
const ridgeway = SEED.matters.ridgewayAcquisition;
const dispute = SEED.matters.contractDispute;
const lease = SEED.matters.leaseRenewal;
/** Walled, Sam alone on its team: Dana owns the firm and still can't read it. */
const SECRET = "5eed0000-0000-4000-8000-00000000beef";
const ADMIN = "0000ad00-0000-4000-8000-000000000001";
const STRANGER = "0000ad00-0000-4000-8000-000000000002";
const STRANGER_FIRM = "0000ad00-0000-4000-8000-00000000f177";
const MIGRATION = "20261207200000_ai_work_log.sql";
const PROVIDER_TERMS = /claude|anthropic|gemini|google|openai|gpt|opus|sonnet|haiku|fable|mythos/i;

let pg: PGlite;
let db: SpectorDb;
let n = 0;

const entry = (over: Partial<WorkRecord> = {}): WorkRecord => ({
  at: new Date(Date.parse("2026-12-07T09:00:00.000Z") + ++n * 1000).toISOString(),
  purpose: "compose",
  firmId,
  memberId: sam,
  matterId: null,
  runId: null,
  conversationId: null,
  tier: "top",
  inputTokens: 100,
  outputTokens: 50,
  cacheReadTokens: 10,
  costUsd: 0.0123,
  durationMs: 900,
  servedByFallback: false,
  outcome: "ok",
  ...over,
});

const refused = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (err: { code?: string; message?: string }) => err.code ?? err.message,
  );

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  await pg.query(
    "insert into public.matters (id, workspace_id, client_id, name, access, created_by) values ($1, $2, $3, 'Secret review', 'walled', $4)",
    [SECRET, firmId, SEED.clients.ridgeway, sam],
  );
  await createUser(pg, ADMIN, "wl-admin@example.com");
  await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'admin')", [firmId, ADMIN]);
  await createUser(pg, STRANGER, "wl-stranger@example.com");
  await pg.query("insert into public.workspaces (id, kind, name, created_by) values ($1, 'org', 'Elsewhere LLP', $2)", [
    STRANGER_FIRM,
    STRANGER,
  ]);
}, 120_000);

describe("recording", () => {
  it("writes a row as the member, with the fields given and nothing else", async () => {
    const e = entry({ purpose: "route", tier: "small", runId: "wrun_rec", matterId: dispute });
    await recordWork(db, e);
    const rows = await listWork(db, samM, { limit: 50 });
    expect(rows.find((r) => r.runId === "wrun_rec")).toEqual({ ...e, id: expect.any(String) });
  });

  it("has no column for prompts, answers or text", async () => {
    const { rows } = await pg.query<{ c: string }>(
      "select column_name as c from information_schema.columns where table_schema = 'public' and table_name = 'ai_work_log' order by 1",
    );
    expect(rows.map((r) => r.c)).toEqual(
      [
        "at",
        "cache_read_tokens",
        "conversation_id",
        "cost_usd",
        "duration_ms",
        "id",
        "input_tokens",
        "matter_id",
        "member_id",
        "outcome",
        "output_tokens",
        "purpose",
        "recorded_at",
        "run_ref",
        "served_by_fallback",
        "tier",
        "workspace_id",
      ].sort(),
    );
  });

  it("refuses a tier or purpose outside the product's own names (a model id can't be stored)", async () => {
    expect(await refused(recordWork(db, entry({ tier: "claude-opus-5-5" as never })))).toBe("23514");
    expect(await refused(recordWork(db, entry({ purpose: "gemini" as never })))).toBe("23514");
    expect(await refused(recordWork(db, entry({ outcome: "anthropic" as never })))).toBe("23514");
  });

  it("refuses an entry without a firm or member", async () => {
    await expect(recordWork(db, entry({ memberId: null }))).rejects.toThrow();
    await expect(recordWork(db, entry({ firmId: null }))).rejects.toThrow();
  });

  it("is written only as yourself, in your own firm, on a matter you can read", async () => {
    const asSamForDana = asUser(pg, sam, (tx) =>
      tx.query(
        `insert into public.ai_work_log (workspace_id, member_id, purpose, tier, outcome, at) values ($1, $2, 'compose', 'top', 'ok', now())`,
        [firmId, dana],
      ),
    );
    expect(await refused(asSamForDana)).toBe("42501");
    expect(await refused(recordWork(db, entry({ memberId: priya, matterId: ridgeway })))).toBe("42501");
    expect(await refused(recordWork(db, entry({ firmId: STRANGER_FIRM })))).toBe("42501");
    expect(await refused(recordWork(db, entry({ memberId: STRANGER, firmId })))).toBe("42501");
  });

  it("a chat's row takes its matter from the chat, and a check's from the check", async () => {
    const chat = (await createConversation(db, samM, { matterId: SECRET })) as { id: string };
    await recordWork(db, entry({ conversationId: chat.id, matterId: null, purpose: "summarize" }));
    await addCheckRun(db, samM, { runRef: "wrun_secret", documentName: "s.pdf", pasted: false, mode: "quick", startedAt: "2026-12-07T09:00:00.000Z" });
    await pg.query("update public.verification_runs set matter_id = $1 where run_ref = 'wrun_secret'", [SECRET]);
    await recordWork(db, entry({ runId: "wrun_secret", matterId: null, purpose: "support_audit", tier: "auditor" }));
    const { rows } = await pg.query<{ m: string; p: string }>(
      "select matter_id::text as m, purpose as p from public.ai_work_log where conversation_id = $1 or run_ref = 'wrun_secret' order by purpose",
      [chat.id],
    );
    expect(rows).toEqual([
      { m: SECRET, p: "summarize" },
      { m: SECRET, p: "support_audit" },
    ]);
  });

  it("a chat you can't read can't be named", async () => {
    const chat = (await createConversation(db, danaM, { matterId: null })) as { id: string };
    expect(await refused(recordWork(db, entry({ conversationId: chat.id })))).toBe("42501");
  });

  it("the sink over the repo records an entry", async () => {
    await workLogSink(db).record(entry({ runId: "wrun_sink" }));
    expect((await listWork(db, samM, { limit: 100 })).some((r) => r.runId === "wrun_sink")).toBe(true);
  });
});

describe("append-only", () => {
  it("no member and not the server can change or delete a row", async () => {
    await recordWork(db, entry({ runId: "wrun_fixed" }));
    const upd = asUser(pg, sam, (tx) => tx.query("update public.ai_work_log set cost_usd = 0 where run_ref = 'wrun_fixed'"));
    const del = asUser(pg, sam, (tx) => tx.query("delete from public.ai_work_log where run_ref = 'wrun_fixed'"));
    expect(await refused(upd)).toBe("42501");
    expect(await refused(del)).toBe("42501");
    await expect(pg.query("update public.ai_work_log set cost_usd = 0 where run_ref = 'wrun_fixed'")).rejects.toThrow();
    await expect(pg.query("delete from public.ai_work_log where run_ref = 'wrun_fixed'")).rejects.toThrow();
    await expect(pg.query("truncate public.ai_work_log")).rejects.toThrow();
  });

  it("the database stamps when a row was recorded", async () => {
    const { rows } = await pg.query<{ ok: boolean }>("select bool_and(recorded_at is not null) as ok from public.ai_work_log");
    expect(rows[0]!.ok).toBe(true);
  });
});

describe("reading, behind the wall", () => {
  beforeAll(async () => {
    await recordWork(db, entry({ runId: "r_sam_open", matterId: dispute }));
    await recordWork(db, entry({ runId: "r_sam_ridgeway", matterId: ridgeway }));
    await recordWork(db, entry({ runId: "r_sam_secret", matterId: SECRET }));
    await recordWork(db, entry({ runId: "r_sam_none" }));
    await recordWork(db, entry({ runId: "r_priya_lease", memberId: priya, matterId: lease }));
    await recordWork(db, entry({ runId: "r_dana_none", memberId: dana }));
  });

  const runs = async (who: { userId: string; firmId: string }, opts: Parameters<typeof listWork>[2] = { limit: 500 }) =>
    new Set((await listWork(db, who, opts)).map((r) => r.runId));

  it("a member reads their own rows only", async () => {
    const priyaRuns = await runs(priyaM);
    expect([...priyaRuns]).toEqual(["r_priya_lease"]);
    const samRuns = await runs(samM);
    expect(samRuns.has("r_sam_secret")).toBe(true);
    expect(samRuns.has("r_dana_none")).toBe(false);
    expect(samRuns.has("r_priya_lease")).toBe(false);
  });

  it("the owner reads the firm's rows, except a matter walled off from her", async () => {
    const d = await runs(danaM);
    for (const r of ["r_sam_open", "r_sam_ridgeway", "r_sam_none", "r_priya_lease", "r_dana_none"]) expect(d.has(r), r).toBe(true);
    expect(d.has("r_sam_secret")).toBe(false);
    expect(await listWork(db, danaM, { matterId: SECRET, limit: 500 })).toEqual([]);
  });

  it("an admin off a walled matter's team reads none of its rows", async () => {
    const a = await runs({ userId: ADMIN, firmId });
    expect(a.has("r_sam_open")).toBe(true);
    expect(a.has("r_sam_ridgeway")).toBe(false);
    expect(a.has("r_sam_secret")).toBe(false);
  });

  it("a walled member reads zero rows of the walled matter, even their own from before the wall", async () => {
    await pg.query("insert into public.ai_work_log (workspace_id, member_id, matter_id, purpose, tier, outcome, at, run_ref) values ($1, $2, $3, 'compose', 'top', 'ok', now(), 'r_priya_ridgeway')", [
      firmId,
      priya,
      ridgeway,
    ]);
    expect(await listWork(db, priyaM, { matterId: ridgeway, limit: 500 })).toEqual([]);
    expect((await runs(priyaM)).has("r_priya_ridgeway")).toBe(false);
  });

  it("a member of another firm reads zero rows", async () => {
    expect(await listWork(db, { userId: STRANGER, firmId }, { limit: 500 })).toEqual([]);
    expect(await listWork(db, { userId: STRANGER, firmId: STRANGER_FIRM }, { limit: 500 })).toEqual([]);
    const raw = await asUser(pg, STRANGER, (tx) => tx.query("select 1 from public.ai_work_log"));
    expect(raw.rows).toEqual([]);
  });

  it("lists one matter newest first, from a time, up to a limit", async () => {
    await recordWork(db, entry({ runId: "m1", matterId: dispute, at: "2026-12-08T10:00:00.000Z" }));
    await recordWork(db, entry({ runId: "m2", matterId: dispute, at: "2026-12-08T11:00:00.000Z" }));
    await recordWork(db, entry({ runId: "m3", matterId: dispute, at: "2026-12-08T12:00:00.000Z" }));
    const rows = await listWork(db, samM, { matterId: dispute, since: "2026-12-08T10:30:00.000Z", limit: 500 });
    expect(rows.map((r) => r.runId)).toEqual(["m3", "m2"]);
    expect((await listWork(db, samM, { matterId: dispute, limit: 1 })).map((r) => r.runId)).toEqual(["m3"]);
  });
});

describe("the check's author, for workflow runs", () => {
  it("is the member who ran it, or null for an unknown run", async () => {
    await addCheckRun(db, samM, { runRef: "wrun_author", documentName: "a.pdf", pasted: false, mode: "quick", startedAt: "2026-12-07T09:00:00.000Z" });
    expect(await workLogActorForRun(db, "wrun_author")).toEqual({ userId: sam, firmId });
    expect(await workLogActorForRun(db, "chat-nope")).toBeNull();
  });
});

describe("no provider names or model ids", () => {
  it("the migration names none", () => {
    const sql = readFileSync(join(MIGRATIONS_DIR, MIGRATION), "utf8");
    expect(sql).not.toMatch(PROVIDER_TERMS);
  });

  it("no stored row holds one", async () => {
    const { rows } = await pg.query("select * from public.ai_work_log");
    expect(rows.length).toBeGreaterThan(5);
    expect(JSON.stringify(rows)).not.toMatch(PROVIDER_TERMS);
  });

  it("the indexes for a matter's and a firm's log exist", async () => {
    const { rows } = await pg.query<{ d: string }>("select indexdef as d from pg_indexes where tablename = 'ai_work_log'");
    const defs = rows.map((r) => r.d).join("\n");
    expect(defs).toMatch(/\(matter_id, at DESC/);
    expect(defs).toMatch(/\(workspace_id, at DESC/);
  });
});
