import type { SpectorDb } from "../types";

/*
 * S2: self-serve sign-up and onboarding (docs/phases/s-site-and-directory.md). A new person makes their own firm and
 * is its owner. Server lookups and writes only: the caller has already proved who the person is (Supabase's emailed
 * code, or the local sign-up on this computer), so these run as the server, never as a member.
 */

/** The person signing up, before they belong to any firm. */
export interface NewPerson {
  userId: string;
  name: string;
  email: string;
}

/** What onboarding asks, already checked against the firm profile's lists (`parseOnboarding` in @spector/core). */
export interface OnboardingAnswers {
  /** The person's own name, as the firm will see it. */
  name: string;
  /** "Attorney", "Paralegal" and so on: shown on their profile; free text, at most 120 characters. */
  title: string | null;
  persona: "lawyer" | "student";
  /** Starts the person's profile (S3) as a practicing lawyer's, so it may later leave the firm. */
  practicingLawyer: boolean;
  /** A law student's school and year start their profile as a student's instead (S4). */
  school?: string | null;
  schoolYear?: string | null;
  firmName: string;
  size: string;
  states: string[];
  practiceAreas: string[];
  answerLength: "short" | "standard";
  citationStyle: "bluebook" | "plain";
  jurisdiction: string | null;
  /** The browser's time zone, already checked; null keeps the firm's default. */
  timezone: string | null;
  /**
   * They came for a public page (S5): the profile starts set to publish (nothing is on the web until they publish it),
   * and the workspace's free trial waits until they ask for it. Everyone else's trial starts now.
   */
  claiming?: boolean;
  /** A lawyer's bar admissions, for Spector's staff to check. */
  bars?: { state: string; barNumber: string; admittedYear: number | null }[];
  /** When a student wants to start. */
  internTerm?: string | null;
  /** What a lawyer's or a student's page says. */
  headline?: string | null;
  bio?: string | null;
  experience?: { title: string; place?: string; years?: string; detail?: string }[];
  /** Who certified a lawyer, and in what. */
  certifications?: { field: string; by: string; year?: number; approved: string }[];
  skills?: string[];
  /** What clients ask first, for the page a lawyer is claiming. */
  consultFee?: number | null;
  consultMinutes?: number | null;
  meets?: string[];
}

/** The person, when they have an account and no firm yet (onboarding's start); null otherwise. */
export async function personWithoutFirm(db: SpectorDb, userId: string): Promise<NewPerson | null> {
  const r = await db.asServer((q) =>
    q.query<NewPerson>(
      `select u.id::text as "userId", coalesce(p.display_name, '') as name, coalesce(u.email, '') as email
       from auth.users u
       left join public.profiles p on p.id = u.id
       where u.id = $1::uuid
         and not exists (
           select 1 from public.workspace_members m
           join public.workspaces w on w.id = m.workspace_id and w.kind = 'org'
           where m.user_id = u.id)`,
      [userId],
    ),
  );
  return r.rows[0] ?? null;
}

/**
 * Local sign-up only (PGlite, this computer): makes the account the way Supabase Auth does, one auth.users row,
 * which gives the person their profile. An email that already has an account makes nothing: "has-firm" when that
 * person is in a firm (they sign in instead), or their id when they never finished onboarding (they carry on).
 */
export async function createLocalPerson(
  db: SpectorDb,
  person: { email: string; name: string },
): Promise<{ userId: string } | "has-firm"> {
  return db.asServer(async (q) => {
    const found = await q.query<{ id: string; inFirm: boolean }>(
      `select u.id::text as id, exists (
         select 1 from public.workspace_members m
         join public.workspaces w on w.id = m.workspace_id and w.kind = 'org'
         where m.user_id = u.id) as "inFirm"
       from auth.users u where lower(u.email) = lower($1)`,
      [person.email],
    );
    const existing = found.rows[0];
    if (existing) return existing.inFirm ? "has-firm" : { userId: existing.id };
    const made = await q.query<{ id: string }>(
      `insert into auth.users (id, email, raw_user_meta_data)
       values (gen_random_uuid(), lower($1), jsonb_build_object('display_name', $2::text))
       returning id::text as id`,
      [person.email, person.name],
    );
    return { userId: made.rows[0]!.id };
  });
}

