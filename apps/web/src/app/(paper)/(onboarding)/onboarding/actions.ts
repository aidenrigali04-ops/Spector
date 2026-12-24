"use server";

import { parseOnboarding, type OnboardingField } from "@spector/core";
import { onboardNewFirm, recordSession, firmsOf, type SpectorDb } from "@spector/db";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { firmDbFromEnv } from "@/lib/db";
import { localDataDir, localDbFromEnv } from "@/lib/local-db";
import { endLocalOnboarding, onboardingState } from "@/lib/onboarding";
import { canClaim, PAGE_DONE_PATH, signUpIntent } from "@/lib/sign-up";
import { SESSION_COOKIE, SESSION_COOKIE_OPTIONS, SESSION_MAX_AGE_SECONDS, sessionSecret, signSession } from "@/lib/session";
import { HOME_PATH } from "@/lib/site-routing";
import { checkPhoto } from "@/lib/member-photo";
import { publishCopy, savedNotes, setOwnPhoto } from "@/server/member-profiles";

export type OnboardingResult = { errors?: Partial<Record<OnboardingField, string>>; failed?: string };

const FAILED_COPY = "Spector couldn't finish setting up just now. Your answers are still here: try again in a moment.";

/**
 * Onboarding's last step (S2): checks every answer, makes the firm with the person as owner (once, however many times
 * this is sent) and signs them in to it, then the dashboard. Someone who came for a public page (S13) has it published
 * if they pressed Publish, and goes on to its link. Who the person is comes only from their session (real
 * sign-in) or the local onboarding cookie, never from the form.
 */
export async function finishOnboarding(_prev: OnboardingResult, form: FormData): Promise<OnboardingResult> {
  const env = process.env;
  const state = await onboardingState(env);
  if (state.kind === "member") redirect(HOME_PATH);
  if (state.kind !== "person") redirect("/sign-up");

  const parsed = parseOnboarding({
    name: form.get("name"),
    role: form.get("role"),
    school: form.get("school"),
    schoolYear: form.get("schoolYear"),
    setup: form.get("setup"),
    firmName: form.get("firmName"),
    size: form.get("size"),
    states: form.getAll("states"),
    practiceAreas: form.getAll("practiceAreas"),
    answerLength: form.get("answerLength"),
    citationStyle: form.get("citationStyle"),
    jurisdiction: form.get("jurisdiction"),
    timezone: form.get("timezone"),
    bars: form.getAll("barState").map((state, i) => ({ state, barNumber: form.getAll("barNumber")[i], admittedYear: form.getAll("barYear")[i] })),
    internTerm: form.get("internTerm"),
    headline: form.get("headline"),
    bio: form.get("bio"),
    experience: fromJson(form.get("experience")),
    certifications: fromJson(form.get("certifications")),
    skills: form.get("skills"),
    consultFee: form.get("consultFee"),
    consultMinutes: form.get("consultMinutes"),
    meets: form.getAll("meets"),
  });
  if (!parsed.ok) return { errors: parsed.errors };
  const a = parsed.value;
  const claiming = signUpIntent(form.get("intent")) !== undefined && canClaim(a.role);

  const db = state.mode === "hosted" ? await firmDbFromEnv(env) : await localDbFromEnv(env);
  if (!db) return { failed: FAILED_COPY };
  const userId = state.person.userId;
  try {
    const { firmId, created } = await onboardNewFirm(db, userId, {
      name: a.name,
      title: a.title,
      persona: a.persona,
      practicingLawyer: a.practicingLawyer,
      school: a.school,
      schoolYear: a.schoolYear,
      firmName: a.firmName,
      size: a.size,
      states: a.states,
      practiceAreas: a.practiceAreas,
      answerLength: a.answerLength,
      citationStyle: a.citationStyle,
      jurisdiction: a.jurisdiction,
      timezone: a.timezone,
      claiming,
      bars: a.bars,
      internTerm: a.internTerm,
      headline: a.headline,
      bio: a.bio,
      experience: a.experience,
      certifications: a.certifications,
      skills: a.skills,
      consultFee: a.consultFee,
      consultMinutes: a.consultMinutes,
      meets: a.meets,
    });
    if (claiming && created) await finishPage(db, userId, firmId, { photo: form.get("photo"), publish: form.get("publish") === "yes", states: a.states });
    const [member] = await firmsOf(db, userId);
    if (member) await recordSession(db, member, "signed_in").catch(() => undefined);
    if (state.mode === "local") {
      // The account now has a firm: the usual local session replaces the onboarding cookie.
      const now = Math.floor(Date.now() / 1000);
      const token = signSession({ uid: userId, fid: firmId, iat: now, exp: now + SESSION_MAX_AGE_SECONDS }, sessionSecret(env, localDataDir(env)));
      (await cookies()).set(SESSION_COOKIE, token, SESSION_COOKIE_OPTIONS);
      await endLocalOnboarding();
    }
  } catch (error) {
    console.error("[spector] Onboarding couldn't make the firm", error);
    return { failed: FAILED_COPY };
  }
  redirect(claiming ? PAGE_DONE_PATH : HOME_PATH);
}

/**
 * The new page's photo, then the page on the web when they asked for that, both as the person themselves. A failure
 * here never undoes the account: the next screen says where the page stands and offers to publish it again.
 */
async function finishPage(db: SpectorDb, userId: string, firmId: string, { photo, publish, states }: { photo: FormDataEntryValue | null; publish: boolean; states: string[] }): Promise<void> {
  if (photo instanceof File && photo.size > 0) {
    try {
      const bytes = new Uint8Array(await photo.arrayBuffer());
      const check = checkPhoto(bytes);
      if (check.ok) await db.asMember(userId, (q) => setOwnPhoto(q, userId, { ...check, bytes }));
    } catch (error) {
      console.error("[spector] Couldn't store a new page's photo", error);
    }
  }
  if (!publish) return;
  try {
    await db.asMember(userId, async (q) => {
      const notes = await savedNotes(q, userId, states);
      // The form asks who certified them before it gets here; a page that still doesn't say waits, saved.
      if (notes.some((n) => n.must)) return;
      // The notes on what they typed stood under it as they wrote (S7). What's left to add is on the next screen.
      await publishCopy(q, firmId, notes.filter((n) => n.words));
    });
  } catch (error) {
    console.error("[spector] Couldn't publish a new page", error);
  }
}

function fromJson(raw: FormDataEntryValue | null): unknown {
  try {
    return typeof raw === "string" ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}
