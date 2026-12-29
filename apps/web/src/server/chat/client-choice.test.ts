import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { MemoryFileStore } from "@spector/brain";
import { DOCUMENT_GONE_COPY, type ChatEvent } from "@spector/core";
import { addMemory, chatDocument, getConversation, memberOf, openLocalDb, SEED, seedLocalFirm, SUMMARIZE_AFTER_CHARS, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fixtureCheckDeps } from "../../../../../packages/brain/test/conversation-sources";

/**
 * A client's choice on AI use, through the chat's own routes: the recorded replies and the local firm database, with
 * everything a model is given kept, so "nothing went to a model" is read and not assumed.
 */

vi.mock("next/server", () => ({ connection: async () => undefined, after: (task: () => unknown) => {
  if (!schedules) throw new Error("after() was called outside a request scope");
  after.push(task);
} }));
let schedules = true;
/** What's to run once an answer is out, as `after` keeps it. */
const after: (() => unknown)[] = [];
const settled = () => Promise.all(after.splice(0).map((task) => task()));

let member: MemberRow | null = null;
vi.mock("@/lib/member", async (importActual) => ({ ...(await importActual<typeof import("@/lib/member")>()), currentMember: async () => member }));
/** The same person, as the clients' pages and their actions read who is signed in. */
vi.mock("@/server/viewer", async (importActual) => ({
  ...(await importActual<typeof import("@/server/viewer")>()),
  getViewer: async () => ({ id: member!.userId, role: member!.role, firm: { id: member!.firmId, name: member!.firmName, timezone: "America/New_York" } }),
}));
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
    anyoneDeclinedAi: async (...args: Parameters<typeof actual.anyoneDeclinedAi>) => {
      if (lookupFails) throw new Error("the firm database is locked");
      return actual.anyoneDeclinedAi(...args);
    },
  };
});

const { AI_DECLINED_COPY, chatsOfClientsWhoDeclinedAi, clientInDraftWhoDeclinedAi } = await import("@/server/ai/consent");
const { CHAT_READ_DECLINED_COPY, earlierNamesDeclinedCopy, namesDeclinedCopy, RECALL_DECLINED_COPY } = await import("./client-choice");
const { DECLINED_IS } = await import("./firm-context");
const { CHAT_UNAVAILABLE_COPY, chatFileStore, removeFilesFromBeforeADecline } = await import("@/lib/chat-server");
const { saveProperty } = await import("@/app/(paper)/(app)/clients/property-actions");
const { bulkRevert, bulkUpdate } = await import("@/app/(paper)/(app)/clients/bulk-actions");
const { mergeRecords } = await import("@/app/(paper)/(app)/clients/merge-actions");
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
  await settled();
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
    await refused(id, "What does this say?", namesDeclinedCopy(BELLHAVEN), { document: { name: "Bellhaven Marine Supply.txt", text: "Call about the engines." } });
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

