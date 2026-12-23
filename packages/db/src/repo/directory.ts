import type { SpectorDb } from "../types";

/*
 * S4: what the public sees of profiles (docs/phases/s-site-and-directory.md). Read as the server, because a visitor
 * has no account: every query here reads only published copies (member_profile_versions), never the profile behind
 * one, and returns nothing that isn't on the page.
 */

/** A published copy, as the database saved it (member_profile_copy). */
export interface PublishedContent {
  kind: "lawyer" | "student";
  name: string;
  title?: string;
  firm?: string;
  school?: string;
  schoolYear?: string;
  term?: string;
  skills?: string[];
  photo?: string;
  headline?: string;
  bio?: string;
  practiceAreas?: string[];
  languages?: string[];
  city?: string;
  state?: string;
  email?: string;
}

export interface DirectoryEntry {
  slug: string;
  content: PublishedContent;
  /** Taking new clients, or open to offers. */
  open: boolean;
  /** Checked bar admissions, held under the name on the page. */
  admissions: { state: string; year: number | null }[];
}

export interface DirectorySearch {
  words: string[];
  area: string | null;
  state: string | null;
  term: string | null;
  limit: number;
  offset: number;
}

const ADMISSIONS = `coalesce((
  select json_agg(json_build_object('state', b.state, 'year', b.admitted_year) order by b.admitted_year nulls last, b.state)
  from public.bar_admissions b
  where b.user_id = v.user_id and b.status = 'verified' and v.content ->> 'kind' = 'lawyer'
    and lower(btrim(b.verified_name)) = lower(btrim(v.content ->> 'name'))), '[]'::json)`;
const ENTRY = `v.slug, v.content, m.open_to_requests as open, ${ADMISSIONS} as admissions`;
const FROM = `from public.member_profile_versions v join public.member_profiles m on m.user_id = v.user_id`;
/** On a list: public, and for a lawyer a checked admission in the name they publish under. */
const LISTED = `v.status = 'published' and v.visibility = 'public'
  and (v.content ->> 'kind' = 'student' or exists (
    select 1 from public.bar_admissions b where b.user_id = v.user_id and b.status = 'verified'
      and lower(btrim(b.verified_name)) = lower(btrim(v.content ->> 'name'))))`;

/** Everything a search reads, in lower case: "estate_planning" is found by "estate". */
const WORDS = `lower(replace(concat_ws(' ', v.content ->> 'name', v.content ->> 'headline', v.content ->> 'firm', v.content ->> 'school',
  v.content ->> 'city', v.content ->> 'state', v.content ->> 'practiceAreas', v.content ->> 'languages', v.content ->> 'skills'), '_', ' '))`;

/** One page of the directory, by name, and how many there are in all. */
export async function listDirectory(db: SpectorDb, kind: "lawyer" | "student", s: DirectorySearch): Promise<{ entries: DirectoryEntry[]; total: number }> {
  const where = `where ${LISTED} and v.content ->> 'kind' = $1
    and not exists (select 1 from unnest($2::text[]) w where position(w in ${WORDS}) = 0)
    and ($3::text is null or v.content -> 'practiceAreas' ? $3::text)
    and ($4::text is null or v.content ->> 'state' = $4::text)
    and ($5::text is null or v.content ->> 'term' = $5::text or v.content ->> 'term' is null)`;
  const params = [kind, s.words, s.area, s.state, kind === "student" ? s.term : null];
  return db.asServer(async (q) => {
    const total = await q.query<{ n: number }>(`select count(*)::int as n ${FROM} ${where}`, params);
    const page = await q.query<DirectoryEntry>(
      `select ${ENTRY} ${FROM} ${where} order by lower(v.content ->> 'name'), v.slug limit $6 offset $7`,
      [...params, s.limit, s.offset],
    );
    return { entries: page.rows, total: total.rows[0]?.n ?? 0 };
  });
}

export interface PublishedProfile extends DirectoryEntry {
  /** On the list for everyone (a lawyer) or for firms (a student), not only by link. */
  listed: boolean;
}

/** The published page at an address, or null: never published, taken down, or the other kind. */
export async function publishedProfile(db: SpectorDb, kind: "lawyer" | "student", slug: string): Promise<PublishedProfile | null> {
  const r = await db.asServer((q) =>
    q.query<PublishedProfile>(
      `select ${ENTRY}, (${LISTED}) as listed ${FROM} where v.slug = $1 and v.status = 'published' and v.content ->> 'kind' = $2`,
      [slug, kind],
    ),
  );
  return r.rows[0] ?? null;
}

/** The addresses of every listed lawyer, for the sitemap. */
export async function listedSlugs(db: SpectorDb): Promise<string[]> {
  const r = await db.asServer((q) =>
    q.query<{ slug: string }>(`select v.slug ${FROM} where ${LISTED} and v.content ->> 'kind' = 'lawyer' order by v.slug limit 45000`),
  );
  return r.rows.map((x) => x.slug);
}

/** A photo, only while a published page shows it. */
export async function directoryPhoto(db: SpectorDb, id: string): Promise<{ type: string; data: string } | null> {
  const r = await db.asServer((q) =>
    q.query<{ type: string; data: string }>(
      `select ph.content_type as type, encode(ph.bytes, 'base64') as data from public.member_photos ph
       where ph.id = $1::uuid and exists (
         select 1 from public.member_profile_versions v
         where v.user_id = ph.user_id and v.status = 'published' and v.content ->> 'photo' = ph.id::text)`,
      [id],
    ),
  );
  return r.rows[0] ?? null;
}

/** Saves a visitor's request. The database drops one it won't keep quietly, so this never says which. */
export async function requestConsultation(
  db: SpectorDb,
  slug: string,
  ask: { name: string; email: string; phone: string | null; message: string; others?: string[] },
): Promise<void> {
  await db.asServer((q) => q.query("select public.request_consultation($1, $2, $3, $4, $5, $6::text[])", [slug, ask.name, ask.email, ask.phone, ask.message, ask.others ?? []]));
}

/** A bar admission waiting for Spector's staff to check. */
export interface BarAdmissionCheck {
  id: string;
  name: string;
  email: string;
  state: string;
  barNumber: string;
  admittedYear: number | null;
  submittedAt: string;
}

export async function pendingBarAdmissions(db: SpectorDb): Promise<BarAdmissionCheck[]> {
  const r = await db.asServer((q) =>
    q.query<BarAdmissionCheck>(
      `select b.id::text as id, coalesce(p.display_name, '') as name, coalesce(p.email, '') as email, b.state, b.bar_number as "barNumber",
         b.admitted_year as "admittedYear", to_json(b.submitted_at) #>> '{}' as "submittedAt"
       from public.bar_admissions b left join public.profiles p on p.id = b.user_id
       where b.status = 'pending' order by b.submitted_at limit 200`,
    ),
  );
  return r.rows;
}

export async function decideBarAdmission(db: SpectorDb, id: string, d: { verified: boolean; note: string | null; by: string }): Promise<void> {
  await db.asServer((q) => q.query("select public.decide_bar_admission($1::uuid, $2, $3, $4)", [id, d.verified, d.note, d.by]));
}
