import { createHash } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chatFileStoreFromEnv, PROVIDER_MODELS, type MemoryFileStore } from "@spector/brain";
import { citationStatusWord, DOCUMENT_GONE_COPY, DOCUMENT_QUOTES_UNCHECKED_COPY, OUT_OF_SCOPE_COPY, type ChatEvent } from "@spector/core";
import {
  addFact,
  addToTeam,
  chatDocument,
  createConversation,
  getConversation,
  listAnswerFeedback,
  listWork,
  memberOf,
  openLocalDb,
  removeFromTeam,
  SEED,
  seedLocalFirm,
  type LocalDb,
  type MemberRow,
} from "@spector/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
// Recorded sources and a stand-in verify service: never a paid call, never the network, never port 8787.
import { fixtureCheckDeps } from "../../../../packages/brain/test/conversation-sources";

vi.mock("next/server", () => ({ connection: async () => undefined, after: (task: () => unknown) => void task() }));

// `createConversation` and `saveChatDocument` can be made to throw, as they do when the database fails.
let createFails = false;
let saveFails = false;
vi.mock("@spector/db", async (importActual) => {
  const actual = await importActual<typeof import("@spector/db")>();
  return {
    ...actual,
    createConversation: async (...args: Parameters<typeof actual.createConversation>) => {
      if (createFails) throw new Error("insert failed: Ridgeway matter");
      return actual.createConversation(...args);
    },
    saveChatDocument: async (...args: Parameters<typeof actual.saveChatDocument>) => {
      if (saveFails) throw new Error("insert failed: conversation_documents");
      return actual.saveChatDocument(...args);
    },
  };
});

// The signed-in member, and the local firm database on a fresh folder (the real migrations and seed).
let member: MemberRow | null = null;
vi.mock("@/lib/member", async (importActual) => ({ ...(await importActual<typeof import("@/lib/member")>()), currentMember: async () => member }));
let db: LocalDb;
vi.mock("@/lib/local-db", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/local-db")>();
  return { ...actual, localDbFromEnv: async (env: Record<string, string | undefined>) => (actual.localDbOn(env) ? db : null) };
});
const documentText = vi.fn(async () => ({ text: "The extracted text of the file." }));
// A chat id is not a workflow run: reading its status fails, as it does for real. The route's own deps are
// built for real, and only their `stopped` (if any) is kept on top of the recorded sources.
vi.mock("workflow/api", () => ({
  getRun: () => ({ status: Promise.reject(new Error("WorkflowRunNotFoundError")) }),
}));
vi.mock("@/lib/checks-deps", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/checks-deps")>();
  return {
    citeCheckDeps: async (...args: Parameters<typeof actual.citeCheckDeps>) => {
      const { stopped } = await actual.citeCheckDeps(...args);
      return { ...fixtureCheckDeps(), ...(stopped ? { stopped } : {}) };
    },
    verifyClientFromEnv: () => ({ documentText }),
  };
});

const { POST: CREATE, GET: LIST } = await import("@/app/api/chats/route");
const { POST: SEND, maxDuration: SEND_MAX_DURATION } = await import("@/app/api/chats/[id]/messages/route");
const { POST: FEEDBACK } = await import("@/app/api/chats/[id]/feedback/route");
const { STREAM_ERROR_COPY, readChatStream } = await import("./chat-stream-client");
const { turnsFromMessages } = await import("./chat-turns");
const { DELETE: CLEAR_DOCUMENT } = await import("@/app/api/chats/[id]/document/route");
const { PATCH: CHANGE } = await import("@/app/api/chats/[id]/route");
const { PUT: SHARE } = await import("@/app/api/chats/[id]/shares/route");
const { deleteChat, turnDocuments } = await import("./chat-server");

const BRIEF = (await import("node:fs")).readFileSync(
  resolve(process.cwd(), "..", "..", "packages", "evals", "fixtures", "conversation", "sample-brief.txt"),
  "utf8",
);
const LIMITATIONS = "What does the brief say about the limitations period?";
const TRUST = "Is a grantor who keeps control of a short-term trust taxed on its income?";

let dana: MemberRow;
let sam: MemberRow;
let priya: MemberRow;

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), "spector-chat-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  dana = (await memberOf(db, SEED.people.dana, SEED.firmId))!;
  sam = (await memberOf(db, SEED.people.sam, SEED.firmId))!;
  priya = (await memberOf(db, SEED.people.priya, SEED.firmId))!;
  // A matter with one fact: a case-law question in a chat with nothing to read gets the general answer
  // (2026-12-09); the tests of the composed, sourced answer ask theirs in this matter (`matterChat`).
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
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const create = (body: unknown = {}) =>
  CREATE(new Request("http://localhost/api/chats", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));

const send = (id: string, body: unknown, signal?: AbortSignal) =>
  SEND(
    new Request(`http://localhost/api/chats/${id}/messages`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      ...(signal ? { signal } : {}),
    }),
    { params: Promise.resolve({ id }) } as never,
  );

async function newChat(): Promise<string> {
  const res = await create();
  expect(res.status).toBe(200);
  return ((await res.json()) as { id: string }).id;
}

/** A chat on a matter with a fact: a case-law question in it keeps the composed, sourced answer. */
async function matterChat(): Promise<string> {
  const res = await create({ matterId: SEED.matters.contractDispute });
  expect(res.status).toBe(200);
  return ((await res.json()) as { id: string }).id;
}

