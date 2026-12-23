"use server";

import { refresh } from "next/cache";
import { staffPagesOpen } from "@/lib/internal-pages";
import { currentMember } from "@/lib/member";
import { decideBar } from "@/server/directory";
import { pgCode } from "@/server/sql";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Spector's staff record a check. Who may is asked again here: the page's own gate doesn't cover its actions. */
export async function decide(input: { id: string; verified: boolean; note: string }): Promise<{ ok: boolean; message?: string }> {
  const member = await currentMember();
  if (!staffPagesOpen(process.env, member)) return { ok: false, message: "Only Spector's staff can do this." };
  if (!input || !UUID.test(String(input.id)) || typeof input.verified !== "boolean") return { ok: false, message: "Couldn't save that." };
  try {
    await decideBar(input.id, { verified: input.verified, note: String(input.note ?? "").trim().slice(0, 500) || null, by: member?.email ?? "local" });
  } catch (error) {
    if (pgCode(error) === "23505") return { ok: false, message: "Someone else is already verified with this bar number. Look into it before going further." };
    if (pgCode(error) === "22023") return { ok: false, message: "That one was already decided." };
    console.error("[spector] Couldn't decide a bar admission", error);
    return { ok: false, message: "Couldn't save that. Try again." };
  }
  refresh();
  return { ok: true };
}
