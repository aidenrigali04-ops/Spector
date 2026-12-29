import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLocalDb, SEED, seedLocalFirm, type SpectorDb } from "@spector/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Meetings outside Meetings (redesign R5), against the seeded firm: what the preview says of one, what ⌘K finds, and
 * Meetings' own lists, which read the same way. Priya is outside the wall around Ridgeway.
 */

let db: SpectorDb | null = null;
const person = (id: string, name: string, role: string) => ({ userId: id, firmId: SEED.firmId, firmName: SEED.firmName, role, name, email: `${id}@example.com` });
const DANA = person(SEED.people.dana, "Dana Okafor", "owner");
const PRIYA = person(SEED.people.priya, "Priya Natarajan", "attorney");
let me: typeof DANA | null = DANA;

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", () => ({ currentMember: async () => me, requireMember: async () => me }));

const { meetingsHome } = await import("./home");
const { findMeetings } = await import("./search");
const { GET } = await import("@/app/api/meetings/[id]/route");
const { POST } = await import("@/app/api/meetings/search/route");

const MIGRATIONS = fileURLToPath(new URL("../../../../../supabase/migrations/", import.meta.url));
const { contractDispute: dispute, ridgewayAcquisition: ridgeway } = SEED.matters;
let dir: string;
let prep: string;
let walled: string;

const run = async <T>(sql: string, params: unknown[] = []) => (await db!.asServer((q) => q.query<T & Record<string, unknown>>(sql, params))).rows as T[];
const glance = async (id: string) => {
  const res = await GET(new Request("http://spector.example"), { params: Promise.resolve({ id }) } as never);
  return { status: res.status, cache: res.headers.get("cache-control"), body: await res.json() };
};

/** The same four meetings in any database: one with notes, a task and people on a matter, one behind a wall, one on no matter, one to come. */
async function meetings() {
  const add = async (title: string, by: string, matter: string | null, startsIn: string, extra = "") =>
    (
      await run<{ id: string }>(
        `insert into public.meeting_sessions (workspace_id, title, matter_id, organizer_id, created_by, starts_at, ends_at, time_zone, medium)
         values ($1, $2, $3, $4, $4, now() + $5::interval, now() + $5::interval + interval '45 minutes', 'America/New_York', $6) returning id`,
        [SEED.firmId, title, matter, by, startsIn, extra || null],
      )
    )[0]!.id;
  const [a, b] = [await add("Deposition prep", DANA.userId, dispute, "-1 day", "phone"), await add("Ridgeway board call", DANA.userId, ridgeway, "-2 days")];
  await add("Partners' lunch", PRIYA.userId, null, "-400 days");
  await add("Mediation planning", DANA.userId, dispute, "3 days");
  const note = (s: string, by: string, body: string, visibility: string) =>
    run("insert into public.meeting_notes (session_id, workspace_id, author_id, body, visibility) values ($1, $2, $3, $4, $5)", [s, SEED.firmId, by, body, visibility]);
  await note(a, DANA.userId, "  Walk through the invoices. The witness is nervous about the cure period.", "matter");
  await note(a, PRIYA.userId, "Ask about the flood in March.", "private");
  await note(a, SEED.people.sam, "Sam was here.", "matter");
  await note(b, DANA.userId, "The flood clause.", "matter");
  await run("insert into public.meeting_participants (session_id, workspace_id, guest_name, role, added_by) values ($1, $2, 'Nora Quinn', 'opposing_counsel', $3)", [a, SEED.firmId, DANA.userId]);
  // Made as Dana: a task's meeting is checked against who makes it.
  await db!.asMember(DANA.userId, (q) =>
    q.query(
      `insert into public.tasks (workspace_id, title, matter_id, assignee_id, created_by, meeting_id, meeting_note_id, from_text)
       select $1, 'Send the exhibit list', $2, $3, $4, session_id, id, 'Walk through the invoices.' from public.meeting_notes where session_id = $5 and author_id = $4`,
      [SEED.firmId, dispute, PRIYA.userId, DANA.userId, a],
    ),
  );
  return { prep: a, walled: b };
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-meetings-found-"));
  db = await openLocalDb(join(dir, "db"), MIGRATIONS);
  await seedLocalFirm(db);
  ({ prep, walled } = await meetings());
}, 180_000);
afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => {
  me = DANA;
});