async function events(res: Response): Promise<{ events: ChatEvent[]; raw: string }> {
  const raw = await res.clone().text();
  const out: ChatEvent[] = [];
  await readChatStream(res, (e) => out.push(e));
  return { events: out, raw };
}

const of = <K extends ChatEvent["type"]>(events: ChatEvent[], type: K) =>
  events.filter((e): e is Extract<ChatEvent, { type: K }> => e.type === type);

describe("a turn's time limit", () => {
  it("is set on the route, long enough for a Thorough turn that waits out the treatment cap (600 s by default)", () => {
    expect(SEND_MAX_DURATION).toBe(300);
  });
});

describe("POST /api/chats/<id>/messages (recorded replies, Dana signed in)", () => {
  it("streams routed, answer, a source per case and quote, then final, and stores the settled answer", async () => {
    const id = await newChat();
    const res = await send(id, { text: LIMITATIONS, mode: "quick", document: { name: "sample-brief.txt", text: BRIEF } });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/^application\/x-ndjson/);
    const { events: got } = await events(res);
    const types = got.map((e) => e.type);
    expect(types[0]).toBe("routed");
    expect(types[1]).toBe("answer");
    expect(types.filter((t) => t !== "suggestions").at(-1)).toBe("final");
    // One source per case or document quote, in answer order, before any mention.
    expect(of(got, "source").map((s) => `${s.item}:${s.index}`)).toEqual(["why:0", "why:1", "why:2"]);
    const lastSource = types.lastIndexOf("source");
    expect(types.slice(lastSource + 1).every((t) => t === "mention" || t === "text_unchecked" || t === "final" || t === "suggestions")).toBe(true);

    const [q1, q2, fabricated] = of(got, "source");
    expect(q1!.quote).toBe("exact");
    expect(q2!.quote).toBe("exact");
    // The invented case: Not found with its word, never Verified.
    expect(citationStatusWord(fabricated!.citation!)).toBe("Not found");

    const answerId = of(got, "answer")[0]!.messageId;
    expect(of(got, "final")[0]!.messageId).toBe(answerId);
    const stored = await getConversation(db, dana, id);
    const reply = stored!.messages.find((m) => m.id === answerId)!;
    expect(reply.content).toMatchObject({ kind: "answer", final: true });
    expect((reply.content as { sources: unknown[] }).sources).toHaveLength(of(got, "source").length + of(got, "mention").length + of(got, "text_unchecked").length);
    // The question is stored with the document's name and hash, never its text.
    const question = stored!.messages.find((m) => m.role === "user")!;
    expect(question.content).toMatchObject({ text: LIMITATIONS, document: { name: "sample-brief.txt" } });
    expect(JSON.stringify(question.content)).not.toContain("time-barred");
  }, 60_000);

  it("shows a fabricated case as Not found, never Verified", async () => {
    const id = await matterChat();
    const { events: got } = await events(await send(id, { text: TRUST, mode: "quick" }));
    const words = of(got, "source").map((s) => citationStatusWord(s.citation!));
    expect(words).toEqual(["Verified", "Not found"]);
  }, 60_000);

  it("checks every citation, however many status reads a chat makes, and every later turn the same", async () => {
    // A chat is not a workflow run, so nothing may read a run status for it: more than three citations in one
    // chat (each read before every citation and model call) once made the rest come back Unchecked for good.
    const id = await matterChat();
    const words = async (text: string) =>
      [...of((await events(await send(id, { text, mode: "quick" }))).events, "source")].map((s) => citationStatusWord(s.citation!));
    expect(await words(TRUST)).toEqual(["Verified", "Not found"]);
    expect(await words("What cases say retained control makes the grantor the owner of a trust?")).not.toContain("Unchecked");
    expect(await words(TRUST)).toEqual(["Verified", "Not found"]);
  }, 60_000);

  it("no response body names a provider model", async () => {
    const id = await newChat();
    const bodies = [
      (await events(await send(id, { text: TRUST, mode: "thorough" }))).raw,
      (await events(await send(id, { text: "Write me a poem about autumn", mode: "quick" }))).raw,
      await (await create()).text(),
      await (await LIST(new Request("http://localhost/api/chats"))).text(),
    ];
    for (const body of bodies) {
      for (const model of Object.values(PROVIDER_MODELS)) expect(body).not.toContain(model);
      expect(body).not.toMatch(/anthropic|claude|gemini/i);
    }
  }, 60_000);

  it("answers a question with no recording (out of scope on fixtures) with the engine's refusal copy", async () => {
    const id = await newChat();
    const { events: got } = await events(await send(id, { text: "Write me a poem about autumn", mode: "quick" }));
    expect(got.map((e) => e.type)).toEqual(["routed", "answer", "final", "suggestions"]);
    expect(of(got, "answer")[0]!.answer).toMatchObject({ bottomLine: OUT_OF_SCOPE_COPY });
  });

  it("stores a question's Research setting with it, so trying again after a reload asks the same way", async () => {
    const id = await newChat();
    const focus = { kind: "research", jurisdiction: null } as const;
    await events(await send(id, { text: "What is the capital of Australia?", mode: "quick", focus }));
    const stored = await getConversation(db, dana, id);
    expect(stored!.messages[0]!.content).toMatchObject({ text: "What is the capital of Australia?", focus });
    expect(turnsFromMessages(stored!.messages)[0]!.focus).toEqual(focus);
  });

  it("streams a general answer as text, stores it labelled, and reloads it", async () => {
    const id = await newChat();
    const { events: got } = await events(await send(id, { text: "What is the capital of Australia?", mode: "quick" }));
    expect(got[0]).toEqual({ type: "routed", intent: "general" });
    const deltas = of(got, "text_delta");
    expect(deltas.map((d) => d.text).join("")).toBe("Canberra is the capital of Australia.");
    expect(got.map((e) => e.type).filter((t) => t !== "text_delta")).toEqual(["routed", "answer", "final", "suggestions"]);
    // The recorded next prompts, held by the guards (filler and "good law" dropped), stored with the answer.
    const suggestions = ["Why was Canberra chosen over Sydney?", "Which is the largest city in Australia?"];
    expect(of(got, "suggestions")[0]!.suggestions).toEqual(suggestions);
    const stored = await getConversation(db, dana, id);
    expect(stored!.messages[1]!.content).toMatchObject({
      kind: "answer",
      final: true,
      answer: { kind: "general", text: "Canberra is the capital of Australia.", general: true },
      suggestions,
    });
    const turns = turnsFromMessages(stored!.messages);
    expect(turns[0]!.reply).toMatchObject({ kind: "answer", final: true, answer: { kind: "general", general: true } });
    expect(turns[0]!.suggestions).toEqual(suggestions);
    const work = await listWork(db, dana, { limit: 20 });
    expect(work.some((w) => w.purpose === "chat_general" && w.conversationId === id && w.outcome === "ok")).toBe(true);
    expect(work.some((w) => w.purpose === "suggest_next" && w.conversationId === id)).toBe(true);
  }, 60_000);

  it("records feedback on an answer for its member only, and refuses anything else alike", async () => {
    const id = await newChat();
    await events(await send(id, { text: "What is the capital of Australia?", mode: "quick" }));
    const stored = await getConversation(db, dana, id);
    const [question, answer] = stored!.messages.map((m) => m.id);
    const give = (chat: string, body: unknown) =>
      FEEDBACK(new Request(`http://localhost/api/chats/${chat}/feedback`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), {
        params: Promise.resolve({ id: chat }),
      } as never);
    const ok = await give(id, { messageId: answer, rating: "down", reason: "Too short.", sentenceIndex: 0 });
    expect(ok.status).toBe(201);
    expect(await listAnswerFeedback(db, dana, answer!)).toMatchObject([{ rating: "down", reason: "Too short.", sentenceIndex: 0 }]);
    expect((await give(id, { messageId: answer, rating: "sideways" })).status).toBe(400);
    expect((await give(id, { messageId: question, rating: "up" })).status).toBe(404);
    expect((await give(crypto.randomUUID(), { messageId: answer, rating: "up" })).status).toBe(404);
    member = priya;
    const walled = await give(id, { messageId: answer, rating: "up" });
    expect([walled.status, await walled.json()]).toEqual([404, { error: "This answer wasn't found." }]);
    member = null;
    expect((await give(id, { messageId: answer, rating: "up" })).status).toBe(401);
  }, 60_000);

  it("stores a clarifying question as the reply", async () => {
    const id = await matterChat();
    const { events: got } = await events(await send(id, { text: "How long do I have to sue for fraud?", mode: "quick" }));
    expect(got.map((e) => e.type)).toEqual(["routed", "clarify", "final"]);
    const stored = await getConversation(db, dana, id);
    expect(stored!.messages.map((m) => m.role)).toEqual(["user", "assistant"]);
    expect(stored!.messages[1]!.content).toEqual({ kind: "clarify", question: "Which court or state is this for?" });
  });

  it("stops when the reader leaves: nothing more is sent and the answer stays unsettled", async () => {
    const id = await matterChat();
    const leave = new AbortController();
    const res = await send(id, { text: TRUST, mode: "quick" }, leave.signal);
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let text = "";
    while (!text.includes('"type":"answer"')) {
      const { value, done } = await reader.read();
      if (done) break;
      text += decoder.decode(value);
    }
    leave.abort();
    await reader.cancel();
    const stored = await getConversation(db, dana, id);
    const answer = stored!.messages.find((m) => m.role === "assistant");
    expect(answer?.content).toMatchObject({ kind: "answer", final: false });
  }, 60_000);
});

