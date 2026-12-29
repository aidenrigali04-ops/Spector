import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  FIXED_ROLES,
  FixtureChatModel,
  type StructuredModel,
  type StructuredRequest,
  userText,
} from "@spector/brain";
import type { ChatEvent } from "@spector/core";
import {
  addFact,
  addMessage,
  createConversation,
  getConversation,
  listMemories,
  memberOf,
  openLocalDb,
  SEED,
  seedLocalFirm,
  SUMMARIZE_AFTER_CHARS,
  type LocalDb,
  type MemberRow,
} from "@spector/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
// Recorded sources and a stand-in verify service: never a paid call, never the network.
import { fixtureCheckDeps } from "../../../../packages/brain/test/conversation-sources";

/**
 * C6, server half: answer preferences, `/remember` and summarized history, with the real migrations, seed
 * and row-level security, on the recorded replies only.
 */

const afterTasks: (() => unknown)[] = [];
const keepTask = (task: () => unknown) => void afterTasks.push(task);
let afterImpl: (task: () => unknown) => void = keepTask;
vi.mock("next/server", () => ({
  connection: async () => undefined,
  after: (task: () => unknown) => afterImpl(task),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`);
  },
}));
let member: MemberRow | null = null;
vi.mock("@/lib/member", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/member")>();
  return {
    ...actual,
    currentMember: async () => member,
    requireMember: async () => {
      if (!member) throw new Error("redirect:/sign-in");
      return member;
    },
  };
});
let db: LocalDb;
vi.mock("@/lib/local-db", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/local-db")>();
  return {
    ...actual,
    localDbFromEnv: async (env: Record<string, string | undefined>) =>
      actual.localDbOn(env) ? db : null,
  };
});
vi.mock("@/lib/checks-deps", () => ({
  citeCheckDeps: async () => fixtureCheckDeps(),
  verifyClientFromEnv: () => ({ documentText: async () => ({ text: "" }) }),
}));

const { POST: SEND } = await import("@/app/api/chats/[id]/messages/route");
const { runTurn, scheduleSummary, turnContext } = await import("./chat-server");
const { readChatStream } = await import("./chat-stream-client");
const { deleteMemoryAction, getPreferencesAction, listMemoriesAction, savePreferencesAction } =
  await import("@/app/(paper)/(app)/settings/answers/actions");
const copy = await import("./answer-settings-copy");

const TRUST = "Is a grantor who keeps control of a short-term trust taxed on its income?";
const dispute = SEED.matters.contractDispute;
const ridgeway = SEED.matters.ridgewayAcquisition;

let dana: MemberRow;
let sam: MemberRow;
let priya: MemberRow;

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), "spector-memory-"));
  db = await openLocalDb(
    join(dir, "db"),
    resolve(process.cwd(), "..", "..", "supabase", "migrations"),
  );
  await seedLocalFirm(db);
  dana = (await memberOf(db, SEED.people.dana, SEED.firmId))!;
  sam = (await memberOf(db, SEED.people.sam, SEED.firmId))!;
  priya = (await memberOf(db, SEED.people.priya, SEED.firmId))!;
  // A matter with a fact: a case-law question in a chat with nothing to read gets the general answer (2026-12-09),
  // and these tests read the composed answer's recorded replies.
  expect(await addFact(db, dana, SEED.matters.contractDispute, { kind: "party", label: "Client", value: "Bellhaven Ltd." })).toBe("ok");
}, 120_000);

afterAll(async () => {
  await db?.close();
});

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("SPECTOR_FIXTURE_MODE", "true");
  vi.stubEnv("SPECTOR_CHAT_LIVE", "");
  vi.stubEnv("VERCEL", "");
  member = dana;
  afterTasks.length = 0;
  afterImpl = keepTask;
});

afterEach(() => {
  vi.unstubAllEnvs();
});

/** The fixture model, keeping every request. `failSummary`: the summarizer's call throws. */
function recorder(opts: { failSummary?: boolean } = {}) {
  const inner = new FixtureChatModel();
  const requests: StructuredRequest<unknown>[] = [];
  const model: StructuredModel = {
    async generate(req) {
      requests.push(req as StructuredRequest<unknown>);
      if (opts.failSummary && userText(req.user).endsWith("Summarize the conversation."))
        throw new Error("upstream 529 from the provider");
      return inner.generate(req);
    },
  };
  const summaries = () =>
    requests.filter(
      (r) => r.binding === FIXED_ROLES.extractor && userText(r.user).endsWith("Summarize the conversation."),
    );
  return { model, requests, summaries };
}

async function chat(m: MemberRow, matterId: string | null): Promise<string> {
  const r = await createConversation(db, m, { matterId });
  if (!("id" in r)) throw new Error("not allowed");
  return r.id;
}

/** One turn through runTurn, with background work collected so a test can wait for it. */
async function turn(
  m: MemberRow,
  id: string,
  text: string,
  model: StructuredModel,
  slash: "remember" | null = null,
) {
  const ctx = (await turnContext(db, m, id))!;
  const tasks: Promise<unknown>[] = [];
  const out: ChatEvent[] = [];
  for await (const e of runTurn({
    db,
    member: m,
    conversationId: id,
    turn: { text, mode: "quick", slash, document: null, keepDocument: false, retry: false },
    ctx,
    model,
    check: fixtureCheckDeps(),
    onDone: scheduleSummary((task) => void tasks.push(task()), db, m, id, model),
  })) {
    out.push(e);
  }
  await Promise.all(tasks);
  return out;
}

const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};

describe("/remember in a chat", () => {
  it("in a matter chat saves to that matter only, replies with the fixed copy and never calls the model", async () => {
    const { model, requests } = recorder();
    const id = await chat(dana, dispute);
    const events = await turn(dana, id, "/remember The client prefers settlement.", model);
    expect(events.map((e) => e.type)).toEqual(["clarify", "final"]);
    expect(events[0]).toEqual({ type: "clarify", question: copy.REMEMBERED_COPY });
    expect(requests).toHaveLength(0);
    expect(await listMemories(db, dana)).toMatchObject([
      { text: "The client prefers settlement.", matterId: dispute },
    ]);
    // The command and its reply are stored, but are not turns the model sees.
    const stored = await getConversation(db, dana, id);
    expect(stored!.messages.map((x) => x.content)).toMatchObject([
      { slash: "remember" },
      { kind: "clarify", question: copy.REMEMBERED_COPY },
    ]);
    expect((await turnContext(db, dana, id))!.history.turns).toEqual([]);
  });

  it("outside a matter applies to all chats; the slash field works too; an empty one is not stored", async () => {
    const { model } = recorder();
    const id = await chat(sam, null);
    expect((await turn(sam, id, "I bill in tenths of an hour.", model, "remember"))[0]).toEqual({
      type: "clarify",
      question: copy.REMEMBERED_COPY,
    });
    expect((await turn(sam, id, "/remember   ", model))[0]).toEqual({
      type: "clarify",
      question: copy.REMEMBER_EMPTY_COPY,
    });
    expect((await turn(sam, id, `/remember ${"x".repeat(501)}`, model))[0]).toEqual({
      type: "clarify",
      question: copy.REMEMBER_TOO_LONG_COPY,
    });
    expect(await listMemories(db, sam)).toMatchObject([
      { text: "I bill in tenths of an hour.", matterId: null },
    ]);
  });

  it("a failed save still stores and streams a reply, so the command is never left unanswered", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { model, requests } = recorder();
    const id = await chat(dana, null);
    const ctx = (await turnContext(db, dana, id))!;
    const out: ChatEvent[] = [];
    for await (const e of runTurn({
      db,
      member: dana,
      conversationId: id,
      turn: {
        text: "/remember Never saved.",
        mode: "quick",
        slash: null,
        document: null,
        keepDocument: false,
        retry: false,
      },
      // A matter that doesn't exist: the database refuses the item.
      ctx: { ...ctx, matterId: "0badc0de-0000-4000-8000-000000000000" },
      model,
      check: fixtureCheckDeps(),
    })) {
      out.push(e);
    }
    expect(out).toMatchObject([
      { type: "clarify", question: copy.REMEMBER_FAILED_COPY },
      { type: "final" },
    ]);
    expect(requests).toHaveLength(0);
    const stored = await getConversation(db, dana, id);
    expect(stored!.messages.map((x) => x.content)).toMatchObject([
      { slash: "remember" },
      { kind: "clarify", question: copy.REMEMBER_FAILED_COPY, slash: "remember" },
    ]);
    expect((await listMemories(db, dana)).map((x) => x.text)).not.toContain("Never saved.");
    // The failure is logged, without the item's text.
    expect(log).toHaveBeenCalledWith("Remembering an item failed", "not_allowed");
    expect(JSON.stringify(log.mock.calls)).not.toContain("Never saved");
    log.mockRestore();
  });

  it("a matter memory never reaches another matter's chat", async () => {
    const other = (await turnContext(db, dana, await chat(dana, ridgeway)))!;
    expect(other.memories).not.toContain("The client prefers settlement.");
    const same = (await turnContext(db, dana, await chat(dana, dispute)))!;
    expect(same.memories).toContain("The client prefers settlement.");
  });

  it("through the route: the reply streams and nothing is sent to the model", async () => {
    const id = await chat(priya, null);
    member = priya;
    const res = await SEND(
      new Request(`http://localhost/api/chats/${id}/messages`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: "/remember Draft in British English.", mode: "quick" }),
      }),
      { params: Promise.resolve({ id }) } as never,
    );
    const events: ChatEvent[] = [];
    await readChatStream(res, (e) => events.push(e));
    expect(events).toMatchObject([
      { type: "clarify", question: copy.REMEMBERED_COPY },
      { type: "final" },
    ]);
    expect((await listMemories(db, priya)).map((x) => x.text)).toEqual([
      "Draft in British English.",
    ]);
  });
});

