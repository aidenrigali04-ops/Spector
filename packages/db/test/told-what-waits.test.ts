import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { Queryable } from "../src/types";
import { createTestDb, createTestDbBefore, createUser, testSpectorDb, type TestPg } from "./harness";

/*
 * Whoever something waits on is told (20261228001010): a package that needs approval and its answer, a check on a
 * matter's closing, and a request for access that waits when a matter changes hands. Who hears of an inquiry is in
 * intake-booking.test.ts; here, what becomes of its notice once its lead is gone, and the ones from before there were any.
 * Hale & Ortiz LLP and everyone here is synthetic.
 */
const RACHEL = "00000000-0000-4000-8000-000000000ba1"; // owner
const PRIYA = "00000000-0000-4000-8000-000000000ba2"; // paralegal
const SAM = "00000000-0000-4000-8000-000000000ba3"; // attorney, who takes consultations
const LENA = "00000000-0000-4000-8000-000000000ba4"; // attorney
const NAMES = new Map([[RACHEL, "Rachel"], [PRIYA, "Priya"], [SAM, "Sam"], [LENA, "Lena"]]);

let db: TestPg;
let firm: string;
let acme: string;
let n = 0;

const one = async <T>(sql: string, params: unknown[] = [], on: Queryable = db) => (await on.query<{ v: T }>(sql, params)).rows[0]?.v as T;
const as = <T>(who: string, sql: string, params: unknown[] = []) => testSpectorDb(db).asMember(who, (tx) => one<T>(sql, params, tx));

async function firmIn(pg: TestPg) {
  for (const [user, name] of NAMES) await createUser(pg, user, `${name.toLowerCase()}@haleortiz.example`);
  const ws = await one<string>("insert into public.workspaces (kind, name, created_by, timezone) values ('org', 'Hale & Ortiz LLP', $1, 'UTC') returning id as v", [RACHEL], pg);
  await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'paralegal'), ($1, $3, 'attorney'), ($1, $4, 'attorney')", [ws, PRIYA, SAM, LENA]);
  await pg.query(
    "insert into public.brand_kits (workspace_id, stage, color, font, portal_address, sender_name, updated_by) values ($1, 'published', '#2457f5', 'inter', 'hale-ortiz', 'Hale & Ortiz', $2)",
    [ws, RACHEL],
  );
  const c = await one<string>("insert into public.clients (workspace_id, kind, name, created_by) values ($1, 'organization', 'Acme Corp', $2) returning id as v", [ws, RACHEL], pg);
  return { ws, c };
}
const takenBy = (who: string | null, pg = db, ws = firm) =>
  pg.query("insert into public.intake_settings (workspace_id, consult_with) values ($1, $2) on conflict (workspace_id) do update set consult_with = excluded.consult_with", [ws, who]);
const prefer = (who: string, what: "assignments" | "requests", on: boolean) =>
  db.query(`insert into public.notification_preferences (workspace_id, user_id, ${what}) values ($1, $2, $3) on conflict (workspace_id, user_id) do update set ${what} = excluded.${what}`, [firm, who, on]);

type Told = { who: string; kind: string; detail: string | null; by: string | null; unread: boolean };
/** Every notice of one inquiry, package or matter, in the order they were made. */
const told = async (column: "inquiry_id" | "release_id" | "record_id", id: string, kinds = ["inquiry", "release", "closing_check", "access_request"]): Promise<Told[]> =>
  (
    await db.query<{ user_id: string; kind: string; detail: string | null; actor_id: string | null; unread: boolean }>(
      `select user_id, kind, detail, actor_id, read_at is null as unread from public.notifications where ${column} = $1 and kind = any ($2) order by created_at, user_id`,
      [id, kinds],
    )
  ).rows.map((r) => ({ who: NAMES.get(r.user_id)!, kind: r.kind, detail: r.detail, by: r.actor_id ? NAMES.get(r.actor_id)! : null, unread: r.unread }));
/** What a member reads of it themselves, their walls and all. */
const reads = (who: string, column: "inquiry_id" | "release_id" | "record_id", id: string) =>
  as<number>(who, `select count(*)::int as v from public.notifications where ${column} = $1`, [id]);

const matter = (access = "open", lead = RACHEL) =>
  one<string>("insert into public.matters (workspace_id, client_id, name, access, lead_id, created_by, status, conflicts_status, conflicts_checked_at, engagement_status, practice_area, fee_terms) values ($1, $2, $3, $4, $5, $6, 'open', 'cleared', now(), 'signed', 'Litigation', 'hourly') returning id as v", [firm, acme, `Matter ${++n}`, access, lead, RACHEL]);

