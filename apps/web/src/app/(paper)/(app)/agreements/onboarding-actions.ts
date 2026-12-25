"use server";

import { REQUIRABLE_PROPERTIES } from "@spector/core";
import { keyedItems, MAX_CHECKLIST_ITEMS, MAX_DUE_DAYS, ONBOARDING_OWNERS, TEMPLATE_CATEGORIES } from "@spector/core/agreements";
import type { Queryable } from "@spector/db";
import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import {
  activateOnboardingOn,
  confirmStaffOn,
  deleteChecklistOn,
  onboardingRefusal,
  saveChecklistOn,
  saveOnboardingSettingsOn,
  setOnboardingMatterOn,
  unfileOnboardingOn,
  type OnboardingResult,
  type OpeningResult,
} from "@/server/agreements/onboarding";
import { asViewer } from "@/server/sql";
import type { Viewer } from "@/server/viewer";

/*
 * What a person confirms once an engagement is signed, and the firm's checklists. Each asks the database as the
 * signed-in member: it decides who may, and its refusals are written for them.
 */

const Id = z.uuid();
const NOT_THERE: OnboardingResult = { ok: false, message: "That isn't there any more. Refresh the page." };

async function run(fn: (q: Queryable, viewer: Viewer) => Promise<unknown>): Promise<OnboardingResult> {
  try {
    await asViewer(fn);
  } catch (err) {
    unstable_rethrow(err);
    const message = onboardingRefusal(err);
    if (message === onboardingRefusal(null)) console.error("[spector] An onboarding change failed", err);
    return { ok: false, message };
  }
  revalidatePath("/agreements", "layout");
  revalidatePath("/matters", "layout");
  return { ok: true };
}

export async function confirmOnboardingStaff(onboardingId: string, memberId: string): Promise<OnboardingResult> {
  if (!Id.safeParse(onboardingId).success || !Id.safeParse(memberId).success) return NOT_THERE;
  return run((q) => confirmStaffOn(q, onboardingId, memberId));
}

/** Opens the matter, or says what its stage needs first: asked for when the person may fill it in, else named. */
export async function openOnboardedMatter(onboardingId: string): Promise<OpeningResult> {
  if (!Id.safeParse(onboardingId).success) return NOT_THERE;
  let answer: Awaited<ReturnType<typeof activateOnboardingOn>> | undefined;
  const done = await run(async (q) => {
    answer = await activateOnboardingOn(q, onboardingId);
  });
  if (!done.ok || !answer || answer.opened) return done;
  const { missing, stage, expected, fillable } = answer;
  if (fillable) return { ok: false, needs: { missing, stage, expected } };
  const names = REQUIRABLE_PROPERTIES.filter((p) => missing.includes(p.value)).map((p) => p.label.toLowerCase());
  return {
    ok: false,
    message: `The matter needs its ${new Intl.ListFormat("en").format(names)} before it opens. Whoever manages the matter fills that in.`,
  };
}

export async function fileSignedEngagement(onboardingId: string, matterId: string): Promise<OnboardingResult> {
  if (!Id.safeParse(onboardingId).success || !Id.safeParse(matterId).success) return NOT_THERE;
  return run((q) => setOnboardingMatterOn(q, onboardingId, matterId));
}

/** Filed on the wrong matter, the one they saw it on: off it, and back to the queue. */
export async function takeEngagementOffMatter(onboardingId: string, matterId: string): Promise<OnboardingResult> {
  if (!Id.safeParse(onboardingId).success || !Id.safeParse(matterId).success) return NOT_THERE;
  return run((q) => unfileOnboardingOn(q, onboardingId, matterId));
}

const Settings = z.object({
  intakeOwnerId: Id.nullable(),
  engagementCategories: z.array(z.enum(TEMPLATE_CATEGORIES)).max(TEMPLATE_CATEGORIES.length),
});

export async function saveOnboardingSettings(input: z.input<typeof Settings>): Promise<OnboardingResult> {
  const parsed = Settings.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Those settings couldn't be saved. Refresh the page and try again." };
  return run((q, viewer) => saveOnboardingSettingsOn(q, viewer, parsed.data));
}

const Checklist = z.object({
  id: Id.nullable(),
  practiceArea: z.string().trim().max(80).nullable(),
  templateId: Id.nullable(),
  items: z
    .array(
      z.object({
        key: z.string().max(60).nullable(),
        title: z.string().trim().min(1, "Give each step a title.").max(200, "Keep each step under 200 characters."),
        owner: z.enum(ONBOARDING_OWNERS),
        due_days: z
          .number("Give days as a whole number.")
          .int("Give days as a whole number.")
          .min(0, "Days can't be less than 0.")
          .max(MAX_DUE_DAYS, `Give a step ${MAX_DUE_DAYS} days at most.`)
          .nullable(),
      }),
    )
    .min(1, "Add at least one step.")
    .max(MAX_CHECKLIST_ITEMS, `Keep a checklist to ${MAX_CHECKLIST_ITEMS} steps.`),
});

export async function saveOnboardingChecklist(input: z.input<typeof Checklist>): Promise<OnboardingResult> {
  const parsed = Checklist.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]!.message };
  const { items, practiceArea, ...rest } = parsed.data;
  return run((q, viewer) => saveChecklistOn(q, viewer, { ...rest, practiceArea: practiceArea || null, items: keyedItems(items) }));
}

export async function deleteOnboardingChecklist(id: string): Promise<OnboardingResult> {
  if (!Id.safeParse(id).success) return NOT_THERE;
  return run((q, viewer) => deleteChecklistOn(q, viewer, id));
}
