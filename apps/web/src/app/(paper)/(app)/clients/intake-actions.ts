"use server";

import { reviewInquiry, type ReviewResult } from "@/server/intake";

/** Staff's answer to an inquiry's conflict check, as the signed-in member: the database decides who may clear it. */
export async function reviewIntake(inquiryId: string, review: unknown): Promise<ReviewResult> {
  if (review !== "clear" && review !== "conflict") return { ok: false, error: "not_found" };
  return reviewInquiry(String(inquiryId), review);
}
