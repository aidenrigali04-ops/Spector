import { beforeAll, describe, expect, it } from "vitest";
import { countDirectory, countProfileVisit, directoryPhoto, lawyerChoices, listDirectory, listedPlaces, listedSlugs, pagePhoto, pendingBarAdmissions, publishedProfile, requestConsultation, type DirectorySearch } from "../src/repo/directory";
import type { Queryable, SpectorDb } from "../src/types";
import { allowSeveralFirms, asAnon, createTestDb, createUser, testSpectorDb, type TestPg } from "./harness";

// S4: the public directory, bar admissions, student profiles and the requests a page brings in.
const LAWYER = "5e4a0000-0000-4000-8000-0000000000c1";
const PENDING = "5e4a0000-0000-4000-8000-0000000000c2";
const STUDENT = "5e4a0000-0000-4000-8000-0000000000c3";
const OTHER = "5e4a0000-0000-4000-8000-0000000000c4";
const PEOPLE = [
  [LAWYER, "Elena Park", "Park Family Law", "5e4a0000-0000-4000-8000-00000000f001"],
  [PENDING, "Hana Lee", "Lee Law", "5e4a0000-0000-4000-8000-00000000f002"],
  [STUDENT, "Noah Reyes", "Noah's workspace", "5e4a0000-0000-4000-8000-00000000f003"],
  [OTHER, "Omar Diaz", "Diaz LLP", "5e4a0000-0000-4000-8000-00000000f004"],
] as const;
const firmOf = (who: string) => PEOPLE.find((p) => p[0] === who)![3];
const ALL: DirectorySearch = { words: [], area: null, state: null, term: null, limit: 20, offset: 0 };
const SOON = "2099-01-12T15:00:00.000Z";
const LATER = "2099-01-13T15:00:00.000Z";

let db: TestPg;
let sdb: SpectorDb;
const as = <T>(who: string, fn: (q: Queryable) => Promise<T>) => sdb.asMember(who, fn);
const publish = (who: string) => as(who, (q) => q.query("select * from public.publish_member_profile($1)", [firmOf(who)]));
const names = async (kind: "lawyer" | "student", s: Partial<DirectorySearch> = {}) =>
  (await listDirectory(sdb, kind, { ...ALL, ...s })).entries.map((e) => e.content.name);
const invite = (who: string, times = [SOON, LATER], slug = "noah-reyes") =>
  as(who, (q) => q.query<{ id: string }>("select public.invite_to_interview($1, $2, 'Could we talk?', $3::timestamptz[]) as id", [firmOf(who), slug, times]));
const answer = (who: string, id: string, what: string, time: string | null = null) =>
  as(who, (q) => q.query("select public.answer_profile_request($1, $2, $3::timestamptz, null)", [id, what, time]));
const decide = (id: string, ok = true) => db.query("select public.decide_bar_admission($1, $2, null, 'staff@spector.example')", [id, ok]);
const addBar = (who: string, state: string, number: string) =>
  as(who, (q) => q.query<{ id: string }>("insert into public.bar_admissions (user_id, state, bar_number, admitted_year) values ($1, $2, $3, 2014) returning id", [who, state, number]));

beforeAll(async () => {
  db = await createTestDb();
  await allowSeveralFirms(db);
  sdb = testSpectorDb(db);
  for (const [id, name, firm, ws] of PEOPLE) {
    await createUser(db, id, `${name.split(" ")[0]!.toLowerCase()}@x.example`);
    await db.query("update public.profiles set display_name = $2, title = 'Attorney' where id = $1", [id, name]);
    await db.query("insert into public.workspaces (id, kind, name, created_by) values ($1, 'org', $2, $3)", [ws, firm, id]);
  }
  for (const who of [LAWYER, PENDING])
    await as(who, (q) =>
      q.query(
        `insert into public.member_profiles (user_id, practicing_lawyer, practice_areas, languages, city, state, visibility)
         values ($1, true, '{family}', '{English,Korean}', 'Brooklyn', 'NY', 'public')`,
        [who],
      ),
    );
}, 60_000);

