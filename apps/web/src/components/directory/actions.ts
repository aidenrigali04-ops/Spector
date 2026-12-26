"use server";

import { parseConsultation, parseInterview, type ConsultationAsk, type InterviewAsk } from "@spector/core";
import { refresh } from "next/cache";
import { internViewer, profileAt, saveConsultation } from "@/server/directory";
import { tryAsMember } from "@/server/sql";

export type ConsultResult = { ok: true } | { ok: false; errors: Partial<Record<keyof ConsultationAsk | "form", string>> };

const TRY_AGAIN = "We couldn't send that just now. Try again in a minute.";

/** "Request a consultation" on a lawyer's page. The visitor hears the same thanks whether or not the database kept it. */
export async function askForConsultation(_prev: ConsultResult | null, form: FormData): Promise<ConsultResult> {
  const parsed = parseConsultation(Object.fromEntries(form));
  if (!parsed.ok) return parsed;
  // A field people never see: anything in it means a bot filled the form.
  if (form.get("website")) return { ok: true };
  try {
    // Whose page it was sent from, as the form says.
    const page = await profileAt("lawyer", String(form.get("slug") ?? ""));
    if (!page?.open) return { ok: false, errors: { form: "This lawyer isn't taking requests right now." } };
    await saveConsultation(page.slug, parsed.value);
  } catch (error) {
    console.error("[spector] Couldn't save a consultation request", error);
    return { ok: false, errors: { form: TRY_AGAIN } };
  }
  return { ok: true };
}

export type InviteResult = { ok: true } | { ok: false; errors: Partial<Record<keyof InterviewAsk | "form", string>> };

/** "Invite to interview" on a student's page, by someone signed in at a firm. The database checks who they are again. */
export async function inviteToInterview(slug: string, input: { message: string; times: string[] }): Promise<InviteResult> {
  const viewer = await internViewer();
  if (viewer.kind !== "firm") return { ok: false, errors: { form: "Sign in at a firm to invite a student." } };
  const parsed = parseInterview(input ?? {}, new Date());
  if (!parsed.ok) return parsed;
  const { error } = await tryAsMember(viewer.userId, (q) =>
    q.query("select public.invite_to_interview($1, $2, $3, $4::timestamptz[])", [viewer.firmId, String(slug), parsed.value.message, parsed.value.times]),
  );
  if (error) {
    const said: Record<string, string> = {
      P0002: "This student isn't taking requests right now.",
      "23505": "Your firm already has an invitation waiting for an answer.",
      "54000": "Your firm has sent a lot of invitations today. Try again tomorrow.",
      "22023": "Offer one to three times that haven't passed.",
    };
    const words = error.code ? said[error.code] : undefined;
    if (!words) console.error("[spector] Couldn't send an interview invitation", error);
    return { ok: false, errors: { form: words ?? TRY_AGAIN } };
  }
  refresh();
  return { ok: true };
}
