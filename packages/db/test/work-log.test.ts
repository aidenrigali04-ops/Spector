import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import {
  addCheckRun,
  chatWorkPurposes,
  createConversation,
  fileCheck,
  listWork,
  recordWork,
  setConversationShares,
  SEED,
  workLogActorForRun,
  workLogSink,
  type SpectorDb,
  type WorkRecord,
} from "../src";
import { asAnon, asUser, createTestDb, createUser, MIGRATIONS_DIR, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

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

let pg: TestPg;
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
  cacheWriteTokens: 4,
  costUsd: 0.0123,
  durationMs: 900,
  firstTokenMs: null,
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

  it("records cache writes and the time to the first streamed text, in the member's and the firm's view", async () => {
    const e = entry({ purpose: "chat_general", runId: "wrun_ttft", cacheWriteTokens: 1200, firstTokenMs: 850 });
    await recordWork(db, e);
    expect((await listWork(db, samM, { limit: 50 })).find((r) => r.runId === "wrun_ttft")).toEqual({ ...e, id: expect.any(String) });
    const firm = await listWork(db, danaM, { scope: "firm", limit: 500 });
    expect(firm.find((r) => r.durationMs === e.durationMs && r.firstTokenMs === 850)).toMatchObject({ cacheWriteTokens: 1200 });
  });

  it("refuses a negative cache write or first-token time", async () => {
    expect(await refused(recordWork(db, entry({ cacheWriteTokens: -1 })))).toBe("23514");
    expect(await refused(recordWork(db, entry({ firstTokenMs: -5 })))).toBe("23514");
  });

  it("takes a product feature's purpose by its shape, and nothing else that isn't listed", async () => {
    for (const purpose of ["docs_ask", "clients_catch_up", "review_tables_fill_cell"])
      expect(await refused(recordWork(db, entry({ purpose } as Partial<WorkRecord>))), purpose).toBe("ok");
    for (const purpose of ["docs", "docs_", "docs_Ask", "sales_ask", "docs_what is the rent", "docs_ask\nmore", "docs_a_long_way_past_it", "chat_other"])
      expect(await refused(recordWork(db, entry({ purpose } as Partial<WorkRecord>))), purpose).toBe("23514");
  });

  it("has no column for prompts, answers or text", async () => {
    const { rows } = await pg.query<{ c: string }>(
      "select column_name as c from information_schema.columns where table_schema = 'public' and table_name = 'ai_work_log' order by 1",
    );
    expect(rows.map((r) => r.c)).toEqual(
      [
        "at",
        "cache_read_tokens",
        "cache_write_tokens",
        "conversation_id",
        "cost_usd",
        "duration_ms",
        "first_token_ms",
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

  it("records a next-prompt suggestion call under its own purpose", async () => {
    await expect(recordWork(db, entry({ purpose: "suggest_next", tier: "small" }))).resolves.toBeUndefined();
  });

  it("records a Research answer's case-search call under its own purpose", async () => {
    await expect(recordWork(db, entry({ purpose: "research_search", tier: "small" }))).resolves.toBeUndefined();
  });

  it("records every purpose the product names, the connector's fact comparison among them", async () => {
    // The product's own list, read from its source: this package cannot import the one that holds it.
    const source = readFileSync(join(MIGRATIONS_DIR, "..", "..", "packages", "brain", "src", "worklog", "purposes.ts"), "utf8");
    const purposes = [...source.slice(0, source.indexOf("] as const")).matchAll(/^\s+"([a-z_]+)",$/gm)].map((m) => m[1]!);
    expect(purposes).toContain("matter_fact_check");
    expect(purposes).toContain("matter_draft");
    expect(purposes.length).toBeGreaterThanOrEqual(14);
    for (const purpose of purposes) await expect(recordWork(db, entry({ purpose }))).resolves.toBeUndefined();
    expect(await refused(recordWork(db, entry({ purpose: "made_up" as never })))).toBe("23514");
  });

  it("records a discarded call (an early answer the route didn't use), and still refuses an unknown outcome", async () => {
    await recordWork(db, entry({ outcome: "discarded" }));
    expect(await refused(recordWork(db, entry({ outcome: "thrown_away" as never })))).toBe("23514");
  });

  it("refuses an entry without a firm or member", async () => {
    await expect(recordWork(db, entry({ memberId: null }))).rejects.toThrow();
    await expect(recordWork(db, entry({ firmId: null }))).rejects.toThrow();
  });

  it("a signed-in member can't insert directly, not even their own row", async () => {
    const direct = asUser(pg, sam, (tx) =>
      tx.query(
        `insert into public.ai_work_log (workspace_id, member_id, purpose, tier, outcome, at) values ($1, $2, 'compose', 'top', 'ok', now())`,
        [firmId, sam],
      ),
    );
    expect(await refused(direct)).toBe("42501");
    const viaFn = asUser(pg, sam, (tx) =>
      tx.query("select private.record_work(null, null, null, 'compose', 'top', 1, 1, 0, 9.99, 1, false, 'ok', now())"),
    );
    expect(await refused(viaFn)).toBe("42501");
  });

  it("the function itself refuses a member, even one who names their own firm, and an anonymous caller", async () => {
    const call = "select private.record_work(null, null, null, 'compose', 'top', 1, 1, 0, 9.99, 1, false, 'ok', now())";
    const ownFirm = asUser(pg, sam, async (tx) => {
      await tx.query("select set_config('spector.firm_id', $1, true)", [firmId]);
      return tx.query(call);
    });
    expect(await refused(ownFirm)).toBe("42501");
    expect(await refused(asAnon(pg, (tx) => tx.query(call)))).toBe("42501");
    // Refused in the body, not by a missing grant: a missing grant is the call that crashed the Supabase image.
    const grants = await pg.query<{ member: boolean; anon: boolean }>(
      `select has_function_privilege('authenticated', p.oid, 'execute') as member, has_function_privilege('anon', p.oid, 'execute') as anon
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'private' and p.proname = 'record_work'`,
    );
    expect(grants.rows).toEqual([{ member: true, anon: true }]);
  });

  it("the server path writes only for a member of the firm, on a matter, chat or check they can use", async () => {
    expect(await refused(recordWork(db, entry({ memberId: priya, matterId: ridgeway })))).toBe("42501");
    expect(await refused(recordWork(db, entry({ firmId: STRANGER_FIRM })))).toBe("42501");
    expect(await refused(recordWork(db, entry({ memberId: STRANGER, firmId })))).toBe("42501");
    await addCheckRun(db, samM, { runRef: "wrun_sams", documentName: "s.pdf", pasted: false, mode: "quick", startedAt: "2026-12-07T09:00:00.000Z" });
    expect(await refused(recordWork(db, entry({ memberId: priya, runId: "wrun_sams" })))).toBe("42501");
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
  /** Rows are told apart by duration: in the firm view another member's run id may be hidden. */
  const MARK = { samOpen: 7001, samRidgeway: 7002, samSecret: 7003, samNone: 7004, priyaLease: 7005, danaNone: 7006 } as const;
  beforeAll(async () => {
    await recordWork(db, entry({ runId: "r_sam_open", matterId: dispute, durationMs: MARK.samOpen }));
    await recordWork(db, entry({ runId: "r_sam_ridgeway", matterId: ridgeway, durationMs: MARK.samRidgeway }));
    await recordWork(db, entry({ runId: "r_sam_secret", matterId: SECRET, durationMs: MARK.samSecret }));
    await recordWork(db, entry({ runId: "r_sam_none", durationMs: MARK.samNone }));
    await recordWork(db, entry({ runId: "r_priya_lease", memberId: priya, matterId: lease, durationMs: MARK.priyaLease }));
    await recordWork(db, entry({ runId: "r_dana_none", memberId: dana, durationMs: MARK.danaNone }));
  });

  const runs = async (who: { userId: string; firmId: string }, opts: Parameters<typeof listWork>[2] = { limit: 500 }) =>
    new Set((await listWork(db, who, opts)).map((r) => r.runId));
  const marks = async (who: { userId: string; firmId: string }, opts: Partial<Parameters<typeof listWork>[2]> = {}) =>
    new Set((await listWork(db, who, { scope: "firm", limit: 500, ...opts })).map((r) => r.durationMs));

  it("on the table, everyone reads only their own rows, owners and admins included", async () => {
    expect([...(await runs(priyaM))]).toEqual(["r_priya_lease"]);
    const samRuns = await runs(samM);
    expect(samRuns.has("r_sam_secret")).toBe(true);
    expect(samRuns.has("r_dana_none")).toBe(false);
    expect(samRuns.has("r_priya_lease")).toBe(false);
    const danaRuns = await runs(danaM);
    expect(danaRuns.has("r_dana_none")).toBe(true);
    expect(danaRuns.has("r_sam_open")).toBe(false);
    const raw = await asUser(pg, dana, (tx) => tx.query<{ m: string }>("select member_id::text as m from public.ai_work_log"));
    expect(new Set(raw.rows.map((r) => r.m))).toEqual(new Set([dana]));
  });

  it("the owner's firm view has the firm's rows, except a matter walled off from her", async () => {
    const d = await marks(danaM);
    for (const m of [MARK.samOpen, MARK.samRidgeway, MARK.samNone, MARK.priyaLease, MARK.danaNone]) expect(d.has(m), String(m)).toBe(true);
    expect(d.has(MARK.samSecret)).toBe(false);
    expect(await listWork(db, danaM, { scope: "firm", matterId: SECRET, limit: 500 })).toEqual([]);
  });

  it("an admin off a walled matter's team reads none of its rows", async () => {
    const a = await marks({ userId: ADMIN, firmId });
    expect(a.has(MARK.samOpen)).toBe(true);
    expect(a.has(MARK.samRidgeway)).toBe(false);
    expect(a.has(MARK.samSecret)).toBe(false);
  });

  it("a plain member is refused the firm view", async () => {
    expect(await refused(listWork(db, priyaM, { scope: "firm", limit: 10 }))).toBe("42501");
    expect(await refused(listWork(db, samM, { scope: "firm", limit: 10 }))).toBe("42501");
  });

  it("the firm view shows that a private chat's or check's work happened and its cost, never which one", async () => {
    const chat = (await createConversation(db, samM, { matterId: null })) as { id: string };
    await recordWork(db, entry({ conversationId: chat.id, durationMs: 7101, purpose: "summarize" }));
    await addCheckRun(db, samM, { runRef: "wrun_private", documentName: "p.pdf", pasted: false, mode: "quick", startedAt: "2026-12-07T09:00:00.000Z" });
    await recordWork(db, entry({ runId: "wrun_private", durationMs: 7102, costUsd: 0.5 }));
    const rows = await listWork(db, { userId: ADMIN, firmId }, { scope: "firm", limit: 500 });
    const chatRow = rows.find((r) => r.durationMs === 7101)!;
    const runRow = rows.find((r) => r.durationMs === 7102)!;
    expect(chatRow).toMatchObject({ conversationId: null, runId: null, memberId: sam, purpose: "summarize" });
    expect(runRow).toMatchObject({ conversationId: null, runId: null, costUsd: 0.5 });
    // Its author's own view keeps both ids.
    const mine = await listWork(db, samM, { limit: 500 });
    expect(mine.find((r) => r.durationMs === 7101)!.conversationId).toBe(chat.id);
    expect(mine.find((r) => r.durationMs === 7102)!.runId).toBe("wrun_private");
  });

  it("the firm view shows a check's run id when the reader can open the check (filed to a matter they read)", async () => {
    await addCheckRun(db, samM, { runRef: "wrun_open", documentName: "o.pdf", pasted: false, mode: "quick", startedAt: "2026-12-07T09:00:00.000Z" });
    expect(await fileCheck(db, samM, "wrun_open", dispute)).toBe("ok");
    await recordWork(db, entry({ runId: "wrun_open", durationMs: 7103 }));
    const rows = await listWork(db, { userId: ADMIN, firmId }, { scope: "firm", limit: 500 });
    expect(rows.find((r) => r.durationMs === 7103)).toMatchObject({ runId: "wrun_open", matterId: dispute });
  });

  it("the wall follows filing: a check logged unfiled, then filed to a walled matter, is hidden from the walled owner", async () => {
    await addCheckRun(db, samM, { runRef: "wrun_later", documentName: "l.pdf", pasted: false, mode: "quick", startedAt: "2026-12-07T09:00:00.000Z" });
    await recordWork(db, entry({ runId: "wrun_later", durationMs: 7201 }));
    expect((await marks(danaM)).has(7201)).toBe(true);
    expect(await fileCheck(db, samM, "wrun_later", SECRET)).toBe("ok");
    expect((await marks(danaM)).has(7201)).toBe(false);
    expect((await listWork(db, samM, { limit: 500 })).some((r) => r.durationMs === 7201)).toBe(true);
  });

  it("the wall follows a chat moved into a walled matter", async () => {
    const chat = (await createConversation(db, samM, { matterId: null })) as { id: string };
    await recordWork(db, entry({ conversationId: chat.id, durationMs: 7202 }));
    expect((await marks(danaM)).has(7202)).toBe(true);
    await pg.query("update public.conversations set matter_id = $1 where id = $2", [SECRET, chat.id]);
    expect((await marks(danaM)).has(7202)).toBe(false);
    expect((await marks({ userId: ADMIN, firmId })).has(7202)).toBe(false);
    expect((await listWork(db, samM, { limit: 500 })).some((r) => r.durationMs === 7202)).toBe(true);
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
    expect(await refused(listWork(db, { userId: STRANGER, firmId }, { scope: "firm", limit: 500 }))).toBe("42501");
    expect(await listWork(db, { userId: STRANGER, firmId: STRANGER_FIRM }, { scope: "firm", limit: 500 })).toEqual([]);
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
    const firm = await listWork(db, danaM, { scope: "firm", matterId: dispute, since: "2026-12-08T10:30:00.000Z", limit: 1 });
    expect(firm.map((r) => r.at)).toEqual(["2026-12-08T12:00:00.000Z"]);
  });
});

describe("one chat's rows", () => {
  it("lists only that chat's calls, of the member's own", async () => {
    const chat = (await createConversation(db, samM, { matterId: null })) as { id: string };
    const other = (await createConversation(db, samM, { matterId: null })) as { id: string };
    await recordWork(db, entry({ conversationId: chat.id, purpose: "route", tier: "small" }));
    await recordWork(db, entry({ conversationId: chat.id, purpose: "compose" }));
    await recordWork(db, entry({ conversationId: other.id }));
    const rows = await listWork(db, samM, { conversationId: chat.id, limit: 50 });
    expect(rows.map((r) => r.purpose).sort()).toEqual(["compose", "route"]);
    expect(await listWork(db, danaM, { conversationId: chat.id, limit: 50 })).toEqual([]);
    const [newest] = await listWork(db, samM, { conversationId: chat.id, limit: 1 });
    const before = await listWork(db, samM, { conversationId: chat.id, until: newest!.at, limit: 50 });
    expect(before.map((r) => r.purpose)).toEqual(["route"]);
  });
});

describe("a chat's AI calls, for its Defense Report", () => {
  it("are read by whoever can open the chat, as times and purposes only", async () => {
    const chat = (await createConversation(db, samM, { matterId: dispute })) as { id: string };
    await recordWork(db, entry({ conversationId: chat.id, matterId: dispute, purpose: "route" }));
    await recordWork(db, entry({ conversationId: chat.id, matterId: dispute, purpose: "compose" }));
    const own = await chatWorkPurposes(db, samM, chat.id);
    expect(own?.map((r) => r.purpose)).toEqual(["route", "compose"]);
    expect(Object.keys(own![0]!).sort()).toEqual(["at", "purpose"]);
    // Not shared yet: Dana can't open it, so she reads nothing, not even that it exists.
    expect(await chatWorkPurposes(db, danaM, chat.id)).toBeNull();
    expect(await setConversationShares(db, samM, chat.id, { firm: false, members: [dana] })).toBe("ok");
    expect((await chatWorkPurposes(db, danaM, chat.id))?.map((r) => r.purpose)).toEqual(["route", "compose"]);
    // Dana still reads none of Sam's rows themselves.
    expect((await listWork(db, danaM, { conversationId: chat.id, limit: 50 }))).toEqual([]);
    expect((await chatWorkPurposes(db, samM, chat.id, { until: own![1]!.at }))?.map((r) => r.purpose)).toEqual(["route"]);
    expect(await chatWorkPurposes(db, samM, "nope")).toBeNull();
  });

  it("stay behind a matter's wall, even when the chat is shared", async () => {
    const chat = (await createConversation(db, samM, { matterId: SECRET })) as { id: string };
    await recordWork(db, entry({ conversationId: chat.id, matterId: SECRET }));
    await setConversationShares(db, samM, chat.id, { firm: true, members: [] });
    expect(await chatWorkPurposes(db, samM, chat.id)).toHaveLength(1);
    expect(await chatWorkPurposes(db, danaM, chat.id)).toBeNull();
    expect(await chatWorkPurposes(db, priyaM, chat.id)).toBeNull();
  });

  it("are refused to an anonymous caller", async () => {
    const chat = (await createConversation(db, samM, { matterId: null })) as { id: string };
    expect(await refused(asAnon(pg, (q) => q.query("select * from private.chat_work_purposes($1::uuid, null, null)", [chat.id])))).toBe("42501");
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
  it("the migrations name none", () => {
    for (const file of [MIGRATION, "20261207200100_ai_work_log_walls.sql", "20261224000200_chat_work_purposes.sql", "20261228001028_product_ai_purposes.sql"]) {
      expect(readFileSync(join(MIGRATIONS_DIR, file), "utf8")).not.toMatch(PROVIDER_TERMS);
    }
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
