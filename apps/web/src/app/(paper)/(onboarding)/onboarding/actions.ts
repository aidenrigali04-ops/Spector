"use server";

import { parseOnboarding, type OnboardingField } from "@spector/core";
import { onboardNewFirm, recordSession, firmsOf } from "@spector/db";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { firmDbFromEnv } from "@/lib/db";
import { localDataDir, localDbFromEnv } from "@/lib/local-db";
import { endLocalOnboarding, onboardingState } from "@/lib/onboarding";
import { canClaim, signUpIntent } from "@/lib/sign-up";
import { SESSION_COOKIE, SESSION_COOKIE_OPTIONS, SESSION_MAX_AGE_SECONDS, sessionSecret, signSession } from "@/lib/session";
import { HOME_PATH } from "@/lib/site-routing";

export type OnboardingResult = { errors?: Partial<Record<OnboardingField, string>>; failed?: string };

const FAILED_COPY = "Spector couldn't finish setting up just now. Your answers are still here: try again in a moment.";

/**
 * Onboarding's last step (S2): checks every answer, makes the firm with the person as owner (once, however many times
 * this is sent) and signs them in to it, then the dashboard. Who the person is comes only from their session (real
 * sign-in) or the local onboarding cookie, never from the form.
 */
export async function finishOnboarding(_prev: OnboardingResult, form: FormData): Promise<OnboardingResult> {
  const env = process.env;
  const state = await onboardingState(env);
  if (state.kind === "member") redirect(HOME_PATH);
  if (state.kind === "signed-out") redirect("/sign-up");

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
    const { firmId } = await onboardNewFirm(db, userId, {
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
      consultFee: a.consultFee,
      consultMinutes: a.consultMinutes,
      meets: a.meets,
    });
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
  // Someone who came to claim a page goes on to fill it in.
  redirect(claiming ? "/settings/profile" : HOME_PATH);
}
