import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { EventInWords, ReadInWords, Slot } from "@spector/core";
import { memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AI_DECLINED_COPY } from "../ai/consent";

/**
 * An event in words (/api/calendar/in-words), against a local Postgres with the real migrations and the seeded firm:
 * what the model is given, who and which matter its words come to, and who it's never read for. Answers are recordings,
 * never a paid call. Dana owns the firm; Priya is walled off Ridgeway. How words are read is proven in
 * packages/core/src/calendar/in-words.test.ts.
 */

let db: LocalDb;
let member: MemberRow | null = null;
vi.mock("next/cache", () => ({ refresh: () => {} }));
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", async (importActual) => ({ ...(await importActual<typeof import("@/lib/member")>()), currentMember: async () => member, requireMember: async () => member }));
vi.mock("@/server/viewer", () => ({
  getViewer: async () => ({ id: member!.userId, role: member!.role, firm: { id: SEED.firmId, name: "Marrow & Lisle LLP", timezone: "America/New_York" } }),
}));
const prompts: string[] = [];
type Parts = { title: string; about: string | null; people: string[]; when: string[] };
/** An answer for a line nobody recorded. */
let parts: Partial<Parts> | null = null;
vi.mock("@spector/brain", async (importActual) => {
  const actual = await importActual<typeof import("@spector/brain")>();
  return {
    ...actual,
    calendarFixtureModel: () => {
      const recorded = actual.calendarFixtureModel();
      return {
        generate: async (req: Parameters<typeof recorded.generate>[0]) => {
          prompts.push(actual.userText(req.user));
          if (!parts) return recorded.generate(req);
          const data = req.schema.parse({ kind: "meeting", title: "", when: [], length: null, place: null, people: [], about: null, repeats: null, details: [], ...parts });
          return { data, usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false };
        },
      };
    },
  };
});
const { POST } = await import("@/app/api/calendar/in-words/route");

const ORIGIN = "http://localhost:3000";
const { dana, sam, priya } = SEED.people;
const { bellhaven, ridgeway } = SEED.clients;
const NOW = new Date("2026-12-29T15:30:00Z");
const SLOT: Slot = { allDay: false, day: "2026-12-29", start: 9 * 60, end: 10 * 60 };
const PREP = "Prep Sam for the Bellhaven dispute hearing Thu 10-11 in Room 2, bring the exhibits";
let dir: string;
let people: Record<"dana" | "priya", MemberRow>;
let matters: Record<string, string>;
const as = (who: keyof typeof people) => {
  member = people[who];
};
const server = <T>(sql: string, params: unknown[] = []) => db.asServer(async (q) => (await q.query<T & Record<string, unknown>>(sql, params)).rows as T[]);
const ask = async (text: string, over: Record<string, unknown> = {}, headers: Record<string, string> = { origin: ORIGIN }) => {
  const res = await POST(new Request(`${ORIGIN}/api/calendar/in-words`, { method: "POST", headers: { host: "localhost:3000", ...headers }, body: JSON.stringify({ text, matterId: null, clientId: null, kind: null, slot: SLOT, ...over }) }));
  return { status: res.status, cache: res.headers.get("cache-control"), body: (await res.json()) as ReadInWords & { error?: string } };
};
const read = async (text: string, over: Record<string, unknown> = {}): Promise<EventInWords> => {
  const { body } = await ask(text, over);
  if (body.status !== "read") throw new Error(JSON.stringify(body));
  return body.event;
};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-in-words-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  people = { dana: (await memberOf(db, dana, SEED.firmId))!, priya: (await memberOf(db, priya, SEED.firmId))! };
  matters = Object.fromEntries((await server<{ name: string; id: string }>("select name, id from public.matters where workspace_id = $1", [SEED.firmId])).map((m) => [m.name, m.id]));
}, 180_000);
afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  as("dana");
  prompts.length = 0;
  parts = null;
  vi.stubEnv("SPECTOR_FIXTURE_MODE", "true");
});
afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  await server("update public.clients set ai_consent = null");
});

