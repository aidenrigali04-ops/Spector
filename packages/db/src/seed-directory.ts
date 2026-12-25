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
  /** What a first consultation costs (0 is free) and its length, how they charge, how they meet. */
  clients?: { fee: number; minutes: number; fees: string[]; meets: string[]; costs?: "client" | "firm" | "depends"; base?: "before" | "after" };
  /** Where clients reach them, and who certified them (S7). */
  office?: { street: string; phone: string };
  certified?: { field: string; by: string; year?: number; approved: "aba" | "state" | "none" }[];
  bar?: { state: string; number: string; year: number; checked: boolean }[];
  /** Joins the firm of another person here instead of having one. */
  at?: number;
  student?: { school: string; year: string; term: string | null; skills: string[] };
}

const PEOPLE: SeedListing[] = [
  {
    n: 1, name: "Elena Park", firm: "Park Family Law", practiceAreas: ["family"], languages: ["English", "Korean"], city: "Brooklyn", state: "NY", photo: "elena",
    headline: "Divorce, custody and the agreements that come before and after",
    bio: "I help families in Brooklyn and Queens through divorce, custody and prenuptial agreements.\n\nMost of my clients have never hired a lawyer, so I explain each step plainly and tell you what it will cost before we start.",
    clients: { fee: 0, minutes: 30, fees: ["hourly", "flat"], meets: ["office", "video"] },
    office: { street: "210 Willow Street, Suite 4", phone: "(718) 555-0118" },
    bar: [{ state: "NY", number: "0000101", year: 2014, checked: true }, { state: "NJ", number: "0000102", year: 2016, checked: true }],
  },
  {
    n: 2, name: "Daniel Cho", firm: "Cho Immigration", practiceAreas: ["immigration", "family"], languages: ["English", "Korean", "Spanish"], city: "Jersey City", state: "NJ",
    headline: "Family petitions, work visas and citizenship",
    bio: "I work with families and small employers on petitions, visas and naturalization.",
    clients: { fee: 100, minutes: 45, fees: ["flat"], meets: ["office", "video", "phone"] },
    bar: [{ state: "NJ", number: "0000201", year: 2011, checked: true }],
  },
  {
    n: 3, name: "Hana Lee", firm: "Lee & Moran LLP", practiceAreas: ["estate_planning", "tax"], languages: ["English"], city: "Newark", state: "NJ", photo: "hana",
    headline: "Wills, trusts and the taxes that go with them",
    bio: "I write estate plans people can read, and keep them up to date as life changes.",
    clients: { fee: 0, minutes: 15, fees: ["flat", "hourly"], meets: ["video", "phone"] },
    bar: [{ state: "NJ", number: "0000301", year: 2008, checked: true }],
  },
  {
    n: 4, name: "Omar Haddad", firm: "Haddad Injury Law", practiceAreas: ["personal_injury", "litigation"], languages: ["English", "Arabic"], city: "Queens", state: "NY",
    headline: "For people hurt at work or on the road",
    bio: "I take injury cases from the first call to trial.",
    clients: { fee: 0, minutes: 30, fees: ["contingency"], meets: ["office", "phone"] },
    bar: [{ state: "NY", number: "0000401", year: 2019, checked: false }],
  },
  {
    n: 5, name: "Ruth Adeyemi", firm: "Adeyemi Tenant Law", practiceAreas: ["real_estate", "litigation"], languages: ["English", "French"], city: "Newark", state: "NJ",
    headline: "Tenants, deposits and evictions",
    bio: "I represent tenants. If your landlord kept your deposit or wants you out, bring me the lease and any letters and I'll tell you where you stand.",
    clients: { fee: 0, minutes: 30, fees: ["flat", "contingency"], meets: ["office", "video", "phone"], costs: "firm", base: "after" },
    office: { street: "15 Harbor Row", phone: "(973) 555-0167" },
    bar: [{ state: "NJ", number: "0000501", year: 2012, checked: true }, { state: "NY", number: "0000502", year: 2013, checked: true }],
  },
  {
    n: 6, name: "Marcus Bell", firm: "Bell Defense", practiceAreas: ["criminal_defense"], languages: ["English"], city: "Manhattan", state: "NY",
    headline: "Criminal defense, from the first call to the last hearing",
    bio: "I was a public defender for nine years. I now take a small number of cases so I can be in court for every one of them.",
    clients: { fee: 0, minutes: 30, fees: ["flat", "retainer"], meets: ["office", "phone"] },
    office: { street: "88 Orchard Lane, Floor 6", phone: "(212) 555-0193" },
    certified: [{ field: "Criminal trial law", by: "Hudson Board of Trial Lawyers", year: 2013, approved: "none" }],
    bar: [{ state: "NY", number: "0000601", year: 2006, checked: true }],
  },
  {
    n: 7, name: "Lucia Ferrer", firm: "Ferrer Employment", practiceAreas: ["employment"], languages: ["English", "Spanish"], city: "Queens", state: "NY",
    headline: "Unpaid wages, firings and severance",
    bio: "I work for employees, never employers. Hablo español.",
    clients: { fee: 150, minutes: 60, fees: ["contingency", "hourly"], meets: ["video", "phone"] },
    bar: [{ state: "NY", number: "0000701", year: 2017, checked: true }],
  },
  {
    n: 8, name: "Thomas Moran", at: 3, firm: "Lee & Moran LLP", practiceAreas: ["business", "real_estate"], languages: ["English"], city: "Newark", state: "NJ", photo: "thomas",
    headline: "Shops, restaurants and the leases they sign",
    bio: "I help people open, buy and sell small businesses. Bring me the lease before you sign it, not after.",
    clients: { fee: 0, minutes: 30, fees: ["flat", "hourly"], meets: ["office", "video"] },
    bar: [{ state: "NJ", number: "0000801", year: 2003, checked: true }],
  },
  {
    n: 9, name: "Grace Okafor", at: 3, firm: "Lee & Moran LLP", practiceAreas: ["estate_planning", "family"], languages: ["English", "French"], city: "Newark", state: "NJ", photo: "grace",
    headline: "Probate, guardianship and families who disagree",
    bio: "When someone dies or can't decide for themselves, I help the family through what the court needs.",
    clients: { fee: 75, minutes: 45, fees: ["hourly"], meets: ["office", "phone"] },
    bar: [{ state: "NJ", number: "0000901", year: 2015, checked: true }],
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

/** Seeds the directory: each person once, so a database made before someone joined this list gets them too. */
/** Days ago, what brought them, and how many: two evenings of handing out cards stand out. */
const VISITS: [number, "card" | "signature" | "website" | "other" | "saved", number][] = [
  [28, "other", 1], [27, "signature", 1], [25, "other", 2], [24, "card", 3], [24, "saved", 2], [23, "card", 2], [23, "other", 1], [21, "signature", 1], [20, "other", 1], [19, "signature", 2],
  [17, "other", 2], [17, "website", 1], [16, "signature", 1], [14, "other", 1], [13, "card", 1], [12, "signature", 1], [12, "other", 2], [10, "card", 4], [10, "saved", 3], [9, "card", 3],
  [9, "signature", 1], [9, "other", 1], [9, "saved", 1], [8, "other", 1], [6, "signature", 2], [6, "website", 1], [5, "other", 2], [4, "signature", 1], [3, "card", 1], [3, "other", 1],
  [2, "signature", 1], [2, "website", 1], [1, "signature", 1], [1, "other", 1],
];

export async function seedLocalDirectory(db: SpectorDb): Promise<void> {
  await db.asServer(async (q) => {
    const there = new Set((await q.query<{ id: string }>("select id::text as id from auth.users where id = any ($1::uuid[])", [PEOPLE.map((p) => idOf("c", p.n))])).rows.map((r) => r.id));
    for (const p of PEOPLE) {
      if (there.has(idOf("c", p.n))) continue;
      const user = idOf("c", p.n);
      const firm = idOf("f", p.at ?? p.n);
      const student = p.student;
      await q.query("insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, jsonb_build_object('display_name', $3::text))", [
        user,
        `${p.name.toLowerCase().replace(" ", ".")}@example.com`,
        p.name,
      ]);
      await q.query("update public.profiles set title = $2, persona = $3::public.persona where id = $1", [user, student ? null : "Attorney", student ? "student" : "lawyer"]);
      if (p.at) await q.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney')", [firm, user]);
      else await q.query(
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
           visibility, photo, school, school_year, intern_term, skills, consult_fee, consult_minutes, fee_models, meets,
           contingency_costs, contingency_base, street, phone, certifications)
         values ($1, $2, not $2, $3, $4, $5, $6, $7, $8, 'public', $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22::jsonb)`,
        [user, !student, p.headline, p.bio, p.practiceAreas, p.languages, p.city, p.state, photo, student?.school ?? null, student?.year ?? null, student?.term ?? null, student?.skills ?? [],
          p.clients?.fee ?? null, p.clients?.minutes ?? null, p.clients?.fees ?? [], p.clients?.meets ?? [],
          p.clients?.costs ?? null, p.clients?.base ?? null, p.office?.street ?? null, p.office?.phone ?? null, JSON.stringify(p.certified ?? [])],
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
    // A month of people opening Elena Park's page, for the Share tab (S25). Once: the days don't move with the calendar.
    await q.query(
      `insert into public.member_profile_visits (user_id, day, kind, times)
       select $1::uuid, (now() at time zone w.timezone)::date - (v ->> 0)::int, v ->> 1, (v ->> 2)::int
       from jsonb_array_elements($2::jsonb) v join public.workspaces w on w.id = $3::uuid
       where not exists (select 1 from public.member_profile_visits t where t.user_id = $1::uuid)`,
      [idOf("c", 1), JSON.stringify(VISITS), idOf("f", 1)],
    );
    // Three lawyers at one firm, with a page of its own.
    await q.query(
      `insert into public.firm_pages (workspace_id, headline, about, founded, phone, website, street, city, state, published)
       values ($1, $2, $3, 2009, '(973) 555-0142', 'https://lee-moran.example', '40 Lantern Street, Suite 3', 'Newark', 'NJ', true)
       on conflict (workspace_id) do nothing`,
      [idOf("f", 3), "Family businesses, and the families behind them", "Hana Lee and Thomas Moran met across the table: she was writing a will for the owner of a bakery he was helping to sell. They have shared an office in Newark since 2009.\n\nPeople come to us to open a business, buy a building or decide who gets what. Often it's all three, so we plan them together."],
    );
  });
}
