import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { ComposerDocument, ComposerNames } from "@/lib/smart/load";
import type { NameEntry } from "@/lib/smart/names";

/**
 * What the chat box may name (GET /api/composer/names) and read (GET /api/composer/documents/[id]), and what the server
 * makes of a question's names when it's sent (`namedInTurn`), against a local
 * Postgres with the real migrations, the seeded firm and row-level security: Priya is walled off from Ridgeway's
 * acquisition. What a wall hides reads exactly as what isn't there.
 */

let db: LocalDb;
let member: MemberRow | null = null;
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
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

const { GET: NAMES } = await import("@/app/api/composer/names/route");
const { GET: DOCUMENT } = await import("@/app/api/composer/documents/[id]/route");
const { ordinaryIn, saysPrivileged } = await import("./names");
const { ORDINARY } = await import("./ordinary");
const { readParts } = await import("./document");
const { cantReadCopy, emptyDocumentCopy, namedInTurn, TOO_LONG_TOGETHER_COPY } = await import("./turn");

const { dana, sam, priya } = SEED.people;
const { bellhaven, ridgeway } = SEED.clients;
const { contractDispute, ridgewayAcquisition } = SEED.matters;
const CLIENT_NAME = "Bellhaven Marine Supply Inc.";
const MATTER = "Bellhaven contract dispute";
const SECRET_MATTER = "Ridgeway acquisition review";
const id = (n: number) => `c0c00000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [AIDEN, MARK, SECRET_WITNESS, MEMO, TRASHED, SECRET, BLANK] = [1, 2, 3, 4, 5, 6, 7].map(id) as [string, string, string, string, string, string, string];

let dir: string;
let people: Record<"dana" | "sam" | "priya", MemberRow>;
const server = async (sql: string, params: unknown[] = []) => db.asServer((q) => q.query(sql, params));
const paragraph = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });
const heading = (level: number, text: string) => ({ type: "heading", attrs: { level }, content: [{ type: "text", text }] });
const MEMO_BODY = { type: "doc", content: [paragraph("Privileged and confidential"), heading(1, "Notice"), paragraph("Ten days."), heading(2, "How"), paragraph("In writing."), heading(1, "Cure"), paragraph("Thirty days.")] };

async function insertDoc(d: { id: string; client: string; matter: string; title: string; content: unknown; body: string; removed?: boolean }) {
  await server(
    `insert into public.documents (id, workspace_id, client_id, matter_id, title, owner_id, created_by, updated_by, body_text, content, deleted_at, deleted_by)
     values ($1, $2, $3, $4, $5, $6, $6, $6, $7, $8::jsonb, case when $9 then now() end, case when $9 then $6::uuid end)`,
    [d.id, SEED.firmId, d.client, d.matter, d.title, dana, d.body, JSON.stringify(d.content), d.removed === true],
  );
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-composer-names-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  const person = (pid: string, first: string, last: string, title: string | null, client: string | null) =>
    server("insert into public.people (id, workspace_id, first_name, last_name, title, client_id, created_by) values ($1, $2, $3, $4, $5, $6, $7)", [pid, SEED.firmId, first, last, title, client, dana]);
  await person(AIDEN, "Aiden", "Rigali", "Operations director", bellhaven);
  await person(MARK, "Mark", "Whitfield", null, null);
  await person(SECRET_WITNESS, "Wren", "Castellanos", null, null);
  const party = (matter: string, role: string, pid: string) => server("insert into public.matter_parties (workspace_id, matter_id, role, person_id, created_by) values ($1, $2, $3, $4, $5)", [SEED.firmId, matter, role, pid, dana]);
  await party(contractDispute, "opposing_counsel", MARK);
  await party(ridgewayAcquisition, "adverse_party", SECRET_WITNESS);
  await insertDoc({ id: MEMO, client: bellhaven, matter: contractDispute, title: "Notice memo", content: MEMO_BODY, body: "Privileged and confidential\nNotice\nTen days." });
  await insertDoc({ id: TRASHED, client: bellhaven, matter: contractDispute, title: "Old notice", content: MEMO_BODY, body: "Old", removed: true });
  await insertDoc({ id: SECRET, client: ridgeway, matter: ridgewayAcquisition, title: "Closing checklist", content: MEMO_BODY, body: "Not privileged" });
  await insertDoc({ id: BLANK, client: bellhaven, matter: contractDispute, title: "Blank letter", content: { type: "doc", content: [{ type: "paragraph" }] }, body: "" });
  const of = async (who: string) => (await memberOf(db, who, SEED.firmId))!;
  people = { dana: await of(dana), sam: await of(sam), priya: await of(priya) };
}, 60_000);
afterAll(async () => {
  await db?.close();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

const names = async (as: MemberRow | null, query = "", headers: HeadersInit = {}) => {
  member = as;
  return NAMES(new Request(`http://localhost/api/composer/names${query}`, { headers }));
};
const entries = async (as: MemberRow, query = "") => ((await (await names(as, query)).json()) as ComposerNames).entries;
const document = async (as: MemberRow | null, which: string) => {
  member = as;
  return DOCUMENT(new Request(`http://localhost/api/composer/documents/${which}`), { params: Promise.resolve({ id: which }) });
};
const find = (list: NameEntry[], which: string) => list.find((e) => e.id === which);