/**
 * Onboarding's last step, in one transaction: the firm, with the person as its owner (the workspace's owner trigger),
 * its profile filled in and its guided setup marked started (so Home doesn't send the owner through the profile
 * again; brand, data and team stay on the checklist); the person's name, title and persona; and how they like
 * answers. A person already in a firm gets that firm back and nothing changes, so a second click or a second tab
 * never makes a second firm.
 */
export async function onboardNewFirm(db: SpectorDb, userId: string, a: OnboardingAnswers): Promise<{ firmId: string; created: boolean }> {
  const student = a.persona === "student";
  const page = Boolean(a.claiming) && (a.practicingLawyer || student);
  return db.asServer(async (q) => {
    // One onboarding at a time per person: a second tab waits here, then finds the firm the first one made.
    await q.query("select pg_advisory_xact_lock(hashtextextended('spector:onboarding:' || $1::text, 0))", [userId]);
    const already = await q.query<{ id: string }>(
      `select w.id::text as id from public.workspace_members m
       join public.workspaces w on w.id = m.workspace_id and w.kind = 'org'
       where m.user_id = $1::uuid order by m.created_at, w.id limit 1`,
      [userId],
    );
    if (already.rows[0]) return { firmId: already.rows[0].id, created: false };

    const person = await q.query("select 1 from auth.users where id = $1::uuid", [userId]);
    if (person.rows.length === 0) throw new Error("That account doesn't exist.");

    await q.query(
      `update public.profiles set display_name = $2, title = $3, persona = $4::public.persona where id = $1::uuid`,
      [userId, a.name, a.title, a.persona],
    );
    const firm = await q.query<{ id: string }>(
      `insert into public.workspaces (kind, name, created_by, size, states, practice_areas, setup_started_at, timezone, profile_only, trial_started_at)
       values ('org', $1, $2::uuid, $3, $4::text[], $5::text[], now(), coalesce($6::text, 'America/New_York'), $7, case when $7 then null else now() end)
       returning id::text as id`,
      [a.firmName, userId, a.size, a.states, a.practiceAreas, a.timezone, page],
    );
    const firmId = firm.rows[0]!.id;
    await q.query(
      `insert into public.member_preferences (user_id, workspace_id, answer_length, citation_style, default_jurisdiction)
       values ($1::uuid, $2::uuid, $3, $4, $5)
       on conflict (user_id) do update
         set workspace_id = excluded.workspace_id, answer_length = excluded.answer_length,
             citation_style = excluded.citation_style, default_jurisdiction = excluded.default_jurisdiction,
             updated_at = now()`,
      [userId, firmId, a.answerLength, a.citationStyle, a.jurisdiction],
    );
    // The person's profile (S3) starts from what onboarding knows: inside the firm until they choose otherwise.
    await q.query(
      `insert into public.member_profiles (user_id, practicing_lawyer, practice_areas, law_student, school, school_year, visibility, intern_term, headline, bio, experience, skills, consult_fee, consult_minutes, meets, certifications)
       values ($1::uuid, $2, $3::text[], $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12::text[], $13, $14, $15::text[], $16::jsonb)
       on conflict (user_id) do nothing`,
      [userId, a.practicingLawyer, a.practiceAreas, a.persona === "student", a.school ?? null, a.schoolYear ?? null,
        page ? "public" : "firm",
        student ? (a.internTerm ?? null) : null,
        ...(a.practicingLawyer || student ? [a.headline ?? null, a.bio ?? null, JSON.stringify(a.experience ?? [])] : [null, null, "[]"]),
        student ? (a.skills ?? []) : [],
        ...(a.practicingLawyer ? [a.consultFee ?? null, a.consultMinutes ?? null, a.meets ?? [], JSON.stringify(a.certifications ?? [])] : [null, null, [], "[]"])],
    );
    for (const b of a.practicingLawyer ? (a.bars ?? []) : []) {
      await q.query(
        `insert into public.bar_admissions (user_id, state, bar_number, admitted_year) values ($1::uuid, $2, $3, $4)
         on conflict (user_id, state) do nothing`,
        [userId, b.state, b.barNumber, b.admittedYear],
      );
    }
    return { firmId, created: true };
  });
}
