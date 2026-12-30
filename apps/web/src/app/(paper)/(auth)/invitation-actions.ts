"use server";

import { answerInvitation, type InvitationAnswer } from "@spector/db";
import { refresh } from "next/cache";
import { cookies } from "next/headers";
import { firmDbFromEnv } from "@/lib/db";
import { localDataDir } from "@/lib/local-db";
import { endLocalOnboarding } from "@/lib/onboarding";
import { SESSION_COOKIE, SESSION_COOKIE_OPTIONS, SESSION_MAX_AGE_SECONDS, sessionSecret, signSession } from "@/lib/session";
import { supabaseAuthOn } from "@/lib/supabase-auth";
import { invitedPerson } from "@/server/invitations";

export type AnswerResult = { ok: true; joined: boolean } | { ok: false; error: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FAILED = "Couldn't send your answer. Try again.";

const SAID: Record<Exclude<InvitationAnswer, "joined" | "declined">, string> = {
  gone: "This invitation was taken back, or answered already.",
  ended: "This invitation has ended. Ask them to send it again.",
  in_a_firm: "You're still in a firm with other people. Leave that one first.",
  open_work: "Something in your workspace is still open. Finish it first.",
};

/** Joins the firm that invited the person signed in, or declines. The database decides whether they may. */
export async function answerFirmInvitation(firmId: string, joining: boolean): Promise<AnswerResult> {
  if (typeof firmId !== "string" || !UUID.test(firmId) || typeof joining !== "boolean") return { ok: false, error: FAILED };
  const env = process.env;
  let answer: InvitationAnswer;
  let person: string | null;
  try {
    person = await invitedPerson(env);
    const db = person ? await firmDbFromEnv(env) : null;
    if (!person || !db) return { ok: false, error: "Sign in again to answer this invitation." };
    answer = await answerInvitation(db, person, firmId, joining);
  } catch (err) {
    console.error("[spector] Answering an invitation failed", err);
    return { ok: false, error: FAILED };
  }
  if (answer === "joined") {
    // Real sign-in finds the firm from the account. The local session names one, so it's changed for this one.
    if (!supabaseAuthOn(env)) {
      const now = Math.floor(Date.now() / 1000);
      const token = signSession({ uid: person, fid: firmId, iat: now, exp: now + SESSION_MAX_AGE_SECONDS }, sessionSecret(env, localDataDir(env)));
      (await cookies()).set(SESSION_COOKIE, token, SESSION_COOKIE_OPTIONS);
      await endLocalOnboarding();
    }
    return { ok: true, joined: true };
  }
  // What the page showed is out of date, whichever it was.
  refresh();
  return answer === "declined" ? { ok: true, joined: false } : { ok: false, error: SAID[answer] };
}