beforeAll(async () => {
  db = await createTestDb();
  ({ ws: firm, c: acme } = await firmIn(db));
}, 120_000);

describe("an inquiry from the firm's form", () => {
  async function inquire(name = `Marla Quince ${++n}`) {
    const id = randomUUID();
    const token = await one<string>("select public.submit_intake('hale-ortiz', $1, 'person', $2, 'marla@example.com', null, 'A lease.', '{}') as v", [id, name]);
    return { id, name, token, client: await one<string>("select client_id as v from public.intake_inquiries where id = $1", [id]) };
  }

  it("is read once the lead it made is deleted", async () => {
    await takenBy(SAM);
    const { id, client } = await inquire();
    await as(PRIYA, "update public.clients set deleted_at = now() where id = $1 returning id as v", [client]);
    expect((await told("inquiry_id", id)).map((t) => `${t.who} ${t.unread}`).sort()).toEqual(["Rachel false", "Sam false"]);
  });

  it("isn't readable once its lead isn't", async () => {
    await takenBy(SAM);
    const { id, client } = await inquire();
    expect(await reads(SAM, "inquiry_id", id)).toBe(1);
    await db.query("insert into public.matters (workspace_id, client_id, name, access, lead_id, created_by) values ($1, $2, 'A sale', 'walled', $3, $3)", [firm, client, RACHEL]);
    expect(await reads(SAM, "inquiry_id", id)).toBe(0);
  });
});

describe("a package that needs approval", () => {
  async function pack(m: string, by = PRIYA) {
    const doc = await one<string>("insert into public.documents (workspace_id, client_id, matter_id, title, owner_id, created_by) values ($1, $2, $3, 'Demand letter', $4, $4) returning id as v", [firm, acme, m, RACHEL]);
    const id = await as<string>(by, "select public.create_release($1, 'advice', 'Demand letter', 'Ask for the deposit', $2) as v", [m, doc]);
    await as(by, "select public.set_release_recipients($1, $2::jsonb) as v", [id, JSON.stringify([{ name: "Ada Moss", address: "ada@acme.example" }])]);
    return id;
  }
  const ask = async (id: string, who: string, by = PRIYA) => (await as<{ fingerprint: string }>(by, "select public.request_release_approval($1, $2, 'Ready') as v", [id, who])).fingerprint;
  const decide = (id: string, by: string, ok: boolean, mark: string, note: string | null = null) => as(by, "select public.decide_release($1, $2, $3, $4) as v", [id, ok, mark, note]);

  it("reaches the lawyer asked, and the answer reaches whoever asked", async () => {
    const m = await matter();
    const id = await pack(m);
    expect(await told("release_id", id)).toEqual([]);
    const mark = await ask(id, SAM);
    expect(await told("release_id", id)).toEqual([{ who: "Sam", kind: "release", detail: "asked", by: "Priya", unread: true }]);
    await decide(id, SAM, false, mark, "Name the clause");
    expect(await told("release_id", id)).toEqual([
      { who: "Sam", kind: "release", detail: "asked", by: "Priya", unread: false },
      { who: "Priya", kind: "release", detail: "changes", by: "Sam", unread: true },
    ]);
    // Asked again, the answer before it is read; approved, theirs.
    await decide(id, SAM, true, await ask(id, SAM));
    expect((await told("release_id", id)).filter((t) => t.unread)).toEqual([{ who: "Priya", kind: "release", detail: "approved", by: "Sam", unread: true }]);
    expect((await told("release_id", id)).every((t) => t.kind === "release")).toBe(true);
  });

  it("takes the question back with an edit, and tells nobody that turned assignments off", async () => {
    const m = await matter();
    const id = await pack(m);
    await ask(id, SAM);
    await as(PRIYA, "select public.update_release($1, null, 'Ask for the deposit and the interest') as v", [id]);
    expect(await told("release_id", id)).toMatchObject([{ who: "Sam", detail: "asked", unread: false }]);
    await prefer(LENA, "assignments", false);
    await ask(id, LENA);
    await prefer(LENA, "assignments", true);
    expect((await told("release_id", id)).map((t) => t.who)).toEqual(["Sam"]);
    // Thrown away, it takes its notices along.
    await as(PRIYA, "select public.discard_release($1) as v", [id]);
    expect(await told("release_id", id)).toEqual([]);
  });

  it("isn't readable by a lawyer who can't open the matter any more", async () => {
    const m = await matter("walled");
    for (const who of [SAM, PRIYA]) await db.query("insert into public.matter_team (matter_id, workspace_id, user_id, role, added_by) values ($1, $2, $3, 'member', $4)", [m, firm, who, RACHEL]);
    const id = await pack(m);
    await ask(id, SAM);
    expect(await reads(SAM, "release_id", id)).toBe(1);
    await db.query("delete from public.matter_team where matter_id = $1 and user_id = $2", [m, SAM]);
    expect(await reads(SAM, "release_id", id)).toBe(0);
  });
});

