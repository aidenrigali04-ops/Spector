import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { OrderDatesRead } from "@spector/core";
import { memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AI_DECLINED_COPY } from "../ai/consent";
import { AI_LIMIT_COPY } from "../ai/run";

/**
 * The dates in a matter's document (/api/calendar/order-dates), and an order prepared from them, against a local Postgres
 * with the real migrations and the seeded firm, answering from recordings: never a paid call. Dana owns the firm; Priya
 * is walled off Ridgeway. What's kept of an answer is proven in packages/brain/src/features/calendar/dates.test.ts.
 */

let db: LocalDb;
let member: MemberRow | null = null;
vi.mock("next/cache", () => ({ refresh: () => {} }));
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/member")>();
  return { ...actual, currentMember: async () => member, requireMember: async () => member };
});
const limit = vi.hoisted(() => ({ refused: null as { status: number } | null }));
vi.mock("@/lib/chat-server", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/chat-server")>();
  return { ...actual, turnRefusal: async (...args: Parameters<typeof actual.turnRefusal>) => limit.refused ?? actual.turnRefusal(...args) };
});
/** What the model was given, whichever recording answers. */
const prompts: string[] = [];
vi.mock("@spector/brain", async (importActual) => {
  const actual = await importActual<typeof import("@spector/brain")>();
  return {
    ...actual,
    calendarFixtureModel: () => {
      const model = actual.calendarFixtureModel();
      const generate = model.generate.bind(model);
      model.generate = (req) => {
        prompts.push(actual.userText(req.user));
        return generate(req);
      };
      return model;
    },
  };
});
const { POST } = await import("@/app/api/calendar/order-dates/route");
const { prepareScheduleChange } = await import("@/app/(paper)/(app)/calendar/orders/actions");
const { matterDocumentsOn } = await import("./order-dates");
const { matterOrders } = await import("./orders");
const { asViewer } = await import("../sql");

const ORIGIN = "http://localhost:3000";
const { dana, priya } = SEED.people;
const { contractDispute, ridgewayAcquisition } = SEED.matters;
const YEAR = new Date().getUTCFullYear() + 1;
const LINES = [`1. The hearing on summary judgment is moved to March 4, ${YEAR}, at 9:30 a.m.`, `2. Expert rebuttal reports are due April 5, ${YEAR}.`, `3. A mediation will be held on May 6, ${YEAR}.`];
const PAGE = `AMENDED SCHEDULING ORDER\n\n${LINES.join("\n")}\n\nSo ordered, January 5, ${YEAR - 2}.`;
let dir: string;
let people: Record<"dana" | "priya", MemberRow>;
let order: string;
let walled: string;
const as = (who: keyof typeof people) => {
  member = people[who];
};
const server = <T>(sql: string, params: unknown[] = []) => db.asServer(async (q) => (await q.query<T & Record<string, unknown>>(sql, params)).rows as T[]);
const ask = async (body: unknown, headers: Record<string, string> = { origin: ORIGIN }) => {
  const res = await POST(new Request(`${ORIGIN}/api/calendar/order-dates`, { method: "POST", headers: { host: "localhost:3000", ...headers }, body: JSON.stringify(body) }));
  return { status: res.status, cache: res.headers.get("cache-control"), body: (await res.json()) as OrderDatesRead & { error?: string } };
};
const document = async (matter: string, name: string, pages: { text: string; quality?: string }[], status = "ready") => {
  const [file] = await server<{ id: string }>(
    `insert into public.evidence_files (matter_id, name, sha256, bytes, content_type, storage_path, uploaded_by, status, page_count)
     values ($1, $2, encode(sha256(convert_to(gen_random_uuid()::text, 'UTF8')), 'hex'), 1000, 'application/pdf', '', $3, 'processing', $4) returning id`,
    [matter, name, dana, pages.length],
  );
  for (const [i, p] of pages.entries())
    await server(
      `insert into public.evidence_pages (file_id, workspace_id, matter_id, page_no, text, text_source, quality)
       select id, workspace_id, matter_id, $2, $3, 'layer', $4 from public.evidence_files where id = $1`,
      [file!.id, i + 1, p.text, p.quality ?? "ok"],
    );
  await server("update public.evidence_files set status = $2 where id = $1", [file!.id, status]);
  return file!.id;
};
const calls = async () => Number((await server<{ n: string }>("select count(*) as n from public.ai_work_log where purpose = 'calendar_dates'"))[0]!.n);
const events = async () => (await server<{ all: string }>("select md5(string_agg(e::text, '|' order by id)) as all from public.events e"))[0]!.all;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-order-dates-"));
  db = await openLocalDb(join(dir, "db"), resolve(import.meta.dirname, "../../../../../supabase/migrations"));
  await seedLocalFirm(db);
  people = { dana: (await memberOf(db, dana, SEED.firmId))!, priya: (await memberOf(db, priya, SEED.firmId))! };
  order = await document(contractDispute, "Amended order.pdf", [{ text: PAGE }]);
  walled = await document(ridgewayAcquisition, "Closing letter.pdf", [{ text: PAGE }]);
}, 60_000);
afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => {
  vi.stubEnv("SPECTOR_FIXTURE_MODE", "true");
  prompts.length = 0;
  as("dana");
});
afterEach(() => {
  vi.unstubAllEnvs();
  limit.refused = null;
});

