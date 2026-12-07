import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { FixtureChatModel, type StructuredModel } from "@spector/brain";
import type { ChatEvent } from "@spector/core";
import { addCheckRun, createConversation, listWork, memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
// Recorded sources and a stand-in verify service: never a paid call, never the network.
import { fixtureCheckDeps } from "../../../../packages/brain/test/conversation-sources";
import { runTurn, turnContext } from "./chat-server";
import { localDbFromEnv } from "./local-db";
import { openedLocalDb, runWorkLog, workLogged } from "./work-log";

/** The AI work log, wired: chat turns and workflow checks write one row per model call when the firm database is on. */

const DEV = { NODE_ENV: "development", SPECTOR_FIXTURE_MODE: "true" };
let db: LocalDb;
let sam: MemberRow;
let priya: MemberRow;
let dana: MemberRow;

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), "spector-worklog-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  sam = (await memberOf(db, SEED.people.sam, SEED.firmId))!;
  priya = (await memberOf(db, SEED.people.priya, SEED.firmId))!;
  dana = (await memberOf(db, SEED.people.dana, SEED.firmId))!;
}, 120_000);

afterAll(async () => {
  await db?.close();
});

async function chat(m: MemberRow, matterId: string | null): Promise<string> {
  const r = await createConversation(db, m, { matterId });
  if (!("id" in r)) throw new Error("not allowed");
  return r.id;
}

describe("workLogged", () => {
  it("writes one row per call, as the member, with cost 0 on the recorded replies", async () => {
    const model = workLogged(new FixtureChatModel(), db, { firmId: sam.firmId, memberId: sam.userId, runId: "wl_direct" });
    const { routeMessage } = await import("@spector/brain");
    const ctx = (await turnContext(db, sam, await chat(sam, null)))!;
    await routeMessage("Is a grantor taxed on a short-term trust's income?", ctx, model);
    await vi.waitFor(async () => expect((await listWork(db, sam, { limit: 500 })).some((r) => r.runId === "wl_direct")).toBe(true));
    const row = (await listWork(db, sam, { limit: 500 })).find((r) => r.runId === "wl_direct")!;
    expect(row).toMatchObject({ purpose: "route", tier: "small", costUsd: 0, outcome: "ok", memberId: sam.userId, firmId: sam.firmId });
  });
});

describe("a chat turn", () => {
  it("logs its model calls with the chat and its matter, and the wall hides them", async () => {
    const id = await chat(sam, SEED.matters.ridgewayAcquisition);
    const ctx = (await turnContext(db, sam, id))!;
    const out: ChatEvent[] = [];
    for await (const e of runTurn({
      db,
      member: sam,
      conversationId: id,
      turn: { text: "Is a grantor who keeps control of a short-term trust taxed on its income?", mode: "quick", slash: null, document: null, retry: false },
      ctx,
      model: new FixtureChatModel(),
      check: fixtureCheckDeps(),
      onDone: () => undefined,
    })) {
      out.push(e);
    }
    expect(out.some((e) => e.type === "final")).toBe(true);
    await vi.waitFor(async () => {
      const rows = (await listWork(db, sam, { limit: 500 })).filter((r) => r.conversationId === id);
      expect(rows.map((r) => r.purpose)).toEqual(expect.arrayContaining(["route", "compose"]));
    });
    const rows = (await listWork(db, sam, { limit: 500 })).filter((r) => r.conversationId === id);
    for (const r of rows) expect(r).toMatchObject({ matterId: SEED.matters.ridgewayAcquisition, memberId: sam.userId, costUsd: 0 });
    expect((await listWork(db, dana, { limit: 500 })).filter((r) => r.conversationId === id).length).toBe(rows.length);
    expect((await listWork(db, priya, { limit: 500 })).filter((r) => r.conversationId === id)).toEqual([]);
  });
});

describe("a workflow check (runWorkLog)", () => {
  const inner: StructuredModel = new FixtureChatModel();

  it("logs as the member who ran the check, with its run id", async () => {
    await addCheckRun(db, sam, { runRef: "wrun_logged", documentName: "a.pdf", pasted: false, mode: "quick", startedAt: "2026-12-07T09:00:00.000Z" });
    const model = await runWorkLog(inner, "wrun_logged", DEV, async () => db);
    expect(model).not.toBe(inner);
    const { routeMessage } = await import("@spector/brain");
    const ctx = (await turnContext(db, sam, await chat(sam, null)))!;
    await routeMessage("A question?", ctx, model);
    await vi.waitFor(async () => expect((await listWork(db, sam, { limit: 500 })).some((r) => r.runId === "wrun_logged")).toBe(true));
  });

  it("changes nothing with the firm database off, unopened, or for a run with no firm row", async () => {
    expect(await runWorkLog(inner, "wrun_logged", { NODE_ENV: "production" }, async () => db)).toBe(inner);
    expect(await runWorkLog(inner, "wrun_logged", DEV, async () => null)).toBe(inner);
    expect(await runWorkLog(inner, "chat-123", DEV, async () => db)).toBe(inner);
  });

  it("a failed look-up never stops the check: the model is returned unlogged", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const broken = { asServer: () => Promise.reject(new Error("down")) } as unknown as LocalDb;
    expect(await runWorkLog(inner, "wrun_logged", DEV, async () => broken)).toBe(inner);
  });
});

describe("openedLocalDb", () => {
  it("is the process's local database once it has been opened, and never opens one itself", async () => {
    const env = { NODE_ENV: "development", SPECTOR_DATA_DIR: mkdtempSync(join(tmpdir(), "spector-worklog-open-")) };
    expect(await openedLocalDb()).toBeNull();
    const opened = await localDbFromEnv(env, resolve(process.cwd()));
    expect(await openedLocalDb()).toBe(opened);
    await opened!.close();
    delete (globalThis as Record<symbol, unknown>)[Symbol.for("spector.localDb")];
  }, 120_000);
});
