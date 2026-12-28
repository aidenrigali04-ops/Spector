"use server";

import { parseAnswer, parseInquiry } from "@spector/core/intake";
import { cookies } from "next/headers";
import { bookConsultation, bookingOptions, submitInquiryForToken, type BookingOptions, type BookResult, type SubmitResult } from "@/server/intake";
import { moreAnswers } from "@/server/intake-forms";
import { answerIntakeLink, type AnswerResult } from "@/server/intake-links";

/*
 * The intake form's actions. Whoever sends it has no account: the inquiry is checked here, then by the database,
 * which finds the firm by its address. The answer never says anything about the firm's clients.
 *
 * The booking token the first send gets is kept in a cookie for this form's address only, which the page's scripts
 * can't read, for seven days: the inquirer books a consultation with it, and nothing else opens with it.
 */

const COOKIE = "spector_booking";
const WEEK = 7 * 86_400;

export async function sendInquiry(address: string, raw: unknown): Promise<SubmitResult> {
  // A field people can't see, that form-filling robots do: answered as if taken, and nothing kept.
  if (robot(raw)) return { ok: true };
  const parsed = parseInquiry(raw);
  if (!parsed.ok) return { ok: false, error: "invalid" };
  const more = await moreAnswers(String(address), raw, parsed.inquiry.otherParties);
  if (!more) return { ok: false, error: "invalid" };
  const result = await submitInquiryForToken(String(address), parsed.inquiry, more);
  if (!result.ok) return result;
  await keep(address, result.token);
  return { ok: true };
}

/** What a client answered on a form the firm sent them, by the link they opened. */
export async function sendAnswer(address: string, token: string, raw: unknown): Promise<{ ok: true } | Extract<AnswerResult, { ok: false }>> {
  if (robot(raw)) return { ok: true };
  const parsed = parseAnswer(raw);
  if (!parsed.ok) return { ok: false, error: "invalid" };
  const more = await moreAnswers(String(address), raw, parsed.answer.otherParties);
  if (!more) return { ok: false, error: "invalid" };
  const result = await answerIntakeLink(String(address), String(token), parsed.answer, more);
  if (!result.ok) return result;
  await keep(address, result.booking);
  return { ok: true };
}

const robot = (raw: unknown): boolean => {
  const website = raw && typeof raw === "object" ? (raw as { website?: unknown }).website : null;
  return typeof website === "string" && website.trim() !== "";
};

async function keep(address: string, booking: string | null): Promise<void> {
  if (!booking) return;
  (await cookies()).set(COOKIE, booking, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: `/intake/${String(address)}`,
    maxAge: WEEK,
  });
}

async function token(): Promise<string> {
  return (await cookies()).get(COOKIE)?.value ?? "";
}

/** The open times for this browser's inquiry, or null when it has none (or its link has run out). */
export async function loadBooking(address: string): Promise<BookingOptions | null> {
  return bookingOptions(String(address), await token());
}

export async function bookTime(address: string, startsAt: unknown): Promise<BookResult> {
  if (typeof startsAt !== "string") return { ok: false, error: "taken" };
  return bookConsultation(String(address), await token(), startsAt);
}