describe("starting a chat when the database fails", () => {
  it("answers 503 with fixed copy, never the error", async () => {
    createFails = true;
    try {
      const res = await create();
      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({ error: "The chat couldn't be started. Please try again." });
    } finally {
      createFails = false;
    }
  });
});

describe("who may ask", () => {
  it("signed out: 401 with the copy, for starting a chat and for asking", async () => {
    const id = await newChat();
    member = null;
    const a = await create();
    expect(a.status).toBe(401);
    expect(await a.json()).toEqual({ error: "Sign in to ask a question." });
    const b = await send(id, { text: TRUST, mode: "quick" });
    expect(b.status).toBe(401);
    expect(await b.json()).toEqual({ error: "Sign in to ask a question." });
  });

  it("Priya posting to Sam's Ridgeway chat gets exactly what an unknown id gets, and nothing is stored", async () => {
    const made = await createConversation(db, sam, { matterId: SEED.matters.ridgewayAcquisition });
    if ("error" in made) throw new Error("Sam couldn't start a Ridgeway chat");
    member = priya;
    const walled = await send(made.id, { text: TRUST, mode: "quick" });
    const unknown = await send("5eed0000-0000-4000-8000-0000000fffff", { text: TRUST, mode: "quick" });
    expect(walled.status).toBe(404);
    expect(unknown.status).toBe(404);
    expect(await walled.text()).toBe(await unknown.text());
    member = sam;
    expect((await getConversation(db, sam, made.id))!.messages).toHaveLength(0);
  });

  it("a malformed id is the same 404", async () => {
    const res = await send("not-a-uuid", { text: TRUST, mode: "quick" });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "This chat wasn't found." });
  });

  it("a chat on a matter Priya is walled from can't be started; it reads like a missing matter", async () => {
    member = priya;
    const walled = await create({ matterId: SEED.matters.ridgewayAcquisition });
    const missing = await create({ matterId: "5eed0000-0000-4000-8000-0000000fffff" });
    expect(walled.status).toBe(404);
    expect(await walled.text()).toBe(await missing.text());
  });

  it("with chat off (no recorded replies, or live asked for) both routes answer 404", async () => {
    vi.stubEnv("SPECTOR_FIXTURE_MODE", "");
    vi.stubEnv("SPECTOR_CHAT_LIVE", "true");
    // Never the live hosted path, whatever the shell exports.
    vi.stubEnv("SPECTOR_DATABASE_URL", "");
    vi.stubEnv("SPECTOR_SPEND_CAP_USD", "");
    expect((await create()).status).toBe(404);
    expect((await send("5eed0000-0000-4000-8000-0000000fffff", { text: TRUST, mode: "quick" })).status).toBe(404);
  });

  it("at the member's daily limit a question is refused with 429 before anything is stored or asked; /remember still answers", async () => {
    const id = await newChat();
    vi.stubEnv("SPECTOR_CHAT_DAILY_TURNS", "0");
    const refused = await send(id, { text: TRUST, mode: "quick" });
    expect(refused.status).toBe(429);
    expect(await refused.json()).toEqual({ error: "You've asked today's limit of questions. Try again tomorrow." });
    expect((await getConversation(db, dana, id))!.messages).toHaveLength(0);
    const remembered = await send(id, { text: "/remember Prefer short answers.", mode: "quick" });
    expect(remembered.status).toBe(200);
    expect(of((await events(remembered)).events, "final")).toHaveLength(1);
  });

  it("each question is counted for its member in the firm database", async () => {
    const count = async () =>
      (
        await db.asServer((q) =>
          q.query<{ runs: number }>("select coalesce(sum(runs), 0)::int as runs from public.daily_run_counts where scope = $1", [`chat:${dana.userId}`]),
        )
      ).rows[0]!.runs;
    const before = await count();
    const id = await newChat();
    await events(await send(id, { text: TRUST, mode: "quick" }));
    expect(await count()).toBe(before + 1);
  });

  it("Recent lists only the member's own chats", async () => {
    const mine = await newChat();
    member = priya;
    const body = (await (await LIST(new Request("http://localhost/api/chats?limit=50"))).json()) as { chats: { id: string }[] };
    expect(body.chats.map((c) => c.id)).not.toContain(mine);
  });
});

