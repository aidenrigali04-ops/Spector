import type { Queryable, SpectorDb } from "../types";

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
  experience?: { title: string; place?: string; years?: string; detail?: string }[];
  practiceAreas?: string[];
  /** Whole dollars; 0 is free. */
  consultFee?: number;
  consultMinutes?: number;
  feeModels?: string[];
  /** Who pays the costs of a case lost on a contingent fee, and whether the share comes off before or after them. */
  contingencyCosts?: "client" | "firm" | "depends";
  contingencyBase?: "before" | "after";
  certifications?: { field: string; by: string; year?: number; approved: "aba" | "state" | "none" }[];
  meets?: string[];
  languages?: string[];
  street?: string;
  city?: string;
  state?: string;
  phone?: string;
  email?: string;
}

export interface DirectoryEntry {
  slug: string;
  content: PublishedContent;
  /** Taking new clients, or open to offers. */
  open: boolean;
  /** Checked bar admissions, held under the name on the page. */
  admissions: { state: string; year: number | null; checked: string | null }[];
}

export interface DirectorySearch {
  /** Each must appear on the page, unless `loose`. */
  words: string[];
  /** The words left over from a sentence: matching them puts someone higher, and missing them drops no one. */
  loose?: boolean;
  /** Every word typed. Someone whose name has them all is found whatever the sentence was read as. */
  name?: string[];
  /** Choices made: always held to. */
  area: string | null;
  /** Where the case is: a lawyer needs a checked admission there. For a student, where they are. */
  state: string | null;
  term: string | null;
  language?: string | null;
  meets?: string | null;
  fee?: string | null;
  free?: boolean;
  /** What a sentence was read as: held to, except for a match by name. */
  read?: { area: string | null; state: string | null; language: string | null } | null;
  /** The day the lawyers' order is dealt for: it changes daily, so nobody is always first. */
  day?: string;
  limit: number;
  offset: number;
}

const ADMISSIONS = `coalesce((
  select json_agg(json_build_object('state', b.state, 'year', b.admitted_year, 'checked', (b.decided_at at time zone 'America/Los_Angeles')::date) order by b.admitted_year nulls last, b.state)
  from public.bar_admissions b
  where b.user_id = v.user_id and b.status = 'verified' and v.content ->> 'kind' = 'lawyer'
    and lower(btrim(b.verified_name)) = lower(btrim(v.content ->> 'name'))), '[]'::json)`;
/** Whether a page takes requests: not while its workspace is set aside, when nobody would hear of one. */
export const TAKES_REQUESTS = `(m.open_to_requests and exists (select 1 from public.workspace_members seat where seat.workspace_id = v.workspace_id and seat.user_id = v.user_id))`;
export const ENTRY = `v.slug, v.content, ${TAKES_REQUESTS} as open, ${ADMISSIONS} as admissions`;
export const FROM = `from public.member_profile_versions v join public.member_profiles m on m.user_id = v.user_id`;
/** On a list: public, and for a lawyer a checked admission in the name they publish under. */
export const LISTED = `v.status = 'published' and v.visibility = 'public'
  and (v.content ->> 'kind' = 'student' or exists (
    select 1 from public.bar_admissions b where b.user_id = v.user_id and b.status = 'verified'
      and lower(btrim(b.verified_name)) = lower(btrim(v.content ->> 'name'))))`;

/** A firm's page is public while it's published and one of its lawyers is on the list. */
export const firmIsPublic = (f: string) => `(${f}.published and exists (
  select 1 from public.member_profile_versions l join public.bar_admissions lb on lb.user_id = l.user_id
  where l.workspace_id = ${f}.workspace_id and l.status = 'published' and l.visibility = 'public' and l.content ->> 'kind' = 'lawyer'
    and lb.status = 'verified' and lower(btrim(lb.verified_name)) = lower(btrim(l.content ->> 'name'))))`;

/** Everything a search reads, in lower case: "estate_planning" is found by "estate". */
const WORDS = `lower(replace(concat_ws(' ', v.content ->> 'name', v.content ->> 'headline', v.content ->> 'firm', v.content ->> 'school',
  v.content ->> 'city', v.content ->> 'state', v.content ->> 'practiceAreas', v.content ->> 'languages', v.content ->> 'skills'), '_', ' '))`;

