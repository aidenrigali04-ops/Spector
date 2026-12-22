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
