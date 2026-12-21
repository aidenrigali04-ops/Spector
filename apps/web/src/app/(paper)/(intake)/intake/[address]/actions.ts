"use server";

import { parseInquiry } from "@spector/core/intake";
import { submitInquiry, type SubmitResult } from "@/server/intake";

/*
 * The intake form's one action. Whoever sends it has no account: the inquiry is checked here, then by the database,
 * which finds the firm by its address. The answer never says anything about the firm's clients.
 */
export async function sendInquiry(address: string, raw: unknown): Promise<SubmitResult> {
  // A field people can't see, that form-filling robots do: answered as if taken, and nothing kept.
  if (raw && typeof raw === "object" && typeof (raw as { website?: unknown }).website === "string" && (raw as { website: string }).website.trim()) {
    return { ok: true };
  }
  const parsed = parseInquiry(raw);
  if (!parsed.ok) return { ok: false, error: "invalid" };
  return submitInquiry(String(address), parsed.inquiry);
}