describe("the preview", () => {
  it("says when, how, for whom, what was written and what came of it, and keeps a private note to its author", async () => {
    const { status, cache, body } = await glance(prep);
    expect([status, cache]).toEqual([200, "private, no-store"]);
    expect(body).toMatchObject({ id: prep, title: "Deposition prep", how: "Phone", needsReview: true, organizer: "Dana Okafor", matter: { id: dispute } });
    expect(body.client.name).toBeTruthy();
    expect(body.people).toEqual([expect.objectContaining({ name: "Nora Quinn", role: "opposing_counsel", member: false })]);
    // Your own first.
    expect(body.notes.map((n: { text: string; mine: boolean }) => [n.text, n.mine])).toEqual([
      ["Walk through the invoices. The witness is nervous about the cure period.", true],
      ["Sam was here.", false],
    ]);
    expect(body.tasks).toEqual([expect.objectContaining({ title: "Send the exhibit list", done: false })]);
    expect(JSON.stringify(body)).not.toContain("flood");

    me = PRIYA;
    const priyas = (await glance(prep)).body;
    expect(priyas.notes[0]).toMatchObject({ text: "Ask about the flood in March.", mine: true, private: true });
  });

  it("has the reader's own zone and clock, wherever it was made", async () => {
    expect((await glance(prep)).body).toMatchObject({ timeZone: "America/New_York", clock: "12" });
    await db!.asServer((q) =>
      q.query("insert into public.calendar_preferences (workspace_id, user_id, time_zone, clock) values ($1, $2, 'America/Los_Angeles', '24')", [SEED.firmId, DANA.userId]),
    );
    expect((await glance(prep)).body).toMatchObject({ timeZone: "America/Los_Angeles", clock: "24" });
    me = PRIYA;
    expect((await glance(prep)).body).toMatchObject({ timeZone: "America/New_York", clock: "12" });
    await db!.asServer((q) => q.query("delete from public.calendar_preferences where user_id = $1", [DANA.userId]));
  });

  it("leaves out a note that was emptied, and starts one at its first words", async () => {
    const saying = (body: string) => db!.asServer((q) => q.query("update public.meeting_notes set body = $3 where session_id = $1 and author_id = $2", [prep, SEED.people.sam, body]));
    const sams = async () => (await glance(prep)).body.notes.filter((n: { mine: boolean }) => !n.mine).map((n: { text: string }) => n.text);
    await saying("\n\n \n");
    expect(await sams()).toEqual([]);
    await saying("\n\n\nSam was here.\n");
    expect(await sams()).toEqual(["Sam was here."]);
    await saying("Sam was here.");
  });

  it("is a plain 404 for a meeting behind a wall, one that isn't there and one that isn't an id, and a 401 for a visitor", async () => {
    expect((await glance(walled)).status).toBe(200);
    me = PRIYA;
    const none = { status: 404, body: { error: "not_found" } };
    for (const id of [walled, "00000000-0000-4000-8000-00000000dead", "today"]) expect(await glance(id)).toMatchObject(none);
    me = null;
    expect((await glance(prep)).status).toBe(401);
  });
});

