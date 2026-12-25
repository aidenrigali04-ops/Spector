import { beforeAll, describe, expect, it } from "vitest";
import { firmsOf } from "../src/repo/members";
import { createLocalPerson, onboardNewFirm, personWithoutFirm, type OnboardingAnswers } from "../src/repo/onboarding";
import type { SpectorDb } from "../src/types";
import { asUser, createTestDb, createUser, testSpectorDb, type TestPg } from "./harness";

// S2: self-serve sign-up and onboarding. A new person makes their own firm, once, and is its owner.
const NEW_PERSON = "5e2a0000-0000-4000-8000-0000000000b1";
const RACER = "5e2a0000-0000-4000-8000-0000000000b2";

let pg: TestPg;
let db: SpectorDb;

const answers = (over: Partial<OnboardingAnswers> = {}): OnboardingAnswers => ({
  name: "Robin Vale",
  title: "Attorney",
  persona: "lawyer",
  practicingLawyer: true,
  firmName: "Vale Law",
  size: "solo",
  states: ["NY", "NJ"],
  practiceAreas: ["employment", "litigation"],
  answerLength: "short",
  citationStyle: "plain",
  jurisdiction: "New York",
  timezone: "America/Chicago",
  ...over,
});

beforeAll(async () => {
  pg = await createTestDb();
  db = testSpectorDb(pg);
  await createUser(pg, NEW_PERSON, "robin@valelaw.example");
  await createUser(pg, RACER, "casey@racer.example");
}, 60_000);

