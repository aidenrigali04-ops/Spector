import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { NoRecordingError, type StructuredModel } from "@spector/brain";
import { correctRecordPageText, fileRecord, finishRecordProcessing, keepPrintedPage, memberOf, openLocalDb, SEED, seedLocalFirm, typeInRecordPage, writeRecordPages, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { FillAnswer } from "@/lib/review-fill";
import { AI_DECLINED_COPY, namesDeclinedCopy } from "../ai/consent";

/**
 * Fill with Spector in a review table, through its route (/api/review-tables/[id]/fill), and what a person does with a
 * suggestion. Against a local Postgres with the real migrations and the seeded firm, answering from recordings: never a
 * paid call. Dana and Sam are on the walled Ridgeway acquisition; Priya isn't.
 */

let db: LocalDb;
let member: MemberRow | null = null;
/** What the model was given, call by call, and what happens while it reads. */
const asked: string[] = [];
let meanwhile: (() => Promise<unknown>) | null = null;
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
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined, set: () => {} }) }));
vi.mock("@spector/brain", async (importActual) => {
  const actual = await importActual<typeof import("@spector/brain")>();
  return {
    ...actual,
    tablesFixtureModel: (): StructuredModel => {
      const model = actual.tablesFixtureModel();
      return {
        generate: async (req) => {
          asked.push(JSON.stringify(req.user));
          await meanwhile?.();
          return model.generate(req);
        },
      };
    },
  };
});

const { POST } = await import("@/app/api/review-tables/[id]/fill/route");
const actions = await import("@/app/(paper)/(app)/review-tables/actions");
const { getReviewTableOn } = await import("./queries");
const { suggestionsOn } = await import("./suggestions");
const { asViewer } = await import("@/server/sql");
const { reviewCsv, reviewExportRows } = await import("@/lib/review-export");

const ORIGIN = "http://localhost:3000";
const { dana, sam, priya } = SEED.people;
const firmId = SEED.firmId;
const matter = SEED.matters.ridgewayAcquisition;
const LAW = "This Agreement is governed by the laws of the State of Delaware";
const PAGE = `Supply agreement. ${LAW}. Either party may leave on sixty (60) days' written notice.`;
let dir: string;
let people: Record<"dana" | "sam" | "priya", MemberRow>;
const as = (who: keyof typeof people | null) => {
  member = who ? people[who] : null;
};
const server = <T = { id: string }>(sql: string, params: unknown[] = []) => db.asServer((q) => q.query<T & Record<string, unknown>>(sql, params)).then((r) => r.rows as T[]);
const logged = async () => Number((await server<{ n: number }>("select count(*)::int as n from public.ai_work_log where purpose = 'review_tables_fill'"))[0]!.n);

let count = 0;
type Page = Parameters<typeof writeRecordPages>[2][number];
/** A record on the matter with these pages, read to its end. */
async function record(pages: (string | Page)[], ready = true) {
  const filed = await fileRecord(db, { userId: dana, firmId }, matter, { name: `Contract ${++count}.pdf`, sha256: (++count).toString(16).padStart(64, "0"), bytes: 1000 });
  if (filed.outcome !== "filed") throw new Error(filed.outcome);
  await server("update public.evidence_files set status = 'processing' where id = $1", [filed.id]);
  await writeRecordPages(db, filed.id, pages.map((p, i) => (typeof p === "string" ? { pageNo: i + 1, text: p, textSource: "layer", quality: "ok" } : p)));
  if (ready) await finishRecordProcessing(db, filed.id);
  return { id: filed.id };
}
/** A table over these records, asking each of these. */
async function made(files: string[], questions: [string, "text" | "yes_no" | "date" | "number" | "choice", string[]?][] = [["What is the governing law?", "text"]]) {
  as("dana");
  const table = await actions.createReviewTable({ matterId: matter, name: `Fill ${++count}` });
  if (!table.ok) throw new Error(table.message);
  for (const [question, answerType, choices] of questions) expect(await actions.addReviewQuestion(table.id, { question, answerType, choices: choices ?? null })).toMatchObject({ ok: true });
  expect(await actions.addReviewDocuments(table.id, files)).toMatchObject({ ok: true });
  const t = (await read(table.id))!;
  return { id: table.id, rows: t.documents.map((d) => d.id), columns: t.questions.map((q) => q.id) };
}
const read = (id: string) => asViewer((q, v) => getReviewTableOn(q, v.firm.id, id));
const suggested = (id: string) => asViewer((q, v) => suggestionsOn(q, v.firm.id, id));