describe("a line for the calendar", () => {
  it("comes back as the form's fields, and nothing is saved", async () => {
    const before = await server("select count(*) from public.events");
    const { status, cache, body } = await ask(PREP);
    expect([status, cache]).toEqual([200, "private, no-store"]);
    expect(body).toEqual({
      status: "read",
      event: {
        kind: "meeting",
        title: "Prep Sam for the Bellhaven dispute hearing",
        when: { day: "2026-12-31", start: 600, end: 660, minutes: null },
        location: "Room 2",
        description: "bring the exhibits",
        matter: { id: matters["Bellhaven contract dispute"], name: "Bellhaven contract dispute", clientName: "Bellhaven Marine Supply Inc." },
        matters: [],
        guests: [{ id: sam, name: "Sam Reyes" }],
        notes: [],
      },
    });
    expect(await server("select count(*) from public.events")).toEqual(before);
  });

  it("goes to the model by itself, with no name, matter or event of the firm's", async () => {
    await ask(PREP);
    expect(prompts).toEqual([`<typed>${PREP}</typed>\nSplit it into its parts.`]);
  });

  it("is logged under its own purpose, with the matter it was typed on", async () => {
    const on = matters["Bellhaven lease renewal"]!;
    expect(await read("Bellhaven call with Sam tomorrow at 2 pm for 45 minutes", { matterId: on })).toMatchObject({ matter: null, matters: [], when: { day: "2026-12-30", start: 840, end: 885 } });
    const calls = await server<{ purpose: string; matter_id: string }>("select purpose, matter_id from public.ai_work_log where matter_id is not null");
    expect(calls).toEqual([{ purpose: "calendar_create", matter_id: on }]);
  });

  it("offers each matter it could be on, and none the person can't open", async () => {
    expect((await read("Bellhaven call with Sam tomorrow at 2 pm for 45 minutes")).matters.map((m) => m.name).toSorted()).toEqual(["Bellhaven contract dispute", "Bellhaven lease renewal"]);
    parts = { title: "Ridgeway call", about: "Ridgeway" };
    expect((await read("Ridgeway call")).matter?.name).toBe("Ridgeway acquisition review");
    as("priya");
    expect(await read("Ridgeway call")).toMatchObject({ matter: null, matters: [], notes: ["Spector found no matter for “Ridgeway”."] });
  });

  it("stays on the client it's for, and looks through theirs only", async () => {
    parts = { title: "Lease renewal call", about: "lease renewal" };
    expect((await read("Lease renewal call", { clientId: bellhaven })).matters.map((m) => m.name)).toEqual(["Bellhaven lease renewal"]);
    expect(await read("Lease renewal call", { clientId: ridgeway })).toMatchObject({ matter: null, matters: [], notes: ["Spector found no matter for “lease renewal”."] });
    await server("update public.clients set ai_consent = false where id = $1", [ridgeway]);
    expect(await ask("Call the clerk", { clientId: ridgeway })).toMatchObject({ status: 403, body: { error: AI_DECLINED_COPY } });
    as("priya");
    expect((await ask("Call the clerk", { clientId: ridgeway })).status).toBe(404);
  });

  it("keeps the kind the person chose, and says when the matter in the words isn't the one it's on", async () => {
    parts = { title: "Ridgeway answer due", when: ["by 5 pm Friday"], about: "Ridgeway" };
    expect(await read("Ridgeway answer due by 5 pm Friday", { kind: "deadline", matterId: matters["Bellhaven contract dispute"] })).toMatchObject({
      kind: "deadline",
      when: { day: "2027-01-01", start: 1020 },
      matter: null,
      notes: ["It stays on the matter you chose, so “Ridgeway” wasn't used."],
    });
  });

  it("finds a matter by another name of its client's", async () => {
    await server("insert into public.name_aliases (workspace_id, client_id, alias, created_by) values ($1, $2, 'Old Mill Partners', $3)", [SEED.firmId, ridgeway, dana]);
    parts = { title: "Old Mill call", about: "Old Mill" };
    expect((await read("Old Mill call")).matter?.name).toBe("Ridgeway acquisition review");
    await server("delete from public.name_aliases where alias = 'Old Mill Partners'");
  });

  it("says when one like it is on the calendar that day already", async () => {
    await server("insert into public.events (workspace_id, organizer_id, created_by, kind, title, starts_at, ends_at, time_zone) values ($1, $2, $2, 'meeting', 'Quarterly numbers', '2026-12-31T15:00Z', '2026-12-31T16:00Z', 'America/New_York')", [SEED.firmId, dana]);
    parts = { title: "Quarterly numbers with Sam", people: ["Sam"], when: ["Thursday"] };
    expect((await read("Quarterly numbers with Sam Thursday")).notes).toEqual(["“Quarterly numbers” is already on the calendar that day."]);
    parts = { ...parts, when: ["Friday"] };
    expect((await read("Quarterly numbers with Sam Friday")).notes).toEqual([]);
    await server("delete from public.events where title = 'Quarterly numbers'");
  });

  it("passes on that there's no event in it, or that it's time away", async () => {
    expect((await ask("What do I have on Thursday?")).body).toEqual({ status: "none" });
    expect((await ask("Out of office Friday")).body).toEqual({ status: "away" });
    expect((await ask("   ")).body).toEqual({ status: "none" });
    expect(prompts).toHaveLength(2);
  });
});