describe("D1: a chat's client or matter", () => {
  const { bellhaven, ridgeway } = SEED.clients;
  const { contractDispute, leaseRenewal, ridgewayAcquisition } = SEED.matters;
  const idOf = async (res: Response) => ((await res.json()) as { id: string }).id;
  const listed = async () =>
    ((await (await LIST(new Request("http://localhost/api/chats?limit=50"))).json()) as {
      chats: { id: string; matter: unknown; client: unknown }[];
    }).chats;
  const params = (id: string) => ({ params: Promise.resolve({ id }) }) as never;
  const json = (method: string, body: unknown) => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

  it("starts a chat on a client, lists and reopens it with that client", async () => {
    const res = await create({ scope: { kind: "client", clientId: bellhaven } });
    expect(res.status).toBe(200);
    const id = await idOf(res);
    expect((await getConversation(db, dana, id))!).toMatchObject({ clientId: bellhaven, matterId: null });
    expect((await listed()).find((c) => c.id === id)).toMatchObject({ matter: null, client: { id: bellhaven, name: "Bellhaven Marine Supply Inc." } });
  });

  it("starts the second of a client's matters with its client, and refuses a matter under the wrong client like a missing one", async () => {
    const ok = await create({ scope: { kind: "matter", matterId: leaseRenewal, clientId: bellhaven } });
    expect(ok.status).toBe(200);
    expect((await getConversation(db, dana, await idOf(ok)))!).toMatchObject({ matterId: leaseRenewal });
    const wrong = await create({ scope: { kind: "matter", matterId: contractDispute, clientId: ridgeway } });
    const missing = await create({ scope: { kind: "matter", matterId: "5eed0000-0000-4000-8000-0000000fffff", clientId: bellhaven } });
    expect(wrong.status).toBe(404);
    expect(await wrong.text()).toBe(await missing.text());
  });

  it("refuses a request that isn't one scope: both forms at once, a matter with no client, or a stray key", async () => {
    for (const body of [
      { scope: { kind: "client", clientId: bellhaven }, matterId: contractDispute },
      { scope: { kind: "matter", matterId: contractDispute } },
      { scope: { kind: "client", clientId: bellhaven, matterId: contractDispute } },
      { clientId: bellhaven },
    ]) {
      expect((await create(body)).status).toBe(400);
    }
  });

  it("a walled client reads like a missing one", async () => {
    member = priya;
    const walled = await create({ scope: { kind: "client", clientId: ridgeway } });
    const missing = await create({ scope: { kind: "client", clientId: "5eed0000-0000-4000-8000-0000000fffff" } });
    expect(walled.status).toBe(404);
    expect(await walled.text()).toBe(await missing.text());
  });

  it("starts one beside an agreement, filed where it is; a walled agreement reads like a missing one", async () => {
    const made = await db.asMember(dana.userId, (q) =>
      q.query<{ id: string }>(
        "insert into public.agreements (workspace_id, client_id, matter_id, title) values ($1, $2, $3, 'Lease rider'), ($1, $4, $5, 'Ridgeway rider') returning id",
        [dana.firmId, bellhaven, leaseRenewal, ridgeway, ridgewayAcquisition],
      ),
    );
    const [rider, walledOff] = made.rows.map((r) => r.id);
    const res = await create({ scope: { kind: "agreement", agreementId: rider } });
    expect(res.status).toBe(200);
    expect((await getConversation(db, dana, await idOf(res)))!).toMatchObject({ matterId: leaseRenewal, clientId: null });

    member = priya;
    const walled = await create({ scope: { kind: "agreement", agreementId: walledOff } });
    const missing = await create({ scope: { kind: "agreement", agreementId: "5eed0000-0000-4000-8000-0000000fffff" } });
    expect(walled.status).toBe(404);
    expect(await walled.text()).toBe(await missing.text());
  });

  it("refuses to file or share a client chat, with its own words", async () => {
    const id = await idOf(await create({ scope: { kind: "client", clientId: bellhaven } }));
    const filed = await CHANGE(new Request(`http://localhost/api/chats/${id}`, json("PATCH", { matterId: contractDispute })), params(id));
    expect(filed.status).toBe(409);
    expect(await filed.json()).toEqual({ error: "A client's chat can't be moved to a matter yet." });
    const shared = await SHARE(new Request(`http://localhost/api/chats/${id}/shares`, json("PUT", { firm: true, members: [] })), params(id));
    expect(shared.status).toBe(409);
    expect((await getConversation(db, dana, id))!.matterId).toBeNull();
  });

  it("withholds a client chat from its owner once access is revoked: the list, a turn and the page's read", async () => {
    member = sam;
    const id = await idOf(await create({ scope: { kind: "client", clientId: ridgeway } }));
    expect((await listed()).some((c) => c.id === id)).toBe(true);
    expect(await removeFromTeam(db, dana, ridgewayAcquisition, sam.userId)).toBe("ok");
    try {
      expect((await listed()).some((c) => c.id === id)).toBe(false);
      const turn = await send(id, { text: TRUST, mode: "quick" });
      const unknown = await send("5eed0000-0000-4000-8000-0000000fffff", { text: TRUST, mode: "quick" });
      expect(turn.status).toBe(404);
      expect(await turn.text()).toBe(await unknown.text());
      // The chat's page (and a shared URL to it) reads it with getConversation: nothing.
      expect(await getConversation(db, sam, id)).toBeNull();
    } finally {
      expect(await addToTeam(db, dana, ridgewayAcquisition, sam.userId)).toBe("ok");
    }
    // Restored: it opens again, its question never stored while revoked.
    expect((await getConversation(db, sam, id))!.messages).toHaveLength(0);
  });

  it("old unfiled and matter-only requests still start chats that open for their owner", async () => {
    const unfiled = await idOf(await create({}));
    const onMatter = await idOf(await create({ matterId: contractDispute }));
    expect((await getConversation(db, dana, unfiled))!).toMatchObject({ matterId: null, clientId: null });
    expect((await getConversation(db, dana, onMatter))!).toMatchObject({ matterId: contractDispute, clientId: null });
  });
});