describe("a client's name in a draft or a question", () => {
  const rename = (name: string) => db.asServer((q) => q.query("update public.clients set name = $2 where id = $1", [bellhaven, name]));
  afterEach(() => rename(BELLHAVEN));
  const named = async (text: string) => (await clientInDraftWhoDeclinedAi(db, dana, text)) !== null;

  it("isn't the party of a case it cites, and is anywhere else, right beside a citation too", async () => {
    await rename("Ford Motor Co.");
    await choose(bellhaven, false);
    for (const cited of [
      "See Ford Motor Co. v. Montana Eighth Judicial District Court, 592 U.S. 351 (2021).",
      "Ford Motor Co. v. Ortiz, 141 S. Ct. 1017, 1024",
      "Ford Motor Co. v. Ortiz, 512 F. Supp. 2d 88",
      "Ford Motor Co. v. Ortiz, 2021 WL 1134567",
      "Ford Motor Co. v. Ortiz, No. 22-cv-1234, 2023 WL 1134567 (S.D.N.Y. 2023)",
      "Ford Motor Co. v.\nOrtiz, 155 N.J. 12",
      "Ford Motor Co. v. Ortiz, 190 Wash. 2d 40",
      "Ford Motor Co., 592 U.S. at 360",
      "Smith v. Ford Motor Co., 87 N.Y.2d 130",
      "In re Ford Motor Co., 12 F.4th 88",
    ])
      expect(await named(cited), cited).toBe(false);
    for (const said of [
      "Ford Motor Co. is late again, and Smith v. Jones, 592 U.S. 351, doesn't help.",
      "Ford Motor Co. relies on Smith v. Jones, 592 U.S. 351.",
      "We act for Ford Motor Co., Smith v. Jones, 500 U.S. 1",
      "Memorandum for Ford Motor Co.\n\nSmith v. Jones, 592 U.S. 351",
      "Ford Motor Co., 100 Main Street, Newark",
      "Ford Motor Co., 880 N.E. 42 Street, Portland",
      "Ford Motor Co. v. Ortiz is our case.",
      "Ford Motor Co. v. Ortiz. See Smith, 500 U.S. 1",
      // By its docket number alone it may be the client's own case.
      "Ford Motor Co. v. Ortiz, No. 22-cv-1234 (S.D.N.Y. 2023)",
      "Ford Motor Co. v. Ortiz, 592 U.S. 351, is about Ford Motor Co. too",
    ])
      expect(await named(said), said).toBe(true);
  });

  it("isn't an everyday word that's one, but for where it stands as a name", async () => {
    await rename("Target");
    await choose(bellhaven, false);
    for (const word of ["What is the target date for a response under Rule 12?", "The Target shall deliver its books at closing."]) expect(await named(word), word).toBe(false);
    for (const name of ["We act for Target LLC on this.", "To:\nTarget\n", "TARGET CORP., Plaintiff"]) expect(await named(name), name).toBe(true);
    const id = await newChat();
    expect((await ask(id, "What is the target date for a response under Rule 12?")).status).toBe(200);
    // A name that's no word of the language is one wherever it is.
    await rename("Bellhaven");
    expect(await named("what does bellhaven owe under the lease?")).toBe(true);
  });

  it("takes no longer in a long text, in capitals or without a space", async () => {
    await rename("Ford Motor Co.");
    await choose(bellhaven, false);
    const started = Date.now();
    for (const text of ["THE COURT OF APPEALS FOR THE SECOND CIRCUIT AND THE DISTRICT COURT, ".repeat(20_000), "ACGT".repeat(50_000), "Ford Motor Co. v. The Court of Appeals For The Second Circuit And The District, ".repeat(2_000)]) await named(text);
    expect(Date.now() - started).toBeLessThan(3_000);
  });
});