describe("the names the chat box knows", () => {
  it("are the member's own: colleagues, contacts, clients, matters and documents, and what each is", async () => {
    const res = await names(people.dana);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    const body = (await res.json()) as ComposerNames;
    expect(body).toMatchObject({ more: false, connected: [], invoices: true });
    expect(body.timeZone).toMatch(/\w+\/\w+/);
    expect(find(body.entries, dana)).toMatchObject({ kind: "person", member: true, you: true });
    expect(find(body.entries, sam)).toMatchObject({ kind: "person", member: true });
    expect(find(body.entries, sam)).not.toHaveProperty("you");
    expect(find(body.entries, AIDEN)).toMatchObject({ kind: "person", name: "Aiden Rigali", detail: `Operations director · ${CLIENT_NAME}`, clientId: bellhaven });
    expect(find(body.entries, MARK)).toMatchObject({ detail: expect.stringMatching(/^Opposing counsel · /), opposed: { role: "Opposing counsel", matter: MATTER } });
    expect(find(body.entries, bellhaven)).toMatchObject({ kind: "client", name: CLIENT_NAME });
    expect(find(body.entries, contractDispute)).toMatchObject({ kind: "matter", clientId: bellhaven, clientName: CLIENT_NAME, number: expect.stringMatching(/^\d{4}-/) });
    expect(find(body.entries, MEMO)).toMatchObject({ kind: "document", name: "Notice memo", matterId: contractDispute, privileged: true });
    expect(find(body.entries, SECRET)).not.toHaveProperty("privileged");
    expect(find(body.entries, TRASHED)).toBeUndefined();
  });

  it("leave out what a wall hides, and the part someone plays behind it", async () => {
    const list = await entries(people.priya);
    expect(find(list, ridgewayAcquisition)).toBeUndefined();
    expect(find(list, SECRET)).toBeUndefined();
    // The person is in the firm's address book; which matter they are against is not hers to know.
    expect(find(list, SECRET_WITNESS)?.opposed).toBeUndefined();
    expect(JSON.stringify(list)).not.toContain(SECRET_MATTER);
    expect(find(await entries(people.sam), SECRET_WITNESS)?.opposed).toMatchObject({ role: "Adverse party" });
  });

  it("are searched by what's typed after the @, by the same rules", async () => {
    expect((await entries(people.dana, "?q=rigal")).map((e) => e.id)).toEqual([AIDEN]);
    expect((await entries(people.dana, "?q=notice%20m")).map((e) => e.id)).toEqual([MEMO]);
    expect(await entries(people.priya, "?q=closing")).toEqual([]);
    expect(await entries(people.dana, "?q=%25")).toEqual([]);
    expect(await entries(people.dana, `?q=${"x".repeat(200)}`)).toEqual([]);
  });

  it("come with those of their words that are ordinary ones too, and a document's title says nothing of them", async () => {
    const named = (kind: NameEntry["kind"], name: string): NameEntry => ({ kind, id: name, name, detail: null });
    expect(ordinaryIn([named("client", "Superior Roofing LLC"), named("matter", "Hale personal injury"), named("person", "Mark Reyes")]).sort()).toEqual(["injury", "mark", "personal", "roofing", "superior"]);
    expect(ordinaryIn([named("document", "Superior lease"), named("chat", "Personal injury")])).toEqual([]);
    const { ordinary } = (await (await names(people.dana)).json()) as ComposerNames;
    // "Bellhaven contract dispute", and "Bellhaven" itself is nobody's word but theirs.
    expect(ordinary).toContain("contract");
    expect(ordinary).not.toContain("bellhaven");
    expect(new Set(ordinary).size).toBe(ordinary.length);
  });

  it("leave the names people have out of the ordinary words: \"dana\" is found in lower case too", () => {
    const people =
      "james mary robert patricia john jennifer michael linda david elizabeth william barbara richard susan joseph jessica thomas sarah charles karen daniel nancy lisa anthony sandra steven paul andrew kevin brian george " +
      "edward jason jeffrey laura ryan jacob amy eric anna larry emma scott helen ben samantha frank rachel patrick jerry adam henry peter kyle jeremy keith roger terry sean carl arthur jordan dana priya sam elena marcus aiden " +
      "johnson williams jones garcia miller davis rodriguez martinez wilson anderson taylor moore martin lee perez thompson harris clark lewis walker allen wright torres nguyen flores adams nelson baker carter mitchell roberts turner parker " +
      "cruz edwards collins reyes stewart morris murphy cook rogers morgan cooper bailey kelly howard ward cox gray bell hughes foster ross powell russell sullivan butler fisher graham west";
    // Those that are words as well need their capital, and "west" is one.
    expect(people.split(" ").filter((name) => ORDINARY.has(name))).toEqual(["west"]);
  });

  it("are nobody else's: a visitor is asked to sign in, and another site gets nothing", async () => {
    expect((await names(null)).status).toBe(401);
    expect((await names(people.dana, "", { "sec-fetch-site": "cross-site" })).status).toBe(403);
  });

  it("know a document that says it's privileged from one that says it isn't", () => {
    expect(saysPrivileged("PRIVILEGED & CONFIDENTIAL")).toBe(true);
    expect(saysPrivileged("Attorney-Client Communication")).toBe(true);
    expect(saysPrivileged("Attorney Work Product")).toBe(true);
    expect(saysPrivileged("This letter is not privileged.")).toBe(false);
    expect(saysPrivileged("Non-privileged production set")).toBe(false);
    expect(saysPrivileged("Dear Ms. Ortega")).toBe(false);
  });
});

