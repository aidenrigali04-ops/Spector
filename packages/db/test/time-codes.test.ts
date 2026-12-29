import { beforeAll, describe, expect, it } from "vitest";
import { SEED, type SpectorDb } from "../src";
import { createTestDb, createUser, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * M5, Slice 5d: task and activity codes. Which a draft's lines keep, which matters ask for them, and the meeting a time
 * entry was logged from. Dana owns the firm, Sam is an attorney on the dispute, Priya is a paralegal on the lease.
 */
const { dana, sam, priya } = SEED.people;
const { firmId } = SEED;
const { contractDispute: dispute, leaseRenewal: lease, ridgewayAcquisition: ridgeway } = SEED.matters;
const outsider = "00000000-0000-4000-8000-0000000156c1";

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
  task: string | null;
  activity: string | null;
  meeting: string | null;
}
const record = async (who: string, fields: object, id: string | null = null, version: number | null = null) =>
  (await run<Entry>(who, "select id::text, version, task_code as task, activity_code as activity, meeting_id::text as meeting from public.time_entry_save($1, $2, $3::jsonb)", [id, version, JSON.stringify(fields)])).rows[0]!;
const worked = { matter_id: dispute, minutes: 60, narrative: "Prepared the deposition" };
const asks = async (who: string, matter: string) => (await run<{ ok: boolean }>(who, "select private.matter_takes_codes($1) as ok", [matter])).rows[0]!.ok;

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  await createUser(pg, outsider, "outside-codes@example.com");
});

describe("a draft's lines", () => {
  let draft: string;
  const save = (lines: object[]) =>
    run(dana, "select public.invoice_save_draft($1, (select version from public.invoices where id = $1), '{}'::jsonb, $2::jsonb)", [draft, JSON.stringify(lines)]);
  const codes = async () => (await run<{ codes: string }>(dana, "select coalesce(task_code, '-') || ' ' || coalesce(activity_code, '-') as codes from public.invoice_lines where invoice_id = $1 order by position", [draft])).rows.map((r) => r.codes);

  it("have the codes they name, none included, and otherwise their time entry's", async () => {
    const entry = await record(sam, { ...worked, task_code: "L330", activity_code: "A101" });
    expect(entry).toMatchObject({ task: "L330", activity: "A101", meeting: null });
    draft = (await run<{ id: string }>(dana, "select id::text from public.invoice_create_draft($1)", [dispute])).rows[0]!.id;
    const line = { kind: "time", minutes: 60, rate_cents: 40000, description: "Prepared the deposition", time_entry_id: entry.id };
    const typed = { kind: "time", minutes: 30, rate_cents: 40000, description: "Typed in" };
    await save([line, typed]);
    expect(await codes()).toEqual(["L330 A101", "- -"]);
    await save([{ ...line, task_code: "L340", activity_code: null }, { ...typed, task_code: "L120", activity_code: "A104" }]);
    expect(await codes()).toEqual(["L340 -", "L120 A104"]);
    await save([{ ...line, task_code: "", activity_code: "" }, typed]);
    expect(await codes()).toEqual(["- -", "- -"]);
    // The entry keeps its own.
    expect((await run<{ c: string }>(sam, "select task_code || activity_code as c from public.time_entries where id = $1", [entry.id])).rows[0]!.c).toBe("L330A101");
    expect(await refusal(save([{ ...line, task_code: "discovery" }]))).toMatch(/^23514/);
  });
});

describe("a time entry's codes", () => {
  it("are kept unless they are named, and cleared when they are named as none", async () => {
    const made = await record(sam, { ...worked, task_code: "L210", activity_code: "A103" });
    const same = await record(sam, { minutes: 90 }, made.id, made.version);
    expect(same).toMatchObject({ task: "L210", activity: "A103" });
    expect(await record(sam, { task_code: null, activity_code: "A104" }, made.id, same.version)).toMatchObject({ task: null, activity: "A104" });
  });
});