describe("what's found for an answer", () => {
  const event = "c0c00000-0000-4000-8000-0000000000c1";
  const other = "c0c00000-0000-4000-8000-0000000000c2";
  beforeAll(async () => {
    const at = new Date(Date.now() + 86_400_000 * 3);
    at.setUTCMinutes(0, 0, 0);
    const add = (id: string, title: string, matter: string | null, client: string | null) =>
      db.asServer((q) =>
        q.query("insert into public.events (id, workspace_id, title, kind, starts_at, ends_at, time_zone, organizer_id, created_by, matter_id, client_id) values ($1, $2, $3, 'meeting', $4, $5, 'America/New_York', $6, $6, $7, $8)", [
          id, SEED.firmId, title, at.toISOString(), new Date(at.getTime() + 3_600_000).toISOString(), SEED.people.dana, matter, client,
        ]),
      );
    await add(event, "Coverage call on the marina", contractDispute, bellhaven);
    await add(other, `Lunch about ${BELLHAVEN}`, null, null);
  });
  afterAll(() => db.asServer((q) => q.query("delete from public.events where id = any($1::uuid[])", [[event, other]])));

  it("holds no event, document, agreement or record of a client who declined, though the question never names them", async () => {
    const asked = [
      "Move my dentist appointment to Friday at 3",
      "In the Harbor lease document, change the rent to $5,000",
      "In the engagement agreement, change the title to Engagement letter",
      "Change the Bellhaven phone to 415-555-0199",
      "Tell the Bellhaven team the lease is signed",
    ];
    // Allowed, each finds what it's for.
    let seen = "";
    for (const q of asked) await ask(await newChat(), q);
    seen = given.join("\n");
    for (const theirs of ["Coverage call on the marina", "Harbor Road lease", BELLHAVEN]) expect(seen).toContain(theirs);
    await choose(bellhaven, false);
    given.length = 0;
    for (const q of asked) expect((await ask(await newChat(), q)).status, q).toBe(200);
    seen = given.join("\n");
    expect(given.length).toBeGreaterThan(0);
    for (const theirs of ["Coverage call on the marina", "Harbor Road lease", "$4,200", BELLHAVEN, "Lunch about"]) expect(seen).not.toContain(theirs);
  }, 60_000);

  it("doesn't say what a client is to the matter of one who declined", async () => {
    const ask1 = async () => {
      given.length = 0;
      const label = "Ridgeway Holdings LLC";
      const text = `Draft a short letter to ${label}`;
      const { status } = await ask(await newChat(), text, { chips: [chip("client", ridgeway, label, text)] });
      expect(status).toBe(200);
      return given.join("\n");
    };
    await db.asServer((q) => q.query("insert into public.matter_parties (workspace_id, matter_id, role, client_id) values ($1, $2, 'adverse_party', $3)", [SEED.firmId, contractDispute, ridgeway]));
    try {
      const { rows } = await db.asServer((q) => q.query<{ name: string }>("select name from public.matters where id = $1", [contractDispute]));
      expect(await ask1()).toContain(rows[0]!.name);
      await choose(bellhaven, false);
      expect(await ask1()).not.toContain(rows[0]!.name);
    } finally {
      await db.asServer((q) => q.query("delete from public.matter_parties where matter_id = $1 and client_id = $2", [contractDispute, ridgeway]));
    }
  }, 60_000);

  it("holds no answer of a chat whose own question names them, and passes on to the one before it", async () => {
    const first = await newChat();
    await ask(first, LANDLORD);
    const theirs = await newChat();
    await ask(theirs, LANDLORD);
    await db.asServer((q) => q.query("update public.messages set content = jsonb_set(content, '{text}', to_jsonb($2::text)) where conversation_id = $1 and role = 'user'", [theirs, `${LANDLORD} This is for ${BELLHAVEN}`]));
    const from = async (id: string) => (await ask(id, LAST)).events.flatMap((e) => (e.type === "recalled" ? [e.source.conversationId] : []));
    expect(await from(await newChat())).toEqual([theirs]);
    await choose(bellhaven, false);
    // The chat just made has no answer about it from the one before: only the first is left.
    await db.asServer((q) => q.query("delete from public.conversations where workspace_id = $1 and id <> all($2::uuid[])", [SEED.firmId, [first, theirs]]));
    const fresh = await newChat();
    expect(await from(fresh)).toEqual([first]);
    await refused(await newChat(), LAST, RECALL_DECLINED_COPY, { recall: [theirs] });
  }, 60_000);

  it("holds no file kept from before a client declined: it's taken out and asked for again, and read for their name then", async () => {
    const id = await newChat();
    const document = { name: "Notes.txt", text: `${BELLHAVEN} paid late in May.` };
    const about = "What does the brief say about the limitations period?";
    const files = chatFileStore(process.env) as MemoryFileStore;
    expect((await ask(id, about, { document })).status).toBe(200);
    const file = (await chatDocument(db, dana, id))!;
    expect(files.get(file.fileRef)).toBe(document.text);
    const again = async () => (await ask(id, about, { keepDocument: true })).events.filter((e) => e.type === "clarify").map((e) => e.question);
    // Nobody has declined, so it goes on being read.
    given.length = 0;
    expect(await again()).toEqual([]);
    expect(given.join("\n")).toContain(file.fileRef);
    expect((await chatDocument(db, dana, id))?.fileRef).toBe(file.fileRef);
    await choose(bellhaven, false);
    given.length = 0;
    expect(await again()).toEqual([DOCUMENT_GONE_COPY]);
    for (const said of given) {
      expect(said).not.toContain(file.fileRef);
      expect(said).not.toContain("paid late in May");
    }
    expect(await chatDocument(db, dana, id)).toBeNull();
    expect(files.get(file.fileRef)).toBeUndefined();
    await refused(id, about, namesDeclinedCopy(BELLHAVEN), { document });
  }, 60_000);

  describe("the files kept with the firm's chats", () => {
    const about = "What does the brief say about the limitations period?";
    const files = () => chatFileStore(process.env) as MemoryFileStore;
    let sam: MemberRow;
    /** A chat of `who`'s with a file kept, and the file's reference. */
    async function holding(who: MemberRow, text: string, minutes = 0) {
      member = who;
      const id = await newChat();
      expect((await ask(id, about, { document: { name: "Notes.txt", text } })).status).toBe(200);
      if (minutes) await later(id, minutes);
      await settled();
      member = dana;
      return { id, who, ref: (await chatDocument(db, who, id))!.fileRef };
    }
    /** As if it had been kept this many minutes later. */
    const later = (id: string, minutes: number) => db.asServer((q) => q.query("update public.conversation_documents set created_at = now() + make_interval(mins => $2) where conversation_id = $1", [id, minutes]));
    const save = (value: boolean | null, expected: boolean | null = null) => saveProperty({ object: "client", id: bellhaven, property: "ai_consent", expected, value });
    /** Out of the store, with the document's name still on the chat. */
    const out = async (chats: { id: string; who: MemberRow; ref: string }[]) => {
      for (const { id, who, ref } of chats) {
        expect(files().get(ref)).toBeUndefined();
        expect(await chatDocument(db, who, id)).toMatchObject({ name: "Notes.txt", gone: true });
      }
    };

    beforeAll(async () => {
      sam = (await memberOf(db, SEED.people.sam, SEED.firmId))!;
    });

    it("are taken out once Declined is saved on the client's page, whoever's chats they are, and asked for again", async () => {
      const chats = [await holding(dana, "Paid late in May."), await holding(sam, "Paid late in June.")];
      // Any other answer takes nothing out.
      for (const [value, expected] of [[true, null], [null, true]] as const) expect(await save(value, expected)).toMatchObject({ ok: true });
      await settled();
      for (const { ref } of chats) expect(files().get(ref)).toBeDefined();
      expect(await save(false)).toMatchObject({ ok: true, value: false });
      // Saving doesn't wait for it.
      for (const { ref } of chats) expect(files().get(ref)).toBeDefined();
      await settled();
      await out(chats);
      // The choice taken back doesn't bring a file back: it's asked for, then kept again.
      expect(await save(true, false)).toMatchObject({ ok: true });
      const { events } = await ask(chats[0]!.id, about, { keepDocument: true });
      expect(events.filter((e) => e.type === "clarify").map((e) => e.question)).toEqual([DOCUMENT_GONE_COPY]);
      expect(await chatDocument(db, dana, chats[0]!.id)).toBeNull();
      const again = await holding(dana, "Paid late in May.");
      expect(files().get(again.ref)).toBe("Paid late in May.");
    }, 60_000);

    it("go when Declined is saved on many at once, and when that is what an Undo puts back", async () => {
      const first = await holding(dana, "Paid late in May.");
      const target = { ids: [bellhaven] };
      expect(await bulkUpdate({ object: "client", target, property: "ai_consent", value: false })).toMatchObject({ ok: true, changed: 1 });
      await settled();
      await out([first]);
      const done = await bulkUpdate({ object: "client", target, property: "ai_consent", value: true });
      if (!done.ok) throw new Error(done.message);
      const second = await holding(sam, "Paid late in June.");
      await settled();
      expect(files().get(second.ref)).toBeDefined();
      expect(await bulkRevert({ object: "client", property: "ai_consent", value: true, undo: done.undo })).toMatchObject({ ok: true, count: 1 });
      await settled();
      await out([second]);
    }, 60_000);

    it("go when two clients are merged and the one kept has declined", async () => {
      const [keep, other] = ["d0d00000-0000-4000-8000-0000000000a1", "d0d00000-0000-4000-8000-0000000000a2"];
      for (const [id, name] of [[keep, "Tamsin Freight LLC"], [other, "Tamsin Freight"]])
        await db.asServer((q) => q.query("insert into public.clients (id, workspace_id, kind, name, created_by) values ($1, $2, 'organization', $3, $4)", [id, SEED.firmId, name, dana.userId]));
      const kept = await holding(sam, "Paid late in May.");
      await choose(other!, false);
      expect(await mergeRecords({ object: "client", keep: keep!, other: other!, take: ["ai_consent"] })).toMatchObject({ ok: true });
      await settled();
      await out([kept]);
      await db.asServer((q) => q.query("update public.clients set ai_consent = null where id = $1", [keep]));
    }, 60_000);

    it("go with anyone's next question when the choice was saved another way; one added since stays", async () => {
      const before = await holding(sam, "Paid late in May.");
      await choose(bellhaven, false);
      const since = await holding(dana, "Paid late in June.", 6);
      await out([before]);
      expect(files().get(since.ref)).toBe("Paid late in June.");
      expect((await ask(await newChat(), GENERAL)).status).toBe(200);
      await settled();
      expect((await chatDocument(db, dana, since.id))?.fileRef).toBe(since.ref);
    }, 60_000);

    it("are tried again when one can't be removed, and one already gone is left at that", async () => {
      const [stuck, gone, other] = [await holding(dana, "Paid late in May."), await holding(sam, "Paid late in June."), await holding(dana, "Paid late in July.")];
      const store = files();
      await store.remove(gone.ref);
      const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
      const remove = vi.spyOn(store, "remove").mockImplementation(async (ref) => {
        if (ref !== other.ref) throw new Error("the store is down");
        await MemoryFileStore.prototype.remove.call(store, ref);
      });
      try {
        await save(false);
        await settled();
        expect(files().get(stuck.ref)).toBeDefined();
        expect((await chatDocument(db, dana, stuck.id))?.gone).toBeUndefined();
        await out([gone, other]);
        expect(said).toHaveBeenCalledTimes(1);
        expect(JSON.stringify(said.mock.calls)).not.toContain(stuck.ref);
      } finally {
        remove.mockRestore();
        said.mockRestore();
      }
      await ask(await newChat(), GENERAL);
      await settled();
      await out([stuck]);
    }, 60_000);

    it("don't hold up a save or an answer when their removal can't be scheduled, and go the next time", async () => {
      const kept = await holding(sam, "Paid late in May.");
      const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
      schedules = false;
      try {
        expect(await save(false)).toMatchObject({ ok: true, value: false });
        const { status, events } = await ask(await newChat(), GENERAL);
        expect(status).toBe(200);
        expect(events.some((e) => e.type === "final")).toBe(true);
        expect(said).toHaveBeenCalledWith("Taking out the files kept from before a client's choice failed", expect.anything());
      } finally {
        schedules = true;
        said.mockRestore();
      }
      expect(files().get(kept.ref)).toBeDefined();
      await ask(await newChat(), GENERAL);
      await settled();
      await out([kept]);
    }, 60_000);

    it("go with a question that's refused too", async () => {
      const kept = await holding(sam, "Paid late in May.");
      await choose(bellhaven, false);
      await refused(await newChat(), `What does ${BELLHAVEN} owe?`, namesDeclinedCopy(BELLHAVEN));
      await settled();
      await out([kept]);
    }, 60_000);

    it("count as from before for as long as a question may have been running when the choice was saved", async () => {
      const [during, since] = [await holding(dana, "Paid late in May."), await holding(sam, "Paid late in June.")];
      await choose(bellhaven, false);
      await Promise.all([later(during.id, 4), later(since.id, 6)]);
      const asked = async ({ id, who }: typeof during) => {
        member = who;
        return (await ask(id, about, { keepDocument: true })).events.filter((e) => e.type === "clarify").map((e) => e.question);
      };
      expect(await asked(during)).toEqual([DOCUMENT_GONE_COPY]);
      expect(files().get(during.ref)).toBeUndefined();
      expect(await asked(since)).toEqual([]);
      await settled();
      expect(files().get(since.ref)).toBeDefined();
    }, 60_000);

    it("are kept anew when the same one is sent again after the choice, read for the client's name then", async () => {
      const { id, ref } = await holding(dana, "Paid late in May.");
      await choose(bellhaven, false);
      given.length = 0;
      expect((await ask(id, about, { document: { name: "Notes.txt", text: "Paid late in May." } })).status).toBe(200);
      const now = (await chatDocument(db, dana, id))!;
      expect(now.fileRef).not.toBe(ref);
      expect(files().get(ref)).toBeUndefined();
      expect(files().get(now.fileRef)).toBe("Paid late in May.");
      expect(given.join("\n")).not.toContain(ref);
    }, 60_000);

    it("keep their place on the list when a question finds the store down", async () => {
      const { id, ref } = await holding(dana, "Paid late in May.");
      await choose(bellhaven, false);
      const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
      const remove = vi.spyOn(files(), "remove").mockRejectedValue(new Error("the store is down"));
      try {
        const { events } = await ask(id, about, { keepDocument: true });
        expect(events.filter((e) => e.type === "clarify").map((e) => e.question)).toEqual([DOCUMENT_GONE_COPY]);
        await settled();
      } finally {
        remove.mockRestore();
        said.mockRestore();
      }
      expect((await chatDocument(db, dana, id))?.fileRef).toBe(ref);
      await removeFilesFromBeforeADecline(db, SEED.firmId, files());
      await out([{ id, who: dana, ref }]);
    }, 60_000);

    it("go by their own firm's clients, and only its own go", async () => {
      const [firm, client, theirs] = ["d0d00000-0000-4000-8000-0000000000f1", "d0d00000-0000-4000-8000-0000000000f2", "d0d00000-0000-4000-8000-0000000000f3"];
      const kept = await holding(dana, "Paid late in May.");
      const theirRef = await files().put("Another firm's.");
      await db.asServer(async (q) => {
        await q.query("insert into public.workspaces (id, name, kind, created_by) select $1, 'Another firm', w.kind, w.created_by from public.workspaces w where w.id = $2", [firm, SEED.firmId]);
        await q.query("insert into public.clients (id, workspace_id, kind, name, created_by) values ($1, $2, 'organization', 'Elsewhere LLC', $3)", [client, firm, dana.userId]);
        await q.query("insert into public.conversations (id, workspace_id, created_by) values ($1, $2, $3)", [theirs, firm, dana.userId]);
        await q.query("insert into public.conversation_documents (workspace_id, conversation_id, name, sha256, chars, file_ref, created_by) values ($1, $2, 'Theirs.txt', $3, 15, $4, $5)", [firm, theirs, "a".repeat(64), theirRef, dana.userId]);
      });
      // Their client declines: ours stays. Then ours does: theirs is gone already, and nothing else of theirs is touched.
      await choose(client!, false);
      await removeFilesFromBeforeADecline(db, SEED.firmId, files());
      expect(files().get(kept.ref)).toBeDefined();
      expect(files().get(theirRef)).toBeDefined();
      await choose(client!, null);
      await choose(bellhaven, false);
      await removeFilesFromBeforeADecline(db, firm!, files());
      expect(files().get(kept.ref)).toBeDefined();
      await removeFilesFromBeforeADecline(db, SEED.firmId, files());
      expect(files().get(theirRef)).toBeDefined();
      await out([kept]);
      // With chat off there is no store, and nothing is marked.
      const again = await holding(dana, "Paid late in July.");
      await removeFilesFromBeforeADecline(db, SEED.firmId, null);
      expect((await chatDocument(db, dana, again.id))?.fileRef).toBe(again.ref);
    }, 60_000);
  });

  it("tells nobody of a client behind a wall, by a chip that gives its record another kind", async () => {
    member = priya;
    await choose(ridgeway, false);
    const text = "Smith on this";
    // An id nobody has, and the id of the matter Priya can't open: the same answer for each.
    const answer = async (kind: string, id: string) => {
      const { status, error } = await ask(await newChat(), text, { chips: [chip(kind, id, "Smith", text)] });
      return { status, error };
    };
    for (const kind of ["event", "agreement", "message", "matter", "document"])
      expect(await answer(kind, ridgewayAcquisition), kind).toEqual(await answer(kind, "d0d00000-0000-4000-8000-0000000000d1"));
  });
});

