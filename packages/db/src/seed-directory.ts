import { SEED_PHOTOS } from "./seed-photos";
import type { SpectorDb } from "./types";

/*
 * The local directory's people (S4): lawyers with a checked bar admission, one still waiting, and law students. All
 * invented, like their firms and schools; emails on example.com. Each has a workspace of their own, so "Sign in as"
 * can open any of them. Published through the same function the app uses.
 */

interface SeedListing {
  n: number;
  name: string;
  firm: string;
  practiceAreas: string[];
  languages: string[];
  city: string;
  state: string;
  headline: string;
  bio: string;
  photo?: keyof typeof SEED_PHOTOS;
  bar?: { state: string; number: string; year: number; checked: boolean }[];
  student?: { school: string; year: string; term: string | null; skills: string[] };
}

const PEOPLE: SeedListing[] = [
  {
    n: 1, name: "Elena Park", firm: "Park Family Law", practiceAreas: ["family"], languages: ["English", "Korean"], city: "Brooklyn", state: "NY", photo: "elena",
    headline: "Divorce, custody and the agreements that come before and after",
    bio: "I help families in Brooklyn and Queens through divorce, custody and prenuptial agreements.\n\nMost of my clients have never hired a lawyer, so I explain each step plainly and tell you what it will cost before we start.",
    bar: [{ state: "NY", number: "0000101", year: 2014, checked: true }, { state: "NJ", number: "0000102", year: 2016, checked: true }],
  },
  {
    n: 2, name: "Daniel Cho", firm: "Cho Immigration", practiceAreas: ["immigration", "family"], languages: ["English", "Korean", "Spanish"], city: "Jersey City", state: "NJ",
    headline: "Family petitions, work visas and citizenship",
    bio: "I work with families and small employers on petitions, visas and naturalization.",
    bar: [{ state: "NJ", number: "0000201", year: 2011, checked: true }],
  },
  {
    n: 3, name: "Hana Lee", firm: "Lee & Moran LLP", practiceAreas: ["estate_planning", "tax"], languages: ["English"], city: "Newark", state: "NJ",
    headline: "Wills, trusts and the taxes that go with them",
    bio: "I write estate plans people can read, and keep them up to date as life changes.",
    bar: [{ state: "NJ", number: "0000301", year: 2008, checked: true }],
  },
  {
    n: 4, name: "Omar Haddad", firm: "Haddad Injury Law", practiceAreas: ["personal_injury", "litigation"], languages: ["English", "Arabic"], city: "Queens", state: "NY",
    headline: "For people hurt at work or on the road",
    bio: "I take injury cases from the first call to trial.",
    bar: [{ state: "NY", number: "0000401", year: 2019, checked: false }],
  },
  {
    n: 11, name: "Noah Reyes", firm: "Noah Reyes's workspace", practiceAreas: ["family", "litigation"], languages: ["English", "Spanish"], city: "Brooklyn", state: "NY", photo: "noah",
    headline: "Second-year student drawn to family law",
    bio: "I spent last summer at a legal aid clinic helping tenants and parents prepare for hearings, often in Spanish.\n\nI'm looking for a firm where I can write, sit in on client meetings and get to court.",
    student: { school: "Kingsbridge Law School", year: "2l", term: "summer-2027", skills: ["Legal research", "Moot court"] },
  },
  {
    n: 12, name: "Amara Bello", firm: "Amara Bello's workspace", practiceAreas: ["employment", "litigation"], languages: ["English", "French"], city: "Newark", state: "NJ",
    headline: "Former HR manager, now studying employment law",
    bio: "I spent four years in human resources before law school, so I've seen employment disputes from the inside.",
    student: { school: "Eastmoor School of Law", year: "part_time", term: "spring-2027", skills: ["Legal writing", "Interviewing"] },
  },
  {
    n: 13, name: "Tessa Ward", firm: "Tessa Ward's workspace", practiceAreas: ["business", "real_estate"], languages: ["English"], city: "Manhattan", state: "NY",
    headline: "Recent graduate looking for a first job in business law",
    bio: "I edited the business law journal and have drafted leases and operating agreements under supervision.",
    student: { school: "Kingsbridge Law School", year: "graduate", term: null, skills: ["Contract drafting", "Legal research"] },
  },
];

const idOf = (kind: "c" | "f", n: number) => `5eed0000-0000-4000-8000-0000000d1${kind}${String(n).padStart(2, "0")}`;

/** Seeds the directory, once: skipped when its first person is there. */
export async function seedLocalDirectory(db: SpectorDb): Promise<void> {
  await db.asServer(async (q) => {
    const first = await q.query("select 1 from auth.users where id = $1", [idOf("c", PEOPLE[0]!.n)]);
    if (first.rows.length > 0) return;
    for (const p of PEOPLE) {
      const user = idOf("c", p.n);
      const firm = idOf("f", p.n);
      const student = p.student;
      await q.query("insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, jsonb_build_object('display_name', $3::text))", [
        user,
        `${p.name.toLowerCase().replace(" ", ".")}@example.com`,
        p.name,
      ]);
      await q.query("update public.profiles set title = $2, persona = $3::public.persona where id = $1", [user, student ? null : "Attorney", student ? "student" : "lawyer"]);
      await q.query(
        `insert into public.workspaces (id, kind, name, created_by, size, states, practice_areas, setup_started_at)
         values ($1, 'org', $2, $3, 'solo', $4, $5, now())`,
        [firm, p.firm, user, [p.state], p.practiceAreas],
      );
      let photo: string | null = null;
      if (p.photo) {
        const made = await q.query<{ id: string }>(
          "insert into public.member_photos (user_id, content_type, bytes, width, height) values ($1, 'image/jpeg', decode($2, 'base64'), 192, 192) returning id::text as id",
          [user, SEED_PHOTOS[p.photo]],
        );
        photo = made.rows[0]!.id;
      }
      await q.query(
        `insert into public.member_profiles (user_id, practicing_lawyer, law_student, headline, bio, practice_areas, languages, city, state,
           visibility, photo, school, school_year, intern_term, skills)
         values ($1, $2, not $2, $3, $4, $5, $6, $7, $8, 'public', $9, $10, $11, $12, $13)`,
        [user, !student, p.headline, p.bio, p.practiceAreas, p.languages, p.city, p.state, photo, student?.school ?? null, student?.year ?? null, student?.term ?? null, student?.skills ?? []],
      );
      for (const b of p.bar ?? [])
        await q.query(
          `insert into public.bar_admissions (user_id, state, bar_number, admitted_year, status, verified_name, decided_at)
           values ($1, $2, $3, $4, $5, $6, case when $5 = 'verified' then now() end)`,
          [user, b.state, b.number, b.year, b.checked ? "verified" : "pending", b.checked ? p.name : null],
        );
      // As the person: publishing checks who asks.
      await q.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);
      await q.query("select public.publish_member_profile($1)", [firm]);
      await q.query("select set_config('request.jwt.claim.sub', '', true)");
    }
  });
}
