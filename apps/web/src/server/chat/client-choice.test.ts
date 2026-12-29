import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { ChatEvent } from "@spector/core";
import { addMemory, chatDocument, getConversation, memberOf, openLocalDb, SEED, seedLocalFirm, SUMMARIZE_AFTER_CHARS, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fixtureCheckDeps } from "../../../../../packages/brain/test/conversation-sources";

/**
 * A client's choice on AI use, through the chat's own routes: the recorded replies and the local firm database, with
 * everything a model is given kept, so "nothing went to a model" is read and not assumed.
 */

vi.mock("next/server", () => ({ connection: async () => undefined, after: (task: () => unknown) => void after.push(Promise.resolve(task())) }));
const after: Promise<unknown>[] = [];

let member: MemberRow | null = null;
vi.mock("@/lib/member", async (importActual) => ({ ...(await importActual<typeof import("@/lib/member")>()), currentMember: async () => member }));
let db: LocalDb;
vi.mock("@/lib/local-db", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/local-db")>();
  return { ...actual, localDbFromEnv: async (env: Record<string, string | undefined>) => (actual.localDbOn(env) ? db : null) };
});
vi.mock("workflow/api", () => ({ getRun: () => ({ status: Promise.reject(new Error("WorkflowRunNotFoundError")) }) }));
/** Everything each model call was given. */
const given: string[] = [];
const kept = <M extends object>(model: M): M =>
  new Proxy(model, {
    get: (target, key) => {
      const value: unknown = Reflect.get(target, key, target);
      if (typeof value !== "function") return value;
      return (...args: unknown[]) => {
        const { system, user } = (args[0] ?? {}) as { system?: unknown; user?: unknown };
        given.push(JSON.stringify([system, user]));
        return (value as (...a: unknown[]) => unknown).apply(target, args);
      };
    },
  });
vi.mock("@/lib/chat-server", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/chat-server")>();
  return { ...actual, chatModel: (env: Record<string, string | undefined>) => ((m) => m && kept(m))(actual.chatModel(env)) };
});
vi.mock("@/lib/checks-deps", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/checks-deps")>();
  return {
    citeCheckDeps: async (...args: Parameters<typeof actual.citeCheckDeps>) => {
      await actual.citeCheckDeps(...args);
      const deps = fixtureCheckDeps();
      return { ...deps, model: kept(deps.model) };
    },
    verifyClientFromEnv: () => ({ documentText: async () => ({ text: "" }) }),
  };
});
let lookupFails = false;
vi.mock("@/server/ai/consent", async (importActual) => {
  const actual = await importActual<typeof import("@/server/ai/consent")>();
  return {
    ...actual,
    chatsOfClientsWhoDeclinedAi: async (...args: Parameters<typeof actual.chatsOfClientsWhoDeclinedAi>) => {
      if (lookupFails) throw new Error("the firm database is locked");
      return actual.chatsOfClientsWhoDeclinedAi(...args);
    },
  };
});

const { AI_DECLINED_COPY, withoutCitedCases } = await import("@/server/ai/consent");
const { CHAT_READ_DECLINED_COPY, earlierNamesDeclinedCopy, namesDeclinedCopy, RECALL_DECLINED_COPY } = await import("./client-choice");
const { DECLINED_IS } = await import("./firm-context");
const { CHAT_UNAVAILABLE_COPY, chatFileStore } = await import("@/lib/chat-server");
const { REMEMBERED_COPY } = await import("@/lib/answer-settings-copy");
const { POST: CREATE } = await import("@/app/api/chats/route");
const { POST: SEND } = await import("@/app/api/chats/[id]/messages/route");
const { GET: CHOICE } = await import("@/app/api/chats/choice/route");
const { readChatStream } = await import("@/lib/chat-stream-client");

