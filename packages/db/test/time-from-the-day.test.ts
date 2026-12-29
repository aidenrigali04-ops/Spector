import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { SEED, type SpectorDb } from "../src";
import { createTestDb, createUser, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * M5, Slice 6c: what a time entry was logged from. Dana owns the firm, Sam is an attorney on the dispute who can't open
 * the lease renewal, and Priya is a paralegal on it. Who may say an entry is from something, that it's once a person
 * and day, and what happens when either of the two goes or moves.
 */
const { dana, sam, priya } = SEED.people;
const { firmId } = SEED;
const { contractDispute: dispute, leaseRenewal: lease } = SEED.matters;
const outsider = "00000000-0000-4000-8000-0000000157c1";
const DAY = "2026-12-28";

let pg: TestPg;
let db: SpectorDb;
const run = <T>(who: string, sql: string, params: unknown[] = []) => db.asMember(who, (q) => q.query<T>(sql, params));
const refusal = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (err) {
    const e = err as { code?: string; message?: string };
    return `${e.code}: ${e.message}`;
  }
};
interface Entry {
  id: string;
  version: number;
  kind: string | null;
  from: string | null;
  day: string | null;
  meeting: string | null;
}
const READ = `id::text, version, from_kind as kind, from_id::text as "from", from_day::text as day, meeting_id::text as meeting`;
const record = async (who: string, fields: object, was: Entry | null = null) =>
  (await run<Entry>(who, `select ${READ} from public.time_entry_save($1, $2, $3::jsonb)`, [was?.id ?? null, was?.version ?? null, JSON.stringify({ ...(was ? {} : { work_date: DAY, minutes: 30 }), ...fields })])).rows[0]!;
const entry = async (id: string) => (await pg.query<Entry>(`select ${READ} from public.time_entries where id = $1`, [id])).rows[0]!;
const from = (kind: string, id: string, matter: string = dispute) => ({ matter_id: matter, from_kind: kind, from_id: id });
const NOT_FOUND = "23503: what this time is from was not found";

/** One of each, as its own page makes it, by the person named. */
const make = (who: string, sql: string, params: unknown[]) => run<{ id: string }>(who, `${sql} returning id::text`, params).then((r) => r.rows[0]!.id);
const MAKE: Record<string, (who: string, matter: string) => Promise<string>> = {
  meeting: (who, m) => make(who, "insert into public.meeting_sessions (workspace_id, title, matter_id, starts_at, ends_at, time_zone) values ($1, 'Call', $2, now() - interval '2 hours', now() - interval '1 hour', 'America/New_York')", [firmId, m]),
  event: (who, m) => make(who, "insert into public.events (workspace_id, title, kind, matter_id, starts_at, ends_at, time_zone) values ($1, 'Hearing', 'hearing', $2, now() - interval '2 hours', now() - interval '1 hour', 'America/New_York')", [firmId, m]),
  activity: (who, m) => make(who, "insert into public.activities (workspace_id, kind, client_id, matter_id, body, duration_minutes) values ($1, 'call', (select client_id from public.matters where id = $2), $2, 'They want to settle.', 20)", [firmId, m]),
  document: (who, m) => make(who, "insert into public.documents (workspace_id, client_id, matter_id, title) values ($1, (select client_id from public.matters where id = $2), $2, 'Answer')", [firmId, m]),
  agreement: (who, m) => make(who, "insert into public.agreements (workspace_id, client_id, matter_id, title) values ($1, (select client_id from public.matters where id = $2), $2, 'Tolling agreement')", [firmId, m]),
  task: (who, m) => make(who, "insert into public.tasks (workspace_id, title, matter_id) values ($1, 'File the answer', $2)", [firmId, m]),
};
const KINDS = Object.keys(MAKE);

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  await createUser(pg, outsider, "outside-day@example.com");
});
beforeEach(() => pg.exec("delete from public.time_entries where from_kind is not null"));

