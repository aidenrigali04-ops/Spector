"use server";

import { z } from "zod";
import { saveSiteInquiry, saveSiteLetter } from "@/server/site-inquiries";
import { signUpIntent } from "@/lib/sign-up-intent";
import { aboutFirm, ACCESS, TOPIC_IDS } from "./contact/topics";

/** Who is writing, and what they say: the same for a plan's request and a letter. */
const Sender = z.object({
  name: z.string().trim().min(1, "Enter your name.").max(120),
  email: z.string().trim().max(254).email("Enter an email address we can reply to."),
  firm: z.string().trim().max(200).optional().transform((v) => v || null),
  teamSize: z.enum(["1", "2-5", "6-20", "21-100", "100+"]).nullable().catch(null),
  message: z.string().trim().max(2000, "Keep it under 2,000 characters.").optional().transform((v) => v || null),
  /** A field people never see: anything in it means a bot filled the form. */
  website: z.string().optional(),
});
const Inquiry = Sender.extend({ plan: z.enum(["Practice", "Firm"]) });
const Letter = Sender.extend({ topic: z.enum(TOPIC_IDS) }).superRefine((l, ctx) => {
  if (!l.message && !aboutFirm(l.topic)) ctx.addIssue({ code: "custom", path: ["message"], message: "Write a line or two, so we know how to help." });
});

const Access = Sender.pick({ name: true, email: true, website: true });

const sender = (data: FormData) => ({
  name: data.get("name") ?? "",
  email: data.get("email") ?? "",
  firm: data.get("firm") ?? undefined,
  teamSize: data.get("teamSize") || null,
  message: data.get("message") ?? undefined,
  website: data.get("website") ?? undefined,
});

export type TalkResult = { ok: true } | { ok: false; errors: Partial<Record<"name" | "email" | "message" | "form", string>> };

/** "Talk to us": saves the request for Spector's staff. Nothing is emailed yet (there's no email provider). */
export async function talkToUs(_prev: TalkResult | null, data: FormData): Promise<TalkResult> {
  const parsed = Inquiry.safeParse({ ...sender(data), plan: data.get("plan") });
  if (!parsed.success) return refused(parsed.error.issues);
  return keep(parsed.data.website, () => saveSiteInquiry(parsed.data));
}

/** A letter from the Contact page (S15). It joins the same list for Spector's staff. */
export async function sendLetter(_prev: TalkResult | null, data: FormData): Promise<TalkResult> {
  const parsed = Letter.safeParse({ ...sender(data), topic: data.get("topic") });
  if (!parsed.success) return refused(parsed.error.issues);
  const letter = parsed.data;
  // A firm's size is asked only where it matters; one left over from an earlier choice isn't sent.
  return keep(letter.website, () => saveSiteLetter({ ...letter, teamSize: aboutFirm(letter.topic) ? letter.teamSize : null }));
}

/** Someone who came to sign up before it opened. They join the letters, with what they came for. */
export async function askForAccess(_prev: TalkResult | null, data: FormData): Promise<TalkResult> {
  const parsed = Access.safeParse(sender(data));
  if (!parsed.success) return refused(parsed.error.issues);
  const { name, email, website } = parsed.data;
  const intent = signUpIntent(data.get("mode"));
  const message = intent === "claim" ? "Wants to create a lawyer profile." : intent === "intern" ? "Wants to create an intern profile." : "Wants to start the free trial.";
  return keep(website, () => saveSiteLetter({ topic: ACCESS, name, email, firm: null, teamSize: null, message }));
}

/** What to put right, one message for each field. */
function refused(issues: { path: PropertyKey[]; message: string }[]): TalkResult {
  const errors: Partial<Record<"name" | "email" | "message" | "form", string>> = {};
  for (const issue of issues) {
    const key = issue.path[0];
    if ((key === "name" || key === "email" || key === "message") && !errors[key]) errors[key] = issue.message;
  }
  if (Object.keys(errors).length === 0) errors.form = "Something in the form isn't right. Check it and try again.";
  return { ok: false, errors };
}

/** Saves it, unless a bot filled in the hidden field: that one gets the same thanks and is dropped. */
async function keep(website: string | undefined, save: () => Promise<void>): Promise<TalkResult> {
  if (website) return { ok: true };
  try {
    await save();
  } catch {
    return { ok: false, errors: { form: "We couldn't send that just now. Try again in a minute." } };
  }
  return { ok: true };
}