/** A state the case is in ($n): a lawyer's checked admissions decide, a student's own place. */
const inState = (n: string) => `(${n}::text is null or case when v.content ->> 'kind' = 'student' then v.content ->> 'state' = ${n}::text
  else exists (select 1 from public.bar_admissions b where b.user_id = v.user_id and b.status = 'verified' and b.state = ${n}::text
    and lower(btrim(b.verified_name)) = lower(btrim(v.content ->> 'name'))) end)`;
const inArea = (n: string) => `(${n}::text is null or v.content -> 'practiceAreas' ? ${n}::text)`;
const speaks = (n: string) => `(${n}::text is null or exists (select 1 from jsonb_array_elements_text(coalesce(v.content -> 'languages', '[]'::jsonb)) l where lower(l) = lower(${n}::text)))`;
const allIn = (n: string, text: string) => `not exists (select 1 from unnest(${n}::text[]) w where position(w in ${text}) = 0)`;

function directorySql(kind: "lawyer" | "student", s: DirectorySearch): { where: string; params: unknown[] } {
  const read = s.read ?? null;
  return {
    where: `where ${LISTED} and v.content ->> 'kind' = $1
      and ${inArea("$2")} and ${inState("$3")} and ${speaks("$4")}
      and ($5::text is null or v.content ->> 'term' = $5::text or v.content ->> 'term' is null)
      and ($6::text is null or v.content -> 'meets' ? $6::text)
      and ($7::text is null or v.content -> 'feeModels' ? $7::text)
      and (not $8::boolean or v.content ->> 'consultFee' = '0')
      and ((cardinality($9::text[]) > 0 and ${allIn("$9", "lower(v.content ->> 'name')")})
        or (${inArea("$10")} and ${inState("$11")} and ${speaks("$12")} and ($13::boolean or ${allIn("$14", WORDS)})))`,
    params: [kind, s.area, s.state, s.language ?? null, kind === "student" ? s.term : null, s.meets ?? null, s.fee ?? null, s.free ?? false, s.name ?? [],
      s.area ? null : (read?.area ?? null), s.state ? null : (read?.state ?? null), s.language ? null : (read?.language ?? null), s.loose ?? false, s.words],
  };
}

/** One page of the directory and how many there are in all. Students by name; lawyers by the leftover words they match, then who is taking clients, then the day's order. */
export async function listDirectory(db: SpectorDb, kind: "lawyer" | "student", s: DirectorySearch): Promise<{ entries: DirectoryEntry[]; total: number }> {
  const { where, params } = directorySql(kind, s);
  const order = kind === "student"
    ? "lower(v.content ->> 'name'), v.slug, $17::text"
    : `(select count(*) from unnest($14::text[]) w where position(w in ${WORDS}) > 0) desc, m.open_to_requests desc, md5(v.slug || $17::text), v.slug`;
  return db.asServer(async (q) => {
    const total = await countWith(q, where, params);
    const page = await q.query<DirectoryEntry>(`select ${ENTRY} ${FROM} ${where} order by ${order} limit $15 offset $16`, [...params, s.limit, s.offset, s.day ?? ""]);
    return { entries: page.rows, total };
  });
}

const countWith = async (q: Queryable, where: string, params: unknown[]) => (await q.query<{ n: number }>(`select count(*)::int as n ${FROM} ${where}`, params)).rows[0]?.n ?? 0;

/** How many a search finds with each change made to it: what to offer someone whose search found nobody. */
export async function countDirectory(db: SpectorDb, kind: "lawyer" | "student", searches: DirectorySearch[]): Promise<number[]> {
  return db.asServer(async (q) => {
    const counts: number[] = [];
    for (const s of searches) {
      const { where, params } = directorySql(kind, s);
      counts.push(await countWith(q, where, params));
    }
    return counts;
  });
}