describe("the chats that are a client's", () => {
  it("go by the client kept, once two are merged", async () => {
    const [kept, gone] = ["d0d00000-0000-4000-8000-0000000000e1", "d0d00000-0000-4000-8000-0000000000e2"];
    for (const [id, name] of [[kept, "Harlan Freight LLC"], [gone, "Harlan Freight"]]) await db.asServer((q) => q.query("insert into public.clients (id, workspace_id, kind, name, created_by) values ($1, $2, 'organization', $3, $4)", [id, SEED.firmId, name, dana.userId]));
    const id = await newChat({ kind: "client", clientId: gone });
    const how = async () => (await chatsOfClientsWhoDeclinedAi(db, SEED.firmId, [id])).get(id) ?? null;
    await choose(gone!, false);
    expect(await how()).toBe("filed");
    // As a merge leaves the two: one in the trash, and its page the other's.
    await db.asServer((q) => q.query("insert into public.record_merges (workspace_id, object, kept_id, merged_id, merged_name) values ($1, 'client', $2, $3, 'Harlan Freight')", [SEED.firmId, kept, gone]));
    await db.asServer((q) => q.query("update public.clients set deleted_at = now() where id = $1", [gone]));
    expect(await how()).toBeNull();
    await choose(kept!, false);
    expect(await how()).toBe("filed");
  });
});