describe("what a time entry was logged from", () => {
  it.each(KINDS)("is kept for a %s, with the day, and only once", async (kind) => {
    const id = await MAKE[kind]!(dana, lease);
    const made = await record(dana, from(kind, id, lease));
    // From a meeting, it is the entry's meeting too.
    expect(made).toMatchObject({ kind, from: id, day: DAY, meeting: kind === "meeting" ? id : null });
    expect(await refusal(record(dana, from(kind, id, lease)))).toMatch(/^23505: .*time_entries_from_once/);
    // The same thing on another day is other work: a document edited twice, a weekly meeting.
    expect((await record(dana, { ...from(kind, id, lease), work_date: "2026-12-29" })).day).toBe("2026-12-29");
  });

  it.each(KINDS)("is refused for a %s on another matter, and for one that isn't there, in the same words", async (kind) => {
    const id = await MAKE[kind]!(dana, dispute);
    expect(await refusal(record(dana, from(kind, id, lease)))).toBe(NOT_FOUND);
    expect(await refusal(record(dana, from(kind, crypto.randomUUID())))).toBe(NOT_FOUND);
  });

  it.each(KINDS)("is refused for a %s on a matter the person can't open, whatever matter they name", async (kind) => {
    const id = await MAKE[kind]!(dana, lease);
    expect(await refusal(record(sam, from(kind, id)))).toBe(NOT_FOUND);
    expect(await refusal(record(sam, from(kind, id, lease)))).toBe("23503: matter not found");
    // Asked directly, it says no more than for a thing that isn't there.
    const ok = async (who: string) => (await run<{ ok: boolean }>(who, "select private.time_from_ok($1, $2, $3, $4) as ok", [kind, id, firmId, lease])).rows[0]!.ok;
    expect([await ok(dana), await ok(sam), await ok(outsider)]).toEqual([true, false, false]);
  });

  it("is refused for a colleague's private event and a colleague's call on a matter they share", async () => {
    const event = await MAKE.event!(dana, dispute);
    expect((await record(sam, from("event", event))).kind).toBe("event");
    await pg.query("update public.events set visibility = 'private' where id = $1", [event]);
    expect(await refusal(record(sam, { ...from("event", event), work_date: "2026-12-29" }))).toBe(NOT_FOUND);
    expect(await refusal(record(sam, from("activity", await MAKE.activity!(dana, dispute))))).toBe(NOT_FOUND);
  });

  it("is one's own: not said for someone else, nor half said", async () => {
    const id = await MAKE.document!(dana, dispute);
    expect(await refusal(record(dana, { ...from("document", id), timekeeper_id: sam }))).toBe(NOT_FOUND);
    expect(await refusal(record(dana, { matter_id: dispute, from_kind: "document" }))).toBe(NOT_FOUND);
    expect(await refusal(record(dana, { matter_id: dispute, from_id: id }))).toBe(NOT_FOUND);
    expect(await refusal(record(dana, from("note", id)))).toBe(NOT_FOUND);
    // Two people did it: each logs their own.
    await record(dana, from("document", id));
    expect((await record(sam, from("document", id))).from).toBe(id);
  });

  it("is said once: a later save doesn't change it, and moving the entry's day keeps the day it was for", async () => {
    const [one, two] = [await MAKE.document!(dana, dispute), await MAKE.document!(dana, dispute)];
    const made = await record(dana, from("document", one));
    const saved = await record(dana, { minutes: 45, from_kind: "document", from_id: two }, made);
    expect(saved).toMatchObject({ from: one, day: DAY });
    // The next day has its own entry from the same document, and this one can still be moved there.
    await record(dana, { ...from("document", one), work_date: "2026-12-29" });
    expect(await record(dana, { work_date: "2026-12-29" }, saved)).toMatchObject({ from: one, day: DAY });
  });

  it("stays when the entry goes to another matter, and goes when it becomes someone else's", async () => {
    const id = await MAKE.meeting!(dana, lease);
    const made = await record(dana, from("meeting", id, lease));
    const moved = await record(dana, { matter_id: dispute }, made);
    expect(moved).toMatchObject({ kind: "meeting", from: id, meeting: null });
    expect(await refusal(record(dana, from("meeting", id, lease)))).toMatch(/^23505/);
    expect(await record(dana, { timekeeper_id: sam }, moved)).toMatchObject({ kind: null, from: null, day: null });
    expect((await record(dana, from("meeting", id, lease))).from).toBe(id);
  });

  it("can be logged again once the entry is deleted, and the entry stays when the thing is", async () => {
    const id = await MAKE.event!(dana, dispute);
    const first = await record(dana, from("event", id));
    await run(dana, "select public.time_entry_delete($1)", [first.id]);
    const second = await record(dana, from("event", id));
    await pg.query("update public.events set deleted_at = now(), deleted_by = $2 where id = $1", [id, dana]);
    expect(await entry(second.id)).toMatchObject({ kind: "event", from: id });
    expect(await refusal(record(dana, { ...from("event", id), work_date: "2026-12-29" }))).toBe(NOT_FOUND);
    await pg.query("delete from public.events where id = $1", [id]);
    expect(await entry(second.id)).toMatchObject({ kind: "event", from: id });
  });

  it("leaves every other entry as it was: none has to say", async () => {
    expect(await record(priya, { matter_id: lease })).toMatchObject({ kind: null, from: null, day: null, meeting: null });
    const { rows } = await pg.query<{ said: number; index: string }>("select (select count(*) from public.time_entries where from_kind is not null)::int as said, (select indexdef from pg_indexes where indexname = 'time_entries_from_once') as index");
    expect(rows[0]!.said).toBe(0);
    expect(rows[0]!.index).toMatch(/UNIQUE INDEX .*\(timekeeper_id, from_kind, from_id, from_day\)/);
  });
});
