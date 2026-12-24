import "server-only";
import { asViewer, row } from "@/server/sql";

/** Which page a member could claim: a lawyer's for clients, a student's for firms. */
export type ClaimKind = "lawyer" | "student";

/**
 * Whether to show the signed-in person Home's one card about claiming their page (S5), and which page. Shown to someone
 * who says they're a lawyer or a law student (their profile, title, role or persona), has never published a copy or sent
 * one for approval, and hasn't closed the card. Null for everyone else.
 */
export async function claimPrompt(): Promise<ClaimKind | null> {
  return asViewer(async (q, viewer) => {
    const r = await row<{ student: boolean }>(
      q,
      `select coalesce(mp.law_student, false) or (p.persona = 'student' and not coalesce(mp.practicing_lawyer, false)) as student
       from public.profiles p left join public.member_profiles mp on mp.user_id = p.id
       where p.id = $1 and p.claim_prompt_closed_at is null
         and not exists (select 1 from public.member_profile_versions v where v.user_id = p.id)
         and (coalesce(mp.practicing_lawyer, false) or coalesce(mp.law_student, false) or p.persona = 'student'
              or $2 = 'attorney' or p.title ~* '\\m(attorney|lawyer|partner|counsel|associate)\\M')`,
      [viewer.id, viewer.role],
    );
    return r ? (r.student ? "student" : "lawyer") : null;
  });
}