describe("a check on a matter's closing", () => {
  const give = (m: string, kind: string, to: string, by = RACHEL) => as<{ saved: boolean }>(by, "select public.give_closing_check($1, $2, $3) as v", [m, kind, to]);

  it("reaches whoever it's given to, and is read once it's somebody else's", async () => {
    const m = await matter();
    expect(await give(m, "tasks", PRIYA)).toEqual({ saved: true });
    await give(m, "originals", PRIYA);
    expect(await told("record_id", m)).toEqual([
      { who: "Priya", kind: "closing_check", detail: "tasks", by: "Rachel", unread: true },
      { who: "Priya", kind: "closing_check", detail: "originals", by: "Rachel", unread: true },
    ]);
    await give(m, "tasks", SAM);
    // Given to them again, it says nothing new; taken on by whoever hands them out, nothing at all.
    await give(m, "tasks", SAM);
    await give(m, "billing", RACHEL);
    expect((await told("record_id", m)).filter((t) => t.unread)).toEqual([
      { who: "Priya", kind: "closing_check", detail: "originals", by: "Rachel", unread: true },
      { who: "Sam", kind: "closing_check", detail: "tasks", by: "Rachel", unread: true },
    ]);
  });

  it("is read once it's answered, whoever answers it, and only that one", async () => {
    const m = await matter();
    for (const kind of ["originals", "closing_letter", "tasks"]) await give(m, kind, PRIYA);
    await as(PRIYA, "select public.answer_closing_check($1, 'originals', 'done') as v", [m]);
    await as(RACHEL, "select public.answer_closing_check($1, 'closing_letter', 'done') as v", [m]);
    const unread = async () => (await told("record_id", m)).filter((t) => t.unread).map((t) => t.detail);
    expect(await unread()).toEqual(["tasks"]);
    // Taken back, it's told when it's given again.
    await as(RACHEL, "select public.answer_closing_check($1, 'originals', 'taken_back') as v", [m]);
    expect(await unread()).toEqual(["tasks"]);
  });

  it("is read when the matter closes", async () => {
    const m = await matter();
    await give(m, "originals", PRIYA);
    for (const kind of ["held_money", "closing_letter", "originals"]) await as(RACHEL, "select public.answer_closing_check($1, $2, 'done') as v", [m, kind]);
    expect(await as(RACHEL, "select public.close_matter($1) as v", [m])).toEqual({ closed: true });
    expect(await told("record_id", m)).toMatchObject([{ who: "Priya", unread: false }]);
  });
});