describe("a document named in the chat box", () => {
  it("comes with its text and its parts, a heading's running to the next of its level", async () => {
    const body = (await (await document(people.dana, MEMO)).json()) as ComposerDocument;
    expect(body).toMatchObject({ id: MEMO, title: "Notice memo", words: 12 });
    expect(body.parts.map((p) => [p.title, p.level, body.text.slice(p.from, p.to).trim()])).toEqual([
      ["Notice", 1, "Notice\nTen days.\nHow\nIn writing."],
      ["How", 2, "How\nIn writing."],
      ["Cure", 1, "Cure\nThirty days."],
    ]);
  });

  it("answers the same for one in the trash, behind a wall, or never there", async () => {
    for (const [who, which] of [[people.dana, TRASHED], [people.priya, SECRET], [people.dana, id(99)], [people.dana, "nope"]] as const) {
      const res = await document(who, which);
      expect([which, res.status, await res.json()]).toEqual([which, 404, { error: "not_found" }]);
    }
    expect((await document(null, MEMO)).status).toBe(401);
  });

  it("reads one with no headings, and two of the same name, plainly", () => {
    expect(readParts({ type: "doc", content: [paragraph("One."), paragraph(""), paragraph("Two.")] })).toEqual({ text: "One.\nTwo.", parts: [] });
    expect(readParts({ type: "doc", content: [heading(1, "Terms"), paragraph("A"), heading(1, "Terms"), paragraph("B")] }).parts).toHaveLength(1);
  });
});

