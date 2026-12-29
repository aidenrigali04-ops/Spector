import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { FixtureChatModel, type StructuredModel } from "@spector/brain";
import type { ChatEvent } from "@spector/core";
import { addCheckRun, addFact, createConversation, getConversation, listWork, memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
// Recorded sources and a stand-in verify service: never a paid call, never the network.
import { fixtureCheckDeps } from "../../../../packages/brain/test/conversation-sources";
import { runTurn, TOOK_TOO_LONG_COPY, turnContext } from "./chat-server";
import { flushWorkLog, runWorkLog, workLogged } from "./work-log";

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
  // Matters with a fact: a case-law question in a chat with nothing to read gets the general answer (2026-12-09),
  // and these tests read the composed answer's recorded replies.
  for (const matter of [SEED.matters.contractDispute, SEED.matters.ridgewayAcquisition]) {
    expect(await addFact(db, dana, matter, { kind: "party", label: "Client", value: "Bellhaven Ltd." })).toBe("ok");
  }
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
    await model.flush();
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
      turn: { text: "Is a grantor who keeps control of a short-term trust taxed on its income?", mode: "quick", slash: null, document: null, keepDocument: false, retry: false },
      ctx,
      model: new FixtureChatModel(),
      check: fixtureCheckDeps(),
      onDone: () => undefined,
    })) {
      out.push(e);
    }
    expect(out.some((e) => e.type === "final")).toBe(true);
    // Written before the turn ended: no waiting here.
    const rows = (await listWork(db, sam, { limit: 500 })).filter((r) => r.conversationId === id);
    expect(rows.map((r) => r.purpose)).toEqual(expect.arrayContaining(["route", "compose"]));
    for (const r of rows) expect(r).toMatchObject({ matterId: SEED.matters.ridgewayAcquisition, memberId: sam.userId, costUsd: 0 });
    // The owner, on the matter's team, sees the work in the firm view, but not which private chat it was.
    const firm = (await listWork(db, dana, { scope: "firm", limit: 500 })).filter(
      (r) => r.memberId === sam.userId && r.matterId === SEED.matters.ridgewayAcquisition,
    );
    expect(firm.length).toBe(rows.length);
    for (const r of firm) expect(r.conversationId).toBeNull();
    // Priya, walled off from Ridgeway, reads none of it.
    expect((await listWork(db, priya, { limit: 500 })).filter((r) => r.matterId === SEED.matters.ridgewayAcquisition)).toEqual([]);
  });
});

describe("a workflow check (runWorkLog)", () => {
  const inner: StructuredModel = new FixtureChatModel();
  const ask = async (model: StructuredModel) => {
    const { routeMessage } = await import("@spector/brain");
    const ctx = (await turnContext(db, sam, await chat(sam, null)))!;
    await routeMessage("A question?", ctx, model);
  };

  it("logs as the member who ran the check, with its run id; flush waits for the row", async () => {
    await addCheckRun(db, sam, { runRef: "wrun_logged", documentName: "a.pdf", pasted: false, mode: "quick", startedAt: "2026-12-07T09:00:00.000Z" });
    const model = runWorkLog(inner, "wrun_logged", DEV, async () => db);
    await ask(model);
    await flushWorkLog(model);
    expect((await listWork(db, sam, { limit: 500 })).some((r) => r.runId === "wrun_logged")).toBe(true);
  });

  it("is the model itself with the firm database off, and never opens the database before a call", async () => {
    expect(runWorkLog(inner, "wrun_logged", { NODE_ENV: "production" }, async () => db)).toBe(inner);
    const findDb = vi.fn(async () => db);
    runWorkLog(inner, "wrun_logged", DEV, findDb);
    expect(findDb).not.toHaveBeenCalled();
  });

  it("passes calls through unlogged with no database or no firm row", async () => {
    const before = (await listWork(db, sam, { limit: 500 })).length;
    for (const m of [runWorkLog(inner, "wrun_logged", DEV, async () => null), runWorkLog(inner, "chat-123", DEV, async () => db)]) {
      await ask(m);
      await flushWorkLog(m);
    }
    expect((await listWork(db, sam, { limit: 500 })).length).toBe(before);
  });

  it("a failed look-up never stops the check: the call goes through unlogged", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const broken = { asServer: () => Promise.reject(new Error("down")) } as unknown as LocalDb;
    const model = runWorkLog(inner, "wrun_logged", DEV, async () => broken);
    await ask(model);
    await flushWorkLog(model);
  });
});

describe("flushWorkLog", () => {
  it("returns at once for a model that doesn't log, and within the bound for one whose writes hang", async () => {
    await flushWorkLog(new FixtureChatModel());
    const hanging = { generate: async () => ({}) as never, flush: () => new Promise<void>(() => undefined) };
    const t = Date.now();
    await flushWorkLog(hanging, 100);
    expect(Date.now() - t).toBeLessThan(1_000);
    await flushWorkLog({ generate: async () => ({}) as never, flush: () => Promise.reject(new Error("x")) } as StructuredModel);
  });
});

