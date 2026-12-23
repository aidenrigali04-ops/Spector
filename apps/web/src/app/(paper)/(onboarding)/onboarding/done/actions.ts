"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { HOME_PATH } from "@/lib/site-routing";
import { tryAsViewer } from "@/server/sql";

export type TrialAnswer = { message?: string };

/** Starts the workspace's free trial for an account made for a public page, then opens the workspace. */
export async function startTrial(): Promise<TrialAnswer> {
  const { error } = await tryAsViewer((q, viewer) => q.query("select public.start_trial($1)", [viewer.firm.id]));
  if (error) {
    if (error.code === "42501") return { message: "Your firm's owner or an admin starts the trial." };
    console.error("[spector] Couldn't start a trial", error);
    return { message: "Couldn't start your trial. Try again." };
  }
  // The rail around the dashboard says how many days are left, so it's drawn again too.
  refresh();
  redirect(HOME_PATH);
}