describe("what a question names", () => {
  type Chip = NonNullable<Parameters<typeof namedInTurn>[2]["chips"]>[number];
  type Read = NonNullable<Parameters<typeof namedInTurn>[2]["reads"]>[number];
  /** A question with chips on these words, in the order they stand in it. */
  const asking = (text: string, chips: Pick<Chip, "kind" | "id" | "label">[] = [], reads: Read[] = [], more: Partial<Chip> = {}) => ({
    text,
    mode: "quick" as const,
    slash: null,
    document: null,
    keepDocument: false,
    retry: false,
    chips: chips.map((c): Chip => ({ date: null, time: null, part: null, at: text.indexOf(c.label), ...c, ...more })),
    reads,
  });
  const read = (which: string, name: string, part: string | null = null): Read => ({ id: which, name, part });
  const ask = (as: MemberRow, turn: ReturnType<typeof asking>) => namedInTurn(db, as, turn);

  it("a question with none is the question, and asks the database nothing", async () => {
    const asMember = vi.spyOn(db, "asMember");
    const plain = { text: "What is a lien?", mode: "quick" as const, slash: null, document: null, keepDocument: false, retry: false };
    expect(await namedInTurn(db, people.dana, plain)).toEqual({ ok: true, turn: plain, documents: [], named: [] });
    expect(asMember).not.toHaveBeenCalled();
    asMember.mockRestore();
  });

  it("a document is read as it is now, by its own name: all of it, or one part", async () => {
    const got = await ask(people.dana, asking("What notice does Notice memo need?", [{ kind: "document", id: MEMO, label: "Notice memo" }], [read(MEMO, "An older title")]));
    expect(got).toMatchObject({ ok: true, documents: [{ name: "Notice memo", text: expect.stringContaining("Thirty days.") }], turn: { reads: [read(MEMO, "Notice memo")], chips: [{ id: MEMO }] } });
    // It's there to read: nothing more is said about it.
    expect(got.ok && got.named).toEqual([]);
    const part = await ask(people.dana, asking("And the cure?", [], [read(MEMO, "Notice memo, Cure", "Cure")]));
    expect(part).toMatchObject({ ok: true, documents: [{ name: "Notice memo, Cure", text: "Cure\nThirty days." }], turn: { reads: [read(MEMO, "Notice memo, Cure", "Cure")] } });
    // A heading that was renamed since: the whole of it, and it says so.
    const gone = await ask(people.dana, asking("And the cure?", [], [read(MEMO, "Notice memo, Remedy", "Remedy")]));
    expect(gone).toMatchObject({ ok: true, documents: [{ name: "Notice memo" }], turn: { reads: [read(MEMO, "Notice memo")] } });
  });

  it("one behind a wall, in the trash or never there refuses the question in the same words, and nothing of it is said", async () => {
    for (const [who, which] of [[people.priya, SECRET], [people.dana, TRASHED], [people.dana, id(99)]] as const) {
      const got = await ask(who, asking("Summarise it", [], [read(which, "That file")]));
      expect([which, got]).toEqual([which, { ok: false, status: 404, message: cantReadCopy("That file") }]);
    }
    expect(await ask(people.dana, asking("Summarise it", [], [read(BLANK, "Blank letter")]))).toEqual({ ok: false, status: 400, message: emptyDocumentCopy("Blank letter") });
  });

  it("no more is read together than one file may hold", async () => {
    const text = "Summarise it";
    const attached = { name: "brief.txt", text: "x".repeat(4 * 1024 * 1024 - text.length) };
    expect(await ask(people.dana, { ...asking(text, [], [read(MEMO, "Notice memo")]), document: attached } as never)).toEqual({ ok: false, status: 413, message: TOO_LONG_TOGETHER_COPY });
  });

  it("each name comes with who or what it is, from the firm's own records, and no address", async () => {
    const text = "Email Mark Whitfield and Aiden Rigali with Sam Reyes about Notice memo, Bellhaven contract dispute and Bellhaven Marine Supply Inc.";
    const got = await ask(
      people.dana,
      asking(text, [
        { kind: "person", id: MARK, label: "Mark Whitfield" },
        { kind: "person", id: AIDEN, label: "Aiden Rigali" },
        { kind: "person", id: sam, label: "Sam Reyes" },
        { kind: "document", id: MEMO, label: "Notice memo" },
        { kind: "matter", id: contractDispute, label: MATTER },
        { kind: "client", id: bellhaven, label: CLIENT_NAME },
      ]),
    );
    if (!got.ok) throw new Error(got.message);
    expect(Object.fromEntries(got.named.map((n) => [n.name, n.is]))).toEqual({
      "Mark Whitfield": `Opposing counsel, ${MATTER}`,
      "Aiden Rigali": `Operations director, ${CLIENT_NAME}`,
      "Sam Reyes": "Attorney at this firm",
      "Notice memo": "a document of this firm that is only named here: its text isn't included",
      [MATTER]: expect.stringMatching(new RegExp(`^matter \\d{4}-\\d{4}, for ${CLIENT_NAME.replace(".", "\\.")}$`)),
      [CLIENT_NAME]: "a client of this firm",
    });
    expect(JSON.stringify(got.named)).not.toContain("@");
    // A colleague is marked as one by the server, whatever was sent.
    expect(got.turn.chips!.filter((c) => c.member).map((c) => c.label)).toEqual(["Sam Reyes"]);
    expect(got.turn).not.toHaveProperty("reads");
  });

  it("a name the member can't see, or one that isn't where it says, stays as the words it stands on", async () => {
    const text = "What is new in Ridgeway acquisition review, Closing checklist and Notice memo?";
    const got = await ask(
      people.priya,
      asking(text, [
        { kind: "matter", id: ridgewayAcquisition, label: SECRET_MATTER },
        { kind: "document", id: SECRET, label: "Closing checklist" },
        { kind: "document", id: MEMO, label: "Notice memo" },
        { kind: "client", id: "not-an-id", label: "What" },
      ]),
    );
    expect(got.ok && got.turn.chips!.map((c) => c.label)).toEqual(["Notice memo"]);
    expect(got.ok && got.named.map((n) => n.name)).toEqual(["Notice memo"]);
    expect(got.ok && got.turn.text).toBe(text);
    const moved = await ask(people.dana, asking(text, [{ kind: "document", id: MEMO, label: "Notice memo" }], [], { at: 3 }));
    expect(moved.ok && moved.turn).not.toHaveProperty("chips");
  });

  it("a day comes as the day it is; a case, an app and a chat keep their place and say nothing", async () => {
    const day = await ask(people.dana, asking("Meet Friday at 10", [{ kind: "date", id: null, label: "Friday at 10" }], [], { date: "2026-12-25", time: "10:00" }));
    expect(day.ok && day.named).toEqual([{ name: "Friday at 10", is: "2026-12-25 at 10:00" }]);
    const rest = await ask(people.dana, asking("Email what 410 U.S. 113 says in Rent questions", [{ kind: "app", id: null, label: "Email" }, { kind: "case", id: null, label: "410 U.S. 113" }, { kind: "chat", id: id(50), label: "Rent questions" }]));
    expect(rest.ok && rest.turn.chips!.map((c) => c.label)).toEqual(["Email", "410 U.S. 113", "Rent questions"]);
    expect(rest.ok && rest.named).toEqual([]);
  });
});