const { bellhaven, ridgeway } = SEED.clients;
const { contractDispute, leaseRenewal, ridgewayAcquisition } = SEED.matters;
const BELLHAVEN = "Bellhaven Marine Supply Inc.";
const GENERAL = "What is the capital of Australia?";
const LANDLORD = "Draft a landlord agreement for 12 Harbor Road.";
const LAST = "Prepare an agreement for @ the landlord agreement from last chat";
const LEASE = "c0c00000-0000-4000-8000-0000000000b1";
const AGREEMENT = "c0c00000-0000-4000-8000-0000000000b2";
const CONTACT = "c0c00000-0000-4000-8000-0000000000b3";

let dana: MemberRow;
let priya: MemberRow;

const choose = (client: string, consent: boolean | null) => db.asServer((q) => q.query("update public.clients set ai_consent = $2 where id = $1", [client, consent]));

beforeAll(async () => {
  db = await openLocalDb(join(mkdtempSync(join(tmpdir(), "spector-choice-")), "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  dana = (await memberOf(db, SEED.people.dana, SEED.firmId))!;
  priya = (await memberOf(db, SEED.people.priya, SEED.firmId))!;
  await db.asServer(async (q) => {
    const content = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "The rent is $4,200 a month." }] }] };
    await q.query(
      `insert into public.documents (id, workspace_id, client_id, matter_id, title, owner_id, created_by, updated_by, body_text, content)
       values ($1, $2, $3, $4, 'Harbor Road lease', $5, $5, $5, 'The rent is $4,200 a month.', $6::jsonb)`,
      [LEASE, SEED.firmId, bellhaven, leaseRenewal, SEED.people.dana, JSON.stringify(content)],
    );
    await q.query("insert into public.agreements (id, workspace_id, client_id, matter_id, title, owner_id, created_by) values ($1, $2, $3, $4, 'Engagement', $5, $5)", [AGREEMENT, SEED.firmId, bellhaven, contractDispute, SEED.people.dana]);
    await q.query("insert into public.people (id, workspace_id, client_id, first_name, last_name) values ($1, $2, $3, 'Tilda', 'Quist')", [CONTACT, SEED.firmId, bellhaven]);
  });
}, 120_000);

afterAll(async () => {
  await db?.close();
});

beforeEach(async () => {
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("SPECTOR_FIXTURE_MODE", "true");
  vi.stubEnv("SPECTOR_CHAT_LIVE", "");
  vi.stubEnv("VERCEL", "");
  member = dana;
  lookupFails = false;
  await Promise.all([choose(bellhaven, null), choose(ridgeway, true)]);
  await db.asServer((q) => q.query("delete from public.conversations where workspace_id = $1", [SEED.firmId]));
  given.length = 0;
});

afterEach(async () => {
  await Promise.all(after.splice(0));
  vi.unstubAllEnvs();
});

async function newChat(scope?: Record<string, string>): Promise<string> {
  const res = await CREATE(new Request("http://localhost/api/chats", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(scope ? { scope } : {}) }));
  expect(res.status).toBe(200);
  return ((await res.json()) as { id: string }).id;
}
const onMatter = (matterId: string, clientId: string) => newChat({ kind: "matter", matterId, clientId });

async function ask(id: string, text: string, more: Record<string, unknown> = {}): Promise<{ status: number; error: string | null; events: ChatEvent[] }> {
  const res = await SEND(
    new Request(`http://localhost/api/chats/${id}/messages`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text, mode: "quick", ...more }) }),
    { params: Promise.resolve({ id }) } as never,
  );
  const events: ChatEvent[] = [];
  if (res.ok) await readChatStream(res, (e) => events.push(e));
  return { status: res.status, error: res.ok ? null : ((await res.json()) as { error: string }).error, events };
}
const messages = async (id: string) => (await getConversation(db, member!, id))!.messages;
const counted = async () =>
  (await db.asServer((q) => q.query<{ runs: number }>("select coalesce(sum(runs), 0)::int as runs from public.daily_run_counts where scope = $1", [`chat:${dana.userId}`]))).rows[0]!.runs;

/** Refused before anything: no model call, no message kept, no question counted. */
async function refused(id: string, text: string, why: string, more: Record<string, unknown> = {}): Promise<void> {
  const before = { said: (await messages(id)).length, runs: await counted() };
  given.length = 0;
  expect(await ask(id, text, more)).toEqual({ status: 403, error: why, events: [] });
  expect(given).toEqual([]);
  expect({ said: (await messages(id)).length, runs: await counted() }).toEqual(before);
}

