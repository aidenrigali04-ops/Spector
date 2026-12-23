import { redirect, unstable_rethrow } from "next/navigation";
import { firmSetup } from "@/server/firm-setup";
import { getViewerOrNull } from "@/server/viewer";
import { ClaimCard } from "@/components/profile/claim-card";
import { TrialCard } from "@/components/profile/trial-card";
import { claimPrompt } from "@/server/claim";
import { canStartTrial } from "@/server/trial";
import { SetupChecklist } from "./setup-checklist";

/**
 * Home's part in the guided setup (Phase 1, Slice 3). A firm's owner who has never opened setup is sent there once;
 * after that, owners and admins see the checklist under the composer while a step is left and it isn't hidden.
 * Once there is no checklist to show, a lawyer or law student may see one card about claiming their page (S5).
 * A visitor, another role or a personal workspace sees nothing, and a setup that can't be read never blocks Home.
 */
export async function HomeSetup() {
  const viewer = await getViewerOrNull();
  if (!viewer) return null;
  if (await trialWaits()) return <TrialCard />;
  let setup: Awaited<ReturnType<typeof firmSetup>>;
  try {
    setup = await firmSetup();
  } catch (error) {
    unstable_rethrow(error);
    console.error("[spector] Couldn't read the firm's setup for Home", error);
    return null;
  }
  if (!setup.canSetUp) return setup.isFirm ? <ClaimPrompt /> : null;
  if (setup.isOwner && !setup.started) redirect("/setup");
  if (setup.hidden || setup.progress.complete) return <ClaimPrompt />;
  return <SetupChecklist firmName={setup.firmName} progress={setup.progress} />;
}

/** An account made for a public page sees the trial before any setup: there is no workspace to set up until it starts. */
async function trialWaits(): Promise<boolean> {
  try {
    return await canStartTrial();
  } catch (error) {
    unstable_rethrow(error);
    console.error("[spector] Couldn't read whether a trial can start", error);
    return false;
  }
}

/** The claim card, or nothing. It never blocks Home either. */
export async function ClaimPrompt() {
  let kind: Awaited<ReturnType<typeof claimPrompt>>;
  try {
    kind = await claimPrompt();
  } catch (error) {
    unstable_rethrow(error);
    console.error("[spector] Couldn't read whether to offer a profile", error);
    return null;
  }
  return kind ? <ClaimCard kind={kind} /> : null;
}