describe("onboarding a new firm", () => {
  it("finds a signed-up person who has no firm yet", async () => {
    expect(await personWithoutFirm(db, NEW_PERSON)).toMatchObject({ userId: NEW_PERSON, email: "robin@valelaw.example" });
  });

  it("makes the firm with the person as owner, its profile filled and setup started", async () => {
    const { firmId, created } = await onboardNewFirm(db, NEW_PERSON, answers());
    expect(created).toBe(true);
    const [member] = await firmsOf(db, NEW_PERSON);
    expect(member).toMatchObject({ firmId, firmName: "Vale Law", role: "owner", name: "Robin Vale" });

    const firm = await pg.query<{ size: string; states: string[]; practice_areas: string[]; timezone: string; started: boolean }>(
      "select size, states, practice_areas, timezone, setup_started_at is not null as started from public.workspaces where id = $1",
      [firmId],
    );
    expect(firm.rows[0]).toEqual({ size: "solo", states: ["NY", "NJ"], practice_areas: ["employment", "litigation"], timezone: "America/Chicago", started: true });

    // Guided setup sees the profile step as done, and the owner isn't sent back through it.
    const setup = await asUser(pg, NEW_PERSON, (q) =>
      q.query<{ profile: boolean; started: boolean }>("select profile, started_at is not null as started from public.firm_setup($1)", [firmId]),
    );
    expect(setup.rows[0]).toEqual({ profile: true, started: true });

    const prefs = await asUser(pg, NEW_PERSON, (q) =>
      q.query("select answer_length, citation_style, default_jurisdiction from public.member_preferences"),
    );
    expect(prefs.rows).toEqual([{ answer_length: "short", citation_style: "plain", default_jurisdiction: "New York" }]);

    const profile = await pg.query("select display_name, title, persona::text from public.profiles where id = $1", [NEW_PERSON]);
    expect(profile.rows[0]).toEqual({ display_name: "Robin Vale", title: "Attorney", persona: "lawyer" });
    expect(await personWithoutFirm(db, NEW_PERSON)).toBeNull();

    // Their profile starts as a practicing lawyer's, inside the firm, with their practice areas.
    const started = await pg.query("select slug, practicing_lawyer, visibility, practice_areas from public.member_profiles where user_id = $1", [NEW_PERSON]);
    expect(started.rows[0]).toEqual({ slug: "robin-vale", practicing_lawyer: true, visibility: "firm", practice_areas: ["employment", "litigation"] });
  });

  it("never makes a second firm: a second submit gets the first firm back, unchanged", async () => {
    const [before] = await firmsOf(db, NEW_PERSON);
    const again = await onboardNewFirm(db, NEW_PERSON, answers({ firmName: "Another Name" }));
    expect(again).toEqual({ firmId: before!.firmId, created: false });
    expect((await firmsOf(db, NEW_PERSON)).map((m) => m.firmName)).toEqual(["Vale Law"]);
  });

  it("makes one firm when two submits race", async () => {
    const [a, b] = await Promise.all([
      onboardNewFirm(db, RACER, answers({ name: "Casey Racer", firmName: "Racer & Co", size: "2_10" })),
      onboardNewFirm(db, RACER, answers({ name: "Casey Racer", firmName: "Racer & Co", size: "2_10" })),
    ]);
    expect(a.firmId).toBe(b.firmId);
    expect([a.created, b.created].sort()).toEqual([false, true]);
    expect(await firmsOf(db, RACER)).toHaveLength(1);
  });

  it("starts a claimed page set to publish, with the admissions waiting to be checked and nothing on the web", async () => {
    const claimer = "5e2a0000-0000-4000-8000-0000000000b3";
    const clerk = "5e2a0000-0000-4000-8000-0000000000b4";
    await createUser(pg, claimer, "ada@claims.example");
    await createUser(pg, clerk, "bo@claims.example");
    const bars = [{ state: "NY", barNumber: "5123456", admittedYear: 2014 }, { state: "NJ", barNumber: "77", admittedYear: null }];
    const certifications = [{ field: "Civil trial law", by: "National Board of Trial Advocacy", year: 2019, approved: "aba" }];
    const clients = { headline: "I help people with lawsuits.", consultFee: 0, consultMinutes: 30, meets: ["video"], certifications };
    await onboardNewFirm(db, claimer, answers({ name: "Ada Claims", claiming: true, bars, ...clients }));
    const page = await pg.query("select visibility, headline, consult_fee, consult_minutes, meets, certifications from public.member_profiles where user_id = $1", [claimer]);
    expect(page.rows[0]).toEqual({ visibility: "public", headline: "I help people with lawsuits.", consult_fee: 0, consult_minutes: 30, meets: ["video"], certifications });
    const added = await pg.query("select state, bar_number, admitted_year, status from public.bar_admissions where user_id = $1 order by state desc", [claimer]);
    expect(added.rows).toEqual([
      { state: "NY", bar_number: "5123456", admitted_year: 2014, status: "pending" },
      { state: "NJ", bar_number: "77", admitted_year: null, status: "pending" },
    ]);
    expect((await pg.query("select 1 from public.member_profile_versions where user_id = $1", [claimer])).rows).toEqual([]);

    // An account made for a page has no trial running until its owner starts it, and starting it twice changes nothing.
    const trialOf = async (who: string) => {
      const [m] = await firmsOf(db, who);
      const w = await pg.query<{ only: boolean; began: string | null }>("select profile_only as only, trial_started_at::text as began from public.workspaces where id = $1", [m!.firmId]);
      return { firmId: m!.firmId, ...w.rows[0]! };
    };
    const before = await trialOf(claimer);
    expect(before).toMatchObject({ only: true, began: null });
    const start = (who: string, ws: string) => db.asMember(who, (q) => q.query("select public.start_trial($1)", [ws]));
    await expect(start(clerk, before.firmId)).rejects.toMatchObject({ code: "42501" });
    await start(claimer, before.firmId);
    const running = await trialOf(claimer);
    expect(running.only).toBe(false);
    expect(running.began).not.toBeNull();
    await start(claimer, before.firmId);
    expect(await trialOf(claimer)).toEqual(running);
    expect((await pg.query("select 1 from public.audit_events where workspace_id = $1 and action = 'firm.trial_started'", [before.firmId])).rows).toHaveLength(1);
    // Everyone else's starts with the workspace, and no member can move it.
    const other = await trialOf(NEW_PERSON);
    expect(other).toMatchObject({ only: false });
    expect(other.began).not.toBeNull();
    await expect(asUser(pg, NEW_PERSON, (q) => q.query("update public.workspaces set trial_started_at = now() where id = $1", [other.firmId]))).rejects.toMatchObject({ code: "42501" });

    // Someone who isn't a lawyer or a student has no page to publish and no admissions, whatever was sent.
    await onboardNewFirm(db, clerk, answers({ name: "Bo Clerk", title: "Paralegal", practicingLawyer: false, claiming: true, bars, ...clients }));
    expect((await pg.query("select visibility, headline, meets, certifications from public.member_profiles where user_id = $1", [clerk])).rows[0]).toEqual({ visibility: "firm", headline: null, meets: [], certifications: [] });
    expect((await pg.query("select 1 from public.bar_admissions where user_id = $1", [clerk])).rows).toEqual([]);

    // Closing Home's claim card is the person's own to do, and nobody else's.
    const close = (as: string, whose: string) => asUser(pg, as, (q) => q.query("update public.profiles set claim_prompt_closed_at = now() where id = $1 returning id", [whose]));
    expect((await close(clerk, claimer)).rows).toEqual([]);
    expect((await close(claimer, claimer)).rows).toHaveLength(1);
  });

  it("starts a student's page with what they've done, and publishes it as written", async () => {
    const student = "5e2a0000-0000-4000-8000-0000000000b5";
    await createUser(pg, student, "noa@school.example");
    const experience = [{ title: "Housing clinic", place: "Rutgers Law", years: "2026", detail: "Drafted answers for tenants." }, { title: "Moot court" }];
    const { firmId } = await onboardNewFirm(db, student, answers({ name: "Noa Reed", title: null, persona: "student", practicingLawyer: false, school: "Rutgers Law", claiming: true, headline: "Second-year drawn to housing", bio: "One.\n\nTwo.", experience, skills: ["Legal research"], consultFee: 0 }));
    const saved = await pg.query("select headline, bio, experience, skills, consult_fee from public.member_profiles where user_id = $1", [student]);
    expect(saved.rows[0]).toEqual({ headline: "Second-year drawn to housing", bio: "One.\n\nTwo.", experience, skills: ["Legal research"], consult_fee: null });
    await db.asMember(student, (q) => q.query("select * from public.publish_member_profile($1)", [firmId]));
    const copy = await pg.query<{ content: Record<string, unknown> }>("select content from public.member_profile_versions where user_id = $1", [student]);
    expect(copy.rows[0]!.content).toMatchObject({ kind: "student", school: "Rutgers Law", experience });
    // The database holds the entry's shape whatever is sent.
    const set = (value: unknown) => asUser(pg, student, (q) => q.query("update public.member_profiles set experience = $2::jsonb where user_id = $1", [student, JSON.stringify(value)]));
    for (const bad of [[{ place: "No title" }], [{ title: "x", link: "https://x.example" }], [{ title: "x".repeat(101) }], Array(7).fill({ title: "x" }), { title: "x" }, ["x"]])
      await expect(set(bad)).rejects.toMatchObject({ code: "23514" });
  });

  it("refuses an account that doesn't exist", async () => {
    await expect(onboardNewFirm(db, "5e2a0000-0000-4000-8000-0000000000ff", answers())).rejects.toThrow();
  });
});

describe("local sign-up", () => {
  it("makes the account once, and hands back an unfinished one instead of a duplicate", async () => {
    const made = await createLocalPerson(db, { email: "Jo@Local.example", name: "Jo Park" });
    expect(made).toHaveProperty("userId");
    const again = await createLocalPerson(db, { email: "jo@local.example", name: "Jo P." });
    expect(again).toEqual(made);
    const person = await personWithoutFirm(db, (made as { userId: string }).userId);
    expect(person).toMatchObject({ name: "Jo Park", email: "jo@local.example" });
  });

  it("says an email already in a firm has an account", async () => {
    expect(await createLocalPerson(db, { email: "ROBIN@valelaw.example", name: "Someone" })).toBe("has-firm");
  });
});