describe("⌘K's meetings", () => {
  const names = async (q: string) => (await findMeetings(q)).map((m) => m.title);

  it("finds them by title, then by what the notes say, for those who can read them", async () => {
    const found = await findMeetings("prep");
    expect(found).toEqual([{ id: prep, title: "Deposition prep", byTitle: true, detail: expect.stringMatching(/^[A-Z][a-z]{2} \d{1,2}(, \d{4})? · Bellhaven contract dispute$/) }]);
    expect((await findMeetings("nervous witness"))[0]).toMatchObject({ byTitle: false, detail: expect.stringMatching(/ · in the notes$/) });
    // One in the title and one in the notes; in order when they're in quotes.
    expect(await names("deposition invoices")).toEqual(["Deposition prep"]);
    expect(await names('"cure period"')).toEqual(["Deposition prep"]);
    expect(await names('"period cure"')).toEqual([]);
    // Long ago, with its year.
    expect((await findMeetings("partners lunch"))[0]!.detail).toMatch(/^[A-Z][a-z]{2} \d{1,2}, \d{4}$/);
    expect(await names("mediation")).toEqual(["Mediation planning"]);
    expect(await names("flood")).toEqual(["Ridgeway board call"]);
    me = PRIYA;
    expect(await names("flood")).toEqual(["Deposition prep"]);
    expect(await names("ridgeway")).toEqual([]);
  });

  it("answers a member's search and nothing else", async () => {
    const ask = async (body: unknown) => {
      const res = await POST(new Request("http://spector.example", { method: "POST", body: JSON.stringify(body) }));
      return { status: res.status, body: await res.json() };
    };
    expect(await ask({ q: "prep" })).toMatchObject({ status: 200, body: { meetings: [{ id: prep }] } });
    for (const q of ["", "  ", "***", "'"]) expect(await ask({ q })).toEqual({ status: 200, body: { meetings: [] } });
    expect((await ask({ q: 4 })).status).toBe(400);
    me = null;
    expect((await ask({ q: "prep" })).status).toBe(401);
  });
});

describe("Meetings' own lists", () => {
  /** What the screen has of each list, for two people. */
  async function look() {
    const at = async (folder: Parameters<typeof meetingsHome>[0], q = "") => {
      const { meetings: list, folders, more } = await meetingsHome(folder, q);
      return { list: list.map((m) => m.title), folders, more };
    };
    const out: Record<string, unknown> = {};
    for (const who of [DANA, PRIYA]) {
      me = who;
      out[who.name] = {
        home: await at({ kind: "home" }),
        shared: await at({ kind: "shared" }),
        mine: await at({ kind: "mine" }),
        unfiled: await at({ kind: "unfiled" }),
        dispute: await at({ kind: "matter", matterId: dispute }),
        ridgeway: await at({ kind: "matter", matterId: ridgeway }),
        search: await at({ kind: "home" }, "flood"),
        planned: await at({ kind: "home" }, "mediation"),
        inFolder: await at({ kind: "mine" }, "prep"),
      };
    }
    me = DANA;
    return out;
  }

  it("hold what each person can open, and are the same in a database the new migration hasn't reached", async () => {
    const after = await look();
    const [danas, priyas] = [after[DANA.name], after[PRIYA.name]] as Record<string, { list: string[]; folders: { matters: { name: string; count: number }[]; unfiled: number } }>[];
    expect(danas!.home!.list).toEqual(["Deposition prep", "Ridgeway board call", "Partners' lunch"]);
    expect(danas!.home!.folders).toEqual({ matters: [expect.objectContaining({ id: dispute, count: 2 }), expect.objectContaining({ id: ridgeway, count: 1 })], unfiled: 1 });
    expect(danas!.search!.list).toEqual(["Ridgeway board call"]);
    expect(danas!.planned!.list).toEqual(["Mediation planning"]);
    expect(priyas!.home!.list).toEqual(["Deposition prep", "Partners' lunch"]);
    expect(priyas!.home!.folders.matters).toEqual([expect.objectContaining({ id: dispute, count: 2 })]);
    expect(priyas!.mine!.list).toEqual(["Deposition prep", "Partners' lunch"]);
    expect(priyas!.ridgeway!.list).toEqual([]);

    // A merge is live a few minutes before its migration is.
    const files = readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort();
    const at = files.findIndex((f) => f.endsWith("_meetings_found.sql"));
    expect(at).toBeGreaterThan(0);
    const older = join(dir, "older");
    mkdirSync(older);
    for (const f of files.slice(0, at)) copyFileSync(join(MIGRATIONS, f), join(older, f));
    const now = db!;
    db = await openLocalDb(join(dir, "before"), older);
    try {
      await seedLocalFirm(db);
      await meetings();
      expect(await look()).toEqual(after);
      // ⌘K has none to show until then.
      expect(await findMeetings("prep")).toEqual([]);
    } finally {
      await db.close();
      db = now;
    }
  }, 180_000);
});
