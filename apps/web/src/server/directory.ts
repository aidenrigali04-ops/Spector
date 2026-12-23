import "server-only";
import {
  decideBarAdmission,
  directoryPhoto,
  listDirectory,
  listedSlugs,
  pendingBarAdmissions,
  publishedProfile,
  requestConsultation,
  type BarAdmissionCheck,
  type DirectoryEntry,
  type PublishedProfile,
} from "@spector/db";
import { DIRECTORY_PAGE, type ConsultationAsk, type DirectoryQuery } from "@spector/core";
import { cache } from "react";
import { firmDbFromEnv } from "@/lib/db";
import { currentMember } from "@/lib/member";
import { asViewer, row, rows, tryAsMember } from "./sql";

/*
 * S4: the public directory and the requests its pages bring in. The public side reads published copies only, as the
 * server (packages/db/src/repo/directory.ts); a person's own requests are read as them.
 */

export type { BarAdmissionCheck, DirectoryEntry, PublishedProfile };

async function db() {
  const d = await firmDbFromEnv();
  if (!d) throw new Error("There is no database (set SPECTOR_DATABASE_URL, or run locally).");
  return d;
}

export async function searchDirectory(kind: "lawyer" | "student", q: DirectoryQuery) {
  return listDirectory(await db(), kind, { words: q.words, area: q.area, state: q.state, term: q.term, limit: DIRECTORY_PAGE, offset: (q.page - 1) * DIRECTORY_PAGE });
}

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** The published page at an address, once per request (the page and its metadata both ask). */
export const profileAt = cache(async (kind: "lawyer" | "student", slug: string): Promise<PublishedProfile | null> =>
  SLUG.test(slug) && slug.length <= 60 ? publishedProfile(await db(), kind, slug) : null,
);

export async function lawyerSlugs(): Promise<string[]> {
  return listedSlugs(await db());
}

export async function publicPhoto(id: string) {
  return directoryPhoto(await db(), id);
}

export async function saveConsultation(slug: string, ask: ConsultationAsk): Promise<void> {
  await requestConsultation(await db(), slug, ask);
}

export async function barAdmissionsToCheck(): Promise<BarAdmissionCheck[]> {
  return pendingBarAdmissions(await db());
}

export async function decideBar(id: string, d: { verified: boolean; note: string | null; by: string }): Promise<void> {
  await decideBarAdmission(await db(), id, d);
}

/** Who is looking at the students' pages: a visitor, a student, or someone at a firm (who may search and invite). */
export type InternViewer = { kind: "visitor" } | { kind: "student" } | { kind: "firm"; userId: string; firmId: string; firmName: string };

export const internViewer = cache(async (): Promise<InternViewer> => {
  const member = await currentMember();
  if (!member) return { kind: "visitor" };
  const { data, error } = await tryAsMember(member.userId, (q) =>
    row<{ student: boolean; firm: string }>(
      q,
      `select coalesce((select m.law_student from public.member_profiles m where m.user_id = $1), false) as student, w.name as firm
       from public.workspaces w where w.id = $2`,
      [member.userId, member.firmId],
    ),
  );
  if (error) throw new Error(error.message);
  if (!data) return { kind: "visitor" };
  return data.student ? { kind: "student" } : { kind: "firm", userId: member.userId, firmId: member.firmId, firmName: data.firm };
});

/** A request that came through someone's page. */
export interface ProfileRequest {
  id: string;
  kind: "consultation" | "interview";
  fromName: string;
  fromEmail: string;
  fromPhone: string | null;
  fromFirm: string | null;
  message: string;
  /** Everyone else the visitor named. */
  otherParties: string[];
  /** The lead it became, while the reader can open it. */
  clientId: string | null;
  times: string[];
  chosenTime: string | null;
  reply: string | null;
  status: "new" | "accepted" | "declined" | "done";
  createdAt: string;
}

const REQUEST = `r.id::text as id, r.kind, r.from_name as "fromName", r.from_email as "fromEmail", r.from_phone as "fromPhone", r.from_firm as "fromFirm",
  r.message, r.other_parties as "otherParties", (select c.id::text from public.clients c where c.id = r.client_id and c.deleted_at is null) as "clientId", r.times, r.chosen_time as "chosenTime", r.reply, r.status, r.created_at as "createdAt"`;

/** An invitation this person sent, with the student's published name and address while they have one. */
export interface SentInvite extends ProfileRequest {
  toName: string | null;
  toSlug: string | null;
}

/** The signed-in person's requests, what's new first, and the interviews they've asked for. */
export async function ownRequests(): Promise<{ received: ProfileRequest[]; sent: SentInvite[] }> {
  const { received, sent, userId } = await asViewer(async (q, viewer) => ({
    userId: viewer.id,
    received: await rows<ProfileRequest>(
      q,
      `select ${REQUEST} from public.profile_requests r where r.to_user = $1 order by (r.status = 'new') desc, r.created_at desc limit 100`,
      [viewer.id],
    ),
    sent: await rows<ProfileRequest & { to: string }>(
      q,
      `select ${REQUEST}, r.to_user::text as "to" from public.profile_requests r where r.from_user = $1 order by r.created_at desc limit 100`,
      [viewer.id],
    ),
  }));
  if (sent.length === 0) return { received, sent: [] };
  // The student isn't at their firm, so their name comes from the page they published, only for people this member wrote to.
  const names = await (await db()).asServer((q) =>
    q.query<{ to: string; name: string; slug: string }>(
      `select v.user_id::text as "to", v.content ->> 'name' as name, v.slug from public.member_profile_versions v
       where v.status = 'published' and v.user_id in (select r.to_user from public.profile_requests r where r.from_user = $1)`,
      [userId],
    ),
  );
  return {
    received,
    sent: sent.map(({ to, ...r }) => {
      const p = names.rows.find((n) => n.to === to);
      return { ...r, toName: p?.name ?? null, toSlug: p?.slug ?? null };
    }),
  };
}

/** How many of the signed-in person's requests wait for an answer. */
export const newRequestCount = cache(async (): Promise<number> =>
  asViewer(async (q, viewer) => (await row<{ n: number }>(q, "select count(*)::int as n from public.profile_requests where to_user = $1 and status = 'new'", [viewer.id]))?.n ?? 0),
);