describe("the dates in a matter's document", () => {
  it("come back sorted, each with its sentence and what it moves, and nothing on the calendar changes", async () => {
    const [before, asked] = [await events(), await calls()];
    const { status, cache, body } = await ask({ matterId: contractDispute, fileId: order });
    expect([status, cache]).toEqual([200, "private, no-store"]);
    const [hearing] = await server<{ id: string }>("select id::text as id from public.events where title = 'Hearing: summary judgment'");
    expect(body.dates.map((d) => [d.date, d.use, d.title, d.moves, d.sentence.split("\n").at(-1)])).toEqual([
      [`${YEAR}-03-04`, "event", "Hearing on summary judgment", hearing!.id, LINES[0]],
      [`${YEAR}-04-05`, "deadline", "Expert rebuttal due", null, LINES[1]],
      [`${YEAR}-05-06`, "event", "Mediation", null, LINES[2]],
      [`${YEAR - 2}-01-05`, "none", "", null, expect.stringContaining("So ordered")],
    ]);
    expect(body).toMatchObject({ more: 0, poor: [], upTo: null, unsorted: null });
    expect(await events()).toBe(before);
    expect(await calls()).toBe(asked + 1);
    expect(prompts[0]).toContain("Hearing: summary judgment");
  });

  it("aren't given of a document or a matter the person can't open, or of one on another matter", async () => {
    as("priya");
    expect(await ask({ matterId: ridgewayAcquisition, fileId: walled })).toMatchObject({ status: 404 });
    expect(await ask({ matterId: contractDispute, fileId: walled })).toMatchObject({ status: 404 });
    as("dana");
    expect(await ask({ matterId: contractDispute, fileId: walled })).toMatchObject({ status: 404 });
    expect(await ask({ matterId: ridgewayAcquisition, fileId: walled })).toMatchObject({ status: 200 });
    // Nothing else of the firm's is given: only what's on that matter's calendar.
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).not.toContain("Hearing: summary judgment");
  });

  it("are listed all the same when Spector can't be asked, with why", async () => {
    limit.refused = { status: 429 };
    const { status, body } = await ask({ matterId: contractDispute, fileId: order });
    expect(status).toBe(200);
    expect(body.unsorted).toBe(AI_LIMIT_COPY);
    expect(body.dates.map((d) => d.use)).toEqual([null, null, null, "none"]);
    expect(prompts).toEqual([]);
  });

  it("aren't given to a model when the client declined AI use", async () => {
    const [{ client }] = (await server<{ client: string }>("select client_id::text as client from public.matters where id = $1", [contractDispute])) as [{ client: string }];
    await server("update public.clients set ai_consent = 'declined' where id = $1", [client]);
    try {
      const { body } = await ask({ matterId: contractDispute, fileId: order });
      expect(body.unsorted).toBe(AI_DECLINED_COPY);
      expect(body.dates).toHaveLength(4);
      expect(prompts).toEqual([]);
    } finally {
      await server("update public.clients set ai_consent = null where id = $1", [client]);
    }
  });

  it("need no model when none is still to come, and say when a page can't be read", async () => {
    const past = await document(contractDispute, "Old order.pdf", [{ text: "Signed January 5, 2021, after argument on December 2, 2020." }, { text: "Hearng 0n Mrch 4", quality: "low_confidence" }]);
    const { body } = await ask({ matterId: contractDispute, fileId: past });
    expect(body.dates.map((d) => d.use)).toEqual(["none", "none"]);
    expect(body.poor).toEqual([2]);
    const blank = await document(contractDispute, "Blank.pdf", [{ text: "", quality: "blank" }]);
    expect(await ask({ matterId: contractDispute, fileId: blank })).toMatchObject({ status: 422 });
    const reading = await document(contractDispute, "Still reading.pdf", [{ text: PAGE }], "processing");
    expect(await ask({ matterId: contractDispute, fileId: reading })).toMatchObject({ status: 404 });
    expect(prompts).toEqual([]);
    // Only what's read to its end is offered.
    const names = await asViewer((q, viewer) => matterDocumentsOn(q, viewer.firm.id, contractDispute));
    expect(names.map((d) => d.name)).toEqual(expect.arrayContaining(["Amended order.pdf", "Old order.pdf", "Blank.pdf"]));
    expect(names.map((d) => d.name)).not.toContain("Still reading.pdf");
  });

  it("are only given to someone signed in, from Spector, with the switch on", async () => {
    const body = { matterId: contractDispute, fileId: order };
    expect((await ask(body, { origin: "https://elsewhere.example" })).status).toBe(403);
    expect((await ask({ ...body, more: 1 })).status).toBe(400);
    member = null;
    expect((await ask(body)).status).toBe(401);
    as("dana");
    vi.stubEnv("SPECTOR_AI_FEATURES", "calendar-week");
    expect((await ask(body)).status).toBe(404);
    expect(prompts).toEqual([]);
  });
});