describe("student profiles", () => {
  it("leave the firm only with a school, and never as a lawyer's too", async () => {
    const add = (cols: string, vals: string) => as(STUDENT, (q) => q.query(`insert into public.member_profiles (user_id${cols}) values ($1${vals})`, [STUDENT]));
    await expect(add(", law_student, visibility", ", true, 'public'")).rejects.toThrow(/school/);
    await expect(add(", law_student, practicing_lawyer", ", true, true")).rejects.toThrow(/one_kind/);
    await add(", law_student, visibility, school, school_year, intern_term, skills, practice_areas, city, state", ", true, 'public', 'Kingsbridge Law School', '2l', 'summer-2027', '{Moot court}', '{family}', 'Brooklyn', 'NY'");
    await publish(STUDENT);
    const p = await publishedProfile(sdb, "student", "noah-reyes");
    expect(p).toMatchObject({ listed: true, open: true, admissions: [], content: { kind: "student", school: "Kingsbridge Law School", term: "summer-2027", skills: ["Moot court"] } });
    expect(p!.content).not.toHaveProperty("firm");
    expect(p!.content).not.toHaveProperty("title");
    // Not a lawyer's page, and never in the lawyers' list.
    expect(await publishedProfile(sdb, "lawyer", "noah-reyes")).toBeNull();
    expect(await names("lawyer")).toEqual([]);
  });

  it("are found by term, area and words", async () => {
    expect(await names("student", { term: "summer-2027", area: "family", words: ["moot", "kingsbridge"] })).toEqual(["Noah Reyes"]);
    expect(await names("student", { term: "fall-2027" })).toEqual([]);
    expect(await names("student", { words: ["100%_"] })).toEqual([]);
  });
});

describe("bar admissions", () => {
  let id: string;
  it("start unchecked: the page works by link and isn't listed", async () => {
    await publish(LAWYER);
    await publish(PENDING);
    id = (await addBar(LAWYER, "NY", "512-3456")).rows[0]!.id;
    expect(await names("lawyer")).toEqual([]);
    expect(await publishedProfile(sdb, "lawyer", "elena-park")).toMatchObject({ listed: false, admissions: [], answersTo: ["NY"] });
    expect((await pendingBarAdmissions(sdb)).map((a) => [a.name, a.barNumber])).toEqual([["Elena Park", "512-3456"]]);
  });

  it("can't be checked or read by anyone but their person and the staff", async () => {
    await expect(as(LAWYER, (q) => q.query("update public.bar_admissions set status = 'verified'"))).rejects.toThrow(/permission/);
    await expect(as(LAWYER, (q) => q.query("insert into public.bar_admissions (user_id, state, bar_number, status) values ($1, 'NJ', '1', 'verified')", [LAWYER]))).rejects.toThrow(/permission/);
    await expect(as(LAWYER, (q) => q.query("select public.decide_bar_admission($1, true, null, 'me')", [id]))).rejects.toThrow(/only the server/);
    expect((await as(OTHER, (q) => q.query("select 1 from public.bar_admissions"))).rows).toHaveLength(0);
    await expect(asAnon(db, (q) => q.query("select 1 from public.bar_admissions"))).rejects.toThrow();
  });

  it("list the lawyer once checked, one person to a number", async () => {
    await decide(id);
    expect(await names("lawyer", { words: ["brooklyn", "korean"], area: "family", state: "NY" })).toEqual(["Elena Park"]);
    expect(await names("lawyer", { state: "NJ" })).toEqual([]);
    expect(await listedSlugs(sdb)).toEqual(["elena-park"]);
    expect(await listedPlaces(sdb)).toEqual([{ area: "family", state: "NY" }]);
    await expect(decide(id)).rejects.toThrow(/already decided/);
    const copycat = (await addBar(PENDING, "NY", "5123456")).rows[0]!.id;
    await expect(decide(copycat)).rejects.toThrow(/one_person_per_number/);
  });

  it("say whose advertising rules a page answers to: where they work, and every admission given unless it was turned down", async () => {
    const answersTo = async (slug: string) => (await publishedProfile(sdb, "lawyer", slug))!.answersTo;
    expect(await answersTo("hana-lee")).toEqual(["NY"]);
    const ohio = (await addBar(PENDING, "OH", "0099")).rows[0]!.id;
    expect(await answersTo("hana-lee")).toEqual(["NY", "OH"]);
    await decide(ohio, false);
    expect(await answersTo("hana-lee")).toEqual(["NY"]);
  });

  it("stop counting when the published name changes", async () => {
    await db.query("update public.profiles set display_name = 'Someone Famous' where id = $1", [LAWYER]);
    await publish(LAWYER);
    expect(await names("lawyer")).toEqual([]);
    expect(await listedPlaces(sdb)).toEqual([]);
    expect((await publishedProfile(sdb, "lawyer", "elena-park"))!.admissions).toEqual([]);
    await db.query("update public.profiles set display_name = 'Elena Park' where id = $1", [LAWYER]);
    await publish(LAWYER);
    expect(await names("lawyer")).toEqual(["Elena Park"]);
  });
});