describe("a matter's time is asked for codes", () => {
  it("in litigation and bankruptcy, and for a client with a LEDES client code", async () => {
    expect(await asks(sam, dispute)).toBe(false);
    for (const [area, takes] of [["Commercial Litigation", true], ["Bankruptcy", true], ["Real estate", false]] as const) {
      await pg.query("update public.matters set practice_area = $2 where id = $1", [dispute, area]);
      expect(await asks(sam, dispute)).toBe(takes);
    }
    // A paralegal who sees no billing learns only that this matter takes codes.
    expect(await asks(priya, lease)).toBe(false);
    await pg.query("insert into public.matter_billing (matter_id, workspace_id, ledes_client_code, updated_by) values ($1, $2, 'ACME', $3) on conflict (matter_id) do update set ledes_client_code = 'ACME'", [lease, firmId, dana]);
    expect(await asks(priya, lease)).toBe(true);
    expect((await run(priya, "select 1 from public.matter_billing where matter_id = $1", [lease])).rows).toEqual([]);
  });

  it("only as far as the person can open the matter", async () => {
    await pg.query("update public.matters set practice_area = 'Litigation' where id = $1", [ridgeway]);
    expect(await asks(dana, ridgeway)).toBe(true);
    expect(await asks(priya, ridgeway)).toBe(false);
    expect(await asks(outsider, lease)).toBe(false);
  });
});

describe("the meeting a time entry was logged from", () => {
  const meet = async (matter: string) =>
    (
      await run<{ id: string }>(
        dana,
        "insert into public.meeting_sessions (workspace_id, title, matter_id, starts_at, ends_at, time_zone) values ($1, 'Call', $2, now() - interval '2 hours', now() - interval '1 hour', 'America/New_York') returning id::text",
        [firmId, matter],
      )
    ).rows[0]!.id;

  it("is one on its matter that the person can open, and is let go when the entry moves", async () => {
    const meeting = await meet(lease);
    const made = await record(dana, { matter_id: lease, minutes: 30, meeting_id: meeting });
    expect(made.meeting).toBe(meeting);
    // Said once: a later save can't change it, and doesn't lose it.
    const saved = await record(dana, { minutes: 45, meeting_id: null }, made.id, made.version);
    expect(saved.meeting).toBe(meeting);
    expect(await refusal(record(dana, { matter_id: dispute, minutes: 30, meeting_id: meeting }))).toBe("23503: meeting not found");
    expect(await refusal(record(dana, { matter_id: lease, minutes: 30, meeting_id: crypto.randomUUID() }))).toBe("23503: meeting not found");
    // One on a matter Priya can't open isn't there either.
    const walled = await meet(ridgeway);
    expect(await refusal(record(priya, { matter_id: lease, minutes: 30, meeting_id: walled }))).toBe("23503: meeting not found");
    expect((await record(dana, { matter_id: dispute }, made.id, saved.version)).meeting).toBeNull();
  });

  const meetingOf = async (id: string) => (await run<{ m: string | null }>(dana, "select meeting_id::text as m from public.time_entries where id = $1", [id])).rows[0]!.m;

  it("is let go when the time moves off a draft to another matter", async () => {
    const made = await record(dana, { matter_id: lease, minutes: 30, narrative: "Call about the lease", meeting_id: await meet(lease) });
    const draft = (await run<{ id: string }>(dana, "select id::text from public.invoice_create_draft($1)", [lease])).rows[0]!.id;
    const line = { kind: "time", minutes: 30, rate_cents: 65000, description: "Call about the lease", time_entry_id: made.id };
    await run(dana, "select public.invoice_save_draft($1, (select version from public.invoices where id = $1), '{}'::jsonb, $2::jsonb)", [draft, JSON.stringify([line])]);
    expect(await meetingOf(made.id)).not.toBeNull();
    await run(dana, "select public.invoice_line_move($1, (select version from public.invoices where id = $1), (select id from public.invoice_lines where invoice_id = $1), $2, 'It was about the dispute')", [draft, dispute]);
    expect(await meetingOf(made.id)).toBeNull();
  });

  it("is let go when the meeting is filed under another matter, and kept when it isn't", async () => {
    const meeting = await meet(lease);
    const made = await record(dana, { matter_id: lease, minutes: 30, meeting_id: meeting });
    await run(dana, "update public.meeting_sessions set title = 'Call with the landlord' where id = $1", [meeting]);
    expect(await meetingOf(made.id)).toBe(meeting);
    await run(dana, "update public.meeting_sessions set matter_id = $2 where id = $1", [meeting, dispute]);
    expect(await meetingOf(made.id)).toBeNull();
  });

  it("can be deleted, and the time stays", async () => {
    const meeting = await meet(lease);
    const made = await record(dana, { matter_id: lease, minutes: 30, meeting_id: meeting });
    await pg.query("delete from public.meeting_sessions where id = $1", [meeting]);
    expect((await run<{ m: string | null }>(dana, "select meeting_id as m from public.time_entries where id = $1", [made.id])).rows).toEqual([{ m: null }]);
  });
});