describe("an order prepared from a document", () => {
  it("keeps each date's sentence for whoever approves it, until the document is removed", async () => {
    const { body } = await ask({ matterId: contractDispute, fileId: order });
    const [hearing, rebuttal] = body.dates;
    const from = (d: (typeof body.dates)[number]) => ({ file: order, page: d.pageNo, sentence: d.sentence });
    const prepare = (changes: unknown[]) => prepareScheduleChange({ matterId: contractDispute, title: "Amended order", orderDate: `${YEAR - 1}-12-21`, amends: null, kind: "supersedes", changes });
    const made = await prepare([
      { event: hearing!.moves, date: hearing!.date, source: from(hearing!) },
      { title: rebuttal!.title, date: rebuttal!.date, source: from(rebuttal!) },
      { title: "Call the client", date: `${YEAR}-04-06` },
    ]);
    expect(made).toMatchObject({ ok: true });
    const listed = async () => (await matterOrders(contractDispute))!.changes.find((c) => made.ok && c.id === made.id)!.rows.map((r) => r.source);
    expect(await listed()).toEqual([{ ...from(hearing!), name: "Amended order.pdf" }, { ...from(rebuttal!), name: "Amended order.pdf" }, null]);
    await server("update public.evidence_files set removed_at = now() where id = $1", [order]);
    expect(await listed()).toEqual([null, null, null]);
    // One that's gone by the time it's prepared is said in words, and nothing is made.
    expect(await prepare([{ title: rebuttal!.title, date: rebuttal!.date, source: from(rebuttal!) }])).toEqual({ ok: false, message: "The document a date came from has changed. Read it again." });
    await server("update public.evidence_files set removed_at = null where id = $1", [order]);
    expect(await listed()).toHaveLength(3);
  });
});