describe("photos", () => {
  it("are public only while a published page shows them", async () => {
    const photo = (await as(LAWYER, (q) =>
      q.query<{ id: string }>("insert into public.member_photos (user_id, content_type, bytes, width, height) values ($1, 'image/png', '\\x01', 64, 64) returning id", [LAWYER]),
    )).rows[0]!.id;
    await as(LAWYER, (q) => q.query("update public.member_profiles set photo = $2 where user_id = $1", [LAWYER, photo]));
    expect(await directoryPhoto(sdb, photo)).toBeNull();
    await publish(LAWYER);
    expect(await directoryPhoto(sdb, photo)).toMatchObject({ type: "image/png" });
    expect(await pagePhoto(sdb, "elena-park")).toMatchObject({ type: "image/png" });
    await as(LAWYER, (q) => q.query("select public.withdraw_member_profile()"));
    expect(await directoryPhoto(sdb, photo)).toBeNull();
    expect(await pagePhoto(sdb, "elena-park")).toBeNull();
    expect(await publishedProfile(sdb, "lawyer", "elena-park")).toBeNull();
    await publish(LAWYER);
  });
});

describe("visits to a page", () => {
  const counted = async (who: string) => (await as(who, (q) => q.query<{ kind: string; times: number }>("select kind, times from public.member_profile_visits order by kind"))).rows;

  it("are counted by the day and by what brought them, for the page's owner only", async () => {
    await countProfileVisit(sdb, "elena-park", "card", null);
    await countProfileVisit(sdb, "elena-park", "card", OTHER);
    await countProfileVisit(sdb, "elena-park", "other", null);
    await countProfileVisit(sdb, "elena-park", "saved", null);
    expect(await counted(LAWYER)).toEqual([{ kind: "card", times: 2 }, { kind: "other", times: 1 }, { kind: "saved", times: 1 }]);
    expect(await counted(OTHER)).toEqual([]);
    await expect(asAnon(db, (q) => q.query("select 1 from public.member_profile_visits"))).rejects.toThrow();
  });

  it("fall on the day it is where the firm is", async () => {
    const firm = firmOf(LAWYER);
    const { timezone } = (await db.query<{ timezone: string }>("select timezone from public.workspaces where id = $1", [firm])).rows[0]!;
    // One of these is always on another date than London.
    const away = (
      await db.query<{ tz: string; day: string }>(
        `select tz, (now() at time zone tz)::date::text as day from (values ('Pacific/Kiritimati'), ('Etc/GMT+12')) z (tz)
         where (now() at time zone tz)::date <> (now() at time zone 'utc')::date limit 1`,
      )
    ).rows[0]!;
    await db.query("update public.workspaces set timezone = $2 where id = $1", [firm, away.tz]);
    await countProfileVisit(sdb, "elena-park", "website", null);
    await db.query("update public.workspaces set timezone = $2 where id = $1", [firm, timezone]);
    const counted = await as(LAWYER, (q) => q.query<{ day: string }>("select day::text as day from public.member_profile_visits where kind = 'website'"));
    expect(counted.rows).toEqual([{ day: away.day }]);
  });

  it("leave out the owner's own, an address with no page, and a page that has come down", async () => {
    const before = await counted(LAWYER);
    await countProfileVisit(sdb, "elena-park", "card", LAWYER);
    await countProfileVisit(sdb, "nobody-here", "card", null);
    await as(LAWYER, (q) => q.query("select public.withdraw_member_profile()"));
    await countProfileVisit(sdb, "elena-park", "card", null);
    expect(await counted(LAWYER)).toEqual(before);
    await publish(LAWYER);
  });

  it("are added by the server alone", async () => {
    await expect(as(LAWYER, (q) => q.query("select public.count_profile_visit('elena-park', 'card')"))).rejects.toThrow(/only the server/);
    await expect(as(LAWYER, (q) => q.query("update public.member_profile_visits set times = 1000"))).rejects.toThrow(/permission denied/);
    await expect(countProfileVisit(sdb, "elena-park", "opened" as never, null)).rejects.toThrow(/kind/);
  });
});