const chip = (kind: string, id: string, label: string, text: string) => ({ kind, id, label, date: null, time: null, part: null, at: text.indexOf(label) });

describe("a chat on a client", () => {
  it("who declined AI use gives a model nothing: on a matter, on the client, or beside an agreement of theirs", async () => {
    await choose(bellhaven, false);
    for (const id of [await onMatter(contractDispute, bellhaven), await newChat({ kind: "client", clientId: bellhaven }), await newChat({ kind: "agreement", agreementId: AGREEMENT })]) {
      await refused(id, GENERAL, AI_DECLINED_COPY);
      await refused(id, "What does it say?", AI_DECLINED_COPY, { document: { name: "Notes.txt", text: "Private to them." } });
      expect(await chatDocument(db, dana, id)).toBeNull();
      expect(chatFileStore(process.env)).not.toBeNull();
    }
  }, 60_000);

  it("who allowed it, or has nothing on file, is answered", async () => {
    for (const [matter, client] of [[contractDispute, bellhaven], [ridgewayAcquisition, ridgeway]] as const) {
      const id = await onMatter(matter, client);
      given.length = 0;
      const { status, events } = await ask(id, GENERAL);
      expect(status).toBe(200);
      expect(events.some((e) => e.type === "final")).toBe(true);
      expect(given.length).toBeGreaterThan(0);
    }
  }, 60_000);

  it("who changes their mind is followed on the next question, both ways", async () => {
    const id = await onMatter(contractDispute, bellhaven);
    expect((await ask(id, GENERAL)).status).toBe(200);
    await choose(bellhaven, false);
    await refused(id, GENERAL, AI_DECLINED_COPY);
    await refused(id, GENERAL, AI_DECLINED_COPY, { retry: true });
    await choose(bellhaven, true);
    expect((await ask(id, GENERAL)).status).toBe(200);
  }, 60_000);

  it("still takes /remember, which uses no model", async () => {
    await choose(bellhaven, false);
    const id = await onMatter(contractDispute, bellhaven);
    const { status, events } = await ask(id, "/remember They like a call first");
    expect(status).toBe(200);
    expect(events[0]).toEqual({ type: "clarify", question: REMEMBERED_COPY });
    expect(given).toEqual([]);
  });

  it("isn't summarized once they've declined", async () => {
    const id = await onMatter(contractDispute, bellhaven);
    const long = "word ".repeat(SUMMARIZE_AFTER_CHARS / 20);
    await db.asServer(async (q) => {
      for (let i = 0; i < 10; i += 1)
        await q.query("insert into public.messages (conversation_id, workspace_id, role, content, created_by, created_at) values ($1, $2, 'user', $3::jsonb, $4, now() - make_interval(mins => $5))", [id, SEED.firmId, JSON.stringify({ text: long, mode: "quick", slash: null, document: null }), dana.userId, 60 - i]);
    });
    const { summarizeIfDue } = await import("@/lib/chat-server");
    const generate = vi.fn(async () => Promise.reject(new Error("not recorded")));
    await choose(bellhaven, false);
    await summarizeIfDue(db, dana, id, { generate } as never);
    expect(generate).not.toHaveBeenCalled();
    await choose(bellhaven, null);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await summarizeIfDue(db, dana, id, { generate } as never);
    expect(generate).toHaveBeenCalled();
  });
});

