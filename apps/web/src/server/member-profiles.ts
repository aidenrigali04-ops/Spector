import "server-only";
import { EMPTY_MEMBER_PROFILE, type MemberProfile, type ProfileCopy } from "@spector/core";
import type { Queryable } from "@spector/db";
import { cache } from "react";
import { asViewer, row, rows } from "@/server/sql";
import { administers, ROLE_LABELS, type FirmRole } from "@/server/viewer";

/*
 * S3: profiles inside the firm. Every read and write runs as the signed-in person; the database decides what they may
 * see and change (20261224005190_member_profiles): their own profile to edit, colleagues' to read, copies through the
 * publish and decide functions only.
 */

const PROFILE_COLUMNS = `practicing_lawyer as "practicingLawyer", law_student as "lawStudent", coalesce(school, '') as school,
  school_year as "schoolYear", intern_term as "internTerm", skills, open_to_requests as "openToRequests", coalesce(headline, '') as headline, coalesce(bio, '') as bio, experience,
  practice_areas as "practiceAreas", languages, coalesce(city, '') as city, state, visibility, hidden,
  consult_fee as "consultFee", consult_minutes as "consultMinutes", fee_models as "feeModels", meets`;

/** One of the person's bar admissions, and what Spector's check said. */
export interface OwnBarAdmission {
  id: string;
  state: string;
  barNumber: string;
  admittedYear: number | null;
  status: "pending" | "verified" | "rejected";
  verifiedName: string | null;
  note: string | null;
}

/** A copy's state, as the editor shows it. */
export interface CopyState {
  id: string;
  status: "pending" | "published" | "rejected";
  visibility: "link" | "public";
  submittedAt: string;
  note: string | null;
}

export interface OwnProfileView {
  profile: MemberProfile;
  /** Null until first saved (the slug is made then). */
  slug: string | null;
  /** Their photo's id, or null. */
  photo: string | null;
  person: { name: string; title: string | null; email: string };
  firm: { id: string; name: string };
  /** The live copy, if any. */
  live: CopyState | null;
  /** The newest copy that isn't live: waiting, or turned down (with the reason). */
  latest: CopyState | null;
  admissions: OwnBarAdmission[];
  /** The firm asks owners and admins to approve copies first. */
  needsApproval: boolean;
  /** Owners and admins: they set the firm's rule and decide its waiting copies. */
  administers: boolean;
}

const COPY_SELECT = `select id::text as id, status, visibility, submitted_at::text as "submittedAt", note
  from public.member_profile_versions where user_id = $1`;

/** The signed-in person's own profile, its copies and the firm's rule. One read per request. */
export const ownProfile = cache(
  async (): Promise<OwnProfileView> =>
    asViewer(async (q, viewer) => {
      const saved = await row<MemberProfile & { slug: string; photo: string | null }>(
        q,
        `select slug, photo::text as photo, ${PROFILE_COLUMNS} from public.member_profiles where user_id = $1`,
        [viewer.id],
      );
      const live = await row<CopyState>(q, `${COPY_SELECT} and status = 'published'`, [viewer.id]);
      const latest = await row<CopyState>(q, `${COPY_SELECT} and status in ('pending', 'rejected') order by submitted_at desc limit 1`, [viewer.id]);
      const admissions = await rows<OwnBarAdmission>(
        q,
        `select id::text as id, state, bar_number as "barNumber", admitted_year as "admittedYear", status, verified_name as "verifiedName", note
         from public.bar_admissions where user_id = $1 order by submitted_at`,
        [viewer.id],
      );
      const rule = await row<{ needs: boolean }>(q, `select profiles_need_approval as needs from public.workspaces where id = $1`, [viewer.firm.id]);
      const { slug, photo, ...profile } = saved ?? { ...EMPTY_MEMBER_PROFILE, slug: null, photo: null };
      return {
        profile,
        slug,
        photo,
        person: { name: viewer.name, title: viewer.title, email: viewer.email },
        firm: { id: viewer.firm.id, name: viewer.firm.name },
        live,
        // A turned-down copy older than the live one is history, not news.
        latest: latest && (!live || latest.submittedAt > live.submittedAt) ? latest : null,
        admissions,
        needsApproval: rule?.needs ?? false,
        administers: administers(viewer.role),
      };
    }),
);

/** Saves the whole profile as its person (made on first save; the database makes the slug). */
export async function writeOwnProfile(q: Queryable, userId: string, p: MemberProfile): Promise<void> {
  const values = [userId, p.practicingLawyer, p.headline || null, p.bio || null, p.practiceAreas, p.languages, p.city || null, p.state, p.visibility, p.hidden,
    p.lawStudent, p.school || null, p.schoolYear, p.internTerm, p.skills, p.openToRequests, p.consultFee, p.consultMinutes, p.feeModels, p.meets, JSON.stringify(p.experience)];
  const changed = await q.query(
    `update public.member_profiles set practicing_lawyer = $2, headline = $3, bio = $4, practice_areas = $5::text[], languages = $6::text[],
       city = $7, state = $8, visibility = $9, hidden = $10::text[],
       law_student = $11, school = $12, school_year = $13, intern_term = $14, skills = $15::text[], open_to_requests = $16,
       consult_fee = $17, consult_minutes = $18, fee_models = $19::text[], meets = $20::text[], experience = $21::jsonb
     where user_id = $1`,
    values,
  );
  if ((changed.affectedRows ?? 0) > 0) return;
  await q.query(
    `insert into public.member_profiles (user_id, practicing_lawyer, headline, bio, practice_areas, languages, city, state, visibility, hidden,
       law_student, school, school_year, intern_term, skills, open_to_requests, consult_fee, consult_minutes, fee_models, meets, experience)
     values ($1, $2, $3, $4, $5::text[], $6::text[], $7, $8, $9, $10::text[], $11, $12, $13, $14, $15::text[], $16, $17, $18, $19::text[], $20::text[], $21::jsonb)`,
    values,
  );
}