describe("consultation requests", () => {
  const ask = (email: string, slug = "elena-park") => requestConsultation(sdb, slug, { name: "Maya Chen", email, phone: null, message: "A custody schedule" });
  const kept = async () => (await as(LAWYER, (q) => q.query<{ from_email: string }>("select from_email from public.profile_requests where kind = 'consultation'"))).rows.length;

  it("reach the lawyer and nobody else, at most three a day from one address", async () => {
    for (let i = 0; i < 5; i++) await ask("Maya@x.example");
    expect(await kept()).toBe(3);
    expect((await as(OTHER, (q) => q.query("select 1 from public.profile_requests"))).rows).toHaveLength(0);
    await expect(as(OTHER, (q) => q.query("select public.request_consultation('elena-park', 'a', 'a@x.example', null, 'b')"))).rejects.toThrow(/only the server/);
    await expect(asAnon(db, (q) => q.query("select 1 from public.profile_requests"))).rejects.toThrow();
  });

  it("aren't kept for a student, an unknown page or a lawyer who isn't taking clients", async () => {
    await ask("b@x.example", "noah-reyes");
    await ask("b@x.example", "nobody-here");
    await as(LAWYER, (q) => q.query("update public.member_profiles set open_to_requests = false where user_id = $1", [LAWYER]));
    await ask("b@x.example");
    expect(await kept()).toBe(3);
  });

  it("are marked done by the lawyer, once", async () => {
    const id = (await db.query<{ id: string }>("select id from public.profile_requests where to_user = $1 limit 1", [LAWYER])).rows[0]!.id;
    await expect(answer(LAWYER, id, "accepted", SOON)).rejects.toThrow();
    await expect(answer(OTHER, id, "done")).rejects.toThrow(/Only the person asked/);
    await answer(LAWYER, id, "done");
    await expect(answer(LAWYER, id, "done")).rejects.toThrow(/already answered/);
  });
});