describe("a chat on nothing yet", () => {
  it("still answers when a client of the firm declined", async () => {
    await choose(bellhaven, false);
    const { status, events } = await ask(await newChat(), GENERAL);
    expect(status).toBe(200);
    expect(events.some((e) => e.type === "final")).toBe(true);
  });

  it("asks for what was picked of theirs to be taken out, and says which", async () => {
    await choose(bellhaven, false);
    const id = await newChat();
    const text = `Ask Tilda Quist about the Bellhaven contract dispute for ${BELLHAVEN} and the Harbor Road lease`;
    await refused(id, text, `${BELLHAVEN} declined AI use, so Spector doesn't read their records. Take the name out, then ask again.`, { chips: [chip("client", bellhaven, BELLHAVEN, text)] });
    await refused(id, text, "Bellhaven contract dispute is for a client who declined AI use, so Spector can't read it. Take it out, then ask again.", { chips: [chip("matter", contractDispute, "Bellhaven contract dispute", text)] });
    await refused(id, text, "Tilda Quist is with a client who declined AI use, so Spector can't read their record. Take it out, then ask again.", { chips: [chip("person", CONTACT, "Tilda Quist", text)] });
    await refused(id, "What is the rent?", "Harbor Road lease is for a client who declined AI use, so Spector can't read it. Take it out, then ask again.", { reads: [{ id: LEASE, name: "Harbor Road lease", part: null }] });
  });

  it("doesn't read a question or a document that names them", async () => {
    await choose(bellhaven, false);
    const id = await newChat();
    await refused(id, `Write ${BELLHAVEN} a letter about the late delivery.`, namesDeclinedCopy(BELLHAVEN));
    await refused(id, "What does this say?", namesDeclinedCopy(BELLHAVEN), { document: { name: "Notes.txt", text: "Call with Bellhaven Marine Supply about the engines." } });
    expect(await chatDocument(db, dana, id)).toBeNull();
    // A case with their name in it is a case.
    expect((await ask(id, "Does Bellhaven Marine Supply, Inc. v. Ortiz, 512 F.3d 88 (2d Cir. 2008), still control?")).status).toBe(200);
  });

  it("gives the answer none of the firm's records on a name written another way, and tells it so", async () => {
    const text = "What is coming up for Bellhaven?";
    const allowed = await newChat();
    await ask(allowed, text);
    expect(given.join()).toContain("Bellhaven contract dispute");
    await choose(bellhaven, false);
    given.length = 0;
    const id = await newChat();
    expect((await ask(id, text)).status).toBe(200);
    expect(given.join()).not.toContain("Bellhaven contract dispute");
    expect(given.join()).not.toContain("Marine Supply");
    expect(given.join()).toContain(DECLINED_IS);
    const read = await db.asServer((q) => q.query("select 1 from public.conversation_reads where conversation_id = $1", [id]));
    expect(read.rows).toEqual([]);
  }, 60_000);

  it("goes no further once it has read the records of a client who then declines, by name or by document", async () => {
    const [byName, byDocument] = [await newChat(), await newChat()];
    await ask(byName, "What is coming up for Bellhaven?");
    await ask(byDocument, "What is the rent?", { reads: [{ id: LEASE, name: "Harbor Road lease", part: null }] });
    await choose(bellhaven, false);
    await refused(byName, GENERAL, CHAT_READ_DECLINED_COPY);
    await refused(byDocument, GENERAL, CHAT_READ_DECLINED_COPY);
  }, 60_000);

  it("goes no further when what was typed in it names them", async () => {
    const id = await newChat();
    await db.asServer((q) =>
      q.query("insert into public.messages (conversation_id, workspace_id, role, content, created_by) values ($1, $2, 'user', $3::jsonb, $4)", [id, SEED.firmId, JSON.stringify({ text: `${BELLHAVEN} is late again.`, mode: "quick", slash: null, document: null }), dana.userId]),
    );
    await choose(bellhaven, false);
    await refused(id, GENERAL, earlierNamesDeclinedCopy(BELLHAVEN));
  });

  it("leaves out what they asked it to remember, when it names them", async () => {
    expect(await addMemory(db, dana, { text: `${BELLHAVEN} pays by wire`, matterId: null })).toBe("ok");
    expect(await addMemory(db, dana, { text: "I like short letters", matterId: null })).toBe("ok");
    await choose(bellhaven, false);
    await ask(await newChat(), LANDLORD);
    expect(given.join()).toContain("I like short letters");
    expect(given.join()).not.toContain("pays by wire");
  });
});