const ask = async (table: string, body: object, headers: Record<string, string> = { origin: ORIGIN }) => {
  const res = await POST(
    new Request(`${ORIGIN}/api/review-tables/${table}/fill`, { method: "POST", headers: { host: "localhost:3000", ...headers }, body: JSON.stringify(body) }),
    { params: Promise.resolve({ id: table }) } as never,
  );
  return { status: res.status, cache: res.headers.get("cache-control"), body: (await res.json()) as FillAnswer & { error?: string } };
};
/** One cell asked for, and its suggestion. */
const one = async (t: { id: string; rows: string[]; columns: string[] }, again = false) => {
  const got = await ask(t.id, { row: t.rows[0], columns: [t.columns[0]], again });
  if (got.body.status !== "read") throw new Error(JSON.stringify(got));
  return { ...got.body, suggestion: got.body.suggestions[0] };
};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-table-fill-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  people = { dana: (await memberOf(db, dana, firmId))!, sam: (await memberOf(db, sam, firmId))!, priya: (await memberOf(db, priya, firmId))! };
}, 180_000);
afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => {
  vi.stubEnv("SPECTOR_FIXTURE_MODE", "true");
  asked.length = 0;
  meanwhile = null;
  as("dana");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("what Spector suggests for a document", () => {
  it("is kept beside its passage, in one call, and answers no cell", async () => {
    const t = await made([(await record([PAGE])).id], [["What is the governing law?", "text"], ["What is the notice period?", "number"], ["Who signed for the buyer?", "text"]]);
    const before = await logged();
    const { status, cache, body } = await ask(t.id, { row: t.rows[0], columns: t.columns });
    expect([status, cache]).toEqual([200, "private, no-store"]);
    if (body.status !== "read") throw new Error(JSON.stringify(body));
    const of = (i: number) => body.suggestions.find((s) => s.columnId === t.columns[i])!;
    expect(of(0)).toMatchObject({ status: "suggested", answer: "Delaware", askedByName: "Dana Okafor", outdated: false, reading: false, pagesRead: [1], pagesPoor: [], pagesTotal: 1 });
    expect(of(0).source).toMatchObject({ pageNo: 1, quote: LAW, revision: 1, typed: false });
    expect(PAGE.slice(of(0).source!.start, of(0).source!.end)).toBe(LAW);
    expect(of(1)).toMatchObject({ status: "suggested", answer: "60" });
    expect(of(2)).toMatchObject({ status: "not_found", answer: null, source: null, pagesRead: [1], pagesTotal: 1 });
    expect(body.unchecked).toEqual([]);
    expect([asked.length, await logged()]).toEqual([1, before + 1]);
    // Nothing that counts or exports answers has one.
    const table = (await read(t.id))!;
    expect(table.cells).toEqual([]);
    expect(reviewCsv(reviewExportRows(table, ORIGIN, "America/New_York"))).not.toContain("Delaware");
    expect(await suggested(t.id)).toHaveLength(3);
  });

  it("isn't asked for twice, or where somebody has answered", async () => {
    const t = await made([(await record([PAGE])).id], [["What is the governing law?", "text"], ["What is the notice period?", "number"]]);
    expect(await actions.saveReviewCell(t.rows[0]!, t.columns[1]!, "30")).toMatchObject({ ok: true });
    const first = await one({ ...t, columns: [t.columns[0]!] });
    as("sam");
    const { body } = await ask(t.id, { row: t.rows[0], columns: t.columns });
    expect(body).toMatchObject({ status: "read", suggestions: [{ id: first.suggestion!.id, askedByName: "Dana Okafor" }], unchecked: [] });
    expect(asked).toHaveLength(1);
    expect(asked[0]).not.toContain("notice period");
  });

  it("is asked for once when two people press together", async () => {
    const t = await made([(await record([PAGE])).id]);
    let second: Awaited<ReturnType<typeof ask>> | undefined;
    meanwhile = async () => {
      meanwhile = null;
      as("sam");
      second = await ask(t.id, { row: t.rows[0], columns: t.columns });
    };
    await ask(t.id, { row: t.rows[0], columns: t.columns });
    expect(asked).toHaveLength(1);
    expect(second!.body).toMatchObject({ status: "read", suggestions: [{ status: "asked", reading: true, askedByName: "Dana Okafor" }] });
  });

  it("says which pages it's from when a document is read in part", async () => {
    const t = await made([(await record([PAGE, "x".repeat(100_000), "y".repeat(100_000)])).id], [["Who signed for the buyer?", "text"]]);
    expect((await one(t)).suggestion).toMatchObject({ status: "not_found", pagesRead: [1, 2], pagesTotal: 3 });
  });

  it("gives the number printed on its page once it's known, and isn't out of date for it", async () => {
    const file = await record([PAGE]);
    const t = await made([file.id]);
    expect((await one(t)).suggestion).toMatchObject({ source: { pageNo: 1, printedPage: null } });
    const page = (await server("select id from public.evidence_pages where file_id = $1", [file.id]))[0]!;
    expect(await keepPrintedPage(db, page.id, "SMITH 000123")).toBe(true);
    const [now] = await suggested(t.id);
    expect(now).toMatchObject({ source: { pageNo: 1, printedPage: "SMITH 000123" }, outdated: false });
    expect(await actions.acceptReviewSuggestion(now!.id)).toMatchObject({ ok: true, cell: { source: { pageNo: 1, printedPage: "SMITH 000123", stale: false } } });
  });

  it("isn't in a page nobody could read, until a person types it in: then what wasn't found is asked for again", async () => {
    const file = await record([
      "Please find the signed copies enclosed.",
      { pageNo: 2, text: "", textSource: "none", quality: "unreadable", qualityReason: "Too dark to read" },
    ]);
    const t = await made([file.id]);
    expect((await one(t)).suggestion).toMatchObject({ status: "not_found", outdated: false, pagesRead: [1], pagesPoor: [2], pagesTotal: 2 });
    const page = (await server("select id from public.evidence_pages where file_id = $1 and page_no = 2", [file.id]))[0]!;
    expect(await typeInRecordPage(db, { userId: dana, firmId }, { pageId: page.id, revision: 1, text: PAGE })).toBe("saved");
    expect(await suggested(t.id)).toMatchObject([{ status: "not_found", outdated: true }]);
    const { suggestion } = await one(t);
    // Typed by a person isn't read poorly, and it's said.
    expect(suggestion).toMatchObject({ status: "suggested", answer: "Delaware", source: { pageNo: 2, typed: true }, pagesRead: [1, 2], pagesPoor: [], outdated: false });
    expect(asked).toHaveLength(2);
    expect(await actions.acceptReviewSuggestion(suggestion!.id)).toMatchObject({ ok: true, cell: { answer: "Delaware", source: { pageNo: 2, typed: true, stale: false } } });
  });

  it("is left out when the page changed while it was read", async () => {
    const file = await record([PAGE]);
    const t = await made([file.id]);
    meanwhile = async () => {
      const page = (await server("select id from public.evidence_pages where file_id = $1", [file.id]))[0]!;
      await correctRecordPageText(db, { userId: dana, firmId }, { pageId: page.id, revision: 1, text: PAGE.replace("Delaware", "Ohio"), reason: "Misread" });
    };
    const got = await one(t);
    expect([got.suggestions, got.unchecked]).toEqual([[], t.columns]);
  });
});

describe("what isn't read", () => {
  it("a question, or a choice of one, that names a client who declined AI use, until it's changed; what a document mentions is read", async () => {
    const mentions = await record([`${PAGE} Notices go to Bellhaven Foods.`]);
    const t = await made([mentions.id], [["What is the governing law?", "text"], ["What does it owe Bellhaven Foods?", "text"], ["Who pays?", "choice", ["Bellhaven Foods", "Ridgeway"]]]);
    const name = (await server<{ name: string }>("select name from public.clients where id = $1", [SEED.clients.bellhaven]))[0]!.name;
    await server("update public.clients set name = 'Bellhaven Foods', ai_consent = false where id = $1", [SEED.clients.bellhaven]);
    try {
      const before = await logged();
      for (const column of t.columns.slice(1))
        expect(await ask(t.id, { row: t.rows[0], columns: [column] })).toMatchObject({ status: 403, body: { error: namesDeclinedCopy("Bellhaven Foods") } });
      // Nothing was asked, and nothing is left claimed.
      expect([asked.length, await logged(), await suggested(t.id)]).toEqual([0, before, []]);
      expect((await one(t)).suggestion).toMatchObject({ status: "suggested", answer: "Delaware" });
    } finally {
      await server("update public.clients set name = $2, ai_consent = null where id = $1", [SEED.clients.bellhaven, name]);
    }
  });

  it("a table for a client who declined", async () => {
    const t = await made([(await record([PAGE])).id]);
    await server("update public.clients set ai_consent = false where id = (select client_id from public.matters where id = $1)", [matter]);
    try {
      expect(await ask(t.id, { row: t.rows[0], columns: t.columns })).toMatchObject({ status: 403, body: { error: AI_DECLINED_COPY } });
    } finally {
      await server("update public.clients set ai_consent = null where id = (select client_id from public.matters where id = $1)", [matter]);
    }
    expect([asked.length, await suggested(t.id)]).toEqual([0, []]);
  });

  it("a record that isn't read to its end: what's there so far would pass for all of it", async () => {
    const file = await record([PAGE], false);
    const t = await made([file.id]);
    expect((await ask(t.id, { row: t.rows[0], columns: t.columns })).body).toEqual({ status: "not_ready" });
    await server("update public.evidence_files set status = 'failed', failure = 'It stopped' where id = $1", [file.id]);
    expect((await ask(t.id, { row: t.rows[0], columns: t.columns })).body).toEqual({ status: "not_ready" });
    expect([asked.length, await suggested(t.id)]).toEqual([0, []]);
  });

  it("a document with no text, or one left out of the review", async () => {
    const t = await made([(await record([])).id, (await record([PAGE])).id]);
    expect((await ask(t.id, { row: t.rows[0], columns: t.columns })).body).toEqual({ status: "no_text" });
    expect(await actions.excludeReviewRow(t.rows[1]!, "A duplicate")).toMatchObject({ ok: true });
    expect((await ask(t.id, { row: t.rows[1], columns: t.columns })).body).toMatchObject({ status: "read", suggestions: [] });
    expect([asked.length, await suggested(t.id)]).toEqual([0, []]);
  });

  it("anything, for someone who may not ask", async () => {
    const t = await made([(await record([PAGE])).id]);
    const body = { row: t.rows[0], columns: t.columns };
    expect((await ask(t.id, body, { origin: "https://elsewhere.example" })).status).toBe(403);
    expect((await ask(t.id, { ...body, columns: [] })).status).toBe(400);
    expect((await ask(t.id, { row: t.rows[0], columns: [t.columns[0], t.rows[0]], again: true })).status).toBe(400);
    expect((await ask("not-a-table", body)).status).toBe(400);
    as(null);
    expect((await ask(t.id, body)).status).toBe(401);
    // A table behind the wall answers as one that isn't there.
    as("priya");
    const walled = await ask(t.id, body);
    expect(walled).toEqual(await ask("5eed0000-0000-4000-8000-0000000fffff", body));
    expect(walled.status).toBe(404);
    as("dana");
    const other = await made([(await record([PAGE])).id]);
    expect((await ask(other.id, body)).status).toBe(404);
    vi.stubEnv("SPECTOR_FIXTURE_MODE", "");
    vi.stubEnv("SPECTOR_AI_FEATURES", "");
    expect((await ask(t.id, body)).status).toBe(404);
    expect([asked.length, await suggested(t.id)]).toEqual([0, []]);
  });

  it("a question that has a newer version", async () => {
    const t = await made([(await record([PAGE])).id]);
    expect(await actions.editReviewQuestion(t.columns[0]!, { question: "Whose law governs?", answerType: "text", choices: null })).toMatchObject({ ok: true });
    expect((await ask(t.id, { row: t.rows[0], columns: t.columns })).status).toBe(409);
    expect(asked).toHaveLength(0);
  });

  it("a document whose call fails: what was there stays, and it can be asked again", async () => {
    const t = await made([(await record([PAGE])).id]);
    const was = (await one(t)).suggestion!;
    meanwhile = async () => {
      throw new NoRecordingError();
    };
    expect((await ask(t.id, { row: t.rows[0], columns: t.columns, again: true })).status).toBe(422);
    expect(await suggested(t.id)).toEqual([was]);
    meanwhile = null;
    expect((await one(t, true)).suggestion).toMatchObject({ status: "suggested", answer: "Delaware" });
  });
});

describe("a suggestion, when a person decides", () => {
  it("becomes their answer, not yet reviewed, with its source and where it began", async () => {
    const t = await made([(await record([PAGE])).id]);
    const { suggestion } = await one(t);
    as("sam");
    const got = await actions.acceptReviewSuggestion(suggestion!.id);
    expect(got).toMatchObject({
      ok: true,
      taken: false,
      cell: { answer: "Delaware", answeredByName: "Sam Reyes", review: null, source: { pageNo: 1, quote: LAW, stale: false }, began: { answer: "Delaware", byName: "Sam Reyes" } },
    });
    expect(await suggested(t.id)).toEqual([]);
    expect(await actions.acceptReviewSuggestion(suggestion!.id)).toMatchObject({ ok: true, taken: true });
  });

  it("is found, accepted and up to date on a page with emoji before its passage", async () => {
    const page = `Sam \u{1F44D}\u{1F3FD}: signed! \u{1F389} ${PAGE}`;
    const t = await made([(await record([page])).id]);
    const { suggestion, unchecked } = await one(t);
    expect(unchecked).toEqual([]);
    expect(suggestion).toMatchObject({ status: "suggested", answer: "Delaware", outdated: false, source: { quote: LAW } });
    expect(page.slice(suggestion!.source!.start, suggestion!.source!.end)).toBe(LAW);
    expect(await actions.acceptReviewSuggestion(suggestion!.id)).toMatchObject({ ok: true, taken: false, cell: { source: { quote: LAW, stale: false } } });
    const { source } = (await read(t.id))!.cells[0]!;
    expect(source).toMatchObject({ quote: LAW, stale: false });
    expect(page.slice(source!.start, source!.end)).toBe(LAW);
  });

  it("can be changed first, and the answer still says how it began", async () => {
    const t = await made([(await record([PAGE])).id]);
    const { suggestion } = await one(t);
    expect(await actions.acceptReviewSuggestion(suggestion!.id, "State of Delaware")).toMatchObject({ ok: true, cell: { answer: "State of Delaware", began: { answer: "Delaware" } } });
    // Answered afresh by hand, it's a person's own.
    expect(await actions.clearReviewCell(t.rows[0]!, t.columns[0]!)).toEqual({ ok: true });
    expect(await suggested(t.id)).toMatchObject([{ status: "cleared", answer: "Delaware" }]);
    expect(await actions.saveReviewCell(t.rows[0]!, t.columns[0]!, "New York")).toMatchObject({ ok: true, cell: { answer: "New York", began: null } });
  });

  it("gives way to an answer somebody typed meanwhile", async () => {
    const t = await made([(await record([PAGE])).id]);
    const { suggestion } = await one(t);
    as("sam");
    await actions.saveReviewCell(t.rows[0]!, t.columns[0]!, "New York");
    as("dana");
    expect(await actions.acceptReviewSuggestion(suggestion!.id)).toMatchObject({ ok: true, taken: true, cell: { answer: "New York", answeredByName: "Sam Reyes", began: null } });
  });

  it("isn't accepted when its passage has left the page, or it was asked for again", async () => {
    const file = await record([PAGE]);
    const t = await made([file.id]);
    const { suggestion } = await one(t);
    const page = (await server("select id from public.evidence_pages where file_id = $1", [file.id]))[0]!;
    await correctRecordPageText(db, { userId: dana, firmId }, { pageId: page.id, revision: 1, text: PAGE.replace("Delaware", "Ohio"), reason: "Misread" });
    expect(await suggested(t.id)).toMatchObject([{ id: suggestion!.id, outdated: true }]);
    expect(await actions.acceptReviewSuggestion(suggestion!.id)).toEqual({ ok: false, message: "The page no longer has this passage. Ask Spector again." });
    // A press on the column asks again, and finds it gone.
    expect((await one(t)).suggestion).toMatchObject({ status: "not_found" });
    expect(await actions.acceptReviewSuggestion(suggestion!.id)).toMatchObject({ ok: false, message: expect.stringContaining("Reload") });
    expect(asked).toHaveLength(2);
  });

  it("stays dismissed on a press for the column, and comes back when it's undone or asked for", async () => {
    const t = await made([(await record([PAGE])).id]);
    const { suggestion } = await one(t);
    expect(await actions.dismissReviewSuggestion(suggestion!.id)).toEqual({ ok: true });
    expect((await one(t)).suggestion).toMatchObject({ status: "dismissed" });
    expect(asked).toHaveLength(1);
    expect(await actions.dismissReviewSuggestion(suggestion!.id, true)).toEqual({ ok: true });
    expect(await suggested(t.id)).toMatchObject([{ status: "suggested", answer: "Delaware" }]);
    await actions.dismissReviewSuggestion(suggestion!.id);
    expect((await one(t, true)).suggestion).toMatchObject({ status: "suggested", answer: "Delaware" });
    expect(asked).toHaveLength(2);
  });

  it("is asked for again in a cell whose accepted answer was cleared, and not by a press for the column", async () => {
    const t = await made([(await record([PAGE])).id]);
    await actions.acceptReviewSuggestion((await one(t)).suggestion!.id);
    await actions.clearReviewCell(t.rows[0]!, t.columns[0]!);
    expect((await one(t)).suggestion).toMatchObject({ status: "cleared" });
    expect(asked).toHaveLength(1);
    expect((await one(t, true)).suggestion).toMatchObject({ status: "suggested", answer: "Delaware" });
  });

  it("isn't there for someone outside the wall", async () => {
    const t = await made([(await record([PAGE])).id]);
    const { suggestion } = await one(t);
    as("priya");
    expect(await actions.acceptReviewSuggestion(suggestion!.id)).toMatchObject({ ok: false });
    expect(await actions.dismissReviewSuggestion(suggestion!.id)).toMatchObject({ ok: false });
    as("dana");
    expect(await suggested(t.id)).toMatchObject([{ status: "suggested" }]);
  });
});