void STREAM_ERROR_COPY;

describe("a question that names the firm's own records", () => {
  const LEASE = "c0c00000-0000-4000-8000-0000000000a1";
  const SECRET = "5eed0000-0000-4000-8000-0000000d0c05"; // the due diligence list: Priya is walled off from its matter
  const END = "When does the lease end?";
  const chip = { kind: "document", id: LEASE, label: "lease", date: null, time: null, part: null, at: END.indexOf("lease") };
  const read = (id: string, name: string) => ({ id, name, part: null });
  const questions = async (id: string) => (await getConversation(db, dana, id))!.messages.filter((m) => m.role === "user").map((m) => m.content);

  beforeAll(async () => {
    const line = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });
    const lines = ["1. Premises. The Landlord lets 12 Harbor Road.", "2. Term. The term of this lease ends on 31 March 2027."];
    await db.asServer((q) =>
      q.query(
        `insert into public.documents (id, workspace_id, client_id, matter_id, title, owner_id, created_by, updated_by, body_text, content)
         values ($1, $2, $3, $4, 'Harbor Road lease', $5, $5, $5, $6, $7::jsonb)`,
        [LEASE, SEED.firmId, SEED.clients.bellhaven, SEED.matters.contractDispute, SEED.people.dana, lines.join("\n"), JSON.stringify({ type: "doc", content: lines.map(line) })],
      ),
    );
  });

  it("reads the document with it, so its quote is checked against it, and stores which one, never its text", async () => {
    const id = await newChat();
    const { events: got, raw } = await events(await send(id, { text: END, mode: "quick", chips: [chip], reads: [read(LEASE, "An older title")] }));
    expect(of(got, "source").map((e) => e.quote)).toEqual(["exact"]);
    expect(raw).not.toContain("12 Harbor Road");
    expect(await questions(id)).toEqual([expect.objectContaining({ text: END, document: null, chips: [chip], reads: [read(LEASE, "Harbor Road lease")] })]);
    expect(JSON.stringify(await questions(id))).not.toContain("31 March");
    // Only the names: nothing to read, nothing read.
    const named = await newChat();
    await events(await send(named, { text: END, mode: "quick", chips: [chip] }));
    expect((await questions(named))[0]).not.toHaveProperty("reads");
  }, 60_000);

  it("records with the chat the clients and matters the firm's records were read for, before the answer", async () => {
    const reads = async (id: string) =>
      (
        await db.asServer((q) =>
          q.query<{ client: string | null; matter: string | null }>(
            "select client_id::text as client, matter_id::text as matter from public.conversation_reads where conversation_id = $1",
            [id],
          ),
        )
      ).rows;
    const named = await newChat();
    await events(await send(named, { text: "What is coming up for Bellhaven Marine?", mode: "quick" }));
    expect(await reads(named)).toContainEqual({ client: SEED.clients.bellhaven, matter: null });
    const onMatter = await matterChat();
    await events(await send(onMatter, { text: "Where are we?", mode: "quick" }));
    expect(await reads(onMatter)).toContainEqual({ client: null, matter: SEED.matters.contractDispute });
  }, 60_000);

  it("a document the member can't open refuses the question before it's counted or kept, and says only that", async () => {
    member = priya;
    const id = await newChat();
    const counted = async () => (await db.asServer((q) => q.query<{ runs: number }>("select coalesce(sum(runs), 0)::int as runs from public.daily_run_counts where scope = $1", [`chat:${priya.userId}`]))).rows[0]!.runs;
    const before = await counted();
    const walled = await send(id, { text: "Summarise it", mode: "quick", reads: [read(SECRET, "That file")] });
    const missing = await send(id, { text: "Summarise it", mode: "quick", reads: [read("c0c00000-0000-4000-8000-0000000000ff", "That file")] });
    expect([walled.status, missing.status]).toEqual([404, 404]);
    expect(await walled.json()).toEqual(await missing.json());
    expect(await counted()).toBe(before);
    expect((await getConversation(db, priya, id))!.messages).toHaveLength(0);
  });

  it("a name the member can't see is kept as its words, and /remember reads nothing", async () => {
    member = priya;
    const id = await newChat();
    const text = "/remember Due diligence request list is late";
    const res = await send(id, { text, mode: "quick", chips: [{ ...chip, id: SECRET, label: "Due diligence request list", at: 10 }], reads: [read(SECRET, "Due diligence request list")] });
    expect(res.status).toBe(200);
    await events(res);
    const [stored] = (await getConversation(db, priya, id))!.messages;
    expect(stored!.content).toMatchObject({ slash: "remember" });
    expect(stored!.content).not.toHaveProperty("chips");
    expect(stored!.content).not.toHaveProperty("reads");
  });

  it("a text it asks for is written, where the same words would be taken for a question about a document", async () => {
    const id = await newChat();
    // Recorded as a question about a document: with none attached it asks for one, unless a text is wanted.
    const text = "What is the rent under this lease?";
    const asked = await events(await send(id, { text, mode: "quick" }));
    expect(of(asked.events, "clarify")).toHaveLength(1);
    const wanted = await events(await send(id, { text, mode: "quick", writes: true }));
    expect(of(wanted.events, "routed").map((e) => e.intent)).toEqual(["general"]);
    expect(of(wanted.events, "clarify")).toHaveLength(0);
    expect((await questions(id)).map((c) => (c as { writes?: true }).writes)).toEqual([undefined, true]);
  });

  it("writes an email from the document it names, says which, and still knows it when the email is changed", async () => {
    const id = await newChat();
    const from = ["Harbor Road lease"];
    const answers = async () => (await getConversation(db, dana, id))!.messages.flatMap((m) => (m.role === "assistant" && m.content.kind === "answer" ? [m.content.answer] : []));
    const { events: got, raw } = await events(await send(id, { text: "Email the tenant the date the lease ends.", mode: "quick", chips: [chip], reads: [read(LEASE, "Harbor Road lease")], writes: true }));
    expect(of(got, "routed")).toEqual([{ type: "routed", intent: "general", writtenFrom: from }]);
    expect(of(got, "text_delta").length).toBeGreaterThan(0);
    expect(of(got, "answer")[0]!.answer).toMatchObject({ kind: "general", writtenFrom: from, text: expect.stringContaining("ends on 31 March 2027") });
    // The document's own words go to the model and nowhere else.
    expect(raw).not.toContain("12 Harbor Road");
    expect(await answers()).toMatchObject([{ kind: "general", writtenFrom: from }]);
    // Changed in plain words, with the document let go: it is still a text made from it.
    const changed = await events(await send(id, { text: "Make the email shorter and ask for a call.", mode: "quick" }));
    expect(of(changed.events, "routed")).toEqual([{ type: "routed", intent: "general", writtenFrom: from }]);
    // Anything else after it is an answer like any other.
    const other = await events(await send(id, { text: "What is the capital of Australia?", mode: "quick" }));
    expect(of(other.events, "routed")).toEqual([{ type: "routed", intent: "general" }]);
    const [email, shorter, capital] = await answers();
    expect([email, shorter]).toMatchObject([{ writtenFrom: from }, { writtenFrom: from }]);
    expect(capital).not.toHaveProperty("writtenFrom");
  }, 60_000);
});

