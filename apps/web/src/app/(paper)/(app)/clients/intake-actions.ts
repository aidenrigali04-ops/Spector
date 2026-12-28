"use server";

import { reviewInquiry, type ReviewResult } from "@/server/intake";
import { sendIntakeForm, type FormLinkResult } from "@/server/intake-links";

/** Staff's answer to an inquiry's conflict check, as the signed-in member: the database decides who may clear it. */
export async function reviewIntake(inquiryId: string, review: unknown): Promise<ReviewResult> {
  if (review !== "clear" && review !== "conflict") return { ok: false, error: "not_found" };
  return reviewInquiry(String(inquiryId), review);
}

/** A link to an intake form for one client, to pass on: one of the firm's own, or Spector's (null). The database decides who may make one; nothing is sent. */
export async function makeFormLink(clientId: string, form: string | null = null): Promise<FormLinkResult> {
  return sendIntakeForm(String(clientId), form === null ? null : String(form));
}
