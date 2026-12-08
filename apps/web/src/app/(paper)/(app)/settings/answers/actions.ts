"use server";

import {
  deleteMemory,
  getPreferences,
  isUuid,
  JURISDICTION_MAX,
  listMemories,
  setPreferences,
  type Preferences,
} from "@spector/db";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { FormState } from "@/components/firm/form-bits";
import {
  JURISDICTION_TOO_LONG,
  MEMORY_FAILED_COPY,
  MEMORY_NOT_FOUND_COPY,
  memoryScope,
  PREFERENCES_FAILED_COPY,
} from "@/lib/answer-settings-copy";
import { firmContext } from "@/lib/firm";
import { errorSummary } from "@/lib/error-summary";

/**
 * Settings' "Answers" and "Remembered" sections (C6). Each runs as the signed-in member: the database lets
 * a member read and change only their own preferences and items. Another member's item and a missing one
 * answer the same MEMORY_NOT_FOUND_COPY. Signed out: /sign-in; firm database off: not found.
 */

export interface RememberedItem {
  id: string;
  text: string;
  /** Null for an item that applies to all the member's chats. */
  matterId: string | null;
  /** "This matter: <name>" or "All chats". */
  scope: string;
  /** ISO time. */
  createdAt: string;
}

const field = (data: FormData, name: string) => {
  const v = data.get(name);
  return typeof v === "string" ? v : "";
};

const PreferencesFields = z.object({
  answerLength: z.enum(["short", "standard"]),
  defaultJurisdiction: z.string().trim().max(JURISDICTION_MAX, JURISDICTION_TOO_LONG),
  citationStyle: z.enum(["bluebook", "plain"]),
});

/** The member's answer preferences (the defaults until they save some). */
export async function getPreferencesAction(): Promise<Preferences> {
  const { db, member } = await firmContext();
  return getPreferences(db, member);
}

/** "Save": fields `answerLength` (short | standard), `defaultJurisdiction` (blank clears it), `citationStyle` (bluebook | plain). */
export async function savePreferencesAction(_prev: FormState, data: FormData): Promise<FormState> {
  const { db, member } = await firmContext();
  const parsed = PreferencesFields.safeParse({
    answerLength: field(data, "answerLength"),
    defaultJurisdiction: field(data, "defaultJurisdiction"),
    citationStyle: field(data, "citationStyle"),
  });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    if (issue?.path[0] === "defaultJurisdiction")
      return { error: JURISDICTION_TOO_LONG, field: "defaultJurisdiction" };
    return { error: PREFERENCES_FAILED_COPY };
  }
  const { answerLength, defaultJurisdiction, citationStyle } = parsed.data;
  try {
    if (
      (await setPreferences(db, member, {
        answerLength,
        defaultJurisdiction: defaultJurisdiction || null,
        citationStyle,
      })) !== "ok"
    ) {
      return { error: PREFERENCES_FAILED_COPY };
    }
  } catch (err) {
    console.error("Saving answer settings failed", errorSummary(err));
    return { error: PREFERENCES_FAILED_COPY };
  }
  revalidatePath("/settings");
  return undefined;
}

/** The member's remembered items, newest first, each with where it applies. */
export async function listMemoriesAction(): Promise<RememberedItem[]> {
  const { db, member } = await firmContext();
  return (await listMemories(db, member)).map((x) => ({
    id: x.id,
    text: x.text,
    matterId: x.matterId,
    scope: memoryScope(x),
    createdAt: x.createdAt,
  }));
}

/** "Delete": field `memoryId`. */
export async function deleteMemoryAction(_prev: FormState, data: FormData): Promise<FormState> {
  const { db, member } = await firmContext();
  const id = field(data, "memoryId");
  if (!isUuid(id)) return { error: MEMORY_NOT_FOUND_COPY };
  try {
    if ((await deleteMemory(db, member, id)) !== "ok") return { error: MEMORY_NOT_FOUND_COPY };
  } catch (err) {
    console.error("Deleting a remembered item failed", errorSummary(err));
    return { error: MEMORY_FAILED_COPY };
  }
  revalidatePath("/settings");
  return undefined;
}