describe("a chat turn that asks for a change", () => {
  it("shows the change to confirm straight after the answer is final, and none when there is none or it fails", async () => {
    const proposal = {
      kind: "move_event" as const,
      eventId: "11111111-1111-4111-8111-111111111111",
      title: "Call",
      from: { startsAt: "2026-12-29T19:00:00.000Z", endsAt: "2026-12-29T19:30:00.000Z" },
      to: { startsAt: "2027-01-01T20:00:00.000Z", endsAt: "2027-01-01T20:30:00.000Z" },
    };
    const types = async (changes: () => Promise<(typeof proposal)[]>) => {
      const id = await chat(sam, SEED.matters.ridgewayAcquisition);
      const ctx = (await turnContext(db, sam, id))!;
      const out: ChatEvent[] = [];
      for await (const e of runTurn({
        db,
        member: sam,
        conversationId: id,
        turn: { text: "Is a grantor who keeps control of a short-term trust taxed on its income?", mode: "quick", slash: null, document: null, keepDocument: false, retry: false },
        ctx,
        model: new FixtureChatModel(),
        changes,
        check: fixtureCheckDeps(),
        onDone: () => undefined,
      })) out.push(e);
      return out;
    };
    const out = await types(async () => [proposal]);
    const final = out.findIndex((e) => e.type === "final");
    expect(final).toBeGreaterThan(-1);
    expect(out[final + 1]).toEqual({ type: "changes", proposals: [proposal] });
    expect((await types(async () => [])).some((e) => e.type === "changes")).toBe(false);
    const failed = await types(() => Promise.reject(new Error("down")));
    expect(failed.some((e) => e.type === "final")).toBe(true);
    expect(failed.some((e) => e.type === "changes" || e.type === "error")).toBe(false);
  });

  it("points to the card, in place of a question back, when a card offers the change; the question stands when none does", async () => {
    const proposal = { kind: "draft_message" as const, channelId: "66666666-6666-4666-8666-666666666666", title: "Bellhaven", text: "The lease is signed." };
    const asked = async (changes: () => Promise<(typeof proposal)[]>) => {
      const id = await chat(sam, SEED.matters.ridgewayAcquisition);
      const ctx = (await turnContext(db, sam, id))!;
      const out: ChatEvent[] = [];
      // A document that is gone is answered with a question back, with no model call.
      for await (const e of runTurn({
        db,
        member: sam,
        conversationId: id,
        turn: { text: "Tell the Bellhaven team the lease is signed", mode: "quick", slash: null, document: null, keepDocument: false, retry: false },
        ctx,
        documentGone: true,
        model: new FixtureChatModel(),
        changes,
        check: fixtureCheckDeps(),
        onDone: () => undefined,
      })) out.push(e);
      const stored = (await getConversation(db, sam, id))!.messages.at(-1)!.content;
      return Object.assign(out, { stored });
    };
    const withCard = await asked(async () => [proposal]);
    // The stored reply is marked, so a reopened chat can say a card was here.
    expect(withCard.stored).toMatchObject({ kind: "clarify", changeOffered: true });
    expect((await asked(async () => [])).stored).not.toHaveProperty("changeOffered");
    const clarify = withCard.find((e) => e.type === "clarify");
    expect(clarify).toMatchObject({ question: "The change is on the card below. Nothing changes until you confirm it." });
    expect(withCard.some((e) => e.type === "changes")).toBe(true);
    const without = (await asked(async () => [])).find((e) => e.type === "clarify");
    expect(without && "question" in without ? without.question : "").not.toContain("card below");
  });
});

describe("what the answer is told about a change card", () => {
  it("is told a card is there when one was found, that none is when none was, and nothing when no change is asked", async () => {
    const proposal = { kind: "draft_message" as const, channelId: "66666666-6666-4666-8666-666666666666", title: "Bellhaven", text: "The lease is signed." };
    /** Everything the turn's model calls were sent, as text. */
    const sent = async (changes: (() => Promise<(typeof proposal)[]>) | undefined, note: boolean) => {
      const id = await chat(sam, SEED.matters.ridgewayAcquisition);
      const ctx = (await turnContext(db, sam, id))!;
      const requests: string[] = [];
      const inner = new FixtureChatModel();
      const model: StructuredModel = { generate: (req) => (requests.push(JSON.stringify(req)), inner.generate(req)) };
      for await (const _ of runTurn({
        db,
        member: sam,
        conversationId: id,
        // A question the fixtures answer in full; what the turn is told does not depend on its words here.
        turn: { text: "Is a grantor who keeps control of a short-term trust taxed on its income?", mode: "quick", slash: null, document: null, keepDocument: false, retry: false },
        ctx,
        model,
        ...(changes ? { changes } : {}),
        ...(note ? { changeNote: (offered: boolean | null) => ({ name: "Changes in Spector", is: `offered=${String(offered)}` }) } : {}),
        check: fixtureCheckDeps(),
        onDone: () => undefined,
      })) void _;
      return requests.join("\n");
    };
    expect(await sent(async () => [proposal], true)).toContain("offered=true");
    expect(await sent(async () => [], true)).toContain("offered=false");
    // No card search: the careful wording, which promises nothing.
    expect(await sent(undefined, true)).toContain("offered=null");
    expect(await sent(async () => [proposal], false)).not.toContain("offered=");
  });
});