describe("a matter that changes hands", () => {
  const request = (m: string, who: string) => as(who, "select public.request_matter_access($1, null) as v", [m]);
  const lead = (m: string, who: string) => as(RACHEL, "update public.matters set lead_id = $2 where id = $1 returning id as v", [m, who]);
  const waiting = async (m: string) => (await told("record_id", m, ["access_request"])).filter((t) => t.unread).map((t) => `${t.who}: ${t.by}`).sort();

  it("tells its new lead of the requests waiting on it, once, and not of their own", async () => {
    const m = await matter("team");
    await db.query("insert into public.matter_team (matter_id, workspace_id, user_id, role, added_by) values ($1, $2, $3, 'member', $4)", [m, firm, SAM, RACHEL]);
    await request(m, PRIYA);
    await request(m, LENA);
    await lead(m, SAM);
    expect(await waiting(m)).toEqual(["Rachel: Lena", "Rachel: Priya", "Sam: Lena", "Sam: Priya"]);
    await lead(m, RACHEL);
    await lead(m, SAM);
    expect(await waiting(m)).toEqual(["Rachel: Lena", "Rachel: Priya", "Sam: Lena", "Sam: Priya"]);
  });

  it("tells whoever is made a lead of its team, and nobody who only joins it", async () => {
    const m = await matter("team");
    await request(m, PRIYA);
    for (const who of [SAM, LENA]) await db.query("insert into public.matter_team (matter_id, workspace_id, user_id, role, added_by) values ($1, $2, $3, 'member', $4)", [m, firm, who, RACHEL]);
    expect(await waiting(m)).toEqual(["Rachel: Priya"]);
    await as(RACHEL, "update public.matter_team set role = 'lead' where matter_id = $1 and user_id = $2 returning role as v", [m, LENA]);
    expect(await waiting(m)).toEqual(["Lena: Priya", "Rachel: Priya"]);
  });

  it("says nothing to a lead who's outside its wall, or a plain member behind it, until they lead its team", async () => {
    const m = await matter("walled");
    await request(m, PRIYA);
    await db.query("update public.matters set lead_id = $2 where id = $1", [m, SAM]);
    expect(await waiting(m)).toEqual(["Rachel: Priya"]);
    for (const who of [SAM, LENA]) await db.query("insert into public.matter_team (matter_id, workspace_id, user_id, role, added_by) values ($1, $2, $3, 'member', $4)", [m, firm, who, RACHEL]);
    expect(await waiting(m)).toEqual(["Rachel: Priya"]);
    await as(RACHEL, "update public.matter_team set role = 'lead' where matter_id = $1 and user_id = $2 returning role as v", [m, SAM]);
    expect(await waiting(m)).toEqual(["Rachel: Priya", "Sam: Priya"]);
  });

  it("leaves nothing unread with whoever can't answer it any more, and tells them again if they can", async () => {
    const m = await matter("team");
    await db.query("insert into public.matter_team (matter_id, workspace_id, user_id, role, added_by) values ($1, $2, $3, 'lead', $4)", [m, firm, SAM, RACHEL]);
    await request(m, PRIYA);
    await lead(m, SAM);
    await lead(m, LENA);
    // Still one of its team's leads.
    expect(await waiting(m)).toEqual(expect.arrayContaining(["Rachel: Priya", "Sam: Priya"]));
    const role = (as_: string) => as(RACHEL, "update public.matter_team set role = $3::public.matter_team_role where matter_id = $1 and user_id = $2 returning role as v", [m, SAM, as_]);
    await role("member");
    expect(await waiting(m)).not.toContain("Sam: Priya");
    expect(await waiting(m)).toContain("Rachel: Priya");
    await role("lead");
    expect(await waiting(m)).toContain("Sam: Priya");
  });
});

describe("what was waiting before", () => {
  it("reaches whoever it waits on, from when it came", async () => {
    const { db: old, applyRest } = await createTestDbBefore("20261228001010_told_what_waits.sql");
    const { ws, c } = await firmIn(old);
    await takenBy(SAM, old, ws);
    const [waiting, looked] = [randomUUID(), randomUUID()];
    for (const id of [waiting, looked]) await old.query("select public.submit_intake('hale-ortiz', $1, 'person', $2, 'a@example.com', null, 'A lease.', '{}')", [id, `Inquirer ${id.slice(0, 4)}`]);
    await old.query("update public.intake_inquiries set created_at = now() - interval '3 days'");
    // One that came since anybody hears of them, and has been read.
    const heard = randomUUID();
    await old.query("delete from public.notifications");
    await old.query("select public.submit_intake('hale-ortiz', $1, 'person', 'Inquirer heard', 'a@example.com', null, 'A lease.', '{}')", [heard]);
    await old.query("update public.notifications set read_at = now()");
    await testSpectorDb(old).asMember(PRIYA, (tx) => tx.query("update public.intake_inquiries set review = 'clear' where id = $1", [looked]));
    const m = await one<string>("insert into public.matters (workspace_id, client_id, name, access, lead_id, created_by) values ($1, $2, 'A lease', 'open', $3, $3) returning id as v", [ws, c, RACHEL], old);
    const doc = await one<string>("insert into public.documents (workspace_id, client_id, matter_id, title, owner_id, created_by) values ($1, $2, $3, 'Letter', $4, $4) returning id as v", [ws, c, m, RACHEL], old);
    const release = await testSpectorDb(old).asMember(RACHEL, async (tx) => {
      const id = await one<string>("select public.create_release($1, 'advice', 'Letter', 'Advise', $2) as v", [m, doc], tx);
      await tx.query("select public.set_release_recipients($1, $2::jsonb)", [id, JSON.stringify([{ name: "Ada", address: "ada@acme.example" }])]);
      await tx.query("select public.request_release_approval($1, $2)", [id, LENA]);
      return id;
    });
    expect(await one("select count(*)::int as v from public.notifications where read_at is null", [], old)).toBe(0);
    await applyRest();
    const rows = await old.query<{ user_id: string; about: string; old: boolean }>(
      "select user_id, coalesce(inquiry_id, release_id) as about, created_at < now() - interval '2 days' as old from public.notifications where kind in ('inquiry', 'release') and read_at is null order by kind, user_id",
    );
    expect(rows.rows).toEqual([
      { user_id: RACHEL, about: waiting, old: true },
      { user_id: SAM, about: waiting, old: true },
      { user_id: LENA, about: release, old: false },
    ]);
  }, 120_000);
});