/** How many lawyers are listed now, and their areas and languages, so the page never offers a choice nobody answers to. */
export async function lawyerChoices(db: SpectorDb): Promise<{ listed: number; areas: string[]; languages: string[] }> {
  const of = (key: string) => `coalesce((select json_agg(distinct x) ${FROM} cross join lateral jsonb_array_elements_text(coalesce(v.content -> '${key}', '[]'::jsonb)) x
    where ${LISTED} and v.content ->> 'kind' = 'lawyer'), '[]'::json)`;
  const listed = `(select count(*)::int ${FROM} where ${LISTED} and v.content ->> 'kind' = 'lawyer')`;
  const r = await db.asServer((q) => q.query<{ listed: number; areas: string[]; languages: string[] }>(`select ${listed} as listed, ${of("practiceAreas")} as areas, ${of("languages")} as languages`));
  return r.rows[0] ?? { listed: 0, areas: [], languages: [] };
}

export interface PublishedProfile extends DirectoryEntry {
  /** On the list for everyone (a lawyer) or for firms (a student), not only by link. */
  listed: boolean;
  /** The address of their firm's own page, while that is public. */
  firmSlug: string | null;
  /**
   * The states whose advertising rules a lawyer's page answers to (S7): where they work and every admission they gave,
   * checked or not. It decides which sentences the page carries. Never shown as where they're admitted.
   */
  answersTo: string[];
}

/** The published page at an address, or null: never published, taken down, or the other kind. */
export async function publishedProfile(db: SpectorDb, kind: "lawyer" | "student", slug: string): Promise<PublishedProfile | null> {
  const r = await db.asServer((q) =>
    q.query<PublishedProfile>(
      `select ${ENTRY}, (${LISTED}) as listed,
         case when $2 = 'lawyer' then (select f.slug from public.firm_pages f where f.workspace_id = v.workspace_id and ${firmIsPublic("f")}) end as "firmSlug",
         case when $2 = 'lawyer' then coalesce((select json_agg(distinct s order by s) from (
           select b.state as s from public.bar_admissions b where b.user_id = v.user_id and b.status <> 'rejected'
           union select coalesce(v.content ->> 'state', m.state) where coalesce(v.content ->> 'state', m.state) is not null) a), '[]'::json) else '[]'::json end as "answersTo" ${FROM} where v.slug = $1 and v.status = 'published' and v.content ->> 'kind' = $2`,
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

/** Each practice area with a listed lawyer, and the states where one of them has a checked admission: the find pages worth having. */
export async function listedPlaces(db: SpectorDb): Promise<{ area: string; state: string }[]> {
  const r = await db.asServer((q) =>
    q.query<{ area: string; state: string }>(
      `select distinct x as area, b.state ${FROM}
         join public.bar_admissions b on b.user_id = v.user_id and b.status = 'verified' and lower(btrim(b.verified_name)) = lower(btrim(v.content ->> 'name'))
         cross join lateral jsonb_array_elements_text(coalesce(v.content -> 'practiceAreas', '[]'::jsonb)) x
       where ${LISTED} and v.content ->> 'kind' = 'lawyer' order by 1, 2`,
    ),
  );
  return r.rows;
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

/** The photo a page shows now, found by the page's own address: what an email signature links to, so it stays right when the photo changes. */
export async function pagePhoto(db: SpectorDb, slug: string): Promise<{ type: string; data: string } | null> {
  const r = await db.asServer((q) =>
    q.query<{ type: string; data: string }>(
      `select ph.content_type as type, encode(ph.bytes, 'base64') as data from public.member_profile_versions v
       join public.member_photos ph on ph.user_id = v.user_id and ph.id::text = v.content ->> 'photo'
       where v.slug = $1 and v.status = 'published'`,
      [slug],
    ),
  );
  return r.rows[0] ?? null;
}

/** What can be counted on a page: it was opened from the person's card, signature or website, or some other way; or its contact was saved. */
export const VISIT_KINDS = ["card", "signature", "website", "other", "saved"] as const;
export type VisitKind = (typeof VISIT_KINDS)[number];

/** Counts one visit. The database leaves out a page's owner (`viewer`) and an address with no page, so this never says which. */
export async function countProfileVisit(db: SpectorDb, slug: string, kind: VisitKind, viewer: string | null): Promise<void> {
  await db.asServer((q) => q.query("select public.count_profile_visit($1, $2, $3::uuid)", [slug, kind, viewer]));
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