describe("a chat turn that takes too long", () => {
  it("says so, stores that as the reply, and stops waiting on the model", async () => {
    const id = await chat(sam, SEED.matters.contractDispute);
    const ctx = (await turnContext(db, sam, id))!;
    const out: ChatEvent[] = [];
    let done = 0;
    const never = { generate: () => new Promise<never>(() => undefined), flush: async () => undefined } as unknown as StructuredModel;
    const t = Date.now();
    for await (const e of runTurn({
      db,
      member: sam,
      conversationId: id,
      turn: { text: "What does New York require for a Yellowstone injunction?", mode: "thorough", slash: null, document: null, keepDocument: false, retry: false },
      ctx,
      model: never,
      check: fixtureCheckDeps(),
      onDone: () => void done++,
      answerWithinMs: 150,
    })) out.push(e);
    expect(Date.now() - t).toBeLessThan(5_000);
    expect(out.at(-1)).toEqual({ type: "error", message: TOOK_TOO_LONG_COPY });
    expect(done).toBe(1);
    const stored = await db.asServer((q) => q.query<{ role: string; content: { kind?: string; message?: string; text?: string } }>("select role, content from public.messages where conversation_id = $1 order by created_at, id", [id]));
    expect(stored.rows.map((r) => r.role)).toEqual(["user", "assistant"]);
    expect(stored.rows[1]!.content).toMatchObject({ kind: "error", message: TOOK_TOO_LONG_COPY });
  });
});

describe("a chat turn where something fails after the answer", () => {
  it("keeps the answer, says its citations weren't all checked, and logs the cause", async () => {
    const id = await chat(sam, SEED.matters.contractDispute);
    const ctx = (await turnContext(db, sam, id))!;
    const out: ChatEvent[] = [];
    let answered = false;
    // Whatever the checks reach for after the answer throws.
    const broken = () => {
      if (answered) throw new Error("the checks broke");
    };
    const check = Object.fromEntries(
      Object.entries(fixtureCheckDeps()).map(([key, value]) => {
        if (key === "model") return [key, value];
        if (typeof value === "function") return [key, (...args: unknown[]) => (broken(), (value as (...a: unknown[]) => unknown)(...args))];
        if (value && typeof value === "object") return [key, new Proxy(value, { get: (t, k, r) => (broken(), Reflect.get(t, k, r)) })];
        return [key, value];
      }),
    ) as ReturnType<typeof fixtureCheckDeps>;
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    for await (const e of runTurn({
      db,
      member: sam,
      conversationId: id,
      turn: { text: "Is a grantor who keeps control of a short-term trust taxed on its income?", mode: "quick", slash: null, document: null, keepDocument: false, retry: false },
      ctx,
      model: new FixtureChatModel(),
      check,
      onDone: () => undefined,
    })) {
      out.push(e);
      if (e.type === "answer") answered = true;
    }
    const types = out.map((e) => e.type);
    expect(types).toContain("answer");
    expect(types).not.toContain("error");
    expect(types.slice(-2)).toEqual(["text_unchecked", "final"]);
    expect(logged.mock.calls.some((c) => String(c[0]).includes("A chat turn failed"))).toBe(true);
    logged.mockRestore();
    const stored = await db.asServer((q) => q.query<{ content: { kind?: string; final?: boolean } }>("select content from public.messages where conversation_id = $1 and role = 'assistant'", [id]));
    expect(stored.rows).toHaveLength(1);
    expect(stored.rows[0]!.content).toMatchObject({ kind: "answer", final: true });
  });
});

describe("a chat turn's question, stored while the answer starts", () => {
  it("keeps the thread's order: the question, then its answer", async () => {
    const id = await chat(sam, SEED.matters.contractDispute);
    const ctx = (await turnContext(db, sam, id))!;
    const out: ChatEvent[] = [];
    for await (const e of runTurn({
      db,
      member: sam,
      conversationId: id,
      turn: { text: "Is a grantor who keeps control of a short-term trust taxed on its income?", mode: "quick", slash: null, document: null, keepDocument: false, retry: false },
      ctx,
      model: new FixtureChatModel(),
      check: fixtureCheckDeps(),
      onDone: () => undefined,
    })) out.push(e);
    expect(out.some((e) => e.type === "final")).toBe(true);
    expect((await getConversation(db, sam, id))!.messages.map((m) => m.role)).toEqual(["user", "assistant"]);
  });
});
