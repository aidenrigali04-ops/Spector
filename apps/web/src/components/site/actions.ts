"use server";

import { z } from "zod";
import { saveSiteInquiry } from "@/server/site-inquiries";

const Inquiry = z.object({
  plan: z.enum(["Practice", "Firm"]),
  name: z.string().trim().min(1, "Enter your name.").max(120),
  email: z.string().trim().max(254).email("Enter an email address we can reply to."),
  firm: z.string().trim().max(200).optional().transform((v) => v || null),
  teamSize: z.enum(["1", "2-5", "6-20", "21-100", "100+"]).nullable().catch(null),
  message: z.string().trim().max(2000, "Keep it under 2,000 characters.").optional().transform((v) => v || null),
  /** A field people never see: anything in it means a bot filled the form. */
  website: z.string().optional(),
});

export type TalkResult = { ok: true } | { ok: false; errors: Partial<Record<"name" | "email" | "message" | "form", string>> };

/** "Talk to us": saves the request for Spector's staff. Nothing is emailed yet (there's no email provider). */
export async function talkToUs(_prev: TalkResult | null, data: FormData): Promise<TalkResult> {
  const parsed = Inquiry.safeParse({
    plan: data.get("plan"),
    name: data.get("name") ?? "",
    email: data.get("email") ?? "",
    firm: data.get("firm") ?? undefined,
    teamSize: data.get("teamSize") || null,
    message: data.get("message") ?? undefined,
    website: data.get("website") ?? undefined,
  });
  if (!parsed.success) {
    const errors: Partial<Record<"name" | "email" | "message" | "form", string>> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0];
      if ((key === "name" || key === "email" || key === "message") && !errors[key]) errors[key] = issue.message;
    }
    if (Object.keys(errors).length === 0) errors.form = "Something in the form isn't right. Check it and try again.";
    return { ok: false, errors };
  }
  if (parsed.data.website) return { ok: true };
  try {
    await saveSiteInquiry(parsed.data);
  } catch {
    return { ok: false, errors: { form: "We couldn't send that just now. Try again in a minute." } };
  }
  return { ok: true };
}