describe("who it's never read for", () => {
  it("is a client who declined AI use, however the line names them", async () => {
    await server("insert into public.people (workspace_id, client_id, first_name, last_name, created_by) values ($1, $2, 'Ottilie', 'Brandt', $3)", [SEED.firmId, bellhaven, dana]);
    await server("update public.clients set ai_consent = false where id = $1", [bellhaven]);
    for (const line of ["Call Bellhaven Marine Supply Inc. Thursday", "bellhaven's hearing Thu 10", "Lunch with Ottilie Brandt tomorrow", "Prep for the Bellhaven lease renewal"]) {
      const { status, body } = await ask(line);
      expect([status, body.error], line).toEqual([403, "This looks like it's about Bellhaven Marine Supply Inc., a client who declined AI use, so Spector didn't read it."]);
    }
    expect(await ask("Call the clerk Thursday", { matterId: matters["Bellhaven lease renewal"] })).toMatchObject({ status: 403, body: { error: AI_DECLINED_COPY } });
    expect(prompts).toEqual([]);
    parts = { title: "Marine insurance call", when: ["Thursday"] };
    expect((await ask("Marine insurance call Thursday")).status).toBe(200);
    await server("delete from public.people where last_name = 'Brandt'");
  });

  it("is one whose name begins as many do, or who's a person, by the names people use for them", async () => {
    const add = async (name: string, kind = "organization") => (await server<{ id: string }>("insert into public.clients (workspace_id, name, kind, ai_consent, created_by) values ($1, $2, $3, false, $4) returning id", [SEED.firmId, name, kind, dana]))[0]!.id;
    parts = { title: "Call" };
    for (const [name, kind, stops, reads] of [
      ["Pacific Coast Builders LLC", "organization", "Pacific Coast call", "Call at 9 Pacific"],
      ["Ng Industries", "organization", "Prep Ng Industries deposition", "Prep the engineers"],
      ["3M Company", "organization", "Call 3M", "Call 3 members"],
      ["St. Mary's Hospital", "organization", "St. Mary's board call", "Lunch on Mary St"],
      ["Robert Vega Jr.", "person", "Vega settlement call", "Junior associates lunch"],
      ["Amy Ng", "person", "Prep Ng", "Prep Amy's team"],
      ["Estate of Lucille Ferraro", "organization", "Ferraro probate", "Estate planning lunch"],
      ["May Construction", "organization", "May site visit", "Lunch with Sam May 5"],
    ] as const) {
      const id = await add(name, kind);
      const { status, body } = await ask(stops);
      expect([status, body.error], stops).toEqual([403, `This looks like it's about ${name}, a client who declined AI use, so Spector didn't read it.`]);
      expect((await ask(reads)).status, reads).toBe(200);
      await server("delete from public.clients where id = $1", [id]);
    }
  });

  it("is one the line means by a person or a matter of theirs, and not by a colleague's name or another's matter", async () => {
    await server("insert into public.people (workspace_id, client_id, first_name, last_name, created_by) values ($1, $2, 'Ottilie', 'Brandt', $3), ($1, $2, 'Paula', 'Reyes', $3)", [SEED.firmId, ridgeway, dana]);
    await server("update public.clients set ai_consent = false where id = $1", [ridgeway]);
    parts = { title: "Call" };
    for (const line of ["Call Ms. Brandt", "Lunch with Paula Reyes", "Acquisition review call"]) expect((await ask(line)).status, line).toBe(403);
    for (const line of ["Prep Sam Reyes", "Review call", "Bellhaven lease renewal review"]) expect((await ask(line)).status, line).toBe(200);
    await server("delete from public.people where last_name in ('Brandt', 'Reyes') and client_id = $1", [ridgeway]);
  });

  it("isn't said of a client the person can't open", async () => {
    await server("update public.clients set ai_consent = false where id = $1", [ridgeway]);
    parts = { title: "Ridgeway call" };
    expect((await ask("Ridgeway call")).status).toBe(403);
    as("priya");
    expect((await ask("Ridgeway call")).status).toBe(200);
  });

  it("is anyone who isn't signed in, can't open the matter, or asks from another site, or a copy where it's off", async () => {
    as("priya");
    expect((await ask(PREP, { matterId: matters["Ridgeway acquisition review"] })).status).toBe(404);
    expect((await ask(PREP, {}, { origin: "https://elsewhere.example" })).status).toBe(403);
    for (const body of [{ slot: { allDay: false, day: "Thursday", start: 0, end: 60 } }, { slot: null }, { more: 1 }]) expect((await ask(PREP, body)).status).toBe(400);
    expect((await ask("a".repeat(301))).status).toBe(400);
    member = null;
    expect((await ask(PREP)).status).toBe(401);
    vi.stubEnv("SPECTOR_FIXTURE_MODE", "");
    expect((await ask(PREP)).status).toBe(404);
    expect(prompts).toEqual([]);
  });
});