describe("interview invitations", () => {
  let id: string;
  it("come from a firm, to a student, with times ahead", async () => {
    await expect(invite(OTHER, [])).rejects.toThrow(/one to three times/);
    await expect(invite(OTHER, ["2020-01-01T00:00:00Z"])).rejects.toThrow(/passed/);
    await expect(invite(OTHER, [SOON], "elena-park")).rejects.toThrow(/isn't taking requests/);
    await expect(invite(STUDENT)).rejects.toThrow(/Only a firm/);
    await expect(as(OTHER, (q) => q.query("select public.invite_to_interview($1, 'noah-reyes', 'x', $2::timestamptz[])", [firmOf(LAWYER), [SOON]]))).rejects.toThrow(/Only a firm/);
    id = (await invite(OTHER)).rows[0]!.id;
    await expect(invite(OTHER)).rejects.toThrow(/already has an invitation/);
  });

  it("are accepted by the student at one of the times, and the firm sees it", async () => {
    await expect(answer(STUDENT, id, "accepted", "2099-02-01T00:00:00Z")).rejects.toThrow(/Pick one/);
    await expect(answer(OTHER, id, "accepted", SOON)).rejects.toThrow(/Only the person asked/);
    await answer(STUDENT, id, "accepted", LATER);
    const seen = await as(OTHER, (q) => q.query<{ status: string; from_firm: string }>("select status, from_firm from public.profile_requests where id = $1", [id]));
    expect(seen.rows).toEqual([{ status: "accepted", from_firm: "Diaz LLP" }]);
    await expect(as(STUDENT, (q) => q.query("update public.profile_requests set status = 'new'"))).rejects.toThrow(/permission/);
  });
});

describe("what a request sets off", () => {
  const notices = async (who: string) =>
    (await as(who, (q) => q.query<{ kind: string; detail: string | null; read: boolean }>("select kind, detail, read_at is not null as read from public.notifications where workspace_id = $1 order by created_at, kind", [firmOf(who)]))).rows;
  let id: string;

  it("tells the person asked, the inviter once it's answered, and a lawyer whose admission was checked", async () => {
    expect(await notices(STUDENT)).toEqual([{ kind: "request", detail: "Omar Diaz", read: true }]);
    expect(await notices(OTHER)).toEqual([{ kind: "request_answer", detail: "Noah Reyes", read: false }]);
    expect((await notices(LAWYER)).filter((n) => n.kind === "bar_check").length).toBeGreaterThan(0);
    expect((await notices(LAWYER)).filter((n) => n.kind === "request")).toHaveLength(3);
  });

  it("stays quiet for someone who turned these off", async () => {
    await as(LAWYER, (q) => q.query("update public.member_profiles set open_to_requests = true where user_id = $1", [LAWYER]));
    await as(LAWYER, (q) => q.query("insert into public.notification_preferences (workspace_id, requests) values ($1, false)", [firmOf(LAWYER)]));
    await requestConsultation(sdb, "elena-park", { name: "Theo Barnes", email: "theo@x.example", phone: "555-0142", message: "A custody schedule", others: ["Granite Lettings", " ", "Granite Lettings"] });
    expect((await notices(LAWYER)).filter((n) => n.kind === "request")).toHaveLength(3);
    const r = await as(LAWYER, (q) => q.query<{ id: string; other_parties: string[]; to_workspace: string }>("select id, other_parties, to_workspace from public.profile_requests where from_email = 'theo@x.example'"));
    expect(r.rows[0]).toMatchObject({ other_parties: ["Granite Lettings"], to_workspace: firmOf(LAWYER) });
    id = r.rows[0]!.id;
  });

  it("becomes a lead at the page's own firm, once, with the conflict search beside it", async () => {
    const add = (who: string, ws: string) => as(who, (q) => q.query<{ c: string }>("select public.add_request_to_clients($1, $2) as c", [id, ws]));
    await as(LAWYER, (q) => q.query("select public.create_client(gen_random_uuid(), $1, 'person', 'Theo Barnes')", [firmOf(LAWYER)]));
    await expect(add(OTHER, firmOf(OTHER))).rejects.toThrow(/Only the lawyer asked/);
    await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'member')", [firmOf(OTHER), LAWYER]);
    await expect(add(LAWYER, firmOf(OTHER))).rejects.toThrow(/another firm/);
    const client = (await add(LAWYER, firmOf(LAWYER))).rows[0]!.c;
    expect((await add(LAWYER, firmOf(LAWYER))).rows[0]!.c).toBe(client);
    const lead = await as(LAWYER, (q) =>
      q.query("select c.name, c.status, c.responsible_id, i.source, i.matches_client, i.review, i.other_parties, r.status as request from public.clients c join public.intake_inquiries i on i.client_id = c.id join public.profile_requests r on r.client_id = c.id where c.id = $1", [client]),
    );
    expect(lead.rows).toEqual([
      { name: "Theo Barnes (web inquiry)", status: "lead", responsible_id: LAWYER, source: "profile", matches_client: true, review: "pending", other_parties: ["Granite Lettings"], request: "done" },
    ]);
    const trail = await db.query("select actor_id from public.audit_events where action = 'client.inquiry_received' and target_id = $1", [client]);
    expect(trail.rows).toEqual([{ actor_id: LAWYER }]);
  });
});

