"use server";

import { BrainError, runAiFeature, testCall } from "@specter/brain";
import { refresh } from "next/cache";
import { serverEnv } from "@/lib/env";
import { gatewayDeps } from "@/server/ai";
import { administers, getViewer } from "@/server/viewer";

export interface TestCallResult {
  ok: boolean;
  message: string;
}

/** Runs the test call as the signed-in admin, logs it, and refreshes the work log. */
export async function runTestCall(): Promise<TestCallResult> {
  const viewer = await getViewer();
  if (!administers(viewer.role)) return { ok: false, message: "Only owners and admins can run a test call." };

  try {
    const result = await runAiFeature(
      testCall,
      {},
      { workspaceId: viewer.firm.id, userId: viewer.id, userLabel: viewer.name },
      gatewayDeps(),
    );
    refresh();
    if (!result.ok) return { ok: false, message: result.message };
    const message =
      result.entry.source === "live"
        ? `Claude replied: “${result.output.reply}”`
        : result.entry.source === "sample"
          ? "Test call done: the sample reply played back."
          : "Test call done: a recorded reply played back, at no charge.";
    return { ok: true, message };
  } catch (err) {
    console.error("[specter] The test call didn't run", err);
    // Outside production, say exactly what's missing: this page is where admins set Specter up.
    if (err instanceof BrainError && err.code === "config" && serverEnv().SPECTER_ENV !== "production") {
      return { ok: false, message: err.message };
    }
    return { ok: false, message: "Specter couldn't run the test call. Try again in a moment." };
  }
}