describe("fix round 1", () => {
  it("a file sent to a chat the member can't use is never read: the 404 comes first", async () => {
    const made = await createConversation(db, sam, { matterId: SEED.matters.ridgewayAcquisition });
    if ("error" in made) throw new Error("Sam couldn't start a Ridgeway chat");
    member = priya;
    documentText.mockClear();
    const form = new FormData();
    form.set("text", "What does it say?");
    form.set("mode", "quick");
    form.set("file", new File(["%PDF"], "brief.pdf"));
    const res = await SEND(new Request(`http://localhost/api/chats/${made.id}/messages`, { method: "POST", body: form }), {
      params: Promise.resolve({ id: made.id }),
    } as never);
    expect(res.status).toBe(404);
    expect(documentText).not.toHaveBeenCalled();
  });

  it("a retry after a failed attempt keeps the question once; a reload shows it once, with its answer", async () => {
    const id = await matterChat();
    // The first attempt: the question is stored, then the reader leaves before the answer.
    const leave = new AbortController();
    const first = await send(id, { text: TRUST, mode: "quick" }, leave.signal);
    const reader = first.body!.getReader();
    await reader.read();
    leave.abort();
    await reader.cancel();
    await events(await send(id, { text: TRUST, mode: "quick", retry: true }));
    const stored = await getConversation(db, dana, id);
    expect(stored!.messages.filter((m) => m.role === "user")).toHaveLength(1);
    const turns = turnsFromMessages(stored!.messages);
    expect(turns).toHaveLength(1);
    expect(turns[0]!.reply).toMatchObject({ kind: "answer", final: true });
    expect(turns[0]!.error).toBeNull();
  }, 60_000);

  it("a retry of a different question is stored as asked", async () => {
    const id = await newChat();
    await events(await send(id, { text: TRUST, mode: "quick" }));
    await events(await send(id, { text: "Write me a poem about autumn", mode: "quick", retry: true }));
    const stored = await getConversation(db, dana, id);
    expect(stored!.messages.filter((m) => m.role === "user")).toHaveLength(2);
  }, 60_000);
});