describe("finding a lawyer", () => {
  const find = (s: Partial<DirectorySearch>) => names("lawyer", s);
  beforeAll(async () => {
    for (const [who, fee, fees, meets] of [[LAWYER, 0, "{flat}", "{video}"], [PENDING, 200, "{hourly}", "{office}"]] as const) {
      await as(who, (q) => q.query("update public.member_profiles set consult_fee = $2, consult_minutes = 30, fee_models = $3, meets = $4 where user_id = $1", [who, fee, fees, meets]));
      await publish(who);
    }
    // Whatever earlier tests left: Elena is checked in New York only, Hana in New Jersey only, whatever their address says.
    await db.query("delete from public.bar_admissions");
    for (const [who, state, n] of [[LAWYER, "NY", "9001"], [PENDING, "NJ", "9002"]] as const) await decide((await addBar(who, state, n)).rows[0]!.id);
  });

  it("goes by where they're admitted, not where their office is", async () => {
    // Both work from Brooklyn.
    expect(await find({ state: "NJ" })).toEqual(["Hana Lee"]);
    expect(await find({ state: "NY" })).toEqual(["Elena Park"]);
    expect(await find({ read: { area: "family", state: "NJ", language: null } })).toEqual(["Hana Lee"]);
  });

  it("filters by what a first talk costs, how they charge and how they meet", async () => {
    expect(await find({ free: true })).toEqual(["Elena Park"]);
    expect(await find({ fee: "hourly" })).toEqual(["Hana Lee"]);
    expect(await find({ meets: "video", language: "korean" })).toEqual(["Elena Park"]);
    expect((await publishedProfile(sdb, "lawyer", "elena-park"))!.content).toMatchObject({ consultFee: 0, consultMinutes: 30, feeModels: ["flat"], meets: ["video"] });
  });

  it("finds a person by name whatever the words were read as, but holds to a choice", async () => {
    const read = { area: "tax", state: null, language: null };
    expect(await find({ read, loose: true, name: ["hana", "lee"] })).toEqual(["Hana Lee"]);
    expect(await find({ read, loose: true, name: ["hana", "lee"], area: "tax" })).toEqual([]);
  });

  it("puts a match on the leftover words first, then changes the order with the day", async () => {
    expect((await find({ loose: true, words: ["hana"], read: { area: "family", state: null, language: null } }))[0]).toBe("Hana Lee");
    const firsts = new Set<string>();
    for (let d = 1; d <= 20; d++) firsts.add((await find({ day: `2026-12-${String(d).padStart(2, "0")}` }))[0]!);
    expect(firsts.size).toBe(2);
    expect(await find({ day: "2026-12-05" })).toEqual(await find({ day: "2026-12-05" }));
  });

  it("offers only what's there, and counts what a change would find", async () => {
    expect(await lawyerChoices(sdb)).toEqual({ listed: 2, areas: ["family"], languages: expect.arrayContaining(["English", "Korean"]) });
    expect(await countDirectory(sdb, "lawyer", [{ ...ALL, state: "NJ", free: true }, { ...ALL, state: "NJ" }])).toEqual([0, 1]);
  });
});