describe("Settings actions", () => {
  it("save and read the member's preferences, and \"Short\" reaches the composer's preferences layer", async () => {
    member = dana;
    expect(await getPreferencesAction()).toEqual({
      answerLength: "standard",
      defaultJurisdiction: null,
      citationStyle: "bluebook",
    });
    expect(
      await savePreferencesAction(
        undefined,
        form({ answerLength: "short", defaultJurisdiction: "New York", citationStyle: "plain" }),
      ),
    ).toBeUndefined();
    expect(await getPreferencesAction()).toEqual({
      answerLength: "short",
      defaultJurisdiction: "New York",
      citationStyle: "plain",
    });
    member = sam;
    expect((await getPreferencesAction()).answerLength).toBe("standard");

    const { model, requests } = recorder();
    const id = await chat(dana, SEED.matters.contractDispute);
    await turn(dana, id, TRUST, model);
    const composer = requests.find(
      (r) => r.binding !== FIXED_ROLES.router && r.binding !== FIXED_ROLES.extractor,
    )!;
    const prefs = composer.system.find((l) => l.name === "preferences")!.text;
    expect(prefs).toMatch(/Answer length: Short/);
    expect(prefs).toMatch(/Citation style: Plain/);
    const router = requests.find((r) => r.binding === FIXED_ROLES.router)!;
    expect(userText(router.user)).toContain("<jurisdiction>New York</jurisdiction>");
  });

  it("refuse a bad choice or an overlong jurisdiction", async () => {
    member = dana;
    expect(
      await savePreferencesAction(
        undefined,
        form({ answerLength: "long", citationStyle: "plain" }),
      ),
    ).toMatchObject({ error: expect.any(String) });
    expect(
      await savePreferencesAction(
        undefined,
        form({
          answerLength: "short",
          defaultJurisdiction: "x".repeat(121),
          citationStyle: "plain",
        }),
      ),
    ).toEqual({
      error: copy.JURISDICTION_TOO_LONG,
      field: "defaultJurisdiction",
    });
  });

  it("list the member's items with where each applies, and delete only their own", async () => {
    member = dana;
    const items = await listMemoriesAction();
    expect(items).toMatchObject([
      { text: "The client prefers settlement.", scope: "This matter: Bellhaven contract dispute" },
    ]);
    member = sam;
    const samItems = await listMemoriesAction();
    expect(samItems).toMatchObject([
      { text: "I bill in tenths of an hour.", scope: copy.ALL_CHATS_COPY },
    ]);
    expect(await deleteMemoryAction(undefined, form({ memoryId: items[0]!.id }))).toEqual({
      error: copy.MEMORY_NOT_FOUND_COPY,
    });
    expect(
      await deleteMemoryAction(undefined, form({ memoryId: samItems[0]!.id })),
    ).toBeUndefined();
    expect(await listMemoriesAction()).toEqual([]);
    member = dana;
    expect(await listMemoriesAction()).toHaveLength(1);
  });

  it("send a signed-out visitor to sign in", async () => {
    member = null;
    await expect(getPreferencesAction()).rejects.toThrow("redirect:/sign-in");
  });
});