/** A colleague as the people directory lists them. */
export interface Colleague {
  userId: string;
  name: string;
  role: FirmRole;
  roleLabel: string;
  title: string | null;
  headline: string | null;
  practiceAreas: string[];
  city: string | null;
  state: string | null;
  visibility: "firm" | "link" | "public" | null;
  email: string;
  photo: string | null;
  /** True for the signed-in person. */
  you: boolean;
}

const COLLEAGUE_SELECT = `
  select m.user_id::text as "userId", coalesce(nullif(p.display_name, ''), p.email, '') as name, coalesce(p.email, '') as email,
         case when m.role = 'member' then 'staff' else m.role::text end as role,
         p.title, mp.photo::text as photo, mp.headline, coalesce(mp.practice_areas, '{}') as "practiceAreas", mp.city, mp.state, mp.visibility
  from public.workspace_members m
  left join public.profiles p on p.id = m.user_id
  left join public.member_profiles mp on mp.user_id = m.user_id
  where m.workspace_id = $1`;

const withLabels = (viewerId: string) => (c: Omit<Colleague, "roleLabel" | "you">): Colleague => ({
  ...c,
  roleLabel: ROLE_LABELS[c.role] ?? c.role,
  you: c.userId === viewerId,
});

/** The firm's people, by name, with what each has filled in of their profile. */
export const firmPeople = cache(
  async (): Promise<{ people: Colleague[]; firmName: string }> =>
    asViewer(async (q, viewer) => {
      const found = await rows<Omit<Colleague, "roleLabel" | "you">>(q, `${COLLEAGUE_SELECT} order by lower(coalesce(p.display_name, '')), m.user_id`, [
        viewer.firm.id,
      ]);
      return { people: found.map(withLabels(viewer.id)), firmName: viewer.firm.name };
    }),
);

export interface ColleagueProfile extends Colleague {
  bio: string | null;
  languages: string[];
}

/** One colleague's profile at the signed-in person's firm, or null (not at the firm, or no such person). */
export async function colleagueProfile(userId: string): Promise<{ colleague: ColleagueProfile; firmName: string } | null> {
  return asViewer(async (q, viewer) => {
    const found = await row<Omit<ColleagueProfile, "roleLabel" | "you">>(
      q,
      `select c.*, mp.bio, coalesce(mp.languages, '{}') as languages
       from (${COLLEAGUE_SELECT} and m.user_id = $2::uuid) c
       left join public.member_profiles mp on mp.user_id = c."userId"::uuid`,
      [viewer.firm.id, userId],
    );
    if (!found) return null;
    return { colleague: { ...found, ...withLabels(viewer.id)(found) }, firmName: viewer.firm.name };
  });
}

/** A copy waiting for the firm's approval, as an owner or admin sees it. */
export interface WaitingCopy {
  id: string;
  name: string;
  visibility: "link" | "public";
  submittedAt: string;
  content: ProfileCopy;
}

/** The firm's copies waiting for approval, oldest first. Empty for anyone who doesn't administer the firm. */
export async function waitingCopies(): Promise<WaitingCopy[]> {
  return asViewer(async (q, viewer) => {
    if (!administers(viewer.role)) return [];
    return rows<WaitingCopy>(
      q,
      `select v.id::text as id, coalesce(v.content ->> 'name', '') as name, v.visibility, v.submitted_at::text as "submittedAt", v.content
       from public.member_profile_versions v
       where v.workspace_id = $1 and v.status = 'pending'
       order by v.submitted_at`,
      [viewer.firm.id],
    );
  });
}

/** Stores `bytes` as the signed-in person's photo and points their profile at it (made empty if they have none yet). */
export async function setOwnPhoto(q: Queryable, userId: string, photo: { contentType: string; bytes: Uint8Array; width: number; height: number }): Promise<string> {
  const stored = await row<{ id: string }>(
    q,
    "insert into public.member_photos (user_id, content_type, bytes, width, height) values ($1, $2, $3, $4, $5) returning id::text as id",
    [userId, photo.contentType, photo.bytes, photo.width, photo.height],
  );
  const id = stored!.id;
  const changed = await q.query("update public.member_profiles set photo = $2 where user_id = $1", [userId, id]);
  if ((changed.affectedRows ?? 0) === 0) {
    await writeOwnProfile(q, userId, EMPTY_MEMBER_PROFILE);
    await q.query("update public.member_profiles set photo = $2 where user_id = $1", [userId, id]);
  }
  await dropUnusedPhotos(q, userId);
  return id;
}

/** Takes the signed-in person's photo off their profile. A copy on the web keeps the photo it was published with. */
export async function clearOwnPhoto(q: Queryable, userId: string): Promise<void> {
  await q.query("update public.member_profiles set photo = null where user_id = $1", [userId]);
  await dropUnusedPhotos(q, userId);
}

/** Deletes a person's photos that neither their profile nor a live or waiting copy shows. */
async function dropUnusedPhotos(q: Queryable, userId: string): Promise<void> {
  await q.query(
    `delete from public.member_photos ph
     where ph.user_id = $1
       and ph.id is distinct from (select mp.photo from public.member_profiles mp where mp.user_id = $1)
       and not exists (
         select 1 from public.member_profile_versions v
         where v.user_id = $1 and v.status in ('published', 'pending') and v.content ->> 'photo' = ph.id::text)`,
    [userId],
  );
}