describe("another chat it goes back to", () => {
  it("is passed over when it's of a client who declined, and refused when it was picked", async () => {
    const theirs = await onMatter(contractDispute, bellhaven);
    await ask(theirs, LANDLORD);
    const here = await onMatter(contractDispute, bellhaven);
    expect((await ask(here, LAST)).events.some((e) => e.type === "recalled")).toBe(true);
    // One that was answered from it is of theirs too.
    const unfiled = await newChat();
    expect((await ask(unfiled, LAST, { recall: [theirs] })).events.some((e) => e.type === "recalled")).toBe(true);
    await choose(bellhaven, false);
    await refused(unfiled, GENERAL, CHAT_READ_DECLINED_COPY);
    const fresh = await newChat();
    given.length = 0;
    const { events } = await ask(fresh, LAST);
    expect(events.some((e) => e.type === "recalled")).toBe(false);
    await refused(fresh, LAST, RECALL_DECLINED_COPY, { recall: [theirs] });
  }, 60_000);
});

describe("when the choice can't be read", () => {
  it("nothing is sent", async () => {
    const id = await newChat();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    lookupFails = true;
    expect(await ask(id, GENERAL)).toMatchObject({ status: 503, error: CHAT_UNAVAILABLE_COPY });
    expect(given).toEqual([]);
    expect(await messages(id)).toEqual([]);
  });
});

describe("what the box says before anyone types", () => {
  const notice = async (about: string) => {
    const res = await CHOICE(new Request(`http://localhost/api/chats/choice?${about}`));
    return { status: res.status, notice: ((await res.json()) as { notice: string | null }).notice };
  };
  it("is the client's choice, for a chat, a client or a matter", async () => {
    const id = await onMatter(contractDispute, bellhaven);
    const all = [`chat=${id}`, `matter=${contractDispute}`, `client=${bellhaven}`];
    for (const about of all) expect(await notice(about)).toEqual({ status: 200, notice: null });
    await choose(bellhaven, false);
    for (const about of all) expect(await notice(about)).toEqual({ status: 200, notice: AI_DECLINED_COPY });
    expect(await notice(`matter=${ridgewayAcquisition}`)).toEqual({ status: 200, notice: null });
  });
  it("is nothing for a record the member can't open, and refuses anything else", async () => {
    await choose(ridgeway, false);
    member = priya;
    expect(await notice(`matter=${ridgewayAcquisition}`)).toEqual({ status: 200, notice: null });
    expect(await notice(`client=${ridgeway}`)).toEqual({ status: 200, notice: null });
    expect((await notice("matter=x")).status).toBe(400);
    expect((await notice(`matter=${contractDispute}&client=${bellhaven}`)).status).toBe(400);
    member = null;
    expect((await notice(`client=${bellhaven}`)).status).toBe(401);
  });
});

describe("the cases a text cites", () => {
  it("aren't read for a client's name, and everything else is", () => {
    const left = (text: string) => withoutCitedCases(text);
    for (const cited of [
      "See Ford Motor Co. v. Montana Eighth Judicial District Court, 592 U.S. 351 (2021).",
      "Ford Motor Co. v. Ortiz, 141 S. Ct. 1017, 1024",
      "Ford Motor Co. v. Ortiz, 512 F. Supp. 2d 88",
      "Ford Motor Co. v. Ortiz, 2021 WL 1134567",
      "Ford Motor Co., 592 U.S. at 360",
      "Smith v. Ford Motor Co., 87 N.Y.2d 130",
    ])
      expect(left(cited), cited).not.toContain("Ford");
    for (const said of [
      "Ford Motor Co. is late again, and Smith v. Jones, 592 U.S. 351, doesn't help.",
      "Ford Motor Co. relies on Smith v. Jones, 592 U.S. 351.",
      "Ford Motor Co., 100 Main Street, Newark",
      "Ford Motor Co., 42 Harbor Road 90210",
      "Ford Motor Co. v. Ortiz is our case.",
    ])
      expect(left(said), said).toContain("Ford");
  });
  it("takes no longer for a long brief", () => {
    const started = Date.now();
    withoutCitedCases("The Court of Appeals For The Second Circuit And The District Court, ".repeat(20_000));
    expect(Date.now() - started).toBeLessThan(2_000);
  });
});