describe("a chat's stored document (Files API, brain phase 2)", () => {
  const store = () => chatFileStoreFromEnv({ SPECTOR_FIXTURE_MODE: "true" }) as MemoryFileStore;
  const withBrief = (text = BRIEF, name = "sample-brief.txt") => ({ text: LIMITATIONS, mode: "quick", document: { name, text } });
  const clear = (id: string) => CLEAR_DOCUMENT(new Request(`http://localhost/api/chats/${id}/document`, { method: "DELETE" }), { params: Promise.resolve({ id }) } as never);
  const turnOf = (over: Record<string, unknown> = {}) => ({ text: LIMITATIONS, mode: "quick" as const, slash: null, document: null, keepDocument: false, retry: false, ...over });
  /** No stored reference may reach a response, a stored message or an event: checked with the provider's real shape. */
  const noRef = (ref: string, ...outputs: unknown[]) => {
    expect(ref).toMatch(/^file_[0-9a-f]{24}$/);
    for (const o of outputs) expect(typeof o === "string" ? o : JSON.stringify(o)).not.toContain(ref);
  };

  afterEach(() => {
    saveFails = false;
  });

  it("is stored once and sent by its file while its chip stays; no file reference reaches the browser", async () => {
    const files = store();
    const id = await newChat();
    const before = files.size;
    const first = await events(await send(id, withBrief()));
    expect(first.events.filter((e) => e.type !== "suggestions").at(-1)!.type).toBe("final");
    const kept = (await chatDocument(db, dana, id))!;
    expect(kept).toMatchObject({ name: "sample-brief.txt", chars: BRIEF.length });
    expect(files.size).toBe(before + 1);
    expect(files.get(kept.fileRef)).toContain("time-barred");
    const again = await events(await send(id, withBrief()));
    expect(files.size).toBe(before + 1);
    noRef(kept.fileRef, first.raw, again.raw, await getConversation(db, dana, id));
  }, 60_000);

  it("after a reload, a kept chip attaches it by its file: no quote from it is shown, and the answer says why", async () => {
    const id = await newChat();
    await events(await send(id, withBrief()));
    const { fileRef } = (await chatDocument(db, dana, id))!;
    const reload = await events(await send(id, { text: LIMITATIONS, mode: "quick", keepDocument: true }));
    expect(of(reload.events, "routed")[0]!.intent).toBe("document_question");
    expect(of(reload.events, "clarify")).toEqual([]);
    const answer = of(reload.events, "answer")[0]!.answer as { why: { source: { kind: string } }[]; missing: { flag: string }[] };
    expect(answer.why.every((w) => w.source.kind !== "document")).toBe(true);
    expect(answer.missing[0]!.flag).toBe(DOCUMENT_QUOTES_UNCHECKED_COPY);
    expect(of(reload.events, "source").every((e) => e.quote === null)).toBe(true);
    noRef(fileRef, reload.raw, await getConversation(db, dana, id));
  }, 60_000);

  it("removing its chip clears it on the server with its file; later turns, a general request too, get no document", async () => {
    const files = store();
    const id = await newChat();
    await events(await send(id, withBrief(`${BRIEF}\nRemoved.`)));
    const { fileRef } = (await chatDocument(db, dana, id))!;
    member = sam;
    expect((await clear(id)).status).toBe(204);
    expect(files.get(fileRef)).toBeDefined();
    member = dana;
    expect((await clear(id)).status).toBe(204);
    expect(await chatDocument(db, dana, id)).toBeNull();
    expect(files.get(fileRef)).toBeUndefined();
    // Even a client that still says "kept" gets nothing: the document is gone, so it is asked for again.
    const stale = await events(await send(id, { text: "Draft a polite email to the client.", mode: "quick", keepDocument: true }));
    expect(of(stale.events, "clarify")).toEqual([{ type: "clarify", question: DOCUMENT_GONE_COPY }]);
    const general = await events(await send(id, { text: "Draft a polite email to the client.", mode: "quick" }));
    expect(of(general.events, "routed")[0]!.intent).not.toBe("document_question");
  }, 60_000);

  it("a turn sent with no document and no kept chip clears it too (a retry clears nothing)", async () => {
    const files = store();
    const id = await newChat();
    await events(await send(id, withBrief(`${BRIEF}\nCleared by a turn.`)));
    const { fileRef } = (await chatDocument(db, dana, id))!;
    await turnDocuments(db, dana, id, turnOf({ retry: true }), files);
    expect(await chatDocument(db, dana, id)).toMatchObject({ fileRef });
    expect(await turnDocuments(db, dana, id, turnOf(), files)).toEqual({ documents: [], documentGone: false });
    expect(await chatDocument(db, dana, id)).toBeNull();
    expect(files.get(fileRef)).toBeUndefined();
  }, 60_000);

  it("a new document replaces the chat's old one, whose file is removed", async () => {
    const files = store();
    const id = await newChat();
    await events(await send(id, withBrief(`${BRIEF}\nFirst.`)));
    const first = (await chatDocument(db, dana, id))!.fileRef;
    await events(await send(id, withBrief(`${BRIEF}\nSecond.`, "second.txt")));
    const second = (await chatDocument(db, dana, id))!;
    expect(second).toMatchObject({ name: "second.txt" });
    expect(files.get(first)).toBeUndefined();
    expect(files.get(second.fileRef)).toContain("Second.");
  }, 60_000);

  it("a stored file found gone is dropped: sent again, the text is stored anew; kept, it is asked for again; the chat goes on", async () => {
    const files = store();
    const id = await matterChat();
    const text = `${BRIEF}\nGone once.`;
    await events(await send(id, withBrief(text)));
    const lost = (await chatDocument(db, dana, id))!.fileRef;
    await files.remove(lost);
    const resent = await events(await send(id, withBrief(text)));
    expect(of(resent.events, "error")).toEqual([]);
    const fresh = (await chatDocument(db, dana, id))!.fileRef;
    expect(fresh).not.toBe(lost);
    expect(files.get(fresh)).toContain("Gone once.");

    await files.remove(fresh);
    const kept = await events(await send(id, { text: LIMITATIONS, mode: "quick", keepDocument: true }));
    expect(of(kept.events, "clarify")).toEqual([{ type: "clarify", question: DOCUMENT_GONE_COPY }]);
    expect(of(kept.events, "error")).toEqual([]);
    expect(await chatDocument(db, dana, id)).toBeNull();
    const next = await events(await send(id, { text: TRUST, mode: "quick" }));
    expect(of(next.events, "answer")).toHaveLength(1);
  }, 60_000);

  it("a store that fails sends the document inline, and nothing is saved", async () => {
    const id = await newChat();
    const failing = { put: vi.fn(async () => Promise.reject(new Error("down"))), remove: vi.fn(async () => undefined), exists: vi.fn(async () => true) };
    const got = await turnDocuments(db, dana, id, turnOf({ document: { name: "a.txt", text: "Inline text." } }), failing);
    expect(got).toEqual({ documents: [{ name: "a.txt", text: "Inline text." }], documentGone: false });
    expect(await chatDocument(db, dana, id)).toBeNull();
  }, 60_000);

  it("an upload whose record can't be saved is removed, and the document goes inline", async () => {
    const files = store();
    const id = await newChat();
    const before = files.size;
    saveFails = true;
    const got = await turnDocuments(db, dana, id, turnOf({ document: { name: "a.txt", text: "Orphan text." } }), files);
    expect(got).toEqual({ documents: [{ name: "a.txt", text: "Orphan text." }], documentGone: false });
    expect(files.size).toBe(before);
  }, 60_000);

  it("a turn that loses the race to store the same document keeps the other's file and removes its own", async () => {
    const files = store();
    const id = await newChat();
    const text = "Raced text.";
    const { saveChatDocument } = await import("@spector/db");
    const racing = {
      put: async (content: string) => {
        const other = await files.put(content);
        await saveChatDocument(db, dana, { conversationId: id, name: "a.txt", sha256: createHash("sha256").update(text).digest("hex"), chars: text.length, fileRef: other });
        return files.put(content);
      },
      remove: (ref: string) => files.remove(ref),
      exists: (ref: string) => files.exists(ref),
    };
    const before = files.size;
    const got = await turnDocuments(db, dana, id, turnOf({ document: { name: "a.txt", text } }), racing);
    const kept = (await chatDocument(db, dana, id))!.fileRef;
    expect(got.documents).toEqual([{ name: "a.txt", text, fileRef: kept }]);
    expect(files.size).toBe(before + 1);
  }, 60_000);

  it("deleting a chat removes its stored document's file; another member's delete removes nothing", async () => {
    const files = store();
    const id = await newChat();
    await events(await send(id, withBrief(`${BRIEF}\nA copy.`)));
    const { fileRef } = (await chatDocument(db, dana, id))!;
    expect(await deleteChat(db, sam, id, files)).toBe("not_found");
    expect(files.get(fileRef)).toBeDefined();
    expect(await deleteChat(db, dana, id, files)).toBe("ok");
    expect(files.get(fileRef)).toBeUndefined();
    expect(await getConversation(db, dana, id)).toBeNull();
  }, 60_000);
});