describe("summarized history", () => {
  async function longChat(m: MemberRow): Promise<string> {
    const id = await chat(m, SEED.matters.contractDispute);
    // 30,000 characters of stored turns.
    for (let i = 0; i < 10; i++) {
      await addMessage(db, m, id, "user", {
        text: `Question ${i}: ${"q".repeat(1_490)}`,
        slash: null,
        mode: "quick",
        document: null,
      });
      await addMessage(db, m, id, "assistant", {
        kind: "clarify",
        question: `Reply ${i}: ${"a".repeat(1_490)}`,
      });
    }
    return id;
  }

  it("a 30,000-character chat is summarized once, after the answer, and the summary is visible", async () => {
    expect(SUMMARIZE_AFTER_CHARS).toBe(24_000);
    member = sam;
    const id = await longChat(sam);
    const { model, summaries } = recorder();
    const events = await turn(sam, id, TRUST, model);
    expect(events.at(-1)?.type === "final" || events.some((e) => e.type === "final")).toBe(true);
    expect(events.some((e) => e.type === "error")).toBe(false);
    expect(summaries()).toHaveLength(1);
    const stored = await getConversation(db, sam, id);
    expect(stored!.summary).toMatch(/^Earlier, the member asked: Question 0/);
    expect(stored!.summaryThrough).not.toBeNull();
    // The summary reaches the next turn's history; the next turns don't summarize again.
    expect((await turnContext(db, sam, id))!.history.summary).toBe(stored!.summary);
    await turn(sam, id, TRUST, model);
    expect(summaries()).toHaveLength(1);
  }, 60_000);

  it("through the route, after() is registered inside the request and its task waits for the turn to finish", async () => {
    member = sam;
    const id = await longChat(sam);
    const res = await SEND(
      new Request(`http://localhost/api/chats/${id}/messages`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: TRUST, mode: "quick" }),
      }),
      { params: Promise.resolve({ id }) } as never,
    );
    // Registered by the handler itself, before the response came back and before any of the stream was read.
    expect(afterTasks).not.toEqual([]);
    let ran = false;
    const task = Promise.all(afterTasks.map((t) => t())).then(() => (ran = true));
    await new Promise((r) => setTimeout(r, 50));
    expect(ran).toBe(false);
    expect((await getConversation(db, sam, id))!.summary).toBeNull();
    await readChatStream(res, () => undefined);
    await task;
    expect((await getConversation(db, sam, id))!.summary).toMatch(/^Earlier, the member asked/);
  }, 60_000);

  it("through the route, a reader who leaves before reading still lets the after() task end", async () => {
    member = sam;
    const id = await chat(sam, null);
    const stop = new AbortController();
    const res = await SEND(
      new Request(`http://localhost/api/chats/${id}/messages`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: TRUST, mode: "quick" }),
        signal: stop.signal,
      }),
      { params: Promise.resolve({ id }) } as never,
    );
    expect(afterTasks).not.toEqual([]);
    stop.abort();
    await res.body?.cancel().catch(() => undefined);
    await expect(Promise.all(afterTasks.map((t) => t()))).resolves.toEqual(afterTasks.map(() => undefined));
  }, 60_000);

  it("a failure to schedule after() is logged, and the answer still streams", async () => {
    member = sam;
    const id = await chat(sam, SEED.matters.contractDispute);
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    afterImpl = () => {
      throw new Error("after() was called outside a request scope");
    };
    try {
      const res = await SEND(
        new Request(`http://localhost/api/chats/${id}/messages`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ text: TRUST, mode: "quick" }),
        }),
        { params: Promise.resolve({ id }) } as never,
      );
      const events: ChatEvent[] = [];
      await readChatStream(res, (e) => events.push(e));
      expect(events.some((e) => e.type === "answer")).toBe(true);
      expect(spy).toHaveBeenCalledWith("Scheduling a chat summary failed", expect.anything());
    } finally {
      spy.mockRestore();
    }
  }, 60_000);

  it("a summarizer failure never breaks the answer and shows nothing of the provider", async () => {
    member = sam;
    const id = await longChat(sam);
    const { model, summaries } = recorder({ failSummary: true });
    const events = await turn(sam, id, TRUST, model);
    expect(summaries()).toHaveLength(1);
    expect(events.some((e) => e.type === "answer")).toBe(true);
    expect(events.some((e) => e.type === "error")).toBe(false);
    // 529 as a status code, not three digits inside an event's random id.
    expect(JSON.stringify(events)).not.toMatch(/\b529\b|provider/);
    expect((await getConversation(db, sam, id))!.summary).toBeNull();
  }, 60_000);
});

describe("the jurisdiction limit (C6 screens)", () => {
  it("the browser-safe copy module's JURISDICTION_MAX equals the database's", async () => {
    const db = await import("@spector/db");
    const copy = await import("./answer-settings-copy");
    expect(copy.JURISDICTION_MAX).toBe(db.JURISDICTION_MAX);
  });
});
